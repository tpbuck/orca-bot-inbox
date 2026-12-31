import { assert, test } from 'orca/testing'
import { NO_PLACE, folded, mergedPlace, opened, placeFrom, roomOf, type Place } from './layout'
import { NO_FILTER } from './list'

const QUIET = { kind: 'quiet' as const, at: 5 }

test('the room is one column under 1,000 px, and two from there', () => {
  assert.deepEqual([380, 999, 1000, 1390, 2300, 3840].map(roomOf), ['narrow', 'narrow', 'wide', 'wide', 'wide', 'wide'])
})

test('one card is open, in the threads or in the list, in the place of the one before', () => {
  const inList = opened(opened(NO_PLACE, 'A#1', null), 'D#9', QUIET)
  assert.deepEqual([inList.chosen, inList.spot], ['D#9', QUIET])
  const inThread = opened(inList, 'B#1', null)
  assert.deepEqual([inThread.chosen, inThread.spot], ['B#1', null])
  assert.deepEqual(folded(inThread, 'B#1'), NO_PLACE)
  assert.deepEqual(folded(inThread, 'Z#1'), inThread)
})

test('details opened in a card go with it', () => {
  const shown = { ...opened(NO_PLACE, 'A#1', null), details: true }
  assert.equal(folded(shown, 'D#9').details, true, 'folding another card leaves them')
  assert.equal(folded(shown, 'A#1').details, false)
  assert.equal(opened(shown, 'B#1', null).details, false)
})

test('a filter stored before is not lost to a card opened while it was read', () => {
  const filter = { ...NO_FILTER, bot: 'Tool Shed' }
  const merged = mergedPlace({ ...NO_PLACE, filter, chosen: 'A#1' }, opened(NO_PLACE, 'B#1', null))
  assert.deepEqual([merged.filter, merged.chosen], [filter, 'B#1'])
})

test('a stored place is read back, less what is not in its shape', () => {
  const place: Place = {
    chosen: 'A#1',
    spot: QUIET,
    details: true,
    filter: { ...NO_FILTER, kind: 'ready', topic: 'Paths' },
    editing: { thread: 't1', name: 'Spring op' }
  }
  assert.deepEqual(placeFrom(JSON.parse(JSON.stringify(place))), place)
  for (const odd of [
    null,
    3,
    [],
    { chosen: 4, spot: { kind: 'recent', at: 5 }, details: 'yes', filter: 'x', editing: { thread: 1 } }
  ])
    assert.deepEqual(placeFrom(odd), NO_PLACE)
})

test('a place stored by an earlier version is read: its thread card is open, and what it no longer has is left out', () => {
  const before =
    '{"chosen":"A#1","aside":"C#1","item":"D#9","evidence":{"A#1:q1":true},"list":"recent","closed":{"t1":["q1"]},"editing":null}'
  assert.deepEqual(placeFrom(JSON.parse(before)), { ...NO_PLACE, chosen: 'A#1' })
})

test('the item of a list that 0.4.8 had hidden is not open after the update', () => {
  // as 0.4.8 stored it: an item opened in the list of all items, then the evidence of the pinned card in its place
  const hidden =
    '{"chosen":null,"aside":null,"reading":"A#1","closed":{},"evidence":{},"list":null,"item":"D#9","editing":null}'
  assert.deepEqual(placeFrom(JSON.parse(hidden)), NO_PLACE)
})
