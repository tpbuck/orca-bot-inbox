// A paired server that is slow, silent or gone, through the whole worker on a stand-in `orca` CLI
// (src/stand-in-worker.ts): what stays on the board, what is said of it, and what is never done on its word.
import type { JsonValue } from 'orca'
import { afterEach, assert, test, type TestWorker } from 'orca/testing'
import type { Board } from './protocol'
import {
  answersAs,
  itemCalls,
  listBots,
  listItems,
  sentMail,
  serverAway,
  showsItem,
  startWorker,
  stopWorker
} from './stand-in-worker'

const HERE = 'Garden Builder'
const FAR = ['Seed Keeper', 'Weeder', 'Composter', 'Pruner', 'Lighthouse']
const START = Date.now()

const row = (number: number, bot: string, fields: Record<string, unknown> = {}) => ({
  number,
  uid: `uid-${bot}-${number}`,
  status: 'needs_you',
  title: `${bot} ${number}`,
  createdAt: START - 60_000,
  lastActivityAt: START - 60_000,
  question: { eventId: `ask-${bot}-${number}`, decisions: [{ question: 'Plant it?', replies: [{ label: 'Yes' }] }] },
  links: [],
  owner: { name: bot },
  ...fields
})
const BOTS = [{ name: HERE }, ...FAR.map((name) => ({ name, server: 'NAS' }))]

let worker: TestWorker | undefined
const realNow = Date.now
let ahead = 0
afterEach(async () => {
  Date.now = realNow
  ahead = 0
  await stopWorker(worker)
  worker = undefined
})

/** Everything answers: one item of each bot. */
function allAnswer(): void {
  listBots(BOTS)
  answersAs('')
  serverAway(null)
  listItems(HERE, [row(1, HERE)])
  showsItem(1, row(1, HERE))
  for (const [at, bot] of FAR.entries()) {
    listItems(bot, [row(10 + at, bot)])
    showsItem(10 + at, row(10 + at, bot), 'NAS')
  }
}
const start = async (host: Parameters<typeof startWorker>[0] = {}) => {
  worker = await startWorker({ settings: { language: 'en' }, ...host })
  Date.now = () => realNow() + ahead
}
/** A later read, once the board is old enough to be read again. */
const readAgain = (): Promise<Board> => {
  ahead += 20_000
  return worker!.request('board.load')
}
const latest = (): Promise<Board> => worker!.request('board.latest')
const listed = (board: Board) => board.items.map((item) => item.title).sort()
const ALL = [`${HERE} 1`, ...FAR.map((bot, at) => `${bot} ${10 + at}`)].sort()
async function until(check: (board: Board) => boolean, what: string): Promise<Board> {
  for (let tries = 0; tries < 160; tries++) {
    const board = await latest()
    if (check(board)) return board
    await new Promise((done) => setTimeout(done, 25))
  }
  throw new Error(`never: ${what}`)
}
/** A later read, until what can't be read is said: a second try comes a moment after the first. */
const readUntilLost = async (): Promise<Board> => {
  await readAgain()
  return until((board) => board.unreached.length > 0, 'the line')
}
/** A later read, until every bot was read. */
const readUntilFresh = async (): Promise<Board> => {
  await readAgain()
  return until((board) => !board.due?.length, 'every bot read')
}
const notifications = () => worker!.host.callsOf('notifications.show')

test('bots of a server that fail while others answer keep their items, said in one line with the time', async () => {
  allAnswer()
  await start()
  assert.deepEqual(listed(await readAgain()), ALL)
  const readAt = (await latest()).loadedAt
  for (const bot of ['Weeder', 'Pruner']) listItems(bot, null)
  const board = await readUntilLost()
  assert.deepEqual(listed(board), ALL)
  assert.equal(board.unreached.length, 1)
  const [away] = board.unreached
  assert.deepEqual([away!.server, away!.bots, away!.whole], ['NAS', ['Weeder', 'Pruner'], false])
  assert.ok(Math.abs(away!.at! - readAt) < 5_000)
  // back again, nothing is said, and nothing is news
  allAnswer()
  const back = await readUntilFresh()
  assert.deepEqual([listed(back), back.unreached, back.failures], [ALL, [], []])
  assert.deepEqual(notifications(), [])
})

