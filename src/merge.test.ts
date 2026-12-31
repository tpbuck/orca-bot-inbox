import { assert, test } from 'orca/testing'
import { mergeablePrs, mergeAnswer, notReady, readyPrs, saysMerged, waitingPrs } from './merge'
import type { BotItem, LinkedPr, PrCheck, PrQuality } from './protocol'
import { item } from './test-fixtures'

const linked = (number: number, fields: Partial<LinkedPr> = {}): LinkedPr => ({
  repo: 'example/garden-app',
  number,
  url: `https://github.com/example/garden-app/pull/${number}`,
  title: `Seed tray ${number}`,
  state: 'open',
  checks: 'success',
  ...fields
})

const passed: PrCheck[] = [
  { name: 'test', state: 'pass' },
  { name: 'docs', state: 'skipped' }
]

const ready = (number: number, fields: Partial<PrQuality> = {}): PrQuality =>
  ({
    repo: 'example/garden-app',
    number,
    state: 'none',
    checks: passed,
    merge: { base: 'main', head: 'a1b2c3d', mergeable: 'MERGEABLE', changesRequested: false },
    ...fields
  }) as PrQuality

test('an open pull request, mergeable, its checks passed and no change asked, is ready to merge', () => {
  assert.equal(notReady(ready(42)), null)
  assert.deepEqual(mergeablePrs([linked(42)], [ready(42)]), [
    {
      repo: 'example/garden-app',
      number: 42,
      url: 'https://github.com/example/garden-app/pull/42',
      title: 'Seed tray 42',
      base: 'main',
      head: 'a1b2c3d',
      passed: true
    }
  ])
})

/** An item that links these pull requests, whose question says that they can all be merged now. */
const saying = (prs: LinkedPr[], fields: Partial<BotItem> = {}) =>
  item({
    number: 7,
    prs,
    questionId: 'q7',
    question: 'Merge?',
    saidReady: prs.map((pr) => `${pr.repo}#${pr.number}`),
    ...fields
  })
const numbersOf = (prs: readonly { number: number }[]) => prs.map((pr) => pr.number)

test('ready takes all three: a question open to you, its bot saying so of this pull request, and GitHub agreeing', () => {
  const both = [linked(42), linked(43)]
  const read = [ready(42), ready(43)]
  assert.deepEqual(numbersOf(readyPrs(saying(both), read)), [42, 43])
  // said of one alone, whatever case its address is written in
  assert.deepEqual(numbersOf(readyPrs(saying(both, { saidReady: ['Example/Garden-App#43'] }), read)), [43])
  assert.deepEqual(readyPrs(saying(both, { saidReady: [] }), read), [], 'GitHub alone does not make it ready')
  // answered from the panel, an item waits on its bot
  for (const status of ['in_progress', 'waiting', 'planned'] as const) {
    assert.deepEqual(readyPrs(saying(both, { status }), read), [], status)
    assert.deepEqual(waitingPrs(saying(both, { status }), [ready(42, { state: 'draft' })]), [], status)
  }
  assert.deepEqual(
    readyPrs(saying(both), [ready(42, { state: 'draft' }), ready(43)]).map((pr) => pr.number),
    [43]
  )
  assert.deepEqual(numbersOf(readyPrs(saying(both, { merged: ['example/garden-app#42'] }), read)), [43])
})

test('one its bot says is ready and GitHub does not says why; of the others nothing is said', () => {
  const failed = ready(42, { checks: [{ name: 'links', state: 'fail' }] })
  const reading: PrQuality = { repo: 'example/garden-app', number: 44, state: 'reading' }
  const why = (one: BotItem, read: PrQuality[]) => waitingPrs(one, read).map(({ pr, why }) => [pr.number, why])
  assert.deepEqual(why(saying([linked(42), linked(43), linked(44)]), [failed, ready(43), reading]), [
    [42, 'checks'],
    [44, 'checking']
  ])
  assert.deepEqual(why(saying([linked(42)], { saidReady: [] }), [failed]), [])
  assert.deepEqual(why(saying([linked(42)]), []), [[42, 'checking']], 'not read yet')
  // GitHub is not asked about one that is over, and the line would be wrong of it
  assert.deepEqual(why(saying([linked(42, { state: 'merged' }), linked(43, { state: 'closed' })]), []), [
    [42, 'merged'],
    [43, 'closed']
  ])
  assert.deepEqual(why(saying([linked(42)], { merged: ['example/garden-app#42'] }), [failed]), [], 'merged from here')
})

