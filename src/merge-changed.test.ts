// A merge confirmed for a pull request that changed since the card was drawn, through the whole worker on
// a stand-in `orca` CLI and `gh` (src/stand-in-worker.ts): only what the person saw is ever merged.
import { afterEach, assert, test, type TestWorker } from 'orca/testing'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { readyPrs, waitingPrs } from './merge'
import {
  answersAs,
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

// the worker keeps the clock it starts with, so this one stands from before
const realNow = Date.now
let ahead = 0
Date.now = () => realNow() + ahead

let worker: TestWorker | undefined
afterEach(async () => {
  ahead = 0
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
  becomes(ITEM)
  viewsPr(VIEW)
  worker = await startWorker({ gh, settings: { language: 'en' } })
  await worker.request('board.load')
  await until(offered, 'the merge offered')
  assert.deepEqual(await offered(), SEEN)
}
const becomes = (item: object) => {
  listItems(BOT, [item])
  showsItem(7, item)
}
async function until(check: () => Promise<unknown>, what: string): Promise<void> {
  for (let tries = 0; tries < READ_TRIES; tries++) {
    if (await check()) return
    await new Promise((done) => setTimeout(done, 25))
  }
  throw new Error(`never: ${what}`)
}
const confirm = (seen: object) =>
  worker!.request('pr.merge', { number: 7, bot: BOT, repo: REPO, pr: 42, asked: 'ask-1', ...seen } as never)
const merges = () => ghCalls().filter((call) => call.startsWith('pr merge'))

test('unchanged since the card showed it, a pull request is merged at that commit', async () => {
  await start()
  assert.deepEqual(await confirm(SEEN), { merged: true, told: true, answered: true })
  assert.deepEqual(merges(), [`pr merge 42 -R ${REPO} --squash --match-head-commit a1b2c3d`])
})

test('with another base since, nothing is merged or told, and the card has what it is now to look at', async () => {
  await start()
  viewsPr({ ...VIEW, baseRefName: 'release' })
  const now = { ...SEEN, base: 'release' }
  const result = await confirm(SEEN)
  assert.ok(!result.merged && result.changed)
  assert.match(result.reason, /into release, not main/)
  assert.deepEqual(merges(), [])
  assert.deepEqual(sentMail(), [])
  // read again before the refusal is given: looking again shows no old base
  assert.deepEqual(await offered(), now)
  assert.equal((await worker!.request('board.latest')).items[0]!.status, 'needs_you')
  // confirmed anew for what it is now, it is merged
  assert.equal((await confirm(now)).merged, true)
  assert.equal(merges().length, 1)
})

const LATER = { ...SEEN, head: 'ffff999' }
const LATER_VIEW = { ...VIEW, headRefOid: LATER.head }
const NEW_COMMITS = 'Not ready yet: there are new commits since the bot asked'
/** Why the card has no Merge button. */
async function reason() {
  const { items, quality } = await worker!.request('board.latest')
  return waitingPrs(items[0]!, Object.values(quality)[0] ?? [])[0]?.why
}
/** `act` some minutes later: a pull request may be read again by then. */
function minutesOn<T>(minutes: number, act: () => Promise<T>): Promise<T> {
  ahead += minutes * 60_000
  return act()
}
const opensCard = (minutes = 2) => minutesOn(minutes, () => worker!.request('item.show', { number: 7, bot: BOT }))
const restarts = async (change: () => void = () => undefined) => {
  const storage = JSON.parse(JSON.stringify(worker!.host.data().storage))
  await stopWorker(worker)
  change()
  worker = await startWorker({ gh: GH, storage, settings: { language: 'en' } })
  await worker.request('board.load')
}

test('a commit pushed after the bot asked is not ready: no button, why, and no merge even when it is asked for', async () => {
  await start()
  viewsPr(LATER_VIEW)
  await opensCard()
  await until(async () => (await reason()) === 'commits', 'the new commits said')
  assert.equal(await offered(), undefined)
  assert.deepEqual(await confirm(LATER), { merged: false, reason: NEW_COMMITS })
  assert.deepEqual(merges(), [])
  assert.deepEqual(sentMail(), [])
  // the commit it was asked about is back: nothing else was ever reviewed
  viewsPr(VIEW)
  await opensCard()
  await until(offered, 'the merge offered again')
  assert.deepEqual(await offered(), SEEN)
})

test('a commit that lands between the card and the press is refused, and is not offered in its place', async () => {
  await start()
  viewsPr(LATER_VIEW)
  const result = await confirm(SEEN)
  assert.ok(!result.merged && result.changed)
  assert.match(result.reason, /It has new commits\./)
  assert.equal(await offered(), undefined)
  assert.equal(await reason(), 'commits')
  assert.equal((await confirm(LATER)).merged, false)
  assert.deepEqual(merges(), [])
  assert.deepEqual(sentMail(), [])
})

test('the commit the bot asked about is remembered over a restart', async () => {
  await start()
  await restarts(() => viewsPr(LATER_VIEW))
  await until(async () => (await reason()) === 'commits', 'the new commits said')
  assert.deepEqual(await confirm(LATER), { merged: false, reason: NEW_COMMITS })
  await restarts()
  await until(async () => (await reason()) === 'commits', 'the new commits said again')
  assert.equal(await offered(), undefined)
  await restarts(() => viewsPr(VIEW))
  await until(offered, 'the merge offered')
  assert.equal((await confirm(SEEN)).merged, true)
})

test('a new question starts again with the commit of its moment', async () => {
  await start()
  viewsPr(LATER_VIEW)
  await opensCard()
  await until(async () => (await reason()) === 'commits', 'the new commits said')
  becomes({ ...ITEM, question: { ...ITEM.question, eventId: 'ask-2' } })
  await minutesOn(1, () => worker!.request('board.load'))
  await until(offered, 'the merge offered')
  assert.deepEqual(await offered(), LATER)
  assert.equal((await confirm({ ...LATER, asked: 'ask-2' })).merged, true)
  assert.deepEqual(merges(), [`pr merge 42 -R ${REPO} --squash --match-head-commit ffff999`])
})

test('a new question waits for a read of its own: the commit of an older read is never taken for the one it is about', async () => {
  const held = GH.replace(`'pr view')`, `'pr view') while [ -f "$HOME/hold" ]; do sleep 0.05; done;`)
  await start(held)
  const hold = join(process.env.HOME!, 'hold')
  writeFileSync(hold, '')
  try {
    viewsPr(LATER_VIEW)
    becomes({ ...ITEM, question: { ...ITEM.question, eventId: 'ask-2' } })
    await minutesOn(1, () => worker!.request('board.load'))
    assert.equal(await offered(), undefined)
    assert.equal(await reason(), 'checking')
    assert.equal((await confirm({ ...SEEN, asked: 'ask-2' })).merged, false)
  } finally {
    rmSync(hold)
  }
  await until(offered, 'the merge offered')
  assert.deepEqual(await offered(), LATER)
})

test('while what was stored of the commits cannot be read, nothing is offered or merged on trust', async () => {
  await start()
  const storage = JSON.parse(JSON.stringify(worker!.host.data().storage))
  await stopWorker(worker)
  viewsPr(LATER_VIEW)
  let broken = true
  worker = await startWorker({
    gh: GH,
    settings: { language: 'en' },
    results: {
      'storage.get': ({ key }: { key: string }) => {
        if (broken && key === 'askedCommits') throw new Error('storage is locked')
        return { value: storage[key] ?? null }
      }
    } as never
  })
  await worker.request('board.load')
  await until(async () => ghCalls().some((call) => call.startsWith('pr view')), 'the pull request read')
  await new Promise((done) => setTimeout(done, 300))
  assert.equal(await offered(), undefined)
  assert.equal(await reason(), 'checking')
  assert.equal((await confirm(LATER)).merged, false)
  broken = false
  await minutesOn(1, () => worker!.request('board.load'))
  assert.equal(await reason(), 'commits')
})

test('a merge names the question it was pressed on: another one asked since merges nothing', async () => {
  await start()
  becomes({ ...ITEM, question: { ...ITEM.question, eventId: 'ask-2' } })
  await minutesOn(1, () => worker!.request('board.load'))
  await until(offered, 'the merge offered for the new question')
  for (const asked of ['ask-1', null])
    assert.deepEqual(await confirm({ ...SEEN, asked }), {
      merged: false,
      reason: 'Nothing was merged: Garden Builder has asked something else since'
    })
  assert.deepEqual(merges(), [])
  assert.deepEqual(sentMail(), [])
  assert.equal((await confirm({ ...SEEN, asked: 'ask-2' })).merged, true)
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