test('when no bot of the server answers, all its items stay, and it is not asked for each of them in turn', async () => {
  allAnswer()
  await start()
  await readAgain()
  for (const bot of FAR) listItems(bot, null)
  const asked = itemCalls().length
  const board = await readUntilLost()
  assert.deepEqual(listed(board), ALL)
  assert.deepEqual([board.unreached[0]!.whole, board.unreached[0]!.bots.length], [true, FAR.length])
  // three at once, then another alone, not each of the five: it is given up on until the next read
  const tried = new Set(
    itemCalls()
      .slice(asked)
      .filter((call) => call.includes('--environment NAS'))
  )
  assert.equal(tried.size, 4)
  // the next read asks it once before it asks for more
  const before = itemCalls().length
  await readAgain()
  await new Promise((done) => setTimeout(done, 200))
  assert.equal(
    new Set(
      itemCalls()
        .slice(before)
        .filter((call) => call.includes('--environment NAS'))
    ).size,
    1
  )
})

for (const said of [true, false])
  test(`a bot list without the server keeps its items, ${said ? 'named unreachable' : 'with nothing said of it'}`, async () => {
    allAnswer()
    await start()
    await readAgain()
    listBots([{ name: HERE }], said ? ['NAS'] : [])
    serverAway('NAS')
    const board = await readUntilLost()
    assert.deepEqual(listed(board), ALL)
    assert.deepEqual([board.unreached[0]!.server, board.unreached[0]!.whole], ['NAS', true])
    assert.equal(board.servers!.Weeder, 'NAS')
    allAnswer()
    const back = await readUntilFresh()
    assert.deepEqual([listed(back), back.unreached], [ALL, []])
    assert.deepEqual(notifications(), [])
  })

for (const said of [true, false])
  test(`a server that answers is read though the bot list left it out, ${said ? 'named unreachable' : 'with nothing said of it'}`, async () => {
    allAnswer()
    await start()
    await readAgain()
    listBots([{ name: HERE }], said ? ['NAS'] : [])
    serverAway(null, { paired: true })
    listItems('Weeder', [row(11, 'Weeder'), row(21, 'Weeder')])
    const board = await readUntilFresh()
    assert.deepEqual(listed(board), [...ALL, 'Weeder 21'].sort())
    // its own list of bots, asked for after that, takes nothing away
    await new Promise((done) => setTimeout(done, 300))
    assert.deepEqual([listed(await latest()), (await latest()).unreached], [[...ALL, 'Weeder 21'].sort(), []])
  })

test('a bot gone from a server that answered leaves with its items; so does a server no longer paired', async () => {
  allAnswer()
  await start()
  await readAgain()
  listBots(BOTS.filter((bot) => bot.name !== 'Weeder'))
  assert.deepEqual(
    listed(await readAgain()),
    ALL.filter((title) => !title.startsWith('Weeder'))
  )
  listBots([{ name: HERE }])
  serverAway('NAS', { paired: false })
  const board = await readAgain()
  assert.deepEqual([listed(board), board.unreached], [[`${HERE} 1`], []])
})

test('an item closed while the server was away leaves once it answers', async () => {
  allAnswer()
  await start()
  await readAgain()
  for (const bot of FAR) listItems(bot, null)
  assert.deepEqual(listed(await readUntilLost()), ALL)
  allAnswer()
  listItems('Weeder', [])
  assert.deepEqual(
    listed(await readUntilFresh()),
    ALL.filter((title) => !title.startsWith('Weeder'))
  )
})

test('a slow server holds up nothing of this computer', async () => {
  allAnswer()
  await start()
  await readAgain()
  answersAs('case "$*" in *"--environment NAS"*) sleep 1.2 ;; "bot list"*) sleep 0.6 ;; esac')
  listItems(HERE, [row(1, HERE), row(2, HERE)])
  const began = realNow()
  const reading = readAgain()
  const board = await until((now) => now.items.some((item) => item.number === 2), 'the new item of this computer')
  assert.ok(realNow() - began < 550, `after ${realNow() - began} ms`)
  assert.deepEqual(listed(board), [...ALL, `${HERE} 2`].sort())
  await reading
})