test('a pull request whose head runs no check is ready, and so is one measured by the factory', () => {
  assert.equal(notReady(ready(42, { checks: [] })), null)
  assert.equal(notReady(ready(42, { state: 'measured', head: 'a1b2c3d', metrics: [] } as Partial<PrQuality>)), null)
})

test('a pull request whose quality could not be read is judged on its checks and what GitHub says of merging it', () => {
  const failed = { state: 'failed', reason: 'HTTP 502' } as Partial<PrQuality>
  const { merge } = ready(42)
  assert.equal(notReady(ready(42, failed)), null)
  assert.equal(notReady(ready(42, { ...failed, checks: [{ name: 'lint', state: 'fail' }] })), 'checks')
  assert.equal(notReady(ready(42, { ...failed, merge: { ...merge!, mergeable: 'CONFLICTING' } })), 'conflict')
  assert.equal(notReady(ready(42, { ...failed, merge: { ...merge!, mergeable: 'UNKNOWN' } })), 'unknown')
  assert.equal(notReady(ready(42, { ...failed, merge: { ...merge!, changesRequested: true } })), 'changes')
})

test('each pull request not ready to merge is left out, with why', () => {
  const base = ready(42).merge!
  const cases: [string, PrQuality, ReturnType<typeof notReady>][] = [
    ['a draft', ready(42, { state: 'draft' }), 'draft'],
    ['in conflict with its base', ready(42, { merge: { ...base, mergeable: 'CONFLICTING' } }), 'conflict'],
    ['not yet weighed by GitHub', ready(42, { merge: { ...base, mergeable: 'UNKNOWN' } }), 'unknown'],
    ['with a failed check', ready(42, { checks: [...passed, { name: 'lint', state: 'fail' }] }), 'checks'],
    ['with a check still running', ready(42, { checks: [...passed, { name: 'lint', state: 'running' }] }), 'running'],
    [
      'with a failed check and one still running',
      ready(42, {
        checks: [
          { name: 'lint', state: 'running' },
          { name: 'test', state: 'fail' }
        ]
      }),
      'checks'
    ],
    ['whose quality workflow runs, with no check listed yet', ready(42, { state: 'running', checks: [] }), 'running'],
    ['with a cancelled check', ready(42, { checks: [{ name: 'lint', state: 'cancelled' }] }), 'cancelled'],
    ['whose review asks for changes', ready(42, { merge: { ...base, changesRequested: true } }), 'changes'],
    ['whose checks were not read', ready(42, { checks: undefined }), 'unread'],
    ['with no last commit read', ready(42, { merge: { ...base, head: '' } }), 'unread'],
    ['not read for merging', ready(42, { merge: undefined }), 'unread'],
    ['still being read', { repo: 'example/garden-app', number: 42, state: 'reading' }, 'checking'],
    [
      'GitHub is asked again about',
      ready(42, { merge: { ...base, mergeable: 'UNKNOWN' }, checking: true }),
      'checking'
    ],
    [
      'that could not be read',
      { repo: 'example/garden-app', number: 42, state: 'failed', reason: 'HTTP 502' },
      'unread'
    ]
  ]
  for (const [name, quality, why] of cases) {
    assert.equal(notReady(quality), why, name)
    assert.deepEqual(mergeablePrs([linked(42)], [quality]), [], name)
  }
})

test('GitHub’s last read decides, whatever Orca saw or did not; one Orca saw merged or closed is never offered', () => {
  for (const state of ['open', 'draft', null] as const)
    assert.equal(mergeablePrs([linked(42, { state })], [ready(42)]).length, 1, String(state))
  for (const state of ['merged', 'closed'] as const)
    assert.deepEqual(mergeablePrs([linked(42, { state })], [ready(42)]), [], state)
})

test('a linked pull request the worker did not read is not offered', () => {
  assert.deepEqual(mergeablePrs([linked(42)], []), [])
  assert.deepEqual(mergeablePrs([linked(42)], [ready(7)]), [])
})

