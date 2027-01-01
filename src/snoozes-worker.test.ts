// Snoozes through the whole worker, on a stand-in `orca` CLI (src/stand-in-worker.ts): a new question ends one,
// the same question asked again does not.
import { afterEach, assert, test, type TestWorker } from 'orca/testing'
import type { MockHostOptions } from 'orca/testing'
import { listBots, listItems, readThrough, serverAway, startWorker, stopWorker } from './stand-in-worker'

const BOT = 'Garden Builder'
const KEY = `${BOT}#7`
const REPO = 'example/garden-app'
const START = Date.now()
const DAY = 86_400_000

type Ask = { event?: string; words?: string; replies?: string[]; text?: string }
const asks = ({ event = 'ask-1', words = 'Which colour?', replies = ['Green', 'Red'], text }: Ask = {}) => ({
  status: 'needs_you',
  question: { eventId: event, text, decisions: [{ question: words, replies: replies.map((label) => ({ label })) }] }
})
const LINKS = [
  { kind: 'pr', ref: `${REPO}#42`, pr: { url: `https://github.com/${REPO}/pull/42`, title: 'Map', state: 'open' } }
]
const toMerge = { status: 'planned', question: null, links: LINKS }
const READY = `case "$1 $2" in
'pr view') echo '{"baseRefName":"main","headRefOid":"a1b2c3d","isDraft":false,"mergeable":"MERGEABLE","reviewDecision":"","state":"OPEN","statusCheckRollup":[]}' ;;
*) exit 1 ;;
esac`
const nowIs = (fields: Record<string, unknown>) =>
  listItems(BOT, [
    {
      number: 7,
      uid: 'uid-7',
      title: 'Bed map',
      createdAt: START - 60_000,
      lastActivityAt: START,
      links: [],
      ...fields
    }
  ])

let worker: TestWorker | undefined
const realNow = Date.now
let ahead = 0
afterEach(async () => {
  Date.now = realNow
  ahead = 0
  await stopWorker(worker)
  worker = undefined
})
const start = async (storage?: MockHostOptions['storage']) => {
  worker = await startWorker({ settings: { language: 'en' }, gh: READY, ...(storage ? { storage } : {}) })
  return readThrough(worker)
}
/** The board once the bots were read again, well after the last read. */
const later = async (ms = 60_000) => {
  ahead += ms
  Date.now = () => realNow() + ahead
  return worker!.request('board.load')
}
const snooze = () => worker!.request('item.snooze', { number: 7, bot: BOT, until: START + 3 * DAY })
const calls = <T>(name: string) => worker!.host.callsOf(name) as T[]
const bar = () => calls<{ text: string }>('statusBar.update').at(-1)?.text
const told = () => calls<{ title: string; body: string }>('notifications.show').map((one) => one.body)
const until = async (done: () => boolean) => {
  for (let tries = 0; tries < 100 && !done(); tries++) await new Promise((next) => setTimeout(next, 20))
}
const stored = (key: string) => (worker!.host.data().storage as Record<string, Record<string, unknown>>)[key] ?? {}

test('new words or new replies end the snooze of a question, which counts again and notifies once', async () => {
  for (const next of [
    { event: 'ask-2', words: 'Which size?' },
    { event: 'ask-2', replies: ['Green', 'Blue'] },
    { event: 'ask-2', text: 'The red paint is sold out.' }
  ]) {
    listBots([{ name: BOT }])
    nowIs(asks())
    await start()
    assert.equal((await snooze()).items[0]!.snoozedUntil, START + 3 * DAY)
    assert.equal(bar(), 'Bots 0')
    nowIs(asks(next))
    const board = await later()
    assert.equal(board.items[0]!.snoozedUntil, null, JSON.stringify(next))
    assert.deepEqual(board.snoozedHere, [])
    assert.equal(bar(), 'Bots 1')
    assert.deepEqual(told(), ['7 Bed map'])
    // the snooze is over for good, even when the first question comes back
    nowIs(asks({ event: 'ask-3' }))
    assert.equal((await later()).items[0]!.snoozedUntil, null)
    assert.equal(told().length, 1)
    assert.deepEqual(stored('snoozes'), {})
    await stopWorker(worker)
    worker = undefined
    Date.now = realNow
    ahead = 0
  }
})

test('the same question posted again, or taken back and asked again, leaves the snooze as it is', async () => {
  listBots([{ name: BOT }])
  nowIs(asks())
  await start()
  await snooze()
  for (const next of [
    asks({ event: 'ask-2' }),
    { status: 'in_progress', question: null },
    asks({ event: 'ask-3', words: ' Which  colour? ' })
  ]) {
    nowIs(next)
    const board = await later()
    assert.equal(board.items[0]!.snoozedUntil, START + 3 * DAY)
    assert.deepEqual(board.snoozedHere, [KEY])
  }
  assert.equal(bar(), 'Bots 0')
  assert.deepEqual(told(), [])
})

