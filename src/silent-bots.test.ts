// A silent bot needs the person, through the whole worker on a stand-in `orca` CLI (src/stand-in-worker.ts): one that
// left an answer unread for 2 hours though it was reminded, and one that missed its wake-up. It counts everywhere, is
// told once, and a nudge hands it back to its bot for 2 more hours.
import { afterEach, assert, test, type MockHostOptions, type TestWorker } from 'orca/testing'
import type { Board } from './protocol'
import { itemKey } from './items'
import { groupOf } from './focus'
import { buildRequests } from './request'
import { listOf, NO_FILTER } from './web/list'
import { statusView, waitsOnYou } from './web/view'
import {
  answersAs,
  listBots,
  listItems,
  readThrough,
  sentMail,
  serverAway,
  startWorker,
  stopWorker
} from './stand-in-worker'

const BOT = 'Garden Builder'
const KEY = `${BOT}#7`
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const START = Date.now()
/** How far apart the reads of these tests are, short of a gap. */
const EVERY = 4.5 * MINUTE

const row = (fields: Record<string, unknown> = {}) => ({
  number: 7,
  uid: 'uid-7',
  title: 'Bed map',
  status: 'waiting',
  createdAt: START - 10 * HOUR,
  lastActivityAt: START - 3 * HOUR,
  links: [],
  ...fields
})
/** Waiting on an automation due at that time. */
const wakes = (at: number, fields: Record<string, unknown> = {}) =>
  row({ links: [{ kind: 'automation', ref: 'a1', active: true, wakesAt: at }], ...fields })
const answeredAt = (at: number) => ({
  [KEY]: { question: 'ask-1', at, bot: BOT, answers: [{ question: 'Which colour?', reply: 'Green' }] }
})

let worker: TestWorker | undefined
const realNow = Date.now
let ahead = 0
const back = async () => {
  Date.now = realNow
  ahead = 0
  await stopWorker(worker)
  worker = undefined
}
afterEach(back)
const start = async (storage: Record<string, unknown> = {}, results: MockHostOptions['results'] = {}) => {
  worker = await startWorker({ settings: { language: 'en' }, storage: storage as MockHostOptions['storage'], results })
  return readThrough(worker)
}
/** The board once the bots were read again after nothing was for that long: the computer slept. */
const asleep = async (ms: number): Promise<Board> => {
  ahead += ms
  Date.now = () => realNow() + ahead
  return worker!.request('board.load')
}
/** The board that much later, the bots read all along. */
const later = async (ms: number): Promise<Board> => {
  for (let left = ms; left > EVERY; left -= EVERY) await asleep(EVERY)
  return asleep(ms % EVERY || EVERY)
}
const calls = <T>(name: string) => worker!.host.callsOf(name) as T[]
const bar = () => calls<{ text: string }>('statusBar.update').at(-1)?.text
const told = () => calls<{ title: string; body: string }>('notifications.show')
/** Waits for what ends by itself, however busy the machine is: only what never comes takes the whole minute. */
const until = async (done: () => boolean | Promise<boolean>, what: string) => {
  for (const end = realNow() + MINUTE; !(await done()); await new Promise((next) => setTimeout(next, 20)))
    assert.ok(realNow() < end, what)
}
/** Reads again and waits until every bot was: a computer slow to answer is read on after the board is there. */
const readAll = async (ms: number) => {
  await asleep(ms)
  await until(async () => !(await worker!.request('board.latest')).due?.length, 'every bot read')
}
const nudge = (number = 7, bot = BOT, server: string | null = null) =>
  worker!.request('item.nudge', { number, bot, server })
/** Every place that says how many items need the person, from the board as the worker last sent it. */
async function counts() {
  const board = await worker!.request('board.latest')
  const now = Date.now()
  const listed = listOf(board, NO_FILTER, now, null)
  const forYou = listed.kinds.reduce((sum, { count }) => sum + count, 0)
  return { bar: bar(), inbox: waitsOnYou(board.items, { ...board, loadedAt: now }), listed: listed.waiting, forYou }
}
const all = (count: number) => ({ bar: `Bots ${count}`, inbox: count, listed: count, forYou: count })

