import { assert, test } from 'orca/testing'
import type { ThreadView } from '../focus'
import { NO_PLACE, cardsOpen, mayOpen, placeFrom, roomOf, withClosed, withEvidence, type Place } from './layout'

const views = [
  { state: 'you' as const, keys: ['A#1', 'A#2'] },
  { state: 'merge' as const, keys: ['B#1'] },
  { state: 'working' as const, keys: ['C#1'] }
]
const board = ['A#1', 'A#2', 'B#1', 'C#1', 'D#9']
const open = (place: Partial<Place>, room: 'narrow' | 'two' | 'three' = 'two', auto: string | null = 'A#1') =>
  cardsOpen({ ...NO_PLACE, ...place }, views, new Set(board), room, auto)

test('the room is a glance under 1,000 px, two parts, then three', () => {
  assert.deepEqual([380, 999, 1000, 1390, 2299, 2300, 3840].map(roomOf), [
    'narrow',
    'narrow',
    'two',
    'two',
    'two',
    'three',
    'three'
  ])
})

test('where there is room the first thread of yours is open by itself, unless another was opened', () => {
  assert.deepEqual(open({}), { main: 'A#1', aside: null })
  assert.deepEqual(open({}, 'narrow'), { main: null, aside: null })
  assert.deepEqual(open({}, 'two', null), { main: null, aside: null })
  assert.deepEqual(open({ chosen: 'B#1' }), { main: 'B#1', aside: null })
})

test('an open item that closed since gives way to the one open by itself', () => {
  assert.deepEqual(open({ chosen: 'Z#1', aside: 'Z#2' }), { main: 'A#1', aside: null })
})

test('a thread of the bots opens beside yours, and in its place on a narrow panel', () => {
  assert.deepEqual(open({ aside: 'C#1' }), { main: 'A#1', aside: 'C#1' })
  assert.deepEqual(open({ chosen: 'C#1' }), { main: 'A#1', aside: 'C#1' }, 'opened narrow, then widened')
  assert.deepEqual(open({ chosen: 'C#1' }, 'narrow'), { main: 'C#1', aside: null })
  assert.deepEqual(open({ aside: 'C#1' }, 'narrow'), { main: 'C#1', aside: null }, 'opened wide, then narrowed')
})

test('a thread open beside that now waits on you is the open one, unless another is', () => {
  assert.deepEqual(open({ aside: 'B#1' }), { main: 'B#1', aside: null })
  assert.deepEqual(open({ aside: 'B#1', chosen: 'A#1' }), { main: 'A#1', aside: null })
})

const asking = (id: string, ...asks: (string | null)[]) =>
  ({ id, entries: asks.map((questionId) => ({ item: { questionId } })) }) as unknown as ThreadView
const ids = (views: readonly ThreadView[]) => views.map((view) => view.id)

test('a card closed by hand opens by itself only for a question it did not ask then, and no other in its place', () => {
  const [first, second] = [asking('t1', 'q1', 'q2', null), asking('t2', 'q3')]
  const both = [first!, second!]
  assert.deepEqual(ids(mayOpen({}, both)), ['t1', 't2'])
  const closed = withClosed({}, both, first!, true)
  assert.deepEqual(ids(mayOpen(closed, both)), [])
  assert.deepEqual(ids(mayOpen(closed, [asking('t1', 'q2'), second!])), [], 'one of its questions answered')
  assert.deepEqual(ids(mayOpen(closed, [asking('t1', null), second!])), [], 'or all, with a merge left to make')
  assert.deepEqual(ids(mayOpen(closed, [asking('t1', 'q1', 'q9'), second!])), ['t1'], 'a new one of any of its items')
  assert.deepEqual(ids(mayOpen(closed, [second!])), ['t2'], 'the bots have it: the next one may open')
  assert.deepEqual(withClosed(closed, both, first!, false), {}, 'opened by hand')
  assert.deepEqual(withClosed(closed, [second!], second!, true), { t2: ['q3'] }, 'one no longer pinned is forgotten')
})

test('evidence closed or opened is kept for its question, the latest ones, and forgotten once as by default', () => {
  let kept = withEvidence({}, 'A#1:q1', false, true)
  assert.deepEqual(kept, { 'A#1:q1': false })
  assert.deepEqual(withEvidence(kept, 'A#1:q1', true, true), {})
  for (let at = 0; at < 80; at++) kept = withEvidence(kept, `A#${at}:q`, true, false)
  assert.equal(Object.keys(kept).length, 60)
  assert.ok('A#79:q' in kept && !('A#1:q1' in kept))
})

test('a stored place is read back, less what is not in its shape', () => {
  const place: Place = {
    chosen: 'A#1',
    aside: null,
    closed: { t1: ['q1'], t2: [] },
    evidence: { 'A#1:q1': false },
    list: 'ready',
    item: 'D#9',
    editing: { thread: 't1', name: 'Spring op' }
  }
  assert.deepEqual(placeFrom(JSON.parse(JSON.stringify(place))), place)
  for (const odd of [
    null,
    3,
    [],
    {
      chosen: 4,
      aside: {},
      closed: { t1: 'q1', t2: [4] },
      evidence: { a: 'x' },
      list: 'yes',
      item: 4,
      editing: { thread: 1 }
    }
  ])
    assert.deepEqual(placeFrom(odd), NO_PLACE)
})