test('an item linking several ready pull requests offers each, matched whatever case its repo is written in', () => {
  const other = linked(7, { repo: 'example/seed-api', url: 'https://github.com/example/seed-api/pull/7' })
  const found = mergeablePrs(
    [linked(42), other, linked(43)],
    [ready(42), { ...ready(7), repo: 'Example/Seed-API' }, ready(43, { state: 'draft' })]
  )
  assert.deepEqual(
    found.map((pr) => `${pr.repo}#${pr.number}`),
    ['example/garden-app#42', 'example/seed-api#7']
  )
})

test('only a reply that says the merge is made, and nothing more, says merged', () => {
  for (const reply of [
    'I merged it',
    'Yes, I merged it',
    'yes I’ve merged it.',
    'Merge it',
    'Yes, merge',
    'I merged both',
    "Je l'ai fusionnée",
    '병합했습니다'
  ])
    assert.ok(saysMerged(reply), reply)
  for (const reply of [
    'Not yet',
    'Yes',
    'I merged it, not planted yet',
    'Merge it and plant it',
    'Do not merge it',
    'I will merge it',
    'Merge it tomorrow',
    'Yes, all three'
  ])
    assert.ok(!saysMerged(reply), reply)
})

test('a merge answers one question that offers one such reply, with no pull request left to merge', () => {
  const ask = (...replies: string[]) => ({ question: 'May it go live?', replies })
  const live = ask('I merged it', 'Not yet')
  const pr = (state: 'merged' | 'closed' | 'open', number = 42) => ({ repo: 'example/garden-app', number, state })
  assert.deepEqual(mergeAnswer([live], [pr('merged')]), { question: 'May it go live?', reply: 'I merged it' })
  assert.ok(mergeAnswer([live], [pr('closed', 41), pr('merged')]))
  assert.equal(mergeAnswer([live], [pr('merged'), pr('open', 43)]), null)
  assert.equal(mergeAnswer([live, live], [pr('merged')]), null)
  assert.equal(mergeAnswer([], [pr('merged')]), null)
  assert.equal(mergeAnswer([ask('Yes', 'No')], [pr('merged')]), null)
  // one of several answers is not the whole answer
  assert.equal(mergeAnswer([{ ...live, several: true }], [pr('merged')]), null)
  // two ways to say it: which one is the person's to say
  assert.equal(mergeAnswer([ask('I merged it', 'I just merged it')], [pr('merged')]), null)
  // "both" is not said of one, nor of one merged and one closed
  assert.equal(mergeAnswer([ask('I merged both')], [pr('merged')]), null)
  assert.equal(mergeAnswer([ask('I merged both')], [pr('merged'), pr('closed', 43)]), null)
  assert.ok(mergeAnswer([ask('I merged both')], [pr('merged'), pr('merged', 43)]))
  // a question that names another pull request, or an item, is not known to be about this one
  const about = (question: string, reply: string) => mergeAnswer([{ question, replies: [reply, 'No'] }], [pr('merged')])
  assert.equal(about('Did you merge example/seed-api#42 yet?', 'I merged it'), null)
  assert.equal(about('Is #7 in?', 'I merged it'), null)
  assert.equal(about('Is https://github.com/example/garden-app/pull/7 in?', 'I merged it'), null)
  assert.ok(about('Is example/garden-app#42 in?', 'I merged it'))
  assert.ok(about('Is https://github.com/example/garden-app/pull/42 in?', 'I merged it'))
  // "Merge it" may be said of anything: only of a question that speaks of a pull request
  assert.equal(about('The two planting lists overlap. Keep both?', 'Merge'), null)
  assert.equal(about('The two planting lists overlap. Keep both?', 'Merge it'), null)
  assert.ok(about('The pull request is ready. Merge it?', 'Merge it'))
  assert.ok(about('May #42 go live?', 'Yes, merge it'))
})

/** What the merge of these numbers answers to the question, on an item that links only them. */
const answered = (question: string, reply = 'I merged it', numbers = [42]) =>
  mergeAnswer(
    [{ question, replies: [reply, 'Not yet'] }],
    numbers.map((number) => ({ repo: 'example/garden-app', number, state: 'merged' as const }))
  )