test('an answer its bot left unread for 2 hours, though reminded, needs you everywhere and is told once', async () => {
  listBots([{ name: BOT }])
  listItems(BOT, [row()])
  await start({ answers: answeredAt(START - 10 * MINUTE) })
  assert.deepEqual(await counts(), all(0))
  await later(25 * MINUTE)
  await until(() => sentMail().length === 1, 'the panel reminds it by itself')
  await later(80 * MINUTE)
  assert.deepEqual(await counts(), all(0), 'not before 2 hours')
  await later(20 * MINUTE)
  assert.deepEqual(await counts(), all(1))
  assert.deepEqual(
    told().map((one) => one.body),
    ['7 Bed map']
  )
  await later(20 * MINUTE)
  await later(3 * HOUR)
  assert.deepEqual(await counts(), all(1))
  assert.equal(told().length, 1)
})

test('a bot reminded late, once Orca runs again, has its time to react before it needs you', async () => {
  listBots([{ name: BOT }])
  listItems(BOT, [row({ lastActivityAt: START - 9 * HOUR })])
  await start({ answers: answeredAt(START - 8 * HOUR) })
  await until(() => sentMail().length === 1, 'reminded')
  await later(5 * MINUTE)
  assert.deepEqual(await counts(), all(0))
  await later(90 * MINUTE)
  assert.deepEqual(await counts(), all(1))
})

test('an answer unread for 2 hours that could not be reminded needs you all the same', async () => {
  listBots([{ name: BOT }])
  listItems(BOT, [row()])
  answersAs(`case "$*" in 'orchestration send'*) echo "mail is down" >&2; exit 1 ;; esac`)
  await start({ answers: answeredAt(START - 10 * MINUTE) })
  await later(25 * MINUTE)
  await later(MINUTE)
  assert.deepEqual(await counts(), all(0))
  await later(100 * MINUTE)
  assert.deepEqual(await counts(), all(1))
})

test('a missed wake-up needs you: in its group, the status line, its request and every count, told once', async () => {
  listBots([{ name: BOT }])
  listItems(BOT, [
    wakes(START + 10 * MINUTE, { description: 'Part of request: Garden (uid-9)' }),
    row({ number: 9, uid: 'uid-9', title: 'Garden', status: 'planned', description: 'Request stage: designed' })
  ])
  await start()
  assert.deepEqual(await counts(), all(0))
  const board = await later(45 * MINUTE)
  const missed = board.items.find((item) => item.number === 7)!
  assert.deepEqual(await counts(), all(1))
  assert.equal(groupOf(missed, board, Date.now()), 'silent')
  assert.equal(buildRequests(board, Date.now()).open[0]!.waiting?.number, 7)
  assert.ok(statusView(board).checks.some((check) => check.problem === '1 silent bot'))
  assert.deepEqual(told(), [{ title: 'Garden Builder is silent: nudge it', body: '7 Bed map' }])
  // another of its automations was due too, and the first link goes: it is the same silence
  listItems(BOT, [wakes(START + 20 * MINUTE)])
  await later(2 * HOUR)
  assert.equal(told().length, 1)
})

test('a case is told once, also over a restart, a snooze and a nudge that brought nothing', async () => {
  listBots([{ name: BOT }])
  listItems(BOT, [wakes(START + MINUTE)])
  await start()
  await later(40 * MINUTE)
  assert.equal(told().length, 1)
  await nudge()
  await later(MINUTE)
  assert.deepEqual(await counts(), all(0))
  const { storage } = worker!.host.data() as { storage: Record<string, unknown> }
  const before = ahead
  await back()
  listBots([{ name: BOT }])
  ahead = before
  Date.now = () => realNow() + ahead
  await start(storage)
  assert.deepEqual(await counts(), all(0))
  await later(3 * HOUR)
  assert.deepEqual(await counts(), all(1), 'silent for 2 more hours')
  await worker!.request('item.snooze', { number: 7, bot: BOT, until: Date.now() + HOUR })
  assert.deepEqual(await counts(), all(0), 'set aside, it does not count')
  await later(2 * HOUR)
  assert.deepEqual(await counts(), all(1))
  assert.deepEqual(told(), [])
  // it woke, and went silent anew: that is another case
  listItems(BOT, [wakes(START + 8 * HOUR, { lastActivityAt: START + 7 * HOUR })])
  await later(5 * HOUR)
  assert.deepEqual(await counts(), all(1))
  assert.equal(told().length, 1)
})

