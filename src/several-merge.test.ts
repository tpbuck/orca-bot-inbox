// A pull request to merge on an item that asks several questions, of which one is about it: through the whole worker
// on a stand-in `orca` CLI and `gh` (src/stand-in-worker.ts).
import { afterEach, assert, test, type TestWorker } from 'orca/testing'
import { calledReadyPrs, readyPrs, waitingPrs } from './merge'
import {
  ghCalls,
  listBots,
  listItems,
  LOGS_GH,
  READ_TRIES,
  sentMail,
  showsItem,
  startWorker,
  stopWorker,
  VIEWS_PR,
  viewsPr
} from './stand-in-worker'

const BOT = 'Garden Builder'
const REPO = 'example/garden-app'
const READY = `Ready to merge: https://github.com/${REPO}/pull/42`
const START = Date.now()
const YES_NO = [{ label: 'Yes' }, { label: 'No' }]
const LIVE = { question: 'May the bed map go live?', replies: YES_NO }
const SIGNS = { question: 'Paper signs or boards?', replies: [{ label: 'Paper' }, { label: 'Boards' }] }
/** The comment with the line under the question it is about, or over both. */
const UNDER = `## Your decision\nScope: Garden\n\n## Question 1: Live?\n\n${READY}\n\n## Question 2: Signs?\n\nFour of them.`
const OVER = `## Your decision\nScope: Garden\n\n${READY}\n\n## Question 1: Live?\n\nIt is.\n\n## Question 2: Signs?\n\nFour of them.`
/** The line as the last of the comment, which says nothing of the question it is about. */
const END = `## Your decision\nScope: Garden\n\n## Question 1: Live?\n\n### The situation\nIt is.\n\n## Question 2: Signs?\n\n### The situation\nFour of them.\n\n${READY}`
const asks = (text: string, event = 'ask-1', decisions = [LIVE, SIGNS]) => ({
  number: 7,
  uid: 'uid-7',
  status: 'needs_you',
  title: 'Bed map',
  createdAt: START - 60_000,
  lastActivityAt: START - 60_000,
  question: { eventId: event, text, decisions },
  links: [{ kind: 'pr', ref: `${REPO}#42`, pr: { state: 'open', title: 'Bed map' } }],
  owner: { name: BOT }
})
const VIEW = {
  baseRefName: 'main',
  headRefOid: 'a1b2c3d',
  isDraft: false,
  mergeable: 'MERGEABLE',
  reviewDecision: '',
  state: 'OPEN',
  statusCheckRollup: []
}
const GH = `${LOGS_GH}
case "$1 $2" in
'pr view') ${VIEWS_PR} ;;
'repo view') echo '{"squashMergeAllowed":true}' ;;
'run list') echo '[]' ;;
'pr merge') exit 0 ;;
*) exit 1 ;;
esac`

const realNow = Date.now
let ahead = 0
/** The clock of every worker here: `ahead` brings the next read of the items about. */
Date.now = () => realNow() + ahead

let worker: TestWorker | undefined
afterEach(async () => {
  await stopWorker(worker)
  worker = undefined
})
const becomes = (item: object) => {
  listItems(BOT, [item])
  showsItem(7, item)
}
/** What the card has to merge, and what it says of the one it does not offer. */
async function card() {
  const { items, quality } = await worker!.request('board.latest')
  const read = Object.values(quality)[0] ?? []
  return [readyPrs(items[0]!, read).map((pr) => pr.number), waitingPrs(items[0]!, read).map((one) => one.why)]
}
async function offered(): Promise<void> {
  for (let tries = 0; tries < READ_TRIES && !(await card())[0]!.length; tries++)
    await new Promise((done) => setTimeout(done, 25))
  assert.deepEqual(await card(), [[42], []])
}
async function start(item: object): Promise<void> {
  listBots([{ name: BOT }])
  becomes(item)
  viewsPr(VIEW)
  worker = await startWorker({ gh: GH, settings: { language: 'en' } })
  await worker.request('board.load')
  await offered()
}
const answer = (question: string, reply: string) =>
  worker!.request('item.answer', { number: 7, bot: BOT, asked: 'ask-1', answers: [{ question, reply }] })
const merge = (asked = 'ask-1') =>
  worker!.request('pr.merge', { number: 7, bot: BOT, repo: REPO, pr: 42, asked, head: 'a1b2c3d', base: 'main' })
const merges = () => ghCalls().filter((call) => call.startsWith('pr merge'))
const FIRST = 'Nothing was merged: your answer to Garden Builder was sent, or is on its way'

test('once the question about the merge is answered, its pull request is not ready any more, with others still open', async () => {
  await start(asks(UNDER))
  assert.deepEqual(await answer(LIVE.question, 'No'), { sent: true })
  assert.deepEqual(await card(), [[], ['answered']])
  assert.deepEqual(await merge(), { merged: false, reason: FIRST })
  assert.deepEqual(merges(), [])
  const [item] = (await worker!.request('board.latest')).items
  assert.equal(calledReadyPrs(item!).length, 1, 'its commit is still followed')
})

test('an answer to another question leaves the merge as it was, and the bot is told what stays open', async () => {
  await start(asks(UNDER))
  await answer(SIGNS.question, 'Paper')
  assert.deepEqual(await card(), [[42], []])
  assert.deepEqual(await merge(), { merged: true, told: true, answered: false })
  const mail = sentMail()[1]!
  assert.match(mail, /merged https:\/\/github\.com\/example\/garden-app\/pull\/42/)
  assert.match(mail, /not answered[^]*- May the bed map go live\?/)
  assert.ok(!mail.includes(SIGNS.question), 'what was answered is not asked again')
  const [item] = (await worker!.request('board.latest')).items
  assert.deepEqual([item!.status, item!.part?.answered, item!.merged], ['needs_you', 1, [`${REPO}#42`]])
})

test('a merge with nothing answered answers none of the questions, and names them all to the bot', async () => {
  await start(asks(UNDER, 'ask-1', [{ ...LIVE, replies: [{ label: 'I merged it' }, { label: 'No' }] }, SIGNS]))
  assert.deepEqual(await merge(), { merged: true, told: true, answered: false })
  assert.match(sentMail()[0]!, /not answered[^]*- May the bed map go live\?\n- Paper signs or boards\?/)
  const [item] = (await worker!.request('board.latest')).items
  assert.deepEqual([item!.status, item!.yourAnswer], ['needs_you', null])
})

test('a line that stands under no question, or at the end, is not taken for ready after a part of the answers, whichever that is', async () => {
  for (const [text, question, reply] of [
    [OVER, LIVE.question, 'No'],
    [OVER, SIGNS.question, 'Paper'],
    [END, LIVE.question, 'No'],
    [END, SIGNS.question, 'Paper']
  ] as const) {
    await start(asks(text))
    await answer(question, reply)
    assert.deepEqual(await card(), [[], ['unclear']])
    assert.deepEqual(await merge(), { merged: false, reason: FIRST })
    // asked again, the question left open is a new one, and says so of itself
    becomes(asks(READY, 'ask-2', [LIVE]))
    ahead += 20_000
    await worker!.request('board.load')
    await offered()
    assert.equal((await merge()).merged, false, 'pressed on the questions before')
    assert.deepEqual(merges(), [])
    await stopWorker(worker)
    worker = undefined
  }
})