test('a question asked on a snoozed pull request ends its snooze, after a restart too', async () => {
  listBots([{ name: BOT }])
  nowIs(toMerge)
  await start()
  await until(() => bar() === 'Bots 1')
  await snooze()
  assert.equal(bar(), 'Bots 0')
  await later()
  assert.equal(bar(), 'Bots 0', 'nothing new: it stays set aside')
  const { storage } = worker!.host.data()
  await stopWorker(worker)
  await start(JSON.parse(JSON.stringify(storage)))
  assert.equal(bar(), 'Bots 0')
  nowIs({ ...asks(), links: LINKS })
  assert.equal((await later()).items[0]!.snoozedUntil, null)
  assert.equal(bar(), 'Bots 1')
  assert.deepEqual(told(), ['7 Bed map'])
})

test('a snooze kept before questions were takes the first one it sees as its own', async () => {
  listBots([{ name: BOT }])
  nowIs(toMerge)
  await start({ snoozes: { [KEY]: START + 3 * DAY } })
  nowIs(asks())
  assert.equal((await later()).items[0]!.snoozedUntil, START + 3 * DAY)
  nowIs(asks({ event: 'ask-2', words: 'Which size?' }))
  assert.equal((await later()).items[0]!.snoozedUntil, null)
  assert.deepEqual(told(), ['7 Bed map'])
})

test('a new question ends a snooze set in Orca as well, and it stays ended until another is set there', async () => {
  const inOrca = { snoozedUntil: START + 2 * DAY }
  listBots([{ name: BOT }])
  nowIs({ ...asks(), ...inOrca })
  assert.equal((await start()).items[0]!.snoozedUntil, START + 2 * DAY)
  // a longer one here on top of it ends with it
  await snooze()
  nowIs({ ...asks({ event: 'ask-2', words: 'Which size?' }), ...inOrca })
  for (let again = 0; again < 3; again++) assert.equal((await later()).items[0]!.snoozedUntil, null)
  assert.deepEqual(told(), ['7 Bed map'])
  nowIs({ ...asks({ event: 'ask-2', words: 'Which size?' }), snoozedUntil: START + 4 * DAY })
  assert.equal((await later()).items[0]!.snoozedUntil, START + 4 * DAY)
})

test('a question that came while the panel still showed the one before is not set aside with it', async () => {
  listBots([{ name: BOT }])
  nowIs(asks())
  await start()
  nowIs(asks({ event: 'ask-2', words: 'Which size?' }))
  // the read that brings the new question lands while the person presses Snooze on the old one
  const [, board] = await Promise.all([later(), snooze()])
  assert.equal(board.items[0]!.snoozedUntil === null || (await later()).items[0]!.snoozedUntil === null, true)
  assert.equal(bar(), 'Bots 1')
})

test('snoozing again after a new question holds, and a computer that does not answer ends no snooze', async () => {
  listBots([{ name: BOT, server: 'NAS' }])
  nowIs(asks())
  await start()
  await snooze()
  serverAway('NAS')
  assert.equal((await later()).items[0]!.snoozedUntil, START + 3 * DAY)
  serverAway(null)
  nowIs(asks({ event: 'ask-2', words: 'Which size?' }))
  await later()
  await until(() => bar() === 'Bots 1')
  await snooze()
  assert.equal((await later()).items[0]!.snoozedUntil, START + 3 * DAY)
  assert.equal(bar(), 'Bots 0')
})

/** A snooze of the question with that event, as the card or the row it was pressed on shows it. */
const snoozeOf = (asked: string | null, until: number | null = START + 3 * DAY) =>
  worker!.request('item.snooze', { number: 7, bot: BOT, until, asked })

test('a snooze of another question than the item asks sets nothing aside', async () => {
  listBots([{ name: BOT }])
  nowIs(asks({ event: 'ask-2', words: 'Which size?' }))
  await start()
  for (const asked of ['ask-1', null])
    await assert.rejects(snoozeOf(asked), /^Error: Garden Builder asks something else now: nothing was snoozed$/)
  const board = await worker!.request('board.latest')
  assert.equal(board.items[0]!.snoozedUntil, null)
  assert.deepEqual(stored('snoozes'), {})
  assert.equal((await snoozeOf('ask-2')).items[0]!.snoozedUntil, START + 3 * DAY)
  // brought back, whatever was asked then
  assert.equal((await snoozeOf('ask-1', null)).items[0]!.snoozedUntil, null)
})

test('a snooze of a question the card knows before the list does holds', async () => {
  listBots([{ name: BOT }])
  nowIs(asks())
  await start()
  nowIs(asks({ event: 'ask-2', words: 'Which size?' }))
  const board = await snoozeOf('ask-2')
  assert.equal(board.items[0]!.questionId, 'ask-2')
  assert.equal(board.items[0]!.snoozedUntil, START + 3 * DAY)
  assert.equal((await later()).items[0]!.snoozedUntil, START + 3 * DAY)
})

test('a question asked since the list was read is not set aside by a snooze of the one before', async () => {
  listBots([{ name: BOT }])
  nowIs(asks())
  await start()
  nowIs(asks({ event: 'ask-2', words: 'Which size?' }))
  await snoozeOf('ask-1')
  assert.equal((await later()).items[0]!.snoozedUntil, null)
})