test('silent while it was snoozed, an item is told the day it comes back', async () => {
  listBots([{ name: BOT }])
  listItems(BOT, [wakes(START + MINUTE)])
  await start()
  await worker!.request('item.snooze', { number: 7, bot: BOT, until: START + 2 * HOUR })
  await later(HOUR)
  assert.deepEqual([await counts(), told().length], [all(0), 0])
  await later(61 * MINUTE)
  assert.deepEqual([await counts(), told().length], [all(1), 1])
})

test('a question asked by a bot that was silent is news of its own', async () => {
  listBots([{ name: BOT }])
  listItems(BOT, [wakes(START + MINUTE)])
  await start()
  await later(40 * MINUTE)
  assert.equal(told().length, 1)
  const question = { eventId: 'ask-2', decisions: [{ question: 'Which size?' }] }
  listItems(BOT, [row({ status: 'needs_you', question, lastActivityAt: START + 41 * MINUTE })])
  await later(5 * MINUTE)
  assert.deepEqual(told()[1], { title: 'Garden Builder needs you', body: '7 Bed map' })
})

test('items kept because their computer does not answer bring no notification, also once their snooze ends', async () => {
  listBots([{ name: BOT, server: 'NAS' }])
  listItems(BOT, [wakes(START + MINUTE), wakes(START - 2 * HOUR, { number: 8, title: 'Hoses' })])
  await start()
  await worker!.request('item.snooze', { number: 8, bot: BOT, until: START + HOUR })
  serverAway('NAS')
  await later(5 * MINUTE)
  await later(5 * HOUR)
  const board = await worker!.request('board.latest')
  assert.deepEqual(
    board.items.map((item) => [item.number, item.stalled?.yours]),
    [
      [7, undefined],
      [8, true]
    ],
    'only what was so when it was last read'
  )
  assert.deepEqual(told(), [])
})

test('a nudge hands the item to its bot, and back to you only after 2 more hours of silence', async () => {
  listBots([{ name: BOT }])
  listItems(BOT, [wakes(START - HOUR)])
  await start()
  assert.deepEqual(await counts(), all(1))
  assert.deepEqual(await nudge(), { sent: true })
  assert.equal(sentMail().length, 1)
  assert.match(sentMail()[0]!, /--to bot:Garden Builder .*--item 7 /)
  assert.deepEqual(await counts(), all(0))
  await later(119 * MINUTE)
  assert.deepEqual(await counts(), all(0))
  await later(2 * MINUTE)
  assert.deepEqual(await counts(), all(1))
  // it can be nudged again then
  assert.deepEqual(await nudge(), { sent: true })
  assert.equal(sentMail().length, 2)
  assert.deepEqual(await counts(), all(0))
})

test('a double press, a late one and one of a second panel send no second message', async () => {
  listBots([{ name: BOT }])
  listItems(BOT, [wakes(START - HOUR)])
  answersAs(`case "$*" in 'orchestration send'*) sleep 0.3 ;; esac`)
  await start()
  const both = await Promise.all([nudge(), nudge()])
  assert.deepEqual(
    both.map((one) => one.sent),
    [true, false]
  )
  assert.match(both[1]!.reason!, /already nudged at/)
  assert.equal((await nudge()).sent, false)
  assert.equal(sentMail().length, 1)
})

test('a press as the panel sends its own reminder does not add a second one', async () => {
  listBots([{ name: BOT }])
  listItems(BOT, [row()])
  answersAs(`case "$*" in 'orchestration send'*) sleep 0.5 ;; esac`)
  await start({ answers: answeredAt(START - 10 * MINUTE) })
  await later(25 * MINUTE)
  assert.equal((await nudge()).sent, false)
  await until(() => sentMail().length > 0, 'the reminder left')
  assert.equal(sentMail().length, 1)
})

test('a nudge that fails says why and leaves the item yours; one that left counts though the store refuses it', async () => {
  listBots([{ name: BOT }])
  listItems(BOT, [wakes(START - HOUR)])
  answersAs(`case "$*" in 'orchestration send'*) echo "mail is down" >&2; exit 1 ;; esac`)
  const full = ({ key }: { key: string }) => {
    if (key === 'nudges') throw new Error('the store is full')
    return { ok: true as const }
  }
  await start({}, { 'storage.set': full } as MockHostOptions['results'])
  await assert.rejects(nudge(), /mail is down/)
  assert.deepEqual(await counts(), all(1))
  answersAs('')
  assert.deepEqual(await nudge(), { sent: true })
  assert.deepEqual(await counts(), all(0))
  assert.equal((await nudge()).sent, false)
  assert.equal(sentMail().length, 1)
})

