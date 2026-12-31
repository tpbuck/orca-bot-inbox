import { assert, test } from 'orca/testing'
import { askedCommitsFrom, withCommits, withNewCommits, type AskedCommits } from './asked-commits'
import { notReady } from './merge'
import { item } from './test-fixtures'
import type { BotItem, PrQuality } from './protocol'

const REPO = 'example/garden-app'
const pr = (number: number) => ({
  repo: REPO,
  number,
  url: `https://github.com/${REPO}/pull/${number}`,
  title: null,
  state: 'open' as const,
  checks: null
})
const asking = (fields: Partial<BotItem> = {}) =>
  item({
    number: 7,
    bot: 'Weeder',
    status: 'needs_you',
    questionId: 'q1',
    prs: [pr(42), pr(43)],
    saidReady: [`${REPO}#42`],
    ...fields
  })
const read = (number: number, head: string): PrQuality => ({
  repo: REPO,
  number,
  state: 'none',
  checks: [],
  merge: { base: 'main', head, mergeable: 'MERGEABLE', changesRequested: false }
})
const board = (items: BotItem[], fields: object = {}) => ({
  items,
  failures: [],
  reading: [],
  readAt: { Weeder: 1 },
  ...fields
})
const at = (head: string) => (one: { number: number }) => read(one.number, head)
const FIRST: AskedCommits = { 'Weeder#7': { question: 'q1', bot: 'Weeder', heads: { [`${REPO}#42`]: 'aaa' } } }

test('the first commit read for a question is kept for it, of the pull requests it calls ready', () => {
  assert.deepEqual(withCommits({}, board([asking()]), at('aaa')), FIRST)
  assert.deepEqual(withCommits(FIRST, board([asking()]), at('bbb')), FIRST)
  // a second line of the same question is read later
  const both = asking({ saidReady: [`${REPO}#42`, `${REPO}#43`] })
  assert.deepEqual(withCommits(FIRST, board([both]), at('bbb'))['Weeder#7']!.heads, {
    [`${REPO}#42`]: 'aaa',
    [`${REPO}#43`]: 'bbb'
  })
})

test('a new question takes the place of the one before, once its own read is in', () => {
  const next = asking({ questionId: 'q2' })
  assert.deepEqual(
    withCommits(FIRST, board([next]), () => undefined),
    FIRST
  )
  assert.deepEqual(withCommits(FIRST, board([next]), at('bbb'))['Weeder#7'], {
    question: 'q2',
    bot: 'Weeder',
    heads: { [`${REPO}#42`]: 'bbb' }
  })
})

test('it goes with the item, once its bot was read: a bot not read, or an item back at work, drops nothing', () => {
  assert.deepEqual(withCommits(FIRST, board([]), at('bbb')), {})
  assert.deepEqual(withCommits(FIRST, board([], { readAt: {} }), at('bbb')), FIRST)
  assert.deepEqual(withCommits(FIRST, board([asking({ status: 'in_progress', questionId: null })]), at('bbb')), FIRST)
  // nor is a question kept from an earlier read the one asked now
  const old = board([asking({ questionId: 'q0' })], { readAt: {} })
  assert.deepEqual(withCommits(FIRST, old, at('bbb')), FIRST)
})

test('a read names what is not the commit asked about, and what no commit is known for yet', () => {
  const marks = (kept: AskedCommits | null, fields: Partial<BotItem> = {}, head = 'aaa') =>
    withNewCommits(asking(fields), [read(42, head), read(43, head)], kept).map(({ newCommits, checking }) =>
      newCommits ? 'new' : checking ? 'checking' : null
    )
  assert.deepEqual(marks(FIRST), [null, null])
  assert.deepEqual(marks(FIRST, {}, 'bbb'), ['new', null])
  assert.deepEqual(marks({}), ['checking', null])
  assert.deepEqual(marks(null), ['checking', null])
  assert.deepEqual(marks(FIRST, { questionId: 'q2' }), ['checking', null])
})

test('a commit that no read to come can tell is said to be unknown, never checking for good', () => {
  const why = (awaited: boolean) => notReady(withNewCommits(asking(), [read(42, 'aaa')], {}, () => awaited)[0]!)
  assert.equal(why(true), 'checking')
  assert.equal(why(false), 'unsure')
})

test('only what was written in this shape is read from the store', () => {
  assert.deepEqual(askedCommitsFrom(FIRST), FIRST)
  for (const stored of [null, 'x', [], { 'Weeder#7': null }, { 7: FIRST['Weeder#7'] }])
    assert.deepEqual(askedCommitsFrom(stored), {})
  for (const wrong of [{ question: 1 }, { bot: null }, { heads: null }, { heads: [] }, { heads: { a: 1 } }])
    assert.deepEqual(askedCommitsFrom({ 'Weeder#7': { ...FIRST['Weeder#7'], ...wrong } }), {})
})
