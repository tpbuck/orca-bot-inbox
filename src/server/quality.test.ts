import { assert, test } from 'orca/testing'
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { PrQuality } from '../protocol'
import { qualityReader, readPrQuality } from './quality'

const PR = { repo: 'example/garden-app', number: 42 }
const HEAD = 'a1b2c3d'

const QUALITY = {
  'design:errors': { base: 141, current: 147, worse: true },
  'duplication:lines': { base: 812, current: 800, worse: false },
  'smell:retired-rule': { base: 3, current: null, worse: false },
  'smell:new-rule': { base: null, current: 0, worse: false }
}

type Answers = {
  view?: unknown
  runs?: unknown
  /** What the run's artifact holds, written as quality.json; an Error is what `gh run download` fails with. */
  download?: string | Error
}

/** A `gh` that answers as GitHub would, logging each call, and writes the artifact where it is asked to. */
function fakeGh(answers: Answers) {
  const calls: string[][] = []
  const dirs: string[] = []
  const gh = async (args: string[]) => {
    calls.push(args)
    const [group, command] = args
    if (group === 'pr' && command === 'view')
      return JSON.stringify(answers.view ?? { headRefOid: HEAD, isDraft: false, state: 'OPEN' })
    if (group === 'run' && command === 'list') return JSON.stringify(answers.runs ?? [])
    if (group === 'run' && command === 'download') {
      const dir = args[args.indexOf('-D') + 1]!
      dirs.push(dir)
      if (answers.download instanceof Error) throw answers.download
      writeFileSync(join(dir, 'quality.json'), answers.download ?? JSON.stringify(QUALITY))
      return ''
    }
    throw new Error(`unexpected gh ${args.join(' ')}`)
  }
  return { gh, calls, dirs }
}

const completed = [{ databaseId: 9001, conclusion: 'failure', status: 'completed' }]

test('an open pull request reads the factory-quality run of its head, and its artifact, with gh', async () => {
  const { gh, calls } = fakeGh({ runs: completed })
  const quality = await readPrQuality(gh, PR, new Map())
  assert.deepEqual(quality, {
    ...PR,
    state: 'measured',
    head: HEAD,
    metrics: [
      { key: 'design:errors', base: 141, current: 147, worse: true },
      { key: 'duplication:lines', base: 812, current: 800, worse: false },
      { key: 'smell:new-rule', base: null, current: 0, worse: false },
      { key: 'smell:retired-rule', base: 3, current: null, worse: false }
    ]
  })
  assert.deepEqual(calls[0], ['pr', 'view', '42', '-R', 'example/garden-app', '--json', 'headRefOid,isDraft,state'])
  assert.deepEqual(calls[1], [
    'run',
    'list',
    '-R',
    'example/garden-app',
    '--workflow',
    'factory-quality',
    '--commit',
    HEAD,
    '--json',
    'databaseId,conclusion,status'
  ])
  assert.deepEqual(calls[2]!.slice(0, 6), ['run', 'download', '9001', '-R', 'example/garden-app', '-n'])
  assert.equal(calls[2]![6], 'factory-quality')
})

test('the artifact is read from a folder of its own, removed once read', async () => {
  const { gh, dirs } = fakeGh({ runs: completed })
  await readPrQuality(gh, PR, new Map())
  assert.equal(dirs.length, 1)
  assert.equal(existsSync(dirs[0]!), false)
})

test('a head already measured is not read again: only the pull request is, to see whether its head moved', async () => {
  const measured = new Map<string, PrQuality>()
  const first = fakeGh({ runs: completed })
  const before = await readPrQuality(first.gh, PR, measured)
  const again = fakeGh({ runs: completed })
  assert.deepEqual(await readPrQuality(again.gh, PR, measured), before)
  assert.deepEqual(
    again.calls.map((args) => args.slice(0, 2).join(' ')),
    ['pr view']
  )
  // a new push is a new head: its run is read
  const moved = fakeGh({ view: { headRefOid: 'e4f5a6b', isDraft: false, state: 'OPEN' }, runs: completed })
  const after = await readPrQuality(moved.gh, PR, measured)
  assert.equal(after?.state === 'measured' && after.head, 'e4f5a6b')
  assert.equal(moved.calls.length, 3)
})

