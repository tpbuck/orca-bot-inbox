// Some of several questions answered: the item stays with the person until all are, through the whole worker
// on a stand-in `orca` CLI (src/stand-in-worker.ts).
import { afterEach, assert, test, type TestWorker } from 'orca/testing'
import type { Board, BotItem } from './protocol'
import { listBots, listItems, sentMail, showsItem, startWorker, stopWorker } from './stand-in-worker'
import { answeredFrom, autoNudge, waitingOnYou, withAnswers } from './worker'
import { asksOf, toBotItem } from './items'
import { inLanguage } from './test-fixtures'

const BOT = 'Garden Builder'
const START = Date.now()
const YES_NO = [{ label: 'Yes', recommended: true }, { label: 'No' }]
const PATH = { question: 'May I close **the path**?', replies: YES_NO }
const SIGNS = { question: 'Paper signs or boards?', replies: [{ label: 'Paper' }, { label: 'Boards' }] }
const SEEDS = { question: 'Which seeds?', replies: [{ label: 'Beans' }, { label: 'Peas' }], multi: true }
const row = (event: string | null, decisions: unknown[], fields: Record<string, unknown> = {}) => ({
  number: 7,
  uid: 'uid-7',
  status: 'needs_you',
  title: 'Open day',
  createdAt: START - 60_000,
  lastActivityAt: START - 60_000,
  question: event ? { eventId: event, decisions } : null,
  links: [],
  owner: { name: BOT },
  ...fields
})

let worker: TestWorker | undefined
afterEach(async () => {
  await stopWorker(worker)
  worker = undefined
})
function asksNow(item: ReturnType<typeof row>): void {
  listBots([{ name: BOT }])
  listItems(BOT, [item])
  showsItem(7, item)
}
async function start(item: ReturnType<typeof row>, storage?: Record<string, unknown>) {
  asksNow(item)
  worker = await startWorker({ settings: { language: 'en' }, ...(storage ? { storage: storage as never } : {}) })
  return worker.request('board.load')
}
const send = (asked: string, ...answers: [string, string][]) =>
  worker!.request('item.answer', {
    number: 7,
    bot: BOT,
    asked,
    answers: answers.map(([question, reply]) => ({ question, reply }))
  })
const latest = async (): Promise<BotItem> => (await worker!.request('board.latest')).items[0]!
const bar = () => (worker!.host.callsOf('statusBar.update') as { text: string }[]).at(-1)?.text

test('after an answer to one of three questions the item still needs you, for the first one open', async () => {
  await start(row('ask-1', [PATH, SIGNS, SEEDS]))
  assert.deepEqual(await send('ask-1', ['May I close the path?', 'Yes']), { sent: true })
  const item = await latest()
  assert.equal(item.status, 'needs_you')
  assert.equal(item.answeredAt, null)
  assert.deepEqual(
    [item.question, item.moreQuestions, item.part],
    ['Paper signs or boards?', 1, { answered: 1, of: 3, open: ['Paper signs or boards?', 'Which seeds?'] }]
  )
  assert.equal(bar(), 'Bots 1')
  const mail = sentMail()[0]!
  assert.match(mail, /- May I close the path\?\n {2}Answer: Yes/)
  assert.match(mail, /has not decided these questions[^]*- Paper signs or boards\?\n- Which seeds\?/)
  assert.match(mail, /word for word/)
  assert.ok(!/replaces/.test(mail))
})

test('a second answer adds to the first, and the item waits on its bot once every question has one', async () => {
  await start(row('ask-1', [PATH, SIGNS, SEEDS]))
  await send('ask-1', ['Which seeds?', 'Beans, Peas'])
  await send('ask-1', ['May I close the path?', 'No'])
  assert.deepEqual((await latest()).part, { answered: 2, of: 3, open: ['Paper signs or boards?'] })
  assert.ok(!/replaces|Beans/.test(sentMail()[1]!))
  assert.match(sentMail()[1]!, /not decided[^]*- Paper signs or boards\?\n(?!- )/)
  await send('ask-1', ['Paper signs or boards?', 'Paper'])
  const item = await latest()
  assert.deepEqual([item.status, item.part, bar()], ['waiting', null, 'Bots 0'])
  assert.ok(item.answeredAt)
  assert.deepEqual(
    item.yourAnswer!.answers.map((one) => one.reply),
    ['No', 'Paper', 'Beans, Peas']
  )
  assert.match(sentMail()[2]!, /all 3 questions are answered/)
  assert.ok(!/not decided/.test(sentMail()[2]!))
})

test('only an answer that was changed is said to replace the one before, and the same one is not sent twice', async () => {
  await start(row('ask-1', [PATH, SIGNS, SEEDS]))
  await send('ask-1', ['May I close the path?', 'Yes'])
  await send('ask-1', ['May I close the path?', 'No'], ['Which seeds?', 'Peas'])
  assert.match(
    sentMail()[1]!,
    /Answer: No\n {2}This replaces your owner's earlier answer: Yes\n- Which seeds\?\n {2}Answer: Peas\n\n/
  )
  const again = await send('ask-1', ['May I close the path?', 'No'])
  assert.equal(again.sent, false)
  await send('ask-1', ['May I close the path?', 'No'], ['Paper signs or boards?', 'Boards'])
  assert.ok(!/close the path/.test(sentMail()[2]!))
  assert.equal(sentMail().length, 3)
})

