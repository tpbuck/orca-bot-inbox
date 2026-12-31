// Answers from the panel through the whole worker, on a stand-in `orca` CLI (src/stand-in-worker.ts):
// what a panel that closed and came back may send, late or twice, and what the status bar counts.
import { afterEach, assert, test, type TestWorker } from 'orca/testing'
import { listBots, listItems, sentMail, showsItem, startWorker, stopWorker } from './stand-in-worker'

const BOT = 'Garden Builder'
const REPO = 'example/garden-app'
const START = Date.now()

const row = (event: string, fields: Record<string, unknown> = {}) => ({
  number: 7,
  uid: 'uid-7',
  status: 'needs_you',
  title: 'Bed map',
  createdAt: START - 60_000,
  lastActivityAt: START - 60_000,
  question: { eventId: event, decisions: [{ question: 'Which colour?', replies: [{ label: 'Green' }] }] },
  links: [],
  owner: { name: BOT },
  ...fields
})
function asksNow(item: ReturnType<typeof row>): void {
  listBots([{ name: BOT }])
  listItems(BOT, [item])
  showsItem(7, item)
}

let worker: TestWorker | undefined
afterEach(async () => {
  await stopWorker(worker)
  worker = undefined
})
const start = async (settings: Record<string, string> = {}, gh?: string) => {
  worker = await startWorker({ settings: { language: 'en', ...settings }, ...(gh ? { gh } : {}) })
  return worker.request('board.load')
}
const answer = (asked: string, reply = 'Green') =>
  worker!.request('item.answer', { number: 7, bot: BOT, asked, answers: [{ question: 'Which colour?', reply }] })

test('an answer to a question the bot has replaced since is refused, and nothing is sent', async () => {
  asksNow(row('ask-1'))
  await start()
  asksNow(row('ask-2'))
  assert.deepEqual(await answer('ask-1'), {
    sent: false,
    reason: 'Garden Builder asks something else now: nothing was sent'
  })
  assert.deepEqual(sentMail(), [])
  assert.deepEqual(await answer('ask-2'), { sent: true })
})

test('the same answer sent twice at once, as by a panel that closed and came back, leaves once', async () => {
  asksNow(row('ask-1'))
  await start()
  const results = await Promise.all([answer('ask-1'), answer('ask-1')])
  assert.deepEqual(
    results.map((one) => one.sent),
    [true, false]
  )
  assert.equal(sentMail().length, 1)
})

const READY = `case "$1 $2" in
'pr view') echo '{"baseRefName":"main","headRefOid":"a1b2c3d","isDraft":false,"mergeable":"MERGEABLE","reviewDecision":"","state":"OPEN","statusCheckRollup":[]}' ;;
*) exit 1 ;;
esac`
const LINKS = [
  { kind: 'pr', ref: `${REPO}#42`, pr: { url: `https://github.com/${REPO}/pull/42`, title: 'Map', state: 'open' } }
]
const lastBar = () => (worker!.host.callsOf('statusBar.update') as { text: string; tooltip: string }[]).at(-1)
const bar = () => lastBar()?.text
const tooltip = () => lastBar()?.tooltip

test('the status bar counts an item to answer or to merge once, as the Inbox does, less those set aside', async () => {
  const question = {
    eventId: 'ask-1',
    text: `Ready to merge: https://github.com/${REPO}/pull/42`,
    decisions: [{ question: 'Merge it?' }]
  }
  asksNow(row('ask-1', { links: LINKS, question }))
  await start({ codeHealthRepos: `Garden app=${REPO}` }, READY)
  // a busy computer can take some seconds to count
  for (let tries = 0; tries < 200 && !tooltip()?.includes('1 of them to merge'); tries++)
    await new Promise((r) => setTimeout(r, 50))
  assert.equal(bar(), 'Bots 1')
  assert.match(tooltip()!, /1 of them to merge/)
  await worker!.request('item.snooze', { number: 7, bot: BOT, until: Date.now() + 3_600_000 })
  assert.equal(bar(), 'Bots 0')
})

test('a long answer leaves whole, and one too long is refused, never cut', async () => {
  asksNow(row('ask-1'))
  await start()
  const long = 'a'.repeat(1_601)
  assert.deepEqual(await answer('ask-1', 'b'.repeat(4_001)), {
    sent: false,
    reason: 'Your answer is longer than 4,000 characters: shorten it. Nothing was sent'
  })
  assert.deepEqual(sentMail(), [])
  assert.deepEqual(await answer('ask-1', long), { sent: true })
  assert.ok(sentMail()[0]!.includes(long))
})