test('after a restart the saved board opens at once, with its time, while the server is silent', async () => {
  allAnswer()
  await start()
  const readAt = (await readAgain()).loadedAt
  await new Promise((done) => setTimeout(done, 100))
  const { storage } = worker!.host.data()
  await stopWorker(worker)
  // both the list and the server take their time: nothing but the store can answer now
  answersAs('case "$*" in "bot "*) sleep 1 ;; esac')
  for (const bot of FAR) listItems(bot, null)
  const began = realNow()
  await start({ storage: JSON.parse(JSON.stringify(storage)) })
  const board = await worker!.request('board.load')
  assert.ok(realNow() - began < 800, `after ${realNow() - began} ms`)
  assert.deepEqual(listed(board), ALL)
  assert.deepEqual(new Set(board.reading), new Set([HERE, ...FAR]))
  assert.ok(Math.abs(board.loadedAt - readAt) < 5_000)
  answersAs('')
  const after = await until((now) => !now.reading?.length, 'every bot tried')
  assert.deepEqual(listed(after), ALL)
  assert.equal(after.unreached[0]!.server, 'NAS')
  assert.deepEqual(notifications(), [], 'what was saved is no news')
  allAnswer()
  await readAgain()
  assert.deepEqual(notifications(), [])
})

test('nothing is sent on the word of an old copy: no answer, no nudge, no merge, and never to this computer', async () => {
  allAnswer()
  const link = { kind: 'pr', ref: 'example/garden-app#42', pr: { state: 'open', title: 'Beds' } }
  listItems('Weeder', [row(11, 'Weeder', { status: 'in_progress', question: null, links: [link] })])
  // this computer has an item of the same number, by a bot of its own
  showsItem(11, row(11, HERE))
  await start({
    gh: `case "$1 $2" in 'pr view') echo '{"baseRefName":"main","headRefOid":"a1","isDraft":false,"mergeable":"MERGEABLE","state":"OPEN","statusCheckRollup":[]}' ;; 'repo view') echo '{"squashMergeAllowed":true}' ;; 'run list') echo '[]' ;; 'pr merge') echo merged >> "$HOME/merged.log" ;; *) exit 1 ;; esac`
  })
  await readAgain()
  listBots([{ name: HERE }], ['NAS'])
  serverAway('NAS')
  ahead += 2 * 3_600_000
  const board = await readUntilLost()
  const item = board.items.find((one) => one.number === 11)!
  assert.equal(item.server, 'NAS')
  const answer = await worker!.request('item.answer', {
    number: 11,
    bot: 'Weeder',
    server: 'NAS',
    answers: [{ question: 'Plant it?', reply: 'Yes' }]
  })
  assert.equal(answer.sent, false)
  assert.match(answer.reason!, /Nothing was sent.*NAS/)
  assert.equal((await worker!.request('item.nudge', { number: 11, bot: 'Weeder', server: 'NAS' })).sent, false)
  const merge = await worker!.request('pr.merge', {
    number: 11,
    bot: 'Weeder',
    server: 'NAS',
    asked: null,
    repo: 'example/garden-app',
    pr: 42,
    head: 'a1',
    base: 'main'
  })
  assert.ok(!merge.merged)
  assert.match(merge.reason, /NAS/)
  // a bot nobody ever read is on no known computer, least of all this one
  const unknown = { number: 11, bot: 'Stranger', answers: [{ question: 'Plant it?', reply: 'Yes' }] }
  await assert.rejects(() => worker!.request('item.answer', unknown), /which computer/)
  assert.deepEqual(sentMail(), [])
})