test('a draft runs no check, so it is not looked for', async () => {
  const { gh, calls } = fakeGh({ view: { headRefOid: HEAD, isDraft: true, state: 'OPEN' } })
  assert.deepEqual(await readPrQuality(gh, PR, new Map()), { ...PR, state: 'draft' })
  assert.equal(calls.length, 1)
})

test('a merged or closed pull request has no merge to weigh: nothing is read past it', async () => {
  for (const state of ['MERGED', 'CLOSED']) {
    const { gh, calls } = fakeGh({ view: { headRefOid: HEAD, isDraft: false, state } })
    assert.equal(await readPrQuality(gh, PR, new Map()), null)
    assert.equal(calls.length, 1)
  }
})

test('a run still queued or under way is running, and is read again next time', async () => {
  const measured = new Map<string, PrQuality>()
  for (const status of ['queued', 'in_progress', 'waiting']) {
    const { gh, calls } = fakeGh({ runs: [{ databaseId: 9001, conclusion: '', status }] })
    assert.deepEqual(await readPrQuality(gh, PR, measured), { ...PR, state: 'running' })
    assert.equal(calls.length, 2)
  }
  assert.equal(measured.size, 0)
})

test('the newest run of the head speaks: a run started again replaces the one before', async () => {
  const { gh } = fakeGh({
    runs: [
      { databaseId: 9002, conclusion: '', status: 'in_progress' },
      { databaseId: 9001, conclusion: 'failure', status: 'completed' }
    ]
  })
  assert.deepEqual(await readPrQuality(gh, PR, new Map()), { ...PR, state: 'running' })
})

test('no run, a cancelled or skipped run, or a run that left no artifact gives no result, never a clean one', async () => {
  const none = { ...PR, state: 'none' }
  assert.deepEqual(await readPrQuality(fakeGh({ runs: [] }).gh, PR, new Map()), none)
  for (const conclusion of ['cancelled', 'skipped']) {
    const { gh, calls } = fakeGh({ runs: [{ databaseId: 9001, conclusion, status: 'completed' }] })
    assert.deepEqual(await readPrQuality(gh, PR, new Map()), none)
    assert.equal(calls.length, 2)
  }
  // gh's own words when the run has no artifact by that name, or none at all
  for (const message of [
    'no artifact matches any of the names or patterns provided',
    'no valid artifacts found to download'
  ]) {
    const measured = new Map<string, PrQuality>()
    const { gh } = fakeGh({ runs: completed, download: new Error(message) })
    assert.deepEqual(await readPrQuality(gh, PR, measured), none)
    // a run started again may still leave one
    assert.equal(measured.size, 0)
  }
})

test('a read that fails says why, and is not kept', async () => {
  const measured = new Map<string, PrQuality>()
  const { gh, dirs } = fakeGh({ runs: completed, download: new Error('HTTP 502: Bad Gateway') })
  assert.deepEqual(await readPrQuality(gh, PR, measured), { ...PR, state: 'failed', reason: 'HTTP 502: Bad Gateway' })
  assert.equal(existsSync(dirs[0]!), false)
  assert.equal(measured.size, 0)
  const unreadable = fakeGh({ runs: completed, download: 'not json' })
  const quality = await readPrQuality(unreadable.gh, PR, measured)
  assert.equal(quality?.state, 'failed')
  const viewFails = async () => {
    throw new Error('gh: Could not resolve to a PullRequest')
  }
  assert.deepEqual(await readPrQuality(viewFails, PR, measured), {
    ...PR,
    state: 'failed',
    reason: 'gh: Could not resolve to a PullRequest'
  })
})

