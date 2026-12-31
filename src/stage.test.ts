import { assert, test } from 'orca/testing'
import type { PrProgress, Progress } from './protocol'
import { firstWords, progressOf, stageOf } from './stage'
import { item } from './test-fixtures'

const pr = (fields: Partial<PrProgress> = {}): PrProgress => ({
  state: 'open',
  checks: 'success',
  changesRequested: false,
  ...fields
})
const NOTHING: Progress = { prs: [], workerRunning: false, pageLinked: false, wakesAt: [] }
const stage = (
  progress: Partial<Progress>,
  status: 'needs_you' | 'waiting' = 'needs_you',
  waitsOn: string | null = null
) => stageOf({ status, waitsOn, answeredAt: null, progress: { ...NOTHING, ...progress } }, false)

test('every linked pull request merged reads Merged, a closed one aside', () => {
  assert.deepEqual(stage({ prs: [pr({ state: 'merged' }), pr({ state: 'merged', checks: 'failure' })] }), {
    kind: 'merged',
    note: null
  })
  assert.equal(stage({ prs: [pr({ state: 'merged' }), pr({ state: 'closed' })] }).kind, 'merged')
})

test('failed checks or changes asked for on an unmerged pull request read Fix needed, before anything else', () => {
  assert.equal(stage({ prs: [pr({ checks: 'failure' }), pr()] }).kind, 'fix_needed')
  assert.equal(stage({ prs: [pr({ changesRequested: true })] }).kind, 'fix_needed')
  assert.equal(stage({ prs: [pr({ state: 'draft', checks: 'failure' })] }).kind, 'fix_needed')
  assert.equal(
    stage({ prs: [pr({ state: 'merged' }), pr({ checks: 'failure' })], workerRunning: true }).kind,
    'fix_needed'
  )
})

test('an open pull request out of draft whose checks passed only reads open: whether it can be merged is its bot’s to say; no checks at all count as passed', () => {
  assert.equal(stage({ prs: [pr()] }).kind, 'pr_open')
  assert.equal(stage({ prs: [pr({ checks: 'neutral' })] }).kind, 'pr_open')
  assert.equal(stage({ prs: [pr(), pr({ state: 'merged' })] }).kind, 'pr_open')
})

test('one ready to merge by the rule reads so, whatever Orca last saw of its pull requests', () => {
  for (const checks of ['success', 'pending', 'failure'] as const) {
    const progress = { ...NOTHING, prs: [pr({ checks })] }
    assert.equal(
      stageOf({ status: 'needs_you', waitsOn: null, answeredAt: null, progress }, true).kind,
      'ready_to_merge'
    )
  }
})

test('checks not finished, or a draft, read Checks running; the pull request furthest behind sets the badge', () => {
  assert.equal(stage({ prs: [pr({ checks: 'pending' })] }).kind, 'checks_running')
  assert.equal(stage({ prs: [pr({ checks: null })] }).kind, 'checks_running')
  assert.equal(stage({ prs: [pr({ state: 'draft' })] }).kind, 'checks_running')
  assert.equal(stage({ prs: [pr(), pr({ state: 'draft' }), pr({ state: 'merged' })] }).kind, 'checks_running')
})

test('a running worker with no pull request reads Being built, and wins over a linked page', () => {
  assert.equal(stage({ workerRunning: true, pageLinked: true }).kind, 'being_built')
  assert.equal(stage({ workerRunning: true, prs: [pr({ state: 'closed' })] }).kind, 'being_built')
})

test('a linked page with no pull request or running worker reads Mockup ready', () => {
  assert.equal(stage({ pageLinked: true }, 'waiting', 'Les nouveaux disques').kind, 'mockup_ready')
})

test('a waiting item carries the first words of its note, and reads plain Waiting without one', () => {
  assert.deepEqual(stage({}, 'waiting', 'New drives arrive Friday.'), { kind: 'waiting', note: 'New drives arrive' })
  assert.deepEqual(stage({}, 'waiting', null), { kind: 'waiting', note: null })
})

test('an ask you answered keeps the badge it had, not the Waiting the panel shows while its bot reads', () => {
  const answered = {
    status: 'waiting' as const,
    waitsOn: 'Seed Keeper to read your answer',
    answeredAt: 1,
    progress: NOTHING
  }
  assert.deepEqual(stageOf(answered, false), { kind: 'not_started', note: null })
  assert.equal(stageOf({ ...answered, progress: { ...NOTHING, pageLinked: true } }, false).kind, 'mockup_ready')
})

test('none of the above reads Not started', () => {
  assert.deepEqual(stage({}), { kind: 'not_started', note: null })
})

