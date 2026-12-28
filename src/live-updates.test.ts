// The worker and the panel's live updates together, on a stand-in `orca` CLI listing a long, invented
// inbox: `ssh` and `gh` stand in too, and the home folder is empty, so nothing of this machine is read.
import { afterEach, assert, mockHost, mountWorker, test, type TestWorker } from 'orca/testing'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import type { Board } from './protocol'
import { followBoard } from './web/live-updates'

/** What Orca carries from a worker: one post to the panels, and one answer to a panel's request. */
const POST_LIMIT = 256 * 1024
const ANSWER_LIMIT = 1024 * 1024
const BOTS = ['Seed Keeper', 'Weeder', 'Composter']
const PER_BOT = 100

const sizeOf = (value: unknown) => Buffer.byteLength(JSON.stringify(value) ?? '')
const sentence = 'The seed trays in the north greenhouse need another week before they move outside. '

/** One open item as `orca bot item list` gives it, with a long brief, a question and two pull requests. */
const row = (bot: number, number: number) => ({
  number,
  uid: `00000000-0000-4000-8000-${String(bot * 1000 + number).padStart(12, '0')}`,
  status: 'needs_you',
  title: `Tray ${number}: ${sentence}`,
  description: sentence.repeat(60),
  createdAt: 1_000 + number,
  lastActivityAt: 2_000 + number,
  chat: { id: `chat-${bot}-${number}` },
  question: {
    eventId: `event-${bot}-${number}`,
    text: sentence.repeat(20),
    decisions: [
      {
        question: `Move tray ${number}? ${sentence.repeat(2)}`,
        replies: [{ label: `Wait a week. ${sentence}`, recommended: true }, { label: 'Move it now' }]
      }
    ]
  },
  links: [1, 2].map((pr) => ({
    kind: 'pr',
    ref: `https://github.com/example/greenhouse/pull/${number * 10 + pr}`,
    title: `Tray ${number}, part ${pr}: ${sentence}`
  }))
})

const realEnv = Object.fromEntries(
  ['HOME', 'PATH', 'ORCA_CLI_COMMAND', 'ORCA_USER_DATA_PATH'].map((name) => [name, process.env[name]])
)
const realSetInterval = globalThis.setInterval
// one folder for every test: the worker keeps the stand-in's path from when its module loads
const home = mkdtempSync(join(tmpdir(), 'bot-inbox-'))
process.once('exit', () => rmSync(home, { recursive: true, force: true }))
let worker: TestWorker | undefined

afterEach(async () => {
  await worker?.deactivate()
  worker = undefined
  globalThis.setInterval = realSetInterval
  for (const [name, value] of Object.entries(realEnv)) {
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
})

function script(name: string, body: string): string {
  const file = join(home, name)
  writeFileSync(file, `#!/bin/sh\n${body}\n`)
  chmodSync(file, 0o755)
  return file
}

const refuse = 'echo "not reached in tests" >&2; exit 1'

async function startWorker({ gh = refuse, settings = {} as Record<string, string> } = {}): Promise<TestWorker> {
  const answer = (name: string, result: unknown) =>
    writeFileSync(join(home, `${name}.json`), JSON.stringify({ ok: true, result }))
  answer('bots', { bots: BOTS.map((name) => ({ id: name, name })) })
  answer('none', { items: [], nextCursor: null })
  BOTS.forEach((name, bot) =>
    answer(name, { items: Array.from({ length: PER_BOT }, (_, at) => row(bot, at + 1)), nextCursor: null })
  )
  script('ssh', refuse)
  script('gh', gh)
  process.env.ORCA_CLI_COMMAND = script(
    'orca',
    `cd "${home}"
[ "$2" = list ] && exec cat bots.json
case "$*" in *done,canceled*) exec cat none.json ;; esac
while [ $# -gt 0 ]; do [ "$1" = --bot ] && exec cat "$2.json"; shift; done
exit 1`
  )
  process.env.HOME = home
  process.env.ORCA_USER_DATA_PATH = home
  process.env.PATH = [home, realEnv.PATH].join(delimiter)
  // the worker reads on a timer for as long as Orca runs, which would keep the test process open
  globalThis.setInterval = ((...args: Parameters<typeof realSetInterval>) =>
    realSetInterval(...args).unref()) as typeof realSetInterval
  // the home folder is looked up as the module loads, so it loads once the stand-in is set
  return mountWorker(await import('./worker'), { host: mockHost({ settings }) })
}

test('an inbox too long for one post still reaches the open panel whole', async () => {
  worker = await startWorker()
  const board = await worker.request('board.load')
  assert.equal(board.items.length, BOTS.length * PER_BOT)
  assert.ok(sizeOf(board) > POST_LIMIT, 'the invented inbox is longer than one post can carry')

  // a change made after the panel's own read
  const set = { number: 1, bot: BOTS[0]!, until: Date.now() + 86_400_000 }
  const changed = await worker.request('item.snooze', set)
  const posts = worker.posts.filter((post) => post.event === 'board.changed')
  assert.ok(posts.length >= 2, 'each change is posted')
  for (const post of posts) assert.ok(sizeOf(post.payload) <= POST_LIMIT, `posted ${sizeOf(post.payload)} bytes`)

  const shown: Board[] = []
  const hear = followBoard(
    (changed) => changed,
    () => worker!.request('board.latest'),
    (next) => shown.push(next)
  )
  hear()
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.deepEqual(shown, [changed])
  assert.equal(shown[0]!.snoozedHere.length, 1)
  assert.ok(sizeOf(shown[0]) <= ANSWER_LIMIT, `answered ${sizeOf(shown[0])} bytes`)
  assert.deepEqual(worker.refusals, [])
})

test('the settings reach the code health read: of two repos with no workflow, only the listed one is so by design', async () => {
  const baseline = Buffer.from(JSON.stringify({ metrics: { 'design:errors': 4 } })).toString('base64')
  worker = await startWorker({
    gh: `case "$2" in
*/contents/*) echo '{"content":"${baseline}"}' ;;
*/commits*) echo '[]' ;;
*/actions/workflows*) echo '{"workflows":[]}' ;;
*) ${refuse} ;;
esac`,
    settings: {
      codeHealthRepos: 'Garden = example/garden-app; Seeds = example/seed-shelf',
      noCheckRepos: 'example/seed-shelf'
    }
  })
  let { codeHealth } = await worker.request('board.load')
  // never waited on by the board: it says reading until the first read lands
  for (let tries = 0; tries < 200 && codeHealth.some((health) => health.state === 'reading'); tries++) {
    await new Promise((resolve) => setTimeout(resolve, 25))
    codeHealth = (await worker.request('board.latest')).codeHealth
  }
  assert.deepEqual(
    codeHealth.map((health) => health.state === 'read' && [health.name, health.hasWorkflow, health.noCheckByDesign]),
    [
      ['Garden', false, false],
      ['Seeds', false, true]
    ]
  )
})
