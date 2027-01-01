// A merge from the panel through the whole worker, on a stand-in `orca` CLI and `gh`
// (src/stand-in-worker.ts): what it answers, what it leaves open, and what the bot is told.
import { afterEach, assert, test, type TestWorker } from 'orca/testing'
import { readFileSync, writeFileSync } from 'node:fs'
import type { Board, BotItem } from './protocol'
import {
  ghCalls,
  listBots,
  listItems,
  LOGS_GH,
  readPrs,
  readThrough,
  sentMail,
  showsItem,
  startWorker,
  stopWorker
} from './stand-in-worker'

const BOT = 'Garden Builder'
const REPO = 'example/garden-app'
const START = Date.now()
/** The commit and base the card showed. */
const SEEN = { head: 'a1b2c3d', base: 'main' }
const LANGUAGE = { language: 'en' }

type Ask = { question: string; replies: string[]; multi?: true }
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
    text: Object.keys(prs)
      .map((number) => `Ready to merge: https://github.com/${REPO}/pull/${number}`)
      .join('\n'),
    decisions: asks.map(({ question, replies, ...mark }) => ({
      ...mark,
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
'run list') echo '[]' ;;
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
  return readThrough(worker)
}
function asksNow(item: ReturnType<typeof row>): void {
  listItems(BOT, [item])
  showsItem(7, item)
}
async function merge(pr = 42) {
  await readPrs(worker!)
  return worker!.request('pr.merge', { number: 7, bot: BOT, asked: 'ask-1', repo: REPO, pr, ...SEEN })
}
const shown = async (): Promise<BotItem> => (await worker!.request('board.latest')).items[0]!

test('a merge from the card answers the question that asked for it: it leaves Needs you, and the bot gets one message', async () => {
  await start(row())
  const result = await merge()
  assert.deepEqual(result, { merged: true, told: true, answered: true })
  const item = await shown()
  assert.equal(item.status, 'waiting')
  assert.deepEqual(item.yourAnswer?.answers, [{ question: 'May the bed map go live?', reply: 'Yes, I merged it' }])
  assert.equal(item.yourAnswer?.merged, true, 'the card is to offer no change of it')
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
  assert.equal(after.items[0]!.yourAnswer?.merged, true)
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

test('a question that takes several answers stays open, as a merge is not all of them', async () => {
  await start(row({ asks: [{ ...GO_LIVE, multi: true }] }))
  assert.equal((await shown()).quickReply, null)
  await staysOpen(await merge())
})

test('with another pull request still to merge, or one nobody can tell of, the question stays open', async () => {
  await start(row({ prs: { 42: 'open', 43: null } }))
  await staysOpen(await merge())
})

for (const question of ['Merge PR 43?', 'Did you merge seed-api 43?', 'Did you merge GH-43?'])
  test(`a question that points at another pull request stays open: ${question}`, async () => {
    await start(row({ asks: [{ question, replies: ['I merged it', 'Not yet'] }] }))
    await staysOpen(await merge())
  })

test('two pull requests, merged at the same moment: the one that is told last answers, for both', async () => {
  await start(
    row({
      asks: [{ question: 'May both parts go live?', replies: ['I merged both'] }],
      prs: { 42: 'open', 43: 'open' }
    })
  )
  const results = await Promise.all([merge(42), merge(43)])
  assert.deepEqual(
    results.map(({ merged }) => merged),
    [true, true]
  )
  // GitHub may be done with either of them first
  const answering = results.flatMap((one, at) => (one.merged && one.answered ? [[42, 43][at]!] : []))
  assert.equal(answering.length, 1, 'one of them answers')
  const mail = sentMail()
  assert.deepEqual(
    mail.map((one) => [Number(/pull\/(\d+) from/.exec(one)?.[1]), /Answer: I merged both/.test(one)]),
    [
      [answering[0] === 42 ? 43 : 42, false],
      [answering[0], true]
    ],
    'the bot is told of both, and the answer comes with the last'
  )
  const item = await shown()
  assert.equal(item.status, 'waiting')
  assert.deepEqual(item.yourAnswer?.answers, [{ question: 'May both parts go live?', reply: 'I merged both' }])
  assert.deepEqual([...item.merged].sort(), ['example/garden-app#42', 'example/garden-app#43'])
})

/** Merges, with `change` made while GitHub is merging: too late to hold it. */
async function mergeWhile(change: () => void) {
  const merging = merge()
  while (!ghCalls().some((call) => call.startsWith('pr merge'))) await new Promise((done) => setTimeout(done, 10))
  change()
  return merging
}
const SLOW_MERGE = { gh: `${LOGS_GH}\n${gh('sleep 0.5')}` }

test('a question the bot asks while GitHub is merging is not answered', async () => {
  await start(row(), SLOW_MERGE)
  const result = await mergeWhile(() => showsItem(7, row({ event: 'ask-2' })))
  assert.deepEqual(result, { merged: true, told: true, answered: false })
  assert.equal((await shown()).status, 'needs_you')
  assert.ok(!/Question:/.test(sentMail()[0]!))
})

test('a merge made as the bot asks anew, before the board shows it, is still said beside the new question', async () => {
  await start(row(), SLOW_MERGE)
  await mergeWhile(() => asksNow(row({ event: 'ask-2', prs: { 42: 'merged' } })))
  assert.deepEqual((await shown()).merged, ['example/garden-app#42'])
  const realNow = Date.now
  let ahead = 20_000
  Date.now = () => realNow() + ahead
  try {
    const [item] = (await worker!.request('board.load')).items
    assert.equal(item!.questionId, 'ask-2')
    assert.deepEqual(item!.merged, ['example/garden-app#42'])
    ahead = 40_000
    listItems(BOT, [row({ event: 'ask-3', prs: { 42: 'merged' } })])
    assert.deepEqual((await worker!.request('board.load')).items[0]!.merged, [])
  } finally {
    Date.now = realNow
  }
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

test('once the question is answered, a confirm left open merges nothing', async () => {
  await start(row())
  const answers = [{ question: GO_LIVE.question, reply: 'Not yet' }]
  await worker!.request('item.answer', { number: 7, bot: BOT, answers })
  assert.deepEqual(await merge(), {
    merged: false,
    reason: 'Nothing was merged: your answer to Garden Builder was sent, or is on its way'
  })
  assert.equal(sentMail().length, 1, 'the answer alone')
  assert.deepEqual((await shown()).yourAnswer?.answers, answers)
})

for (const reply of ['Not yet', 'Yes, I merged it'])
  test(`"${reply}" sent from another page while the merge runs, or once it answered, reaches nobody`, async () => {
    await start(row(), SLOW_MERGE)
    const answer = () =>
      worker!.request('item.answer', {
        number: 7,
        bot: BOT,
        asked: 'ask-1',
        answers: [{ question: GO_LIVE.question, reply }]
      })
    const during: unknown[] = []
    const merged = mergeWhile(() => void answer().then((result) => during.push(result)))
    assert.deepEqual(await merged, { merged: true, told: true, answered: true })
    assert.deepEqual(during, [
      { sent: false, reason: 'Nothing was sent: the merge you confirmed here is still under way' }
    ])
    assert.deepEqual(await answer(), {
      sent: false,
      reason: 'Nothing was sent: your merge has answered this question, and Garden Builder was told'
    })
    assert.equal(sentMail().length, 1, 'the merge alone')
    assert.ok(!/replaces/.test(sentMail()[0]!))
    assert.deepEqual((await shown()).yourAnswer?.answers, [{ question: GO_LIVE.question, reply: 'Yes, I merged it' }])
  })

test('a merge that is refused, or answers nothing, leaves the question to be answered', async () => {
  await start(row({ asks: [{ question: 'Which colour for the map?', replies: ['Green', 'Blue'] }] }))
  await staysOpen(await merge())
  const answers = [{ question: 'Which colour for the map?', reply: 'Blue' }]
  assert.deepEqual(await worker!.request('item.answer', { number: 7, bot: BOT, asked: 'ask-1', answers }), {
    sent: true
  })
  await stopWorker(worker)
  await start(row(), { gh: gh('echo "not mergeable" >&2; exit 1') })
  assert.equal((await merge()).merged, false)
  const reply = [{ question: GO_LIVE.question, reply: 'Not yet' }]
  assert.deepEqual(await worker!.request('item.answer', { number: 7, bot: BOT, asked: 'ask-1', answers: reply }), {
    sent: true
  })
})

test('an answer to another item, on its way during the merge, does not undo what the merge answered', async () => {
  const other = 'Seed Keeper'
  listBots([{ name: BOT }, { name: other }])
  asksNow(row())
  const second = { ...row({ prs: {} }, other), number: 8 }
  listItems(other, [second])
  showsItem(8, second)
  worker = await startWorker({ gh: gh(), settings: LANGUAGE })
  await worker.request('board.load')
  // the answer to item 8 takes longer to leave than the whole merge
  const cli = process.env.ORCA_CLI_COMMAND!
  const slow = `case "$*" in *'--item 8'*) sleep 1 ;; esac\ncase "$*" in\n'bot list'`
  writeFileSync(cli, readFileSync(cli, 'utf8').replace(`case "$*" in\n'bot list'`, slow))
  const answering = worker.request('item.answer', {
    number: 8,
    bot: other,
    answers: [{ question: GO_LIVE.question, reply: 'Not yet' }]
  })
  await new Promise((resolve) => setTimeout(resolve, 100))
  await merge()
  await answering
  const { items } = await worker.request('board.latest')
  assert.deepEqual(
    items.map((item) => item.status),
    ['waiting', 'waiting']
  )
})

test('a merge is said to be made even when the plugin’s store refuses to keep it', async () => {
  await start(row(), {
    results: {
      'storage.set': () => {
        throw new Error('storage full')
      }
    }
  })
  assert.deepEqual(await merge(), { merged: true, told: true, answered: true })
  assert.equal(sentMail().length, 1)
})

test('once the bot asked something new, the merge is not said again', async () => {
  await start(row())
  await merge()
  const realNow = Date.now
  let ahead = 20_000
  Date.now = () => realNow() + ahead
  try {
    listItems(BOT, [row({ event: 'ask-2', prs: { 42: 'merged' } })])
    await worker!.request('board.load')
    ahead = 40_000
    listItems(BOT, [row({ status: 'waiting', question: null, prs: { 42: 'merged' } })])
    assert.deepEqual((await worker!.request('board.load')).items[0]!.merged, [])
  } finally {
    Date.now = realNow
  }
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
  await readPrs(worker)
  await worker.request('pr.merge', { number: 7, bot: other, asked: 'ask-1', repo: REPO, pr: 42, ...SEEN })
  const { items } = await worker.request('board.latest')
  assert.deepEqual(Object.fromEntries(items.map((item) => [item.bot, item.status])), {
    [BOT]: 'needs_you',
    [other]: 'waiting'
  })
  assert.match(sentMail()[0]!, /--to bot:Lighthouse[^]*--environment NAS/)
})