test('a merge answers no question that points at another pull request', () => {
  for (const question of [
    // another number beside what a pull request is called
    'Merge PR 43?',
    'Did you merge pull request 43?',
    'Did you merge pull request no. 43?',
    'Is PR-43 in?',
    'Did you merge GH-43?',
    'Merge the seed list update (pull request 43) into main?',
    'As-tu fusionné la PR 43 ?',
    'PR 43을 병합했나요?',
    'Did you merge 43?',
    // after a "#", or in a link
    'Is #43 in?',
    'Merge the bed map (#43)?',
    'Did you merge garden-app#43?',
    'Is https://github.com/example/garden-app/pull/43 in?',
    // beside the one merged
    'Are PRs 42 and 43 in?',
    'Are #42 and 43 in?',
    'Are PRs 42/43 in?',
    'Merge PRs 42 + 43?',
    'Merge PR 42 plus 43?',
    'Merge PRs 42, 43 and 44 into main?',
    'Merge PR #42 (libfoo 1.8.1), then #43?',
    // in another repository, also under the same number
    'Did you merge seed-api 43?',
    'Did you merge seed-api 42?',
    'Did you merge seed-api #42?',
    'Did you merge seed-api#42?',
    'Did you merge example/seed-api PR 42?',
    'Did you merge PR 42 of seed-api?',
    'Is github.com/example/seed-api/pull/42 in?',
    'Merge PR 42 (the same fix as seed-api 7)?'
  ])
    assert.equal(answered(question), null, question)
  assert.equal(answered('Merge PR 43?', 'Merge it'), null)
})

test('a merge answers a question that names the one merged, or none by number, however it describes it', () => {
  for (const question of [
    // described, not numbered
    'Are the small fixes ready to merge?',
    'May the bed map go live?',
    'Did you merge the docs change?',
    'Did you merge the docs PR?',
    'Is the pull request for the docs in?',
    'Merge the page-width browser test on pull requests into main?',
    'Merge the change that makes sowing runs go one at a time, before your other merges?',
    '문서 PR을 병합했나요?',
    // numbers that count, date or version something
    'Are the 3 small fixes ready?',
    'Merge 3 small fixes?',
    'Merge the fix that adds the 94 large beds to the list?',
    'Merge the libfoo 1.3.1 upgrade?',
    'Merge the seed-parser 1.3.1 upgrade?',
    'Merge the seed-parser 3 upgrade?',
    'Merge the review rule (2 days, 75%) before January 2?',
    // the one merged by its number, whatever else is said
    'Did you merge PR 42?',
    'Did you merge 42?',
    'Did you merge GH-42?',
    'Is PR#42 in?',
    'Did you merge garden-app 42?',
    'Did you merge garden-app#42?',
    'Did you merge example/garden-app PR 42?',
    'Is github.com/example/garden-app/pull/42 in?',
    'Merge the libfoo 1.3.1 upgrade (pull request 42) into main?',
    'Should I merge PR #42 (libfoo 1.8.1) into main?',
    'Merge the date-test fix (pull request 42) into main now?',
    'Merge PR 42 and 3 small fixes?',
    'Is PR #42 (the bed map, 12 beds) in?',
    'As-tu fusionné la PR 42 ?',
    'PR 42를 병합했나요?'
  ])
    assert.ok(answered(question), question)
  assert.ok(answered('Merge the libfoo 1.3.1 upgrade (pull request 42) into main?', 'Yes, merge it'))
  assert.ok(answered('Are PRs 42 and 43 in?', 'I merged both', [42, 43]))
})

test('a question of any shape is weighed at once', () => {
  for (const part of ['_', 'a_', 'a-', '/_', '#42, ', 'PR 42 and ', 'a.b/']) {
    const started = performance.now()
    answered(`${part.repeat(Math.ceil((part === '_' ? 26 : 4000) / part.length))} ?`)
    assert.ok(performance.now() - started < 500, `${part}: ${Math.round(performance.now() - started)} ms`)
  }
})

test('new commits since the bot asked are said before what GitHub says of them', () => {
  const read: PrQuality = {
    repo: 'example/garden-app',
    number: 42,
    state: 'none',
    newCommits: true,
    checks: [{ name: 'test', state: 'fail' }],
    merge: { base: 'main', head: 'ffff999', mergeable: 'MERGEABLE', changesRequested: false }
  }
  assert.equal(notReady(read), 'commits')
  assert.equal(notReady({ ...read, checks: [] }), 'commits')
  assert.equal(notReady({ ...read, state: 'draft' }), 'draft')
})
