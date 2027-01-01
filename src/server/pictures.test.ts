import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readdir, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, test } from 'orca/testing'
import '../test-fixtures'
import { CommandError, runForBytes } from './exec'
import { MAX_PICTURE_BYTES } from '../pictures'
import { MAX_PAGE_BYTES, MAX_TEXT_BYTES } from '../files'
import { NAS_PICTURES, PART_BYTES, fileReader, nasReadCommand, pictureReader } from './pictures'

const ID = '11111111-2222-4333-8444-555555555555'
const at = (path: string, bytes: number | null) => ({ id: 'e1-0', name: 'beds.png', bytes, path })
const nasPicture = (file: string, bytes: number | null) =>
  at(`/home/gardener/agent-session-attachments/${ID}/${file}`, bytes)
const unused = async (): Promise<Buffer> => {
  throw new Error('not to be called')
}

async function inFolder(check: (dir: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'pictures-'))
  try {
    await check(dir)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

test('a picture on this computer is read from its file, whole when it is small', () =>
  inFolder(async (dir) => {
    await mkdir(join(dir, ID))
    const file = join(dir, ID, "the gardener's beds.png")
    await writeFile(file, Buffer.from([1, 2, 3, 250]))
    const read = pictureReader({ ssh: unused })
    assert.deepEqual(await read(at(file, 4), null, 0), {
      state: 'read',
      type: 'image/png',
      data: Buffer.from([1, 2, 3, 250]).toString('base64'),
      parts: 1
    })
  }))

test('a large picture comes in parts whose base64 joins into the whole, read from its file once', async () => {
  const bytes = Buffer.alloc(PART_BYTES * 2 + 7, 0).map((_, index) => index % 251)
  let reads = 0
  const read = pictureReader({ ssh: async () => (reads++, Buffer.from(bytes)) })
  const picture = nasPicture('beds.png', bytes.length)
  let joined = ''
  for (const part of [0, 1, 2]) {
    const answer = await read(picture, 'NAS', part)
    assert.equal(answer.state, 'read')
    if (answer.state !== 'read') return
    assert.equal(answer.parts, 3)
    // within the 1 MiB an answer may hold
    assert.ok(answer.data.length < 1024 * 1024 - 1024)
    joined += answer.data
  }
  assert.ok(Buffer.from(joined, 'base64').equals(Buffer.from(bytes)))
  assert.equal(reads, 1)
  // nothing is kept once the last part left: opened again, it is read again
  await read(picture, 'NAS', 0)
  assert.equal(reads, 2)
  assert.deepEqual(await read(picture, 'NAS', 3), { state: 'unshown', reason: 'missing' })
})

test('a missing file here, or one that is not the size recorded, says so', () =>
  inFolder(async (dir) => {
    await mkdir(join(dir, ID))
    const read = pictureReader({ ssh: unused })
    assert.deepEqual(await read(at(join(dir, ID, 'gone.png'), 4), null, 0), { state: 'unshown', reason: 'missing' })
    await writeFile(join(dir, ID, 'short.png'), 'ab')
    assert.deepEqual(await read(at(join(dir, ID, 'short.png'), 4), null, 0), { state: 'unshown', reason: 'missing' })
  }))

test('a type that is not shown, a picture over the limit and a path that is no attachment are never read', async () => {
  const read = pictureReader({ ssh: unused, local: unused })
  for (const server of [null, 'NAS']) {
    assert.deepEqual(await read(nasPicture('beds.svg', 4), server, 0), { state: 'unshown', reason: 'type' })
    assert.deepEqual(await read(nasPicture('beds.png', MAX_PICTURE_BYTES + 1), server, 0), {
      state: 'unshown',
      reason: 'size'
    })
    assert.deepEqual(await read(nasPicture('beds.png', null), server, 0), { state: 'unshown', reason: 'missing' })
    assert.deepEqual(await read(at('/etc/garden.png', 4), server, 0), { state: 'unshown', reason: 'missing' })
    assert.deepEqual(await read(at(`/x/${ID}/a\nb.png`, 4), server, 0), { state: 'unshown', reason: 'missing' })
  }
  // only the NAS keeps copies where this computer can read them
  assert.deepEqual(await read(nasPicture('beds.png', 4), 'build-mac', 0), { state: 'unshown', reason: 'server' })
})

test('a NAS picture is read over the nas alias, without a prompt, from the folder of copies', async () => {
  const calls: string[][] = []
  const read = pictureReader({ ssh: async (args) => (calls.push(args), Buffer.from('abcd')) })
  assert.equal((await read(nasPicture('garden beds.png', 4), 'NAS', 0)).state, 'read')
  assert.deepEqual(calls, [
    [
      '-o',
      'BatchMode=yes',
      '-o',
      'ConnectTimeout=5',
      '-o',
      'LogLevel=ERROR',
      'nas',
      `[ -e '${NAS_PICTURES}/${ID}/garden beds.png' ] || exit 44; head -c 5 '${NAS_PICTURES}/${ID}/garden beds.png'`
    ]
  ])
  assert.equal(NAS_PICTURES, '/volume1/appdata/orca-devbox/question-pictures')
})

test('a hostile file name stays one word for the remote shell: it runs nothing, and reads that file only', () =>
  inFolder(async (dir) => {
    await mkdir(join(dir, ID))
    const names = [
      'garden beds.png',
      "the gardener's beds.png",
      "'; touch hacked; echo '.png",
      '$(touch hacked).png',
      '`touch hacked`.png',
      '$HOME.png',
      'a & touch hacked & b.png',
      'a | touch hacked.png',
      '"; touch hacked; ".png',
      '-rf.png',
      '*.png',
      '~.png',
      '!!.png',
      'été 🌱.png'
    ]
    for (const [index, name] of names.entries()) await writeFile(join(dir, ID, name), `picture ${index}`)
    const before = await readdir(join(dir, ID))
    for (const [index, name] of names.entries()) {
      const out = await new Promise<string>((resolve, reject) =>
        execFile('/bin/sh', ['-c', nasReadCommand({ id: ID, file: name }, 100, dir)], { cwd: dir }, (error, stdout) =>
          error ? reject(error) : resolve(stdout)
        )
      )
      assert.equal(out, `picture ${index}`, name)
    }
    assert.deepEqual(await readdir(dir), [ID])
    assert.deepEqual(await readdir(join(dir, ID)), before)
  }))

test('a copy that is not there yet is told by the exit code, however long its path', () =>
  inFolder(async (dir) => {
    const ssh = (args: string[]) => runForBytes('/bin/sh', ['-c', args.at(-1)!.replaceAll(NAS_PICTURES, dir)])
    const read = pictureReader({ ssh })
    const file = `${'garden beds '.repeat(15)}.png`
    assert.deepEqual(await read(nasPicture(file, 4), 'NAS', 0), { state: 'waiting' })
    await mkdir(join(dir, ID))
    await writeFile(join(dir, ID, file), 'beds')
    assert.equal((await read(nasPicture(file, 4), 'NAS', 0)).state, 'read')
  }))

test('not copied yet, half copied, unreachable and refused each say what they are', async () => {
  const picture = nasPicture('beds.png', 4)
  const answer = (ssh: () => Promise<Buffer>) => pictureReader({ ssh })(picture, 'NAS', 0)
  const failing = (message: string, code?: number) => async (): Promise<Buffer> => {
    throw new CommandError(message, code)
  }
  assert.deepEqual(await answer(failing('exited with code 44', 44)), { state: 'waiting' })
  assert.deepEqual(await answer(async () => Buffer.from('ab')), { state: 'waiting' })
  assert.deepEqual(await answer(async () => Buffer.from('abcde')), { state: 'waiting' })
  // ssh itself exits with 255; a read killed at its time limit has no exit code
  assert.deepEqual(await answer(failing('ssh: connect to host nas port 22: Host is down', 255)), {
    state: 'unreachable'
  })
  assert.deepEqual(await answer(failing('timed out after 20 s')), { state: 'unreachable' })
  assert.deepEqual(
    await answer(async () => {
      throw new CommandError('timed out after 20 s', null, true)
    }),
    { state: 'slow' }
  )
  assert.deepEqual(await answer(failing("head: cannot open 'x' for reading: Permission denied", 1)), {
    state: 'unshown',
    reason: 'missing'
  })
})

test('a file left half read is let go after a while, and read again for its next part', async () => {
  let reads = 0
  const read = fileReader({ ssh: async () => (reads++, Buffer.alloc(PART_BYTES * 3, 32)), keptMs: 200 })
  const part = (at: number) => read(nasFile('pages.html'), 'NAS', at)
  await part(0)
  await part(1)
  assert.equal(reads, 1)
  await new Promise((done) => setTimeout(done, 300))
  assert.equal((await part(2)).state, 'read')
  assert.equal(reads, 2)
})

test('a failed read is not kept: the next try reads again', async () => {
  let tries = 0
  const read = pictureReader({
    ssh: async () => {
      if (tries++ === 0) throw new CommandError('exited with code 44', 44)
      return Buffer.from('abcd')
    }
  })
  assert.equal((await read(nasPicture('beds.png', 4), 'NAS', 0)).state, 'waiting')
  assert.equal((await read(nasPicture('beds.png', 4), 'NAS', 0)).state, 'read')
})

const nasFile = (file: string) => ({ path: `/home/gardener/agent-session-attachments/${ID}/${file}` })

test("a file on this computer is read from Orca's own folder of attachments, wherever its path points", () =>
  inFolder(async (dir) => {
    await mkdir(join(dir, ID))
    await writeFile(join(dir, ID, 'the plan.md'), '# Beds')
    const read = fileReader({ ssh: unused, folder: dir })
    const inPart = (text: string, type: string) => ({
      state: 'read',
      type,
      data: Buffer.from(text).toString('base64'),
      parts: 1
    })
    assert.deepEqual(await read(nasFile('the plan.md'), null, 0), inPart('# Beds', 'text/markdown'))
    // a file of that name elsewhere is not the one attached
    assert.deepEqual(await read({ path: `/etc/${ID}/the plan.md` }, null, 0), inPart('# Beds', 'text/markdown'))
    assert.deepEqual(await read({ path: '/etc/hosts.txt' }, null, 0), { state: 'unshown', reason: 'missing' })
    assert.deepEqual(await read(nasFile('gone.md'), null, 0), { state: 'unshown', reason: 'missing' })
    // neither a link to another file nor a folder is read
    await writeFile(join(dir, 'secret'), 'secret')
    await symlink(join(dir, 'secret'), join(dir, ID, 'link.txt'))
    await mkdir(join(dir, ID, 'folder.txt'))
    for (const file of ['link.txt', 'folder.txt'])
      assert.deepEqual(await read(nasFile(file), null, 0), { state: 'unshown', reason: 'missing' }, file)
    assert.deepEqual((await readdir(join(dir, ID))).sort(), ['folder.txt', 'link.txt', 'the plan.md'])
  }))

test('a pipe is refused at once, as nobody may ever write to it, and holds up no other file', () =>
  inFolder(async (dir) => {
    await mkdir(join(dir, ID))
    // Node reads files on four threads: as many held up would leave none
    const pipes = [1, 2, 3, 4].map((at) => `pipe ${at}.txt`)
    const paths = pipes.map((name) => join(dir, ID, name))
    await new Promise<void>((done, failed) => execFile('mkfifo', paths, (error) => (error ? failed(error) : done())))
    await writeFile(join(dir, ID, 'plan.md'), '# Beds')
    const read = fileReader({ ssh: unused, folder: dir })
    const answers = Promise.all([...pipes, 'plan.md'].map((name) => read(nasFile(name), null, 0)))
    const late = new Promise<null>((done) => setTimeout(done, 2_000, null).unref())
    const in2s = await Promise.race([answers, late])
    // a reader held up waits for a writer: one lets it go, so a failure ends
    if (!in2s) for (const path of paths) execFile('/bin/sh', ['-c', ': > "$0"', path])
    assert.deepEqual(
      in2s?.map((answer) => answer.state),
      ['unshown', 'unshown', 'unshown', 'unshown', 'read']
    )
  }))

test('a folder of attachments that is a link to another one is not read', () =>
  inFolder(async (dir) => {
    await mkdir(join(dir, 'elsewhere'))
    await writeFile(join(dir, 'elsewhere', 'plan.md'), 'secret')
    const read = fileReader({ ssh: unused, folder: dir })
    await symlink(join(dir, 'elsewhere'), join(dir, ID))
    assert.deepEqual(await read(nasFile('plan.md'), null, 0), { state: 'unshown', reason: 'missing' })
    await rm(join(dir, ID))
    await rename(join(dir, 'elsewhere'), join(dir, ID))
    assert.equal((await read(nasFile('plan.md'), null, 0)).state, 'read')
  }))

test('an empty file is read as one empty part, here and on the NAS', () =>
  inFolder(async (dir) => {
    await mkdir(join(dir, ID))
    await writeFile(join(dir, ID, 'plan.md'), '')
    const read = fileReader({ ssh: async () => Buffer.alloc(0), folder: dir })
    for (const server of [null, 'NAS'])
      assert.deepEqual(await read(nasFile('plan.md'), server, 0), {
        state: 'read',
        type: 'text/markdown',
        data: '',
        parts: 1
      })
  }))

test('a file over its limit is not sent, a page having a higher one than a text', () =>
  inFolder(async (dir) => {
    await mkdir(join(dir, ID))
    for (const [file, limit] of [
      ['plan.md', MAX_TEXT_BYTES],
      ['pages.html', MAX_PAGE_BYTES]
    ] as const) {
      const sizes: string[] = []
      const ssh = (length: number) => async (args: string[]) => (sizes.push(args.at(-1)!), Buffer.alloc(length, 32))
      for (const [length, state] of [
        [limit, 'read'],
        [limit + 1, 'unshown']
      ] as const) {
        await writeFile(join(dir, ID, file), Buffer.alloc(length, 32))
        for (const server of [null, 'NAS']) {
          const answer = await fileReader({ ssh: ssh(length), folder: dir })(nasFile(file), server, 0)
          assert.equal(answer.state, state, `${file} ${server}`)
          if (answer.state === 'unshown') assert.equal(answer.reason, 'size')
        }
      }
      assert.match(sizes[0]!, new RegExp(`head -c ${limit + 1} `))
    }
  }))

test('a NAS file is read from the same folder of copies, and says when it is not copied yet or out of reach', async () => {
  const failing = (code?: number) => async (): Promise<Buffer> => {
    throw new CommandError('failed', code)
  }
  const answer = (ssh: (args: string[]) => Promise<Buffer>, server = 'NAS') =>
    fileReader({ ssh, folder: '/none' })(nasFile('plan.md'), server, 0)
  let command = ''
  await answer(async (args) => ((command = args.at(-1)!), Buffer.from('# Beds')))
  assert.ok(command.includes(`'${NAS_PICTURES}/${ID}/plan.md'`))
  assert.deepEqual(await answer(failing(44)), { state: 'waiting' })
  assert.deepEqual(await answer(failing(255)), { state: 'unreachable' })
  assert.deepEqual(await answer(unused, 'build-mac'), { state: 'unshown', reason: 'server' })
  assert.deepEqual(await fileReader({ ssh: unused, folder: '/none' })(nasFile('plan.pdf'), 'NAS', 0), {
    state: 'unshown',
    reason: 'type'
  })
})