test('of two items with one number, the one on its own computer is nudged there', async () => {
  const FAR = 'Weeder'
  listBots([{ name: BOT }, { name: FAR, server: 'NAS' }])
  listItems(BOT, [wakes(START - HOUR)])
  listItems(FAR, [wakes(START - HOUR)])
  await start()
  await nudge(7, FAR, 'NAS')
  assert.equal(sentMail().length, 1)
  assert.match(sentMail()[0]!, /--to bot:Weeder .*--item 7 .*--environment NAS/s)
  const board = await worker!.request('board.latest')
  assert.deepEqual(
    board.items.map((item) => [itemKey(item), item.stalled?.yours === true]),
    [
      [KEY, true],
      [`${FAR}#7`, false]
    ]
  )
})

const FOUR = ['Ann', 'Ben', 'Cas', 'Dot']
const titles = () => told().map((one) => one.title)

test('a wake-up missed while the computer slept is no silence until its bot had time awake, and several are told at once', async () => {
  listBots(FOUR.map((name) => ({ name })))
  for (const name of FOUR) listItems(name, [wakes(START + 4 * HOUR)])
  await start()
  await asleep(9 * HOUR)
  assert.deepEqual([await counts(), titles()], [all(0), []])
  await later(25 * MINUTE)
  assert.deepEqual([await counts(), titles()], [all(0), []], 'less than half an hour awake')
  await later(10 * MINUTE)
  assert.deepEqual([await counts(), titles()], [all(4), ['4 new items need you']])
})

test('a reminder sent just before the computer slept leaves its bot an hour and a half awake to react', async () => {
  listBots(FOUR.map((name) => ({ name })))
  for (const name of FOUR) listItems(name, [row()])
  const answers = Object.fromEntries(
    FOUR.map((bot) => [`${bot}#7`, { ...Object.values(answeredAt(START - 29 * MINUTE))[0]!, bot }])
  )
  await start({ answers })
  await later(2 * MINUTE)
  await until(() => sentMail().length === 4, 'reminded')
  await asleep(9 * HOUR)
  assert.deepEqual([await counts(), titles()], [all(0), []])
  await later(85 * MINUTE)
  assert.deepEqual([await counts(), titles()], [all(0), []])
  await later(10 * MINUTE)
  assert.deepEqual([await counts(), titles(), sentMail().length], [all(4), ['4 new items need you'], 4])
})

test('an answer given just before the computer slept is not reminded of until its bot had half an hour awake', async () => {
  listBots([{ name: BOT }])
  listItems(BOT, [row()])
  await start({ answers: answeredAt(START - MINUTE) })
  await asleep(9 * HOUR)
  await later(25 * MINUTE)
  assert.deepEqual(sentMail(), [])
  await later(10 * MINUTE)
  await until(() => sentMail().length === 1, 'reminded')
})

test('a nudge sent just before the computer slept leaves its bot 2 hours awake', async () => {
  listBots([{ name: BOT }])
  listItems(BOT, [wakes(START - HOUR)])
  await start()
  await nudge()
  await asleep(9 * HOUR)
  assert.deepEqual(await counts(), all(0))
  await later(115 * MINUTE)
  assert.deepEqual(await counts(), all(0))
  await later(10 * MINUTE)
  assert.deepEqual(await counts(), all(1))
})

test('the time a server was away is not counted for its bots, and is for those of this computer', async () => {
  const FAR = 'Weeder'
  listBots([{ name: BOT }, { name: FAR, server: 'NAS' }])
  listItems(BOT, [wakes(START + HOUR)])
  listItems(FAR, [wakes(START + HOUR)])
  await start()
  serverAway('NAS')
  await asleep(20_000)
  await until(async () => (await worker!.request('board.latest')).unreached.length === 1, 'found not to answer')
  await later(3 * HOUR)
  assert.deepEqual(titles(), ['Garden Builder is silent: nudge it'])
  // the `+`: a computer that does not answer may hold more
  assert.deepEqual(await counts(), { ...all(1), bar: 'Bots 1+' }, 'the one on the server is not counted')
  const { items } = await worker!.request('board.latest')
  assert.equal(items.find((item) => item.bot === FAR)!.stalled, null, 'nor shown as late: it was not read since')
  serverAway(null)
  // the round that found it away may still be under way: the next one reads it
  await until(async () => !(await asleep(1_000)).unreached.length, 'answering again')
  for (let read = 0; read < 20; read++) await readAll(MINUTE)
  assert.equal(titles().length, 1)
  for (let read = 0; read < 15; read++) await readAll(MINUTE)
  await until(() => titles().length > 1, 'told')
  assert.deepEqual(titles().slice(1), ['Weeder is silent: nudge it'])
})