test('the first words of a note: three at most, without trailing punctuation or a line break', () => {
  assert.equal(firstWords('Checks, then a reply from Dana'), 'Checks, then')
  assert.equal(firstWords('A delivery.'), 'A delivery')
  assert.equal(firstWords('  On review —\nthen more'), 'On review')
  assert.equal(firstWords('   '), null)
  // a note that opens by saying it waits starts at what it waits on, and never ends on a filler word
  assert.equal(firstWords("Waits on tonight's 3:30 run"), "tonight's 3:30 run")
  assert.equal(firstWords('Waiting for the new drives'), 'the new drives')
  assert.equal(firstWords('Parts A and B deployed'), 'Parts A')
  assert.equal(firstWords("Tyler's sign-off of the overview"), "Tyler's sign-off")
})

test("Orca's links give the pull requests, the worker's own included once, a running worker and a linked page", () => {
  const progress = progressOf([
    {
      kind: 'pr',
      ref: 'acme/app#12',
      pr: { shown: true, ref: 'acme/app#12', state: 'open', checks: 'failure', review: 'CHANGES_REQUESTED' }
    },
    // Orca has not checked it yet: its state is unknown, so it cannot set the badge
    { kind: 'pr', ref: 'acme/app#13', pr: null },
    {
      kind: 'dispatch',
      ref: 'ctx_1',
      state: 'working',
      pr: { shown: true, ref: 'acme/app#12', state: 'open', checks: 'failure', review: null }
    },
    {
      kind: 'dispatch',
      ref: 'ctx_2',
      state: 'completed',
      pr: { shown: true, ref: 'acme/web#7', state: 'draft', checks: 'neutral', review: 'APPROVED' }
    },
    { kind: 'dispatch', ref: 'ctx_3', state: 'completed', pr: { shown: false, reason: 'server' } },
    { kind: 'url', ref: 'https://claude.ai/artifact/abc' },
    { kind: 'automation', ref: 'a1', active: true, wakesAt: 1_800_000_000_000 },
    { kind: 'file', ref: '/tmp/notes.md' }
  ])
  assert.deepEqual(progress, {
    prs: [
      { link: { repo: 'acme/app', number: 12 }, state: 'open', checks: 'failure', changesRequested: true },
      { link: { repo: 'acme/web', number: 7 }, state: 'draft', checks: 'neutral', changesRequested: false }
    ],
    workerRunning: true,
    pageLinked: true,
    wakesAt: [1_800_000_000_000]
  })
})

test('only an active wait or automation with a wake-up time gives one', () => {
  const wakes = (links: unknown[]) => progressOf(links).wakesAt
  // a wait is deleted once it has run: Orca then reads it inactive, with no time
  assert.deepEqual(wakes([{ kind: 'automation', ref: 'a1', active: false }]), [])
  // one waiting on an event with no deadline has no time either
  assert.deepEqual(wakes([{ kind: 'automation', ref: 'a2', active: true }]), [])
  assert.deepEqual(wakes([{ kind: 'automation', ref: 'a3', active: false, wakesAt: 5 }]), [])
  assert.deepEqual(wakes([{ kind: 'automation', ref: 'a4', active: true, wakesAt: 'soon' }]), [])
  assert.deepEqual(
    wakes([
      { kind: 'automation', ref: 'a5', active: true, wakesAt: 7 },
      { kind: 'automation', ref: 'a6', active: true, wakesAt: 3 }
    ]),
    [7, 3]
  )
})

test('a worker only queued or settled is not running, and a GitHub issue is no published page', () => {
  assert.deepEqual(
    progressOf([
      { kind: 'dispatch', ref: 'ctx_1', state: 'completed', pr: null },
      { kind: 'dispatch', ref: 'ctx_2', state: 'failed', pr: null },
      { kind: 'url', ref: 'https://github.com/acme/app/issues/4', issue: { title: 'Bug', state: 'open' } }
    ]),
    NOTHING
  )
  assert.equal(progressOf([{ kind: 'dispatch', ref: 'ctx_1', state: 'dispatched' }]).workerRunning, true)
  assert.deepEqual(progressOf(undefined), NOTHING)
  assert.deepEqual(progressOf([null, 'pr', { kind: 'pr', pr: { state: 'weird' } }]), NOTHING)
})

test('an answer with no reply yet sets no badge of its own: the Stalled group says it', () => {
  const answered = item({
    number: 1,
    status: 'waiting',
    progress: { ...NOTHING, prs: [pr({ checks: 'failure' })] },
    yourAnswer: { at: 0, answers: [], asked: 'q1', noReply: true }
  })
  assert.equal(stageOf(answered, false).kind, 'fix_needed')
})