test('what a server asks once it is back is news once; what waited there before is not, and a restart tells nothing', async () => {
  allAnswer()
  await start()
  await readAgain()
  for (const bot of FAR) listItems(bot, null)
  await readUntilLost()
  allAnswer()
  listItems('Weeder', [row(11, 'Weeder'), row(21, 'Weeder')])
  await readUntilFresh()
  await readUntilFresh()
  assert.deepEqual(
    notifications().map((note) => (note as { body: string }).body),
    ['21 Weeder 21']
  )
})

test("a bot list that fails takes nothing away, and this computer's bots are still read", async () => {
  allAnswer()
  await start()
  await readAgain()
  answersAs('case "$*" in "bot list"*) echo "Orca is busy" >&2; exit 1 ;; esac')
  listItems(HERE, [row(1, HERE), row(2, HERE)])
  await assert.rejects(() => readAgain(), /Orca is busy/)
  const board = await until((now) => now.items.some((item) => item.number === 2), 'the new item of this computer')
  assert.deepEqual(listed(board), [...ALL, `${HERE} 2`].sort())
})

test('a server silent over ssh, where its watchdog is read, holds up no refresh', async () => {
  allAnswer()
  await start({ ssh: 'exec sleep 3' })
  const began = realNow()
  assert.deepEqual(listed(await readAgain()), ALL)
  assert.ok(realNow() - began < 2_000, `after ${realNow() - began} ms`)
})

test('an item left unanswered is not nudged, nor called stuck, for the time its server was away', async () => {
  allAnswer()
  await start()
  await readAgain()
  const answers = [{ question: 'Plant it?', reply: 'Yes' }]
  const input = { number: 11, bot: 'Weeder', server: 'NAS', answers }
  assert.deepEqual(await worker!.request('item.answer', input), { sent: true })
  for (const bot of FAR) listItems(bot, null)
  serverAway('NAS')
  ahead += 5 * 3_600_000
  const item = (await readUntilLost()).items.find((one) => one.number === 11)!
  assert.deepEqual([item.stalled, item.yourAnswer!.noReply], [null, false])
  assert.equal(sentMail().length, 1, 'the answer alone')
})

test('a merge on an old copy goes by what its server says of the item once it answers', async () => {
  allAnswer()
  const link = { kind: 'pr', ref: 'example/garden-app#42', pr: { state: 'open', title: 'Beds' } }
  const text = 'Ready to merge: https://github.com/example/garden-app/pull/42'
  const question = { eventId: 'seen', text, decisions: [{ question: 'Merge it?' }] }
  listItems('Weeder', [row(11, 'Weeder', { question, links: [link] })])
  // its bot put the pull request on hold since
  showsItem(11, row(11, 'Weeder', { status: 'in_progress', question: null, links: [link] }), 'NAS')
  await start()
  await readAgain()
  for (const bot of FAR) listItems(bot, null)
  await readUntilLost()
  const pr = { repo: 'example/garden-app', pr: 42, head: 'a1', base: 'main' }
  const merge = await worker!.request('pr.merge', { number: 11, bot: 'Weeder', server: 'NAS', asked: 'seen', ...pr })
  assert.ok(!merge.merged)
  assert.match(merge.reason, /Weeder no longer says that it is ready/)
})

const REPLY = [{ question: 'Plant it?', reply: 'Yes' }]
const nudges = () => sentMail().filter((mail) => /nudged/.test(mail))
const HOUR = 3_600_000
/** The item once its bot has gone on with it, an hour after the start. */
const repliedTo = (number: number, bot: string) =>
  row(number, bot, { status: 'in_progress', question: null, lastActivityAt: START + HOUR })