test('an answer to a question the item does not ask is refused, and none of the others leaves', async () => {
  await start(row('ask-1', [PATH, SIGNS]))
  const refused = await send('ask-1', ['May I close the path?', 'Yes'], ['Which hose?', 'Blue'])
  assert.equal(refused.sent, false)
  assert.deepEqual(sentMail(), [])
})

test('all answered at once is told as before, with nothing left open', async () => {
  await start(row('ask-1', [PATH, SIGNS]))
  await send('ask-1', ['May I close the path?', 'Yes'], ['Paper signs or boards?', 'Paper'])
  assert.ok(!/decided|all 2|replaces/.test(sentMail()[0]!))
  assert.equal((await latest()).status, 'waiting')
})

test('two questions in the same words are two answers', async () => {
  await start(row('ask-1', [SIGNS, SIGNS]))
  await send('ask-1', ['Paper signs or boards?', 'Paper'])
  assert.deepEqual((await latest()).part, { answered: 1, of: 2, open: ['Paper signs or boards? (2)'] })
  await send('ask-1', ['Paper signs or boards? (2)', 'Boards'])
  assert.equal((await latest()).status, 'waiting')
})

const raw = (event: string | null, decisions: unknown[], fields: Record<string, unknown> = {}) =>
  toBotItem(BOT, row(event, decisions, fields))!
const board = (item: BotItem) => ({ loadedAt: START, items: [item], failures: [], unreached: [] }) as unknown as Board
const HALF = answeredFrom({
  [`${BOT}#7`]: {
    question: 'ask-1',
    at: START,
    bot: BOT,
    answers: [{ question: 'May I close the path?', reply: 'Yes' }],
    open: ['Paper signs or boards?', 'Which seeds?']
  }
})
const after = (item: BotItem) => withAnswers(board(item), HALF, START).items[0]!

const BOTH = ['Paper signs or boards?', 'Which seeds?']
test('the questions left open that a bot no longer asks are named, until it asks them', () => {
  assert.deepEqual(after(raw('ask-1', [PATH, SIGNS, SEEDS])).noLongerAsked, [], 'still asked')
  assert.deepEqual(after(raw(null, [], { status: 'in_progress' })).noLongerAsked, BOTH)
  assert.deepEqual(after(raw('ask-1', [PATH, SIGNS, SEEDS], { status: 'in_progress' })).noLongerAsked, BOTH)
  assert.deepEqual(after(raw('ask-2', [SIGNS, SEEDS])).noLongerAsked, [])
  assert.deepEqual(after(raw('ask-2', [SEEDS])).noLongerAsked, ['Paper signs or boards?'])
  assert.deepEqual(after(raw('ask-2', [PATH])).noLongerAsked, BOTH)
})

test('asked again, the open questions start over, and the item is in no way half answered', () => {
  const item = after(raw('ask-2', [SIGNS, SEEDS]))
  assert.deepEqual([item.part, item.question, item.moreQuestions], [null, 'Paper signs or boards?', 1])
  assert.deepEqual(asksOf(item), ['Paper signs or boards?', 'Which seeds?'])
})

test('a bot that wrote on the item but asks the same still needs the rest of you', () => {
  const item = after(raw('ask-1', [PATH, SIGNS, SEEDS], { lastActivityAt: START + 1 }))
  assert.deepEqual(
    [item.status, item.part],
    ['needs_you', { answered: 1, of: 3, open: ['Paper signs or boards?', 'Which seeds?'] }]
  )
  assert.equal(waitingOnYou(board(item), START).length, 1)
})

test('an answer to some questions that gets no reply is told to its bot again, once', () =>
  inLanguage('en', async () => {
    const now = START + 31 * 60_000
    const shown = withAnswers(
      { ...board(raw('ask-1', [PATH, SIGNS, SEEDS])), readAt: { [BOT]: now } } as Board,
      HALF,
      now
    )
    const sent: string[][] = []
    const nudge = (nudges: Parameters<typeof autoNudge>[2]) =>
      autoNudge(
        async (args) => (sent.push(args), '{"ok":true,"result":{}}'),
        shown,
        nudges,
        now,
        async () => null,
        assert.fail
      )
    const nudges = await nudge({})
    assert.equal(sent.length, 1)
    await nudge(nudges)
    assert.equal(sent.length, 1)
  }))

test('an answer kept by a version that knew no open questions is read as it was', async () => {
  const stored = {
    question: 'ask-1',
    at: START,
    bot: BOT,
    answers: [
      { question: 'May I close the path?', reply: 'Yes' },
      { question: 'Paper signs or boards?', reply: 'Paper' }
    ]
  }
  const board = await start(row('ask-1', [PATH, SIGNS]), { answers: { [`${BOT}#7`]: stored } })
  assert.equal(board.items[0]!.answeredAt, START)
})