test('an answer is not counted as unread for the time its server is away', async () => {
  listBots([{ name: BOT, server: 'NAS' }])
  listItems(BOT, [row()])
  await start({ answers: answeredAt(START - MINUTE) })
  for (let read = 0; read < 13; read++) await readAll(EVERY)
  await until(() => sentMail().length === 1, 'reminded')
  serverAway('NAS')
  await asleep(20_000)
  await until(async () => (await worker!.request('board.latest')).unreached.length === 1, 'found not to answer')
  await later(3 * HOUR)
  assert.equal((await counts()).inbox, 0)
  serverAway(null)
  await until(async () => !(await asleep(1_000)).unreached.length, 'answering again')
  await readAll(MINUTE)
  assert.equal((await counts()).inbox, 0)
  for (let read = 0; read < 16; read++) await readAll(EVERY)
  assert.equal((await counts()).inbox, 1)
})

test('Orca closed for the night is left out too, closed for a moment is not, and what was waited before is kept', async () => {
  for (const [closed, count] of [
    [9 * HOUR, 0],
    [4 * MINUTE, 1]
  ] as const) {
    listBots([{ name: BOT }])
    listItems(BOT, [wakes(START + 10 * MINUTE)])
    await start()
    await later(38 * MINUTE)
    // a sleep before it is remembered over the restart
    await asleep(HOUR)
    assert.deepEqual(await counts(), all(0))
    const data = () => worker!.host.data() as { storage: Record<string, unknown> }
    const savedAt = () => (data().storage.board as { bots?: { at: number }[] } | undefined)?.bots?.[0]?.at ?? 0
    await until(() => savedAt() > Date.now() - MINUTE, 'saved')
    const { storage } = data()
    const before = ahead
    await back()
    ahead = before + closed
    Date.now = () => realNow() + ahead
    await start(storage)
    assert.deepEqual(await counts(), all(count))
    await later(3 * MINUTE)
    assert.deepEqual(await counts(), all(1), '28 minutes before and 3 after')
    await back()
  }
})

test('a silence once counted stays so over a sleep and a restart right after, and is told once', async () => {
  listBots([{ name: BOT }])
  listItems(BOT, [wakes(START)])
  await start()
  await later(31 * MINUTE)
  assert.deepEqual([await counts(), titles().length], [all(1), 1])
  const data = () => worker!.host.data() as { storage: Record<string, unknown> }
  await until(() => ((data().storage.board as { at?: number } | undefined)?.at ?? 0) > Date.now() - MINUTE, 'saved')
  for (const gap of [6 * MINUTE, 9 * HOUR]) {
    await asleep(gap)
    assert.deepEqual([await counts(), titles().length], [all(1), 1])
  }
  const { storage } = data()
  const before = ahead
  await back()
  ahead = before + 6 * MINUTE
  Date.now = () => realNow() + ahead
  await start(storage)
  assert.deepEqual([await counts(), titles()], [all(1), []])
})

test('a silence counted less than a minute after the last save stays counted over a restart right then', async () => {
  listBots([{ name: BOT }])
  listItems(BOT, [wakes(START)])
  await start()
  const data = () => worker!.host.data() as { storage: Record<string, unknown> }
  const savedAt = () => (data().storage.board as { at?: number } | undefined)?.at ?? 0
  await later(29.5 * MINUTE)
  await until(() => savedAt() > Date.now() - 10_000, 'saved')
  assert.deepEqual(await counts(), all(0))
  const last = savedAt()
  await asleep(40_000)
  assert.deepEqual(await counts(), all(1))
  await until(() => savedAt() > last, 'saved')
  assert.ok(savedAt() - last < MINUTE, 'as it was counted, not when the next save was due')
  const { storage } = data()
  const before = ahead
  await back()
  ahead = before + 4 * MINUTE + 50_000
  Date.now = () => realNow() + ahead
  await start(storage)
  assert.deepEqual(await counts(), all(1))
})