for (const { bot, number, server } of [
  { bot: 'Weeder', number: 11, server: 'NAS' },
  { bot: HERE, number: 1, server: null }
])
  for (const [how, body] of [
    ['answers at once', ''],
    ['answers 0.8 s after this computer', 'case "$*" in *"--environment NAS"*) sleep 0.8 ;; esac'],
    ['answers, but the bot list fails', 'case "$*" in "bot list"*) echo "Orca is busy" >&2; exit 1 ;; esac'],
    ['answers, and the first bot of this computer is slow', 'case "$*" in *"--bot Garden Builder"*) sleep 0.5 ;; esac']
  ] as const)
    test(`after two hours asleep, ${bot} is not nudged for an answer it replied to: its computer ${how}`, async () => {
      allAnswer()
      await start()
      await readAgain()
      assert.deepEqual(await worker!.request('item.answer', { number, bot, server, answers: REPLY }), { sent: true })
      listItems(bot, [repliedTo(number, bot)])
      answersAs(body)
      ahead += 2 * HOUR
      await readAgain().catch(() => undefined)
      await until((board) => board.items.some((item) => item.bot === bot && item.status === 'in_progress'), 'the reply')
      await new Promise((done) => setTimeout(done, 300))
      assert.deepEqual(nudges(), [])
    })

test('after two hours asleep, a bot of the server that has not replied is nudged at its first read, one of this computer after half an hour awake', async () => {
  allAnswer()
  await start()
  await readAgain()
  await worker!.request('item.answer', { number: 11, bot: 'Weeder', server: 'NAS', answers: REPLY })
  await worker!.request('item.answer', { number: 1, bot: HERE, server: null, answers: REPLY })
  ahead += 2 * HOUR
  await readAgain()
  await until(() => nudges().length > 0, 'the nudge of the one on the server')
  await new Promise((done) => setTimeout(done, 300))
  assert.deepEqual(
    nudges().map((line) => /--to bot:(.+?) --type/.exec(line)![1]),
    ['Weeder']
  )
  for (let awake = 0; awake < 32; awake += 4) {
    ahead += 4 * 60_000
    await readAgain()
  }
  await until(() => nudges().length > 1, 'the nudge of the one here')
  await readAgain()
  await new Promise((done) => setTimeout(done, 300))
  assert.equal(nudges().length, 2, nudges().join(' || '))
  assert.ok(nudges()[1]!.includes(`bot:${HERE}`))
})

test('when the bot list fails and the server is silent too, its line gives the time its items were read', async () => {
  allAnswer()
  await start()
  await readAgain()
  const readAt = Date.now()
  answersAs('case "$*" in "bot list"*) echo "Orca is busy" >&2; exit 1 ;; esac')
  serverAway('NAS')
  ahead += 2 * HOUR
  await readAgain().catch(() => undefined)
  const board = await until((now) => now.unreached.length > 0, 'the line')
  assert.deepEqual([board.unreached[0]!.server, board.unreached[0]!.whole], ['NAS', true])
  assert.ok(Math.abs(board.unreached[0]!.at! - readAt) < 5_000)
  assert.deepEqual(listed(board), ALL)
})

test('a nudge by hand on items read hours ago goes by what the item is now', async () => {
  allAnswer()
  await start()
  await readAgain()
  const input = { number: 11, bot: 'Weeder', server: 'NAS' }
  await worker!.request('item.answer', { ...input, answers: REPLY })
  ahead += HOUR
  await readAgain()
  await until((board) => board.items.some((item) => item.number === 11 && item.stalled !== null), 'the stall')
  const before = nudges().length
  // asleep, then a press before anything is read again
  ahead += 2 * HOUR
  showsItem(11, { ...repliedTo(11, 'Weeder'), lastActivityAt: Date.now() - 60_000 }, 'NAS')
  const nudge = await worker!.request('item.nudge', input)
  assert.equal(nudge.sent, false)
  assert.match(nudge.reason!, /no longer/i)
  assert.equal(nudges().length, before)
})

