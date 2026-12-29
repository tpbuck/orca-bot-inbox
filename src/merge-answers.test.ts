// A merge from the panel through the whole worker, on a stand-in `orca` CLI and `gh`
// (src/stand-in-worker.ts): what it answers, what it leaves open, and what the bot is told.
import { afterEach, assert, test, type TestWorker } from 'orca/testing'
import type { Board, BotItem } from './protocol'
import { listBots, listItems, sentMail, showsItem, startWorker, stopWorker } from './stand-in-worker'

const BOT = 'Garden Builder'
const REPO = 'example/garden-app'
const START = Date.now()
const LANGUAGE = { language: 'en' }

type Ask = { question: string; replies: string[] }
const GO_LIVE: Ask = { question: 'May the bed map go live?', replies: ['Yes, I merged it', 'Not yet'] }

const row = (
  {
    asks = [GO_LIVE],
    prs = { 42: 'open' },
    event = 'ask-1',
    ...fields
  }: Record<string, unknown> & {
    asks?: Ask[]
    prs?: Record<number, string | null>
    event?: string
  } = {},
  bot = BOT
) => ({
  number: 7,
  uid: `uid-${bot}`,
  status: 'needs_you',
  title: 'Bed map',
  createdAt: START - 60_000,
  lastActivityAt: START - 60_000,
  question: {
    eventId: event,
    decisions: asks.map(({ question, replies }) => ({
      question,
      replies: replies.map((label, at) => ({ label, recommended: at === 0 }))
    }))
  },
  links: Object.entries(prs).map(([number, state]) => ({
    kind: 'pr',
    ref: `${REPO}#${number}`,
    pr: state && { url: `https://github.com/${REPO}/pull/${number}`, title: `Part ${number}`, state }
  })),
  owner: { name: bot },
  ...fields
})

/** `gh` as it answers for pull requests ready to merge; `merge` is what `gh pr merge` does. */
const gh = (merge = 'exit 0') => `case "$1 $2" in
'pr view') echo '{"baseRefName":"main","headRefOid":"a1b2c3d","isDraft":false,"mergeable":"MERGEABLE","reviewDecision":"","state":"OPEN","statusCheckRollup":[]}' ;;
'repo view') echo '{"squashMergeAllowed":true}' ;;
'pr merge') ${merge} ;;
*) exit 1 ;;
esac`

let worker: TestWorker | undefined
afterEach(async () => {
  await stopWorker(worker)
  worker = undefined
})

/** The worker started on one item, as both the list and the item itself give it. */
async function start(item: ReturnType<typeof row>, host: Parameters<typeof startWorker>[0] = {}): Promise<Board> {
  listBots([{ name: BOT }])
  asksNow(item)
  worker = await startWorker({ gh: gh(), settings: LANGUAGE, ...host })
  return worker.request('board.load')
}
function asksNow(item: ReturnType<typeof row>): void {
  listItems(BOT, [item])
  showsItem(7, item)
}
const merge = (pr = 42) => worker!.request('pr.merge', { number: 7, bot: BOT, repo: REPO, pr })
const shown = async (): Promise<BotItem> => (await worker!.request('board.latest')).items[0]!

test('a merge from the card answers the question that asked for it: it leaves Needs you, and the bot gets one message', async () => {
  await start(row())
  const result = await merge()
  assert.deepEqual(result, { merged: true, told: true, answered: true })
  const item = await shown()
  assert.equal(item.status, 'waiting')
  assert.deepEqual(item.yourAnswer?.answers, [{ question: 'May the bed map go live?', reply: 'Yes, I merged it' }])
  assert.deepEqual(item.merged, ['example/garden-app#42'])
  const mail = sentMail()
  assert.equal(mail.length, 1)
  assert.match(mail[0]!, /merged https:\/\/github\.com\/example\/garden-app\/pull\/42/)
  assert.match(mail[0]!, /Question: May the bed map go live\?\nAnswer: Yes, I merged it/)
})

test('it stays answered over a refresh and a restart, until the bot asks something new', async () => {
  await start(row())
  await merge()
  const { storage } = worker!.host.data()
  await stopWorker(worker)
  const after = await start(row({ prs: { 42: 'merged' } }), { storage: JSON.parse(JSON.stringify(storage)) })
  assert.equal(after.items[0]!.status, 'waiting')
  assert.deepEqual(after.items[0]!.merged, ['example/garden-app#42'])
  const later = Date.now() + 20_000
  const realNow = Date.now
  Date.now = () => later
  try {
    // the bot went on, asking nothing: the merge stays said
    listItems(BOT, [row({ status: 'in_progress', question: null, prs: { 42: 'merged' }, lastActivityAt: later })])
    const [working] = (await worker!.request('board.load')).items
    assert.equal(working!.status, 'in_progress')
    assert.deepEqual(working!.merged, ['example/garden-app#42'])
    Date.now = () => later + 20_000
    listItems(BOT, [row({ event: 'ask-2', prs: { 42: 'merged' } })])
    const [asking] = (await worker!.request('board.load')).items
    assert.equal(asking!.status, 'needs_you')
    assert.deepEqual(asking!.merged, [])
  } finally {
    Date.now = realNow
  }
})

