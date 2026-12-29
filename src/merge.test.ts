import { assert, test } from 'orca/testing'
import { mergeablePrs, mergeAnswer, notReady, saysMerged } from './merge'
import type { LinkedPr, PrCheck, PrQuality } from './protocol'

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
      base: 'main'
    }
  ])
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
    ['with a check still running', ready(42, { checks: [...passed, { name: 'lint', state: 'running' }] }), 'checks'],
    ['with a cancelled check', ready(42, { checks: [{ name: 'lint', state: 'cancelled' }] }), 'checks'],
    ['whose review asks for changes', ready(42, { merge: { ...base, changesRequested: true } }), 'changes'],
    ['whose checks were not read', ready(42, { checks: undefined }), 'unread'],
    ['not read for merging', ready(42, { merge: undefined }), 'unread'],
    ['still being read', { repo: 'example/garden-app', number: 42, state: 'reading' }, 'unread'],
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

test('a pull request Orca saw merged, closed, as a draft or not at all is never offered, whatever its last read', () => {
  for (const state of ['merged', 'closed', 'draft', null] as const)
    assert.deepEqual(mergeablePrs([linked(42, { state })], [ready(42)]), [], String(state))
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
  assert.deepEqual(mergeAnswer([live], ['merged']), { question: 'May it go live?', reply: 'I merged it' })
  assert.ok(mergeAnswer([live], ['closed', 'merged']))
  assert.equal(mergeAnswer([live], ['merged', 'open']), null)
  assert.equal(mergeAnswer([live, live], ['merged']), null)
  assert.equal(mergeAnswer([], ['merged']), null)
  assert.equal(mergeAnswer([ask('Yes', 'No')], ['merged']), null)
  // two ways to say it: which one is the person's to say
  assert.equal(mergeAnswer([ask('I merged it', 'Merge it')], ['merged']), null)
  // "both" is not said of one, nor of one merged and one closed
  assert.equal(mergeAnswer([ask('I merged both')], ['merged']), null)
  assert.equal(mergeAnswer([ask('I merged both')], ['merged', 'closed']), null)
  assert.ok(mergeAnswer([ask('I merged both')], ['merged', 'merged']))
})
