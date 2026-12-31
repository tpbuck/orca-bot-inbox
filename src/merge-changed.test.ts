// A merge confirmed for a pull request that changed since the card was drawn, through the whole worker on
// a stand-in `orca` CLI and `gh` (src/stand-in-worker.ts): only what the person saw is ever merged.
import { afterEach, assert, test, type TestWorker } from 'orca/testing'
import { readyPrs } from './merge'
import {
  answersAs,
  ghCalls,
  listBots,
  listItems,
  LOGS_GH,
  sentMail,
  showsItem,
  startWorker,
  stopWorker,
  viewsPr,
  VIEWS_PR
} from './stand-in-worker'

const BOT = 'Garden Builder'
const REPO = 'example/garden-app'
const SEEN = { head: 'a1b2c3d', base: 'main' }
const START = Date.now()
const ITEM = {
  number: 7,
  uid: 'uid-7',
  status: 'needs_you',
  title: 'Bed map',
  createdAt: START - 60_000,
  lastActivityAt: START - 60_000,
  question: {
    eventId: 'ask-1',
    text: `Ready to merge: https://github.com/${REPO}/pull/42`,
    decisions: [{ question: 'May it go live?', replies: [{ label: 'I merged it' }] }]
  },
  links: [{ kind: 'pr', ref: `${REPO}#42`, pr: { state: 'open', title: 'Bed map' } }],
  owner: { name: BOT }
}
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

let worker: TestWorker | undefined
afterEach(async () => {
  await stopWorker(worker)
  worker = undefined
})

/** What the card has to merge now: the commit and base a press on its button keeps. */
async function offered() {
  const { items, quality } = await worker!.request('board.latest')
  const [pr] = readyPrs(items[0]!, Object.values(quality)[0])
  return pr && { head: pr.head, base: pr.base }
}
/** The worker started on one item, once the card offers its merge. */
async function start(gh = GH): Promise<void> {
  listBots([{ name: BOT }])
  listItems(BOT, [ITEM])
  showsItem(7, ITEM)
  viewsPr(VIEW)
  worker = await startWorker({ gh, settings: { language: 'en' } })
  await worker.request('board.load')
  for (let tries = 0; tries < 120 && !(await offered()); tries++) await new Promise((done) => setTimeout(done, 25))
  assert.deepEqual(await offered(), SEEN)
}
const confirm = (seen: object) =>
  worker!.request('pr.merge', { number: 7, bot: BOT, repo: REPO, pr: 42, ...seen } as never)
const merges = () => ghCalls().filter((call) => call.startsWith('pr merge'))

test('unchanged since the card showed it, a pull request is merged at that commit', async () => {
  await start()
  assert.deepEqual(await confirm(SEEN), { merged: true, told: true, answered: true })
  assert.deepEqual(merges(), [`pr merge 42 -R ${REPO} --squash --match-head-commit a1b2c3d`])
})

for (const [what, change, reason, now] of [
  ['a new commit', { headRefOid: 'ffff999' }, /It has new commits\./, { ...SEEN, head: 'ffff999' }],
  ['another base', { baseRefName: 'release' }, /into release, not main/, { ...SEEN, base: 'release' }]
] as const)
  test(`with ${what} since, nothing is merged or told, and the card has what it is now to look at`, async () => {
    await start()
    viewsPr({ ...VIEW, ...change })
    const result = await confirm(SEEN)
    assert.ok(!result.merged && result.changed)
    assert.match(result.reason, reason)
    assert.deepEqual(merges(), [])
    assert.deepEqual(sentMail(), [])
    // read again before the refusal is given: looking again shows no old commit
    assert.deepEqual(await offered(), now)
    assert.equal((await worker!.request('board.latest')).items[0]!.status, 'needs_you')
    // confirmed anew for what it is now, it is merged
    assert.equal((await confirm(now)).merged, true)
    assert.equal(merges().length, 1)
  })

test('a confirm that names no commit or no base is refused, never merged on trust', async () => {
  await start()
  for (const seen of [{}, { head: SEEN.head }, { base: SEEN.base }, { head: '', base: '' }]) {
    const result = await confirm(seen)
    assert.equal(result.merged, false, JSON.stringify(seen))
  }
  assert.deepEqual(merges(), [])
  assert.deepEqual(sentMail(), [])
})

for (const [what, view, reason] of [
  ['a draft', { isDraft: true }, 'Not ready yet: it is a draft'],
  ['in conflict', { mergeable: 'CONFLICTING' }, 'Not ready yet: it conflicts with its base'],
  [
    'with a failed check',
    { statusCheckRollup: [{ __typename: 'CheckRun', name: 'test', status: 'COMPLETED', conclusion: 'FAILURE' }] },
    'Not ready yet: a check failed'
  ]
] as const)
  test(`${what} by the time of the press, it is not merged, and the card offers it no more`, async () => {
    await start()
    viewsPr({ ...VIEW, ...view })
    assert.deepEqual(await confirm(SEEN), { merged: false, reason })
    assert.deepEqual(merges(), [])
    assert.deepEqual(sentMail(), [])
    assert.equal(await offered(), undefined)
  })