/** The question still open after a merge, which the bot is told of alone. */
async function staysOpen(result: unknown): Promise<void> {
  assert.deepEqual(result, { merged: true, told: true, answered: false })
  const item = await shown()
  assert.equal(item.status, 'needs_you')
  assert.equal(item.yourAnswer, null)
  assert.deepEqual(item.merged, ['example/garden-app#42'])
  const mail = sentMail()
  assert.equal(mail.length, 1)
  assert.match(mail[0]!, /merged https:/)
  assert.ok(!/Question:/.test(mail[0]!), mail[0])
}

test('with several questions, none of them is answered by the merge', async () => {
  await start(row({ asks: [GO_LIVE, { question: 'Which colour for the map?', replies: ['Green', 'Blue'] }] }))
  await staysOpen(await merge())
})

test('a question whose replies do not say the merge is made stays open', async () => {
  await start(row({ asks: [{ question: 'Which colour for the map?', replies: ['Green', 'Blue'] }] }))
  await staysOpen(await merge())
})

test('a reply that says more than the merge stays the person’s to give', async () => {
  const replies = ['I merged and planted it, and it grows', 'I merged it, not planted yet', 'Not yet']
  await start(row({ asks: [{ question: 'Merge the bed map and plant it?', replies }] }))
  await staysOpen(await merge())
})

test('with another pull request still to merge, or one nobody can tell of, the question stays open', async () => {
  await start(row({ prs: { 42: 'open', 43: null } }))
  await staysOpen(await merge())
})

test('two pull requests, merged at the same moment: the second one answers, for both', async () => {
  await start(
    row({
      asks: [{ question: 'May both parts go live?', replies: ['I merged both'] }],
      prs: { 42: 'open', 43: 'open' }
    })
  )
  const results = await Promise.all([merge(42), merge(43)])
  assert.deepEqual(
    results.map((one) => one.merged && one.answered),
    [false, true]
  )
  const item = await shown()
  assert.equal(item.status, 'waiting')
  assert.deepEqual(item.merged, ['example/garden-app#42', 'example/garden-app#43'])
})

test('a question the bot asked since the card was drawn is not answered', async () => {
  await start(row())
  showsItem(7, row({ event: 'ask-2' }))
  const result = await merge()
  assert.deepEqual(result, { merged: true, told: true, answered: false })
  assert.equal((await shown()).status, 'needs_you')
  assert.ok(!/Question:/.test(sentMail()[0]!))
})

test('a merge GitHub refuses answers nothing and tells the bot nothing', async () => {
  await start(row(), { gh: gh('echo "not mergeable" >&2; exit 1') })
  const result = await merge()
  assert.equal(result.merged, false)
  const item = await shown()
  assert.equal(item.status, 'needs_you')
  assert.deepEqual(item.merged, [])
  assert.deepEqual(sentMail(), [])
})

test('an answer already sent to that question is replaced by the merge, and the message says so', async () => {
  await start(row())
  await worker!.request('item.answer', {
    number: 7,
    bot: BOT,
    answers: [{ question: GO_LIVE.question, reply: 'Not yet' }]
  })
  await merge()
  assert.match(sentMail()[1]!, /Answer: Yes, I merged it[^]*This replaces the answer sent at/)
  assert.deepEqual((await shown()).yourAnswer?.answers, [{ question: GO_LIVE.question, reply: 'Yes, I merged it' }])
})

test('an item of the same number on the other computer is not touched', async () => {
  const other = 'Lighthouse'
  listBots([{ name: BOT }, { name: other, server: 'NAS' }])
  asksNow(row())
  const far = row({ prs: { 42: 'open' } }, other)
  listItems(other, [far])
  showsItem(7, far, 'NAS')
  worker = await startWorker({ gh: gh(), settings: LANGUAGE })
  await worker.request('board.load')
  await worker.request('pr.merge', { number: 7, bot: other, repo: REPO, pr: 42 })
  const { items } = await worker.request('board.latest')
  assert.deepEqual(Object.fromEntries(items.map((item) => [item.bot, item.status])), {
    [BOT]: 'needs_you',
    [other]: 'waiting'
  })
  assert.match(sentMail()[0]!, /--to bot:Lighthouse[^]*--environment NAS/)
})
