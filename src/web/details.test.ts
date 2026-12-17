import { assert, test } from 'orca/testing'
import type { ItemDetail } from '../protocol'
import { item } from '../test-fixtures'
import { detailsAfterBoardRead, detailsReading, type Details } from './details'

const detail: ItemDetail = {
  decisions: [{ question: 'Ship the garden planner today?', replies: [{ label: 'Yes', recommended: true }] }],
  moreDecisions: 0,
  explanation: null,
  description: null,
  history: [],
  brief: null
}
const shown: Details = {
  7: { status: 'ready', detail },
  8: { status: 'ready', detail },
  9: { status: 'failed', reason: 'timed out' }
}

test('a board read keeps the unfolded card’s detail, so it never turns into an empty box', () => {
  assert.deepEqual(detailsAfterBoardRead(shown, [item({ number: 7 }), item({ number: 8 })], 7), {
    7: { status: 'ready', detail }
  })
})

test('a board read keeps a detail still being read for the unfolded card', () => {
  assert.deepEqual(detailsAfterBoardRead({ 7: { status: 'loading' } }, [item({ number: 7 })], 7), {
    7: { status: 'loading' }
  })
})

test('a board read drops every detail when no card is unfolded, or the unfolded one left the board', () => {
  assert.deepEqual(detailsAfterBoardRead(shown, [item({ number: 7 })], null), {})
  assert.deepEqual(detailsAfterBoardRead(shown, [item({ number: 8 })], 7), {})
})

test('a card being read shows loading, unless it already shows its content', () => {
  assert.deepEqual(detailsReading({}, 7), { 7: { status: 'loading' } })
  assert.deepEqual(detailsReading(shown, 9)[9], { status: 'loading' })
  assert.equal(detailsReading(shown, 7), shown)
})
