// What leaves after a while, and is kept for longer.
import { assert, test } from 'orca/testing'
import { leavesIn } from './leaves-in'

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms))
/** How often it left. */
const going = (after: number, most: number) => {
  const gone = { times: 0 }
  return { gone, ...leavesIn(() => gone.times++, after, most) }
}

test('it leaves once, after its time', async () => {
  const { gone } = going(40, 400)
  await pause(5)
  assert.equal(gone.times, 0)
  await pause(600)
  assert.equal(gone.times, 1)
})

test('kept for less than is left of its time it leaves no later, and no sooner', async () => {
  const { gone, keep } = going(150, 5_000)
  keep(10)
  await pause(60)
  assert.equal(gone.times, 0)
  await pause(200)
  assert.equal(gone.times, 1)
})

test('kept again and again it stays past its time, then leaves once', async () => {
  const { gone, keep } = going(50, 5_000)
  for (let times = 0; times < 8; times++) {
    keep(200)
    await pause(20)
  }
  assert.equal(gone.times, 0)
  await pause(500)
  assert.equal(gone.times, 1)
})

test('it is never kept for longer than it may be', async () => {
  const { gone, keep } = going(20, 200)
  for (let times = 0; times < 30; times++) {
    keep(1_000)
    await pause(10)
  }
  assert.equal(gone.times, 1)
  await pause(1_200)
  assert.equal(gone.times, 1)
})

test('stopped while it is kept it never leaves, also when it is kept after that', async () => {
  const { gone, keep, stop } = going(20, 150)
  keep(60)
  await pause(40)
  stop()
  keep(10)
  await pause(300)
  assert.equal(gone.times, 0)
})
