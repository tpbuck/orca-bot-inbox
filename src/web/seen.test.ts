import { assert, test } from 'orca/testing'
import { item } from '../test-fixtures'
import { isFresh, markSeen, seenFrom } from './seen'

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

test('a pull request ready to merge is read once its item was opened, and unread again for another one', () => {
  const working = item({ number: 6, status: 'in_progress', questionId: null })
  const seen = markSeen({}, working, ['example/garden-app#42'])
  assert.equal(isFresh(seen, working, ['example/garden-app#42']), false)
  assert.equal(isFresh(seen, { ...working, status: 'waiting' }, ['example/garden-app#42']), false)
  assert.equal(isFresh(seen, working, ['example/garden-app#43']), true)
  assert.equal(isFresh(markSeen({}, working), working, ['example/garden-app#42']), true, 'read before it was ready')
  const asks = item({ number: 7, questionId: 'q7' })
  assert.equal(isFresh(markSeen({}, asks), asks, ['example/garden-app#42']), false, 'its question is what was read')
})
