import { assert, test } from 'orca/testing'
import { takeUp, unseen } from './steady'

test('a card pushed down is scrolled back to where it was, with room under the page where it ends', () => {
  assert.deepEqual(takeUp(22, { scrolled: 100, most: 400, gap: 0 }), { scrolled: 122, gap: 0, below: 0 })
  assert.deepEqual(takeUp(22, { scrolled: 0, most: 10, gap: 0 }), { scrolled: 22, gap: 0, below: 12 })
})

test('a card pulled up is scrolled back, and at the start of the page a gap over it keeps its place', () => {
  assert.deepEqual(takeUp(-40, { scrolled: 100, most: 400, gap: 0 }), { scrolled: 60, gap: 0, below: 0 })
  assert.deepEqual(takeUp(-40, { scrolled: 15, most: 400, gap: 0 }), { scrolled: 0, gap: 25, below: 0 })
  assert.deepEqual(takeUp(-10, { scrolled: 0, most: 0, gap: 25 }), { scrolled: 0, gap: 35, below: 0 })
})

test('a gap over a card closes before anything is scrolled', () => {
  assert.deepEqual(takeUp(10, { scrolled: 0, most: 400, gap: 25 }), { scrolled: 0, gap: 15, below: 0 })
  assert.deepEqual(takeUp(40, { scrolled: 0, most: 400, gap: 25 }), { scrolled: 15, gap: 0, below: 0 })
})

test('an added room gives up only what of it is out of sight', () => {
  assert.equal(unseen(200, 120), 120)
  assert.equal(unseen(200, 120.6), 120, 'by whole px, as a page scrolls')
  assert.equal(unseen(200, 900), 200)
  assert.equal(unseen(200, 0), 0)
  assert.equal(unseen(200, -40), 0)
})

test('a card on a page that ends over the end of the panel gets room under it past that end, so that it can be scrolled', () => {
  assert.deepEqual(takeUp(22, { scrolled: 0, most: -300, gap: 0 }), { scrolled: 22, gap: 0, below: 322 })
})
