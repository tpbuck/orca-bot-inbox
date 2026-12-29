// The worker and the panel's live updates together, on a stand-in `orca` CLI listing a long, invented
// inbox (src/stand-in-worker.ts).
import { afterEach, assert, test, type TestWorker } from 'orca/testing'
import type { Board } from './protocol'
import { listBots, listItems, refuse, startWorker, stopWorker } from './stand-in-worker'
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

let worker: TestWorker | undefined
afterEach(async () => {
  await stopWorker(worker)
  worker = undefined
})

function listInbox(): void {
  listBots(BOTS.map((name) => ({ name })))
  BOTS.forEach((name, bot) =>
    listItems(
      name,
      Array.from({ length: PER_BOT }, (_, at) => row(bot, at + 1))
    )
  )
}

test('an inbox too long for one post still reaches the open panel whole', async () => {
  listInbox()
  worker = await startWorker()
  const board = await worker.request('board.load')
  assert.equal(board.items.length, BOTS.length * PER_BOT)
  assert.ok(sizeOf(board) > POST_LIMIT, 'the invented inbox is longer than one post can carry')

  // a change made after the panel's own read
  const set = { number: 1, bot: BOTS[0]!, until: Date.now() + 86_400_000 }
  await worker.request('item.snooze', set)
  // a pin answers with the whole board, which Orca would refuse past its limit
  const pinned = await worker.request('thread.change', { do: 'pin', bot: BOTS[1]!, number: 1 })
  assert.equal(pinned.items.length, board.items.length)
  assert.equal(pinned.threads.length, 1)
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
  assert.deepEqual(shown, [pinned])
  assert.equal(shown[0]!.snoozedHere.length, 1)
  assert.ok(sizeOf(shown[0]) <= ANSWER_LIMIT, `answered ${sizeOf(shown[0])} bytes`)
  assert.deepEqual(worker.refusals, [])
})

test('the settings reach the code health read: of two repos with no workflow, only the listed one is so by design', async () => {
  const baseline = Buffer.from(JSON.stringify({ metrics: { 'design:errors': 4 } })).toString('base64')
  listInbox()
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