test('counts of another shape are left out, and only a true worse is worse', async () => {
  const { gh } = fakeGh({
    runs: completed,
    download: JSON.stringify({
      'design:errors': { base: 1, current: 2, worse: 'yes' },
      'words:errors': { base: '3', current: 3, worse: false },
      note: 'text'
    })
  })
  const quality = await readPrQuality(gh, PR, new Map())
  assert.deepEqual(quality?.state === 'measured' && quality.metrics, [
    { key: 'design:errors', base: 1, current: 2, worse: false }
  ])
})

const one = { repo: 'example/garden-app', number: 1 }
const two = { repo: 'example/garden-app', number: 2 }
const asked = (calls: string[][]) => calls.map((args) => `${args.slice(0, 2).join(' ')} ${args[2]}`)

test('the reader reads a pull request when first asked, then an open one once its clock is up', async () => {
  let now = 0
  const { gh, calls } = fakeGh({ runs: completed })
  const reader = qualityReader(gh, 600_000, () => now)
  assert.equal(reader.lastRead(one), undefined)
  assert.equal(await reader.refresh([one]), true)
  assert.equal(reader.lastRead(one)?.state, 'measured')
  // within the clock: nothing read, nothing changed
  now = 300_000
  calls.length = 0
  assert.equal(await reader.refresh([one]), false)
  assert.equal(calls.length, 0)
  // a pull request newly linked is read at once, and only it
  assert.equal(await reader.refresh([one, two]), true)
  // (its head is the one already measured for the first, so its run is not read again)
  assert.deepEqual(asked(calls), ['pr view 2'])
  // each open one on its own clock: an unmoved head costs only its pull request
  now = 600_000
  calls.length = 0
  assert.equal(await reader.refresh([one, two]), false)
  assert.deepEqual(asked(calls), ['pr view 1'])
  // the repo's case does not make it another pull request
  assert.equal(reader.lastRead({ repo: 'Example/Garden-App', number: 2 })?.state, 'measured')
})

test('a pull request found merged or closed is remembered and never asked about again', async () => {
  let now = 0
  for (const state of ['MERGED', 'CLOSED']) {
    const { gh, calls } = fakeGh({ view: { headRefOid: HEAD, isDraft: false, state } })
    const reader = qualityReader(gh, 600_000, () => now)
    assert.equal(await reader.refresh([one]), true)
    assert.equal(reader.lastRead(one), null)
    now += 3_600_000
    await reader.refresh([one])
    await reader.refresh([one], { unfolded: true })
    assert.equal(calls.length, 1)
  }
})

test('an unfolded card reads its open pull requests at once, at most once a minute, and leaves the others be', async () => {
  let now = 0
  const { gh, calls } = fakeGh({ runs: completed })
  const reader = qualityReader(gh, 600_000, () => now)
  await reader.refresh([one, two])
  now = 120_000
  calls.length = 0
  await reader.refresh([one], { unfolded: true })
  assert.deepEqual(asked(calls), ['pr view 1'])
  // the panel asks again for an unfolded card with each read of the list: a minute apart at most
  now = 150_000
  calls.length = 0
  await reader.refresh([one], { unfolded: true })
  assert.equal(calls.length, 0)
  // a card's read keeps every other pull request's last read
  assert.equal(reader.lastRead(two)?.state, 'measured')
})

test('a pull request no item links any more is forgotten', async () => {
  const { gh } = fakeGh({ runs: completed })
  const reader = qualityReader(gh, 600_000, () => 0)
  await reader.refresh([one, two])
  assert.equal(await reader.refresh([two]), true)
  assert.equal(reader.lastRead(one), undefined)
})

test('two refreshes at once share one read', async () => {
  const { gh, calls } = fakeGh({ runs: completed })
  const reader = qualityReader(gh, 600_000, () => 0)
  await Promise.all([reader.refresh([one]), reader.refresh([one]), reader.refresh([one], { unfolded: true })])
  assert.equal(calls.filter((args) => args[1] === 'view').length, 1)
})
