import { assert, test } from 'orca/testing'
import { NO_PLACE, cardsOpen, placeFrom, roomOf, withEvidence, type Place, type Room } from './layout'

const views = [
  { state: 'you' as const, keys: ['A#1', 'A#2'] },
  { state: 'merge' as const, keys: ['B#1'] },
  { state: 'working' as const, keys: ['C#1'] }
]
const board = ['A#1', 'A#2', 'B#1', 'C#1', 'D#9']
const open = (place: Partial<Place>, room: Room = 'two') =>
  cardsOpen({ ...NO_PLACE, ...place }, views, new Set(board), room)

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

test('no card opens unless it was pressed, whatever the room', () => {
  for (const room of ['narrow', 'two', 'three'] as const) {
    assert.deepEqual(open({}, room), { main: null, aside: null })
    assert.deepEqual(open({ chosen: 'B#1' }, room), { main: 'B#1', aside: null })
    assert.deepEqual(open({ chosen: 'Z#1', aside: 'Z#2' }, room), { main: null, aside: null }, 'no longer listed')
  }
})

test('a thread of the bots opens beside yours, and in its place on a narrow panel', () => {
  assert.deepEqual(open({ chosen: 'A#1', aside: 'C#1' }), { main: 'A#1', aside: 'C#1' })
  assert.deepEqual(open({ chosen: 'C#1' }), { main: null, aside: 'C#1' }, 'opened narrow, then widened')
  assert.deepEqual(open({ chosen: 'C#1' }, 'narrow'), { main: 'C#1', aside: null })
  assert.deepEqual(open({ aside: 'C#1' }, 'narrow'), { main: 'C#1', aside: null }, 'opened wide, then narrowed')
})

test('a thread open beside that now waits on you stays open, unless another of yours is', () => {
  assert.deepEqual(open({ aside: 'B#1' }), { main: 'B#1', aside: null })
  assert.deepEqual(open({ aside: 'B#1', chosen: 'A#1' }), { main: 'A#1', aside: null })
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
      evidence: { a: 'x' },
      list: 'yes',
      item: 4,
      editing: { thread: 1 }
    }
  ])
    assert.deepEqual(placeFrom(odd), NO_PLACE)
})

test('a place stored by an earlier version is read: a card that opened by itself then is not open now', () => {
  const kept = { ...NO_PLACE, chosen: 'A#1' }
  assert.deepEqual(placeFrom({ ...kept, reading: 'B#1', closed: { t1: ['q1'] } }), kept)
})
