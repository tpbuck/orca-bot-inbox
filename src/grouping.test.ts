import { assert, test } from 'orca/testing'
import { byDay, dayOf } from './grouping'
import { item } from './test-fixtures'

// a Wednesday afternoon, local time, so the day boundaries hold whatever the machine's time zone
const now = new Date(2026, 10, 25, 15, 30).getTime()
const at = (day: number, hour: number) => new Date(2026, 10, day, hour).getTime()

test('an activity reads Today from midnight on, Yesterday for the day before, Earlier before that', () => {
  assert.equal(dayOf(at(25, 0), now), 'today')
  assert.equal(dayOf(at(25, 15), now), 'today')
  assert.equal(dayOf(at(24, 23), now), 'yesterday')
  assert.equal(dayOf(at(24, 0), now), 'yesterday')
  assert.equal(dayOf(at(23, 23), now), 'earlier')
  assert.equal(dayOf(at(1, 9), now), 'earlier')
  // a clock a little ahead of this one still reads as now
  assert.equal(dayOf(now + 60_000, now), 'today')
})

test('items come newest activity first under their day, empty days left out; the number breaks a tie', () => {
  const items = [
    item({ number: 1, activityAt: at(20, 9) }),
    item({ number: 2, activityAt: at(25, 9) }),
    item({ number: 3, activityAt: at(25, 14) }),
    item({ number: 4, activityAt: at(22, 9) }),
    item({ number: 5, activityAt: at(25, 9) })
  ]
  assert.deepEqual(
    byDay(items, now).map((group) => [group.day, group.items.map((one) => one.number)]),
    [
      ['today', [3, 5, 2]],
      ['earlier', [4, 1]]
    ]
  )
  assert.deepEqual(byDay([], now), [])
})
