import { assert, test } from 'orca/testing'
import { NO_PLACE, folded, mergedPlace, opened, placeFrom, roomOf, withEvidence, type Place } from './layout'
import { NO_FILTER } from './list'

const QUIET = { kind: 'quiet' as const, at: 5 }

test('the room is one part under 1,000 px, two parts, then three', () => {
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

test('one card is open in the threads and one in the list, each in the place of the one before', () => {
  const both = opened(opened(NO_PLACE, 'A#1', null), 'D#9', QUIET)
  assert.deepEqual([both.chosen, both.item, both.itemIn], ['A#1', 'D#9', QUIET])
  const next = opened(both, 'B#1', null)
  assert.deepEqual([next.chosen, next.item], ['B#1', 'D#9'])
  assert.deepEqual(folded(folded(next, 'B#1'), 'D#9'), NO_PLACE)
  assert.deepEqual(folded(next, 'Z#1'), next)
})

test('evidence opens and closes by a press alone, and goes with its card', () => {
  const both = opened(opened(NO_PLACE, 'A#1', null), 'D#9', QUIET)
  const shown = withEvidence(withEvidence(both, 'A#1', true), 'D#9', true)
  assert.deepEqual(shown.evidence, ['A#1', 'D#9'])
  assert.deepEqual(withEvidence(shown, 'A#1', false).evidence, ['D#9'])
  assert.deepEqual(folded(shown, 'D#9').evidence, ['A#1'])
  assert.deepEqual(opened(shown, 'B#1', null).evidence, ['D#9'], 'another card has its own')
})

test('a filter stored before is not lost to a card opened while it was read', () => {
  const filter = { ...NO_FILTER, bot: 'Tool Shed' }
  const merged = mergedPlace({ ...NO_PLACE, filter, chosen: 'A#1' }, opened(NO_PLACE, 'B#1', null))
  assert.deepEqual([merged.filter, merged.chosen], [filter, 'B#1'])
})

test('a stored place is read back, less what is not in its shape', () => {
  const place: Place = {
    chosen: 'A#1',
    item: 'D#9',
    itemIn: QUIET,
    evidence: ['A#1'],
    filter: { ...NO_FILTER, kind: 'ready', topic: 'Paths' },
    editing: { thread: 't1', name: 'Spring op' }
  }
  assert.deepEqual(placeFrom(JSON.parse(JSON.stringify(place))), place)
  for (const odd of [
    null,
    3,
    [],
    { chosen: 4, item: 4, itemIn: { kind: 'recent', at: 5 }, evidence: [3], filter: 'x', editing: { thread: 1 } }
  ])
    assert.deepEqual(placeFrom(odd), NO_PLACE)
})

test('a place stored by an earlier version is read: its cards are open, and no filter is on', () => {
  const kept = { chosen: 'A#1', item: 'D#9', editing: null }
  const before = { ...kept, aside: 'C#1', evidence: { 'A#1:q1': true }, list: 'recent', closed: { t1: ['q1'] } }
  assert.deepEqual(placeFrom(before), { ...NO_PLACE, ...kept })
})

test('the item of a list that 0.4.8 had hidden is not open after the update', () => {
  // as 0.4.8 stored it: an item opened in the list of all items, then the evidence of the pinned card in its place
  const hidden =
    '{"chosen":null,"aside":null,"reading":"A#1","closed":{},"evidence":{},"list":null,"item":"D#9","editing":null}'
  assert.deepEqual(placeFrom(JSON.parse(hidden)), NO_PLACE)
})
