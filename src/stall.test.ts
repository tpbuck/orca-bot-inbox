import { assert, test } from 'orca/testing'
import { NOW, inLanguage, item } from './test-fixtures'
import { STALL_AFTER, isYours, stallLabel, stallOf } from './stall'
import type { BotItem, Progress } from './protocol'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const progress = (fields: Partial<Progress> = {}): Progress => ({
  prs: [],
  workerRunning: false,
  pageLinked: false,
  wakesAt: [],
  ...fields
})
const answer = (at: number, noReply: boolean): BotItem['yourAnswer'] => ({
  at,
  answers: [{ question: 'Q', reply: 'Oui' }],
  asked: 'q1',
  noReply
})

test('the times the rules use are tuned in one place', () => {
  assert.deepEqual(STALL_AFTER, { missedWake: 30 * MINUTE, quiet: 2 * HOUR })
})

test('a Waiting item whose wake-up passed over 30 minutes ago, with nothing on it since, missed it', () => {
  const wake = NOW - 31 * MINUTE
  const waiting = (fields: Partial<BotItem>) =>
    item({
      number: 1,
      status: 'waiting',
      activityAt: NOW - 3 * HOUR,
      progress: progress({ wakesAt: [wake] }),
      ...fields
    })
  assert.deepEqual(stallOf(waiting({}), NOW), { kind: 'missed_wake', at: wake })
  // within the half hour it may still be on its way
  assert.equal(stallOf(waiting({ progress: progress({ wakesAt: [NOW - 29 * MINUTE] }) }), NOW), null)
  // anything on the item after the wake-up means it woke
  assert.equal(stallOf(waiting({ activityAt: wake + MINUTE }), NOW), null)
  // a wake-up still to come, or none at all, is no missed one
  assert.equal(stallOf(waiting({ progress: progress({ wakesAt: [NOW + HOUR] }) }), NOW), null)
  assert.equal(stallOf(waiting({ progress: progress() }), NOW), null)
  // only a Waiting item waits for its wake-up
  assert.equal(stallOf(waiting({ status: 'planned' }), NOW), null)
})

test('of several wake-ups, the first one missed names it', () => {
  const first = NOW - 5 * HOUR
  const shown = item({
    number: 1,
    status: 'waiting',
    activityAt: NOW - 6 * HOUR,
    progress: progress({ wakesAt: [NOW + HOUR, NOW - 2 * HOUR, first] })
  })
  assert.deepEqual(stallOf(shown, NOW), { kind: 'missed_wake', at: first })
})

test('an In progress item quiet for 2 hours with no worker running is stalled', () => {
  const quiet = (fields: Partial<BotItem>) =>
    item({ number: 1, status: 'in_progress', activityAt: NOW - 2 * HOUR, progress: progress(), ...fields })
  assert.deepEqual(stallOf(quiet({}), NOW), { kind: 'quiet', at: NOW - 2 * HOUR })
  assert.equal(stallOf(quiet({ activityAt: NOW - 2 * HOUR + MINUTE }), NOW), null)
  assert.equal(stallOf(quiet({ progress: progress({ workerRunning: true }) }), NOW), null)
  assert.equal(stallOf(quiet({ status: 'planned' }), NOW), null)
})

test('your answer with no reply yet is stalled first, whatever the item shows, but Needs you stays Needs you', () => {
  const at = NOW - 40 * MINUTE
  assert.deepEqual(stallOf(item({ number: 1, status: 'waiting', yourAnswer: answer(at, true) }), NOW), {
    kind: 'no_reply',
    at
  })
  assert.deepEqual(
    stallOf(
      item({
        number: 1,
        status: 'in_progress',
        activityAt: NOW - 5 * HOUR,
        yourAnswer: answer(at, true),
        progress: progress()
      }),
      NOW
    ),
    { kind: 'no_reply', at }
  )
  assert.equal(stallOf(item({ number: 1, status: 'waiting', yourAnswer: answer(at, false) }), NOW), null)
  assert.equal(stallOf(item({ number: 1, status: 'needs_you', yourAnswer: answer(at, true) }), NOW), null)
})

test('each stalled row says in plain words which rule caught it', async () => {
  const today = new Date(NOW)
  today.setHours(8, 24, 0, 0)
  await inLanguage('en', () => {
    assert.equal(
      stallLabel({ kind: 'missed_wake', at: today.getTime() }, today.getTime() + HOUR),
      'Missed its 8:24 AM wake-up'
    )
    assert.equal(
      stallLabel({ kind: 'quiet', at: NOW - 3 * HOUR - 5 * MINUTE }, NOW),
      'No activity for 3 hours, no worker running'
    )
    assert.equal(stallLabel({ kind: 'quiet', at: NOW - 50 * HOUR }, NOW), 'No activity for 2 days, no worker running')
    assert.equal(
      stallLabel({ kind: 'no_reply', at: today.getTime() }, today.getTime() + HOUR),
      'No reply to your 8:24 AM answer'
    )
    // a time on another day names that day
    assert.match(
      stallLabel({ kind: 'missed_wake', at: today.getTime() - 86_400_000 }, today.getTime()),
      /^Missed its \w{3}, \w{3} \d+ 8:24 AM wake-up$/
    )
  })
  assert.equal(
    stallLabel({ kind: 'quiet', at: NOW - 3 * HOUR }, NOW),
    'Aucune activité depuis 3 h, aucun worker en cours'
  )
})

test('a silent bot is yours to nudge after 2 hours with a reminder, at once after a missed wake-up, and 2 hours after your own nudge', () => {
  const reply = { kind: 'no_reply', at: NOW } as const
  const missed = { kind: 'missed_wake', at: NOW } as const
  const auto = (minutes: number) => ({ at: NOW + minutes * MINUTE, auto: true as const })
  const own = { at: NOW + 3 * HOUR }
  const after = (stall: Parameters<typeof isYours>[0], nudge: Parameters<typeof isYours>[1], minutes: number) =>
    isYours(stall, nudge, false, NOW + minutes * MINUTE)
  assert.deepEqual([after(reply, auto(30), 119), after(reply, auto(30), 120)], [false, true])
  // reminded late, as when Orca was closed: its bot has the same 90 minutes to react
  assert.deepEqual([after(reply, auto(300), 389), after(reply, auto(300), 390)], [false, true])
  // never reminded: only once the reminder could not be sent
  assert.deepEqual([after(reply, null, 300), isYours(reply, null, true, NOW + 300 * MINUTE)], [false, true])
  assert.equal(isYours(reply, null, true, NOW + 119 * MINUTE), false)
  assert.equal(after(missed, null, 30), true)
  for (const stall of [reply, missed])
    assert.deepEqual([after(stall, own, 180), after(stall, own, 299), after(stall, own, 300)], [false, false, true])
  assert.equal(after({ kind: 'quiet', at: NOW }, null, 6000), false)
})