test('once its bot asks something else without calling it ready, the press merges nothing', async () => {
  await start()
  const held = {
    ...ITEM,
    question: { eventId: 'ask-2', text: 'It is on hold.', decisions: [{ question: 'Wait for the beds?' }] }
  }
  listItems(BOT, [held])
  showsItem(7, held)
  const before = ghCalls().length
  assert.deepEqual(await confirm(SEEN), {
    merged: false,
    reason: 'Nothing was merged: Garden Builder no longer says that it is ready to merge'
  })
  assert.equal(
    ghCalls()
      .slice(before)
      .filter((call) => !call.startsWith('pr view')).length,
    0
  )
  assert.deepEqual(merges(), [])
  // the card catches up without waiting for the next read
  for (let tries = 0; tries < 120 && (await offered()); tries++) await new Promise((done) => setTimeout(done, 25))
  assert.equal(await offered(), undefined)
})

/** GitHub takes a moment over what a merge asks it first: time for the item to change after the press. */
const SLOW_GH = GH.replace(`'repo view')`, `'repo view') sleep 0.6;`)
const CONFIRMED_ANSWER = { number: 7, bot: BOT, answers: [{ question: 'May it go live?', reply: 'Not yet' }] }
/** What the item becomes, from the moment the press has GitHub at work. */
async function confirmWhile(change: () => void | Promise<unknown>) {
  const merge = confirm(SEEN)
  while (!ghCalls().some((call) => call.startsWith('repo view'))) await new Promise((done) => setTimeout(done, 10))
  await change()
  return merge
}
const becomes = (item: object) => {
  listItems(BOT, [item])
  showsItem(7, item)
}

for (const [what, item, reason] of [
  [
    'its bot takes it back to work',
    { ...ITEM, status: 'in_progress', question: null },
    'Nothing was merged: Garden Builder no longer says that it is ready to merge'
  ],
  [
    'its bot asks on without the line',
    { ...ITEM, question: { ...ITEM.question, eventId: 'ask-2', text: 'On hold.' } },
    'Nothing was merged: Garden Builder no longer says that it is ready to merge'
  ],
  [
    'its bot asks something else, with the line',
    { ...ITEM, question: { ...ITEM.question, eventId: 'ask-2' } },
    'Nothing was merged: Garden Builder has asked something else since'
  ]
] as const)
  test(`when ${what} while GitHub is still being asked, the press merges nothing`, async () => {
    await start(SLOW_GH)
    assert.deepEqual(await confirmWhile(() => becomes(item)), { merged: false, reason })
    assert.deepEqual(merges(), [])
    assert.deepEqual(sentMail(), [])
  })

test('when the item closes, or cannot be read, while GitHub is still being asked, the press merges nothing', async () => {
  await start(SLOW_GH)
  const closed = await confirmWhile(() => becomes({ ...ITEM, status: 'done', question: null }))
  assert.equal(closed.merged, false)
  assert.deepEqual(merges(), [])
  await stopWorker(worker)
  await start(SLOW_GH)
  const unread = await confirmWhile(() =>
    answersAs('case "$*" in *"item show"*) echo "Orca is busy" >&2; exit 1 ;; esac')
  )
  assert.ok(!unread.merged)
  assert.match(unread.reason, /^Nothing was merged: the item can't be read again on this computer/)
  assert.deepEqual(merges(), [])
})

test('an answer given while GitHub is still being asked holds the merge, sent already or on its way', async () => {
  const reason = 'Nothing was merged: your answer to Garden Builder was sent, or is on its way'
  await start(SLOW_GH)
  const sent = await confirmWhile(() => worker!.request('item.answer', CONFIRMED_ANSWER))
  assert.deepEqual(sent, { merged: false, reason })
  assert.deepEqual(merges(), [])
  assert.equal(sentMail().length, 1, 'the bot has the one answer')
  await stopWorker(worker)
  await start(SLOW_GH)
  answersAs('case "$*" in *send*) sleep 1.5 ;; esac')
  let answering: Promise<unknown> | undefined
  const leaving = await confirmWhile(() => {
    answering = worker!.request('item.answer', CONFIRMED_ANSWER)
  })
  assert.deepEqual(leaving, { merged: false, reason })
  await answering
  assert.deepEqual(merges(), [])
  assert.equal(sentMail().length, 1)
})

test('an answer on its way at the press holds the merge before GitHub is asked anything', async () => {
  await start()
  answersAs('case "$*" in *send*) sleep 0.5 ;; esac')
  const before = ghCalls().length
  const answering = worker!.request('item.answer', CONFIRMED_ANSWER)
  assert.deepEqual(await confirm(SEEN), {
    merged: false,
    reason: 'Nothing was merged: your answer to Garden Builder was sent, or is on its way'
  })
  await answering
  assert.deepEqual(
    ghCalls()
      .slice(before)
      .filter((call) => !call.startsWith('pr view')),
    []
  )
  assert.equal(sentMail().length, 1)
})