test('a merge pressed on an old copy is not made once its bot asked something else since', async () => {
  allAnswer()
  const link = {
    kind: 'pr',
    ref: 'example/garden-app#42',
    pr: { url: 'https://github.com/example/garden-app/pull/42', state: 'open', title: 'Beds' }
  }
  const asks = (id: string, question: string) =>
    row(11, 'Weeder', {
      links: [link],
      question: {
        eventId: id,
        text: `Ready to merge: ${link.pr.url}`,
        decisions: [{ question, replies: [{ label: 'Merged' }, { label: 'Not yet' }] }]
      }
    })
  listItems('Weeder', [asks('seen', 'Is it right?')])
  await start({
    gh: `case "$1 $2" in 'pr view') echo '{"baseRefName":"main","headRefOid":"a1","isDraft":false,"mergeable":"MERGEABLE","state":"OPEN","statusCheckRollup":[]}' ;; 'repo view') echo '{"squashMergeAllowed":true}' ;; 'run list') echo '[]' ;; 'pr merge') exit 0 ;; *) exit 1 ;; esac`
  })
  await readAgain()
  for (const bot of FAR) listItems(bot, null)
  await readUntilLost()
  showsItem(11, asks('unseen', 'Did you merge #42?'), 'NAS')
  const pr = { repo: 'example/garden-app', pr: 42, head: 'a1', base: 'main' }
  const merge = await worker!.request('pr.merge', { number: 11, bot: 'Weeder', server: 'NAS', asked: 'seen', ...pr })
  assert.deepEqual(merge, { merged: false, reason: 'Nothing was merged: Weeder has asked something else since' })
})

for (const [what, spoil] of [
  ['holds an empty entry', (items: unknown[]) => [...items, null]],
  ['holds an item with a part missing', ([item]: unknown[]) => [{ ...(item as object), prs: undefined }]]
] as const)
  test(`a saved list that ${what} is dropped: the board loads as if none was saved`, async () => {
    allAnswer()
    await start()
    await readAgain()
    await new Promise((done) => setTimeout(done, 100))
    const storage = JSON.parse(JSON.stringify(worker!.host.data().storage)) as Record<string, JsonValue>
    const key = Object.keys(storage).find((one) => JSON.stringify(storage[one]).includes('Lighthouse 14'))!
    storage[key] = JSON.parse(JSON.stringify(spoil(storage[key] as unknown[]))) as JsonValue
    await stopWorker(worker)
    await start({ storage })
    assert.deepEqual(listed(await worker!.request('board.load')), ALL)
  })

test('an answer without its list is a failed read, and takes nothing away', async () => {
  allAnswer()
  await start()
  await readAgain()
  answersAs(`case "$*" in *"--bot Weeder"*) echo '{"ok":true,"result":{}}'; exit 0 ;; esac`)
  assert.deepEqual(listed(await readAgain()), ALL)
  assert.deepEqual((await until((board) => board.unreached.length > 0, 'the line')).unreached[0]!.bots, ['Weeder'])
  answersAs(`case "$*" in "bot list"*) echo '{"ok":true,"result":{}}'; exit 0 ;; esac`)
  await readAgain().catch(() => undefined)
  assert.deepEqual(listed(await latest()), ALL)
})

test('what was sent to a bot is kept when its server is silent at the first start after an update', async () => {
  allAnswer()
  // the server's bots are left out of the list, and no copy of them is saved in a shape this version reads
  listBots([{ name: HERE }], ['NAS'])
  for (const bot of FAR) listItems(bot, null)
  serverAway('NAS')
  const sent = (bot: string, question: string) => ({
    question,
    at: START - 1000,
    bot,
    answers: [{ question: 'Plant it?', reply: 'Yes' }]
  })
  const answers = { 'Weeder#11': sent('Weeder', 'ask-Weeder-11'), [`${HERE}#5`]: sent(HERE, 'closed-since') }
  const merges = { 'Weeder#11': { question: 'ask-Weeder-11', bot: 'Weeder', prs: ['example/garden-app#4'] } }
  await start({
    storage: { board: { format: 3, at: START, bots: [], watchdogs: [] }, answers, merges } as Record<string, JsonValue>
  })
  await readAgain()
  const answered = await worker!.request('item.answer', {
    number: 1,
    bot: HERE,
    asked: `ask-${HERE}-1`,
    answers: [{ question: 'Plant it?', reply: 'Yes' }]
  })
  assert.deepEqual(answered, { sent: true })
  const kept = worker!.host.data().storage as Record<string, Record<string, unknown>>
  assert.deepEqual(kept.merges, merges)
  // that of an item its bot was read without is let go
  assert.deepEqual(Object.keys(kept.answers!).sort(), [`${HERE}#1`, 'Weeder#11'])
})