test('a server is taken to run on while only this computer sleeps: what its first read shows is told then, all at once', async () => {
  const FAR = ['Weeder', 'Composter', 'Pruner']
  listBots([{ name: BOT }, ...FAR.map((name) => ({ name, server: 'NAS' }))])
  listItems(BOT, [wakes(START + HOUR)])
  for (const name of FAR) listItems(name, [wakes(START + HOUR)])
  await start()
  await readAll(MINUTE)
  // the server is slow to answer after the night: until it does, nothing is said of its bots
  serverAway('NAS')
  await asleep(9 * HOUR)
  assert.deepEqual([await counts(), titles()], [all(0), []])
  serverAway(null)
  await until(async () => !(await asleep(1_000)).unreached.length, 'answering')
  await until(() => titles().length > 0, 'told')
  assert.deepEqual([await counts(), titles()], [all(3), ['3 new items need you']])
})

test('silent when they are first read, as after an update, bots bring no notification', async () => {
  listBots(FOUR.map((name) => ({ name })))
  for (const name of FOUR) listItems(name, [wakes(START - HOUR)])
  answersAs(`case "$*" in 'bot item list'*) sleep "0.$bot_wait" ;; esac`.replace('$bot_wait', '$((${#bot} * 2))'))
  await start()
  await later(10 * MINUTE)
  assert.deepEqual([await counts(), titles()], [all(4), []])
})

test('a snooze ended by hand brings back a silent bot without a notification', async () => {
  listBots([{ name: BOT }])
  listItems(BOT, [wakes(START + MINUTE)])
  await start()
  await worker!.request('item.snooze', { number: 7, bot: BOT, until: START + 9 * HOUR })
  await later(HOUR)
  await worker!.request('item.snooze', { number: 7, bot: BOT, until: null })
  await later(10 * MINUTE)
  assert.deepEqual([await counts(), titles()], [all(1), []])
})

test('a nudge sent before an answer is none for that answer', async () => {
  listBots([{ name: BOT }])
  listItems(BOT, [row()])
  answersAs(`case "$*" in 'orchestration send'*) echo "mail is down" >&2; exit 1 ;; esac`)
  const nudges = { [KEY]: { at: START - 20 * MINUTE, bot: BOT } }
  const board = await start({ answers: answeredAt(START - 10 * MINUTE), nudges })
  assert.equal(board.items[0]!.stalled, null)
  const { stalled } = (await later(25 * MINUTE)).items[0]!
  assert.deepEqual([stalled?.kind, stalled?.nudgedAt], ['no_reply', null], 'its own reminder could not leave')
})

test('silent while snoozed, an item is not told as its snooze ends while its computer is away', async () => {
  listBots([{ name: BOT, server: 'NAS' }])
  listItems(BOT, [wakes(START + MINUTE)])
  await start()
  await worker!.request('item.snooze', { number: 7, bot: BOT, until: START + HOUR })
  await later(50 * MINUTE)
  serverAway('NAS')
  for (let tries = 0; tries < 60 && !(await asleep(20_000)).unreached.length; tries++)
    await new Promise((next) => setTimeout(next, 50))
  await later(30 * MINUTE)
  const board = await worker!.request('board.latest')
  assert.deepEqual([board.unreached.length, board.items[0]!.stalled?.yours], [1, true])
  await new Promise((next) => setTimeout(next, 300))
  assert.deepEqual(told(), [])
})

test('a quiet item nudged without result can be nudged again after 2 hours', async () => {
  listBots([{ name: BOT }])
  listItems(BOT, [row({ status: 'in_progress' })])
  await start()
  assert.deepEqual(await nudge(), { sent: true })
  const nudged = await later(115 * MINUTE)
  assert.notEqual(nudged.items[0]!.stalled!.nudgedAt, null)
  assert.equal((await nudge()).sent, false)
  const quiet = await later(10 * MINUTE)
  assert.deepEqual([quiet.items[0]!.stalled?.kind, quiet.items[0]!.stalled?.nudgedAt], ['quiet', null])
  assert.deepEqual(await nudge(), { sent: true })
  assert.deepEqual([sentMail().length, await counts()], [2, all(0)])
})
