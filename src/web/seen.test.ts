import { assert, test } from 'orca/testing'
import { item } from '../test-fixtures'
import { isFresh, isNewSince, markListed, markSeen, seenFrom } from './seen'

test('seen marks are kept by bot and number: reading item 70 on one computer leaves the other unread', () => {
  const here = item({ number: 70, bot: 'Seed Keeper', questionId: 'q-1' })
  const there = item({ number: 70, bot: 'Greenhouse', questionId: 'q-2' })
  const seen = markSeen({}, here)
  assert.deepEqual(seen, { 'Seed Keeper#70': 'q-1' })
  assert.equal(isFresh(seen, here), false)
  assert.equal(isFresh(seen, there), true)
})

test('a new question on a read item is unread again', () => {
  const asked = item({ number: 4, questionId: 'q-1' })
  const seen = markSeen({}, asked)
  assert.equal(isFresh(seen, { ...asked, questionId: 'q-2' }), true)
  // marking it again changes nothing, so nothing is written
  assert.equal(markSeen(seen, asked), seen)
})

test('without a question, an item is read for its status and when it was opened', () => {
  const planned = item({ number: 5, status: 'planned' })
  assert.deepEqual(markSeen({}, planned), { 'Cofounder#5': `planned:${planned.createdAt}` })
})

test('seen marks read back from storage keep only those kept by bot and number; old number-only ones are dropped', () => {
  assert.deepEqual(seenFrom({ '70': 'q-1', 'Greenhouse#70': 'q-2', 'Weeder#3': 4 }), { 'Greenhouse#70': 'q-2' })
  assert.equal(seenFrom(null), null)
  assert.equal(seenFrom(['x']), null)
})

test('new since the list was last open: an item not listed then, or asking something new', () => {
  const known = item({ number: 1, questionId: 'q1' })
  const listed = markListed({}, [known, item({ number: 2 })])
  assert.equal(isNewSince(listed, known), false)
  assert.equal(isNewSince(listed, item({ number: 3 })), true)
  assert.equal(isNewSince(listed, { ...known, questionId: 'q2' }), true)
  assert.equal(isNewSince(listed, { ...known, questionId: null }), false, 'a question answered is nothing new')
  assert.equal(isNewSince(null, item({ number: 3 })), false, 'nothing is new until the list was once shown')
  assert.equal(markListed(listed, [known]), listed, 'the same marks, so nothing is written')
  assert.equal(isNewSince(listed, item({ number: 1, bot: 'Weeder' })), true, 'the same number of another bot')
})
