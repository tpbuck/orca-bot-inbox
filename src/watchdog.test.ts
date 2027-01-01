import { assert, test } from 'orca/testing'
import { NOW, inLanguage, item } from './test-fixtures'
import {
  WATCHDOG_STALE_AFTER,
  machineStallLabel,
  parseWatchdog,
  stalledCheck,
  unreadCheck,
  watchdogCheck
} from './watchdog'
import { UNREAD_AFTER, isYours } from './stall'
import type { MachineWatchdog } from './protocol'

const MINUTE = 60_000
const iso = (at: number) => new Date(at).toISOString()
const at = (hours: number, minutes: number) => {
  const date = new Date(NOW)
  date.setHours(hours, minutes, 0, 0)
  return date.getTime()
}

const nasFile = (fields: Record<string, unknown> = {}) =>
  JSON.stringify({
    checked_at: iso(NOW - 5 * MINUTE),
    watchdog_last_run: iso(NOW - 3 * MINUTE),
    stalls: [
      {
        session: 'sess-1',
        kind: 'stalled',
        since: iso(NOW - 40 * MINUTE),
        detail: 'The agent stopped after writing "Running the tests now".',
        repo: 'example-app',
        branch: 'feature/login'
      }
    ],
    ...fields
  })

test('the times that make a watchdog stale are tuned in one place', () => {
  assert.deepEqual(WATCHDOG_STALE_AFTER, {
    laptopChecked: 15 * MINUTE,
    nasChecked: 45 * MINUTE,
    nasRunBeforeCheck: 15 * MINUTE
  })
})

test('the NAS file is read into its check time, its last run, its stalls and its error', () => {
  assert.deepEqual(parseWatchdog('nas', nasFile({ error: 'The devbox did not answer.' })), {
    machine: 'nas',
    state: 'reporting',
    checkedAt: NOW - 5 * MINUTE,
    lastRunAt: NOW - 3 * MINUTE,
    stalls: [
      {
        session: 'sess-1',
        kind: 'stalled',
        since: NOW - 40 * MINUTE,
        detail: 'The agent stopped after writing "Running the tests now".',
        repo: 'example-app',
        branch: 'feature/login'
      }
    ],
    error: 'The devbox did not answer.'
  })
})

test('the laptop file has no last run; a null last run on the NAS means it never ran', () => {
  const laptop = parseWatchdog('laptop', JSON.stringify({ checked_at: iso(NOW), stalls: [] }))
  assert.deepEqual(laptop, {
    machine: 'laptop',
    state: 'reporting',
    checkedAt: NOW,
    lastRunAt: null,
    stalls: [],
    error: null
  })
  const nas = parseWatchdog('nas', nasFile({ watchdog_last_run: null }))
  assert.equal(nas.state === 'reporting' && nas.lastRunAt, null)
})

test('a file that is not the watchdog status says so, rather than reading as no stalls', () => {
  assert.equal(parseWatchdog('nas', 'not json').state, 'failed')
  assert.equal(parseWatchdog('nas', JSON.stringify({ stalls: [] })).state, 'failed')
  assert.equal(parseWatchdog('nas', JSON.stringify({ checked_at: 'yesterday', stalls: [] })).state, 'failed')
  // a stall the panel cannot place is kept as far as it can be told, not dropped
  const odd = parseWatchdog('nas', nasFile({ stalls: [{ kind: 'idle', since: 'soon' }] }))
  assert.deepEqual(odd.state === 'reporting' && odd.stalls, [
    { session: '', kind: 'idle', since: null, detail: '', repo: '', branch: '' }
  ])
})

test('each kind of stall is named as the watchdog banner names it', async () => {
  await inLanguage('en', () => {
    assert.equal(machineStallLabel('tool_call'), 'Tool call stuck')
    assert.equal(machineStallLabel('idle'), 'Gone quiet')
    assert.equal(machineStallLabel('stalled'), 'Stopped mid-work')
    // a kind the panel does not know yet is shown as the watchdog wrote it
    assert.equal(machineStallLabel('lost_lock'), 'lost lock')
  })
})

test('the stalled check is always there, with when the bots were last read, amber once something is stalled', async () => {
  await inLanguage('en', () => {
    assert.deepEqual(stalledCheck(0, at(14, 30), at(14, 31)), {
      key: 'stalled',
      name: 'None stalled',
      detail: 'checked 2:30 PM',
      tone: 'ok',
      at: at(14, 30),
      problem: null,
      note: null
    })
    assert.deepEqual(stalledCheck(3, at(14, 30), at(14, 31)), {
      key: 'stalled',
      name: '3 stalled',
      detail: 'checked 2:30 PM',
      tone: 'warn',
      at: at(14, 30),
      problem: '3 stalled',
      note: null
    })
  })
  assert.equal(stalledCheck(0, at(14, 30), at(14, 31)).name, 'Rien au point mort')
  assert.equal(stalledCheck(0, at(14, 30), at(14, 31)).detail, 'vérifié à 14:30')
})

test('a fresh NAS watchdog says when it ran and when it checked, and is fine', async () => {
  const now = at(14, 30)
  const nas: MachineWatchdog = {
    machine: 'nas',
    state: 'reporting',
    checkedAt: at(14, 20),
    lastRunAt: at(14, 27),
    stalls: [],
    error: null
  }
  await inLanguage('en', () => {
    assert.deepEqual(watchdogCheck(nas, now), {
      key: 'nas',
      name: 'NAS watchdog',
      detail: 'ran 3m ago · checked 2:20 PM',
      tone: 'ok',
      at: at(14, 20),
      problem: null,
      note: null
    })
    assert.deepEqual(watchdogCheck({ ...nas, machine: 'laptop', lastRunAt: null }, now), {
      key: 'laptop',
      name: 'Laptop watchdog',
      detail: 'checked 2:20 PM',
      tone: 'ok',
      at: at(14, 20),
      problem: null,
      note: null
    })
  })
})

test('a watchdog past its time is stale, and amber', async () => {
  const now = at(14, 30)
  const nas: MachineWatchdog = {
    machine: 'nas',
    state: 'reporting',
    checkedAt: now - 10 * MINUTE,
    lastRunAt: now - 3 * MINUTE,
    stalls: [],
    error: null
  }
  const laptop: MachineWatchdog = { ...nas, machine: 'laptop', lastRunAt: null }
  await inLanguage('en', () => {
    // the NAS's check over 45 minutes old, the laptop's over 15
    assert.equal(watchdogCheck({ ...nas, checkedAt: now - 46 * MINUTE }, now).tone, 'warn')
    assert.equal(watchdogCheck({ ...nas, checkedAt: now - 44 * MINUTE }, now).tone, 'ok')
    assert.equal(watchdogCheck({ ...laptop, checkedAt: now - 16 * MINUTE }, now).tone, 'warn')
    assert.equal(watchdogCheck({ ...laptop, checkedAt: now - 14 * MINUTE }, now).tone, 'ok')
    // a NAS watchdog that never ran is stale whatever its check time
    const never = watchdogCheck({ ...nas, lastRunAt: null }, now)
    assert.equal(never.detail, 'never ran · checked 2:20 PM · stale')
    assert.equal(never.tone, 'warn')
    assert.equal(never.problem, 'NAS watchdog stale')
  })
})

test('the NAS copies its file every 15 minutes: a healthy cycle is never stale, a watchdog that stopped is', async () => {
  // copied at 14:00 with a run at 13:56, read at 14:14 just before the next copy: the run looks 18 minutes old
  const healthy: MachineWatchdog = {
    machine: 'nas',
    state: 'reporting',
    checkedAt: at(14, 0),
    lastRunAt: at(13, 56),
    stalls: [],
    error: null
  }
  await inLanguage('en', () => {
    const fine = watchdogCheck(healthy, at(14, 14))
    assert.equal(fine.detail, 'ran 18m ago · checked 2:00 PM')
    assert.equal(fine.tone, 'ok')
    // copied at 14:00, but the watchdog's last run was 13:30: it was already 30 minutes late when copied
    const dead = watchdogCheck({ ...healthy, lastRunAt: at(13, 30) }, at(14, 5))
    assert.equal(dead.detail, 'ran 35m ago · checked 2:00 PM · stale')
    assert.equal(dead.tone, 'warn')
  })
})

test('a watchdog not reporting or unreadable is red; its own error is amber, its sentence kept as a note', async () => {
  const now = at(14, 30)
  await inLanguage('en', () => {
    assert.deepEqual(watchdogCheck({ machine: 'nas', state: 'missing' }, now), {
      key: 'nas',
      name: 'NAS watchdog',
      detail: 'not reporting',
      tone: 'bad',
      at: null,
      problem: 'NAS watchdog not reporting',
      note: null
    })
    assert.deepEqual(
      watchdogCheck(
        { machine: 'nas', state: 'failed', reason: 'ssh: connect to host nas port 22: Operation timed out' },
        now
      ),
      {
        key: 'nas',
        name: 'NAS watchdog',
        detail: 'could not be read: ssh: connect to host nas port 22: Operation timed out',
        tone: 'bad',
        at: null,
        problem: 'NAS watchdog can’t be read',
        note: null
      }
    )
    const erred = watchdogCheck(
      {
        machine: 'nas',
        state: 'reporting',
        checkedAt: at(14, 20),
        lastRunAt: at(14, 27),
        stalls: [],
        error: 'The devbox did not answer.'
      },
      now
    )
    assert.deepEqual(erred, {
      key: 'nas',
      name: 'NAS watchdog',
      detail: 'ran 3m ago · checked 2:20 PM',
      tone: 'warn',
      at: at(14, 20),
      problem: 'NAS watchdog reports an error',
      note: 'The devbox did not answer.'
    })
  })
  assert.equal(watchdogCheck({ machine: 'laptop', state: 'missing' }, now).detail, 'ne rend pas compte')
})

/** An answer its bot left unread, reminded after 30 minutes, as the worker lists it at `now`. */
const unanswered = (number: number, answeredAt: number, now: number) => {
  const nudgedAt = answeredAt + 30 * MINUTE
  const stall = { kind: 'no_reply', at: answeredAt } as const
  const yours = isYours(stall, { at: nudgedAt, auto: true }, false, now)
  return item({
    number,
    bot: 'Seed Keeper',
    status: 'waiting',
    title: `Arroser la planche ${number}`,
    stalled: { ...stall, nudgedAt, autoNudged: true, ...(yours ? { yours } : {}) }
  })
}

test('an answer with no reply for 2 hours is unread: red, named, with each item, the oldest answer first', async () => {
  await inLanguage('en', () => {
    const now = at(20, 30)
    const check = unreadCheck([unanswered(8, at(18, 20), now), unanswered(7, at(18, 10), now)], at(20, 29), now)
    assert.deepEqual(check, {
      key: 'unread',
      name: '2 answers unread',
      detail: 'checked 8:29 PM',
      tone: 'bad',
      at: at(20, 29),
      problem: '2 answers unread',
      note: null,
      items: [
        {
          number: 7,
          bot: 'Seed Keeper',
          title: 'Arroser la planche 7',
          detail: 'No reply to your 6:10 PM answer · Nudged automatically at 6:40 PM'
        },
        {
          number: 8,
          bot: 'Seed Keeper',
          title: 'Arroser la planche 8',
          detail: 'No reply to your 6:20 PM answer · Nudged automatically at 6:50 PM'
        }
      ]
    })
    assert.equal(unreadCheck([unanswered(7, at(18, 10), now)], at(20, 29), now)?.problem, '1 answer unread')
  })
})

test('an answer is not unread before 2 hours, and other stalls never are', () => {
  const now = at(20, 30)
  const quiet = item({
    number: 9,
    stalled: { kind: 'quiet', at: now - 5 * UNREAD_AFTER, nudgedAt: null, autoNudged: false }
  })
  assert.equal(unreadCheck([unanswered(7, now - UNREAD_AFTER + MINUTE, now), quiet], now, now), null)
  assert.equal(unreadCheck([unanswered(7, now - UNREAD_AFTER, now)], now, now)?.items?.length, 1)
  assert.equal(unreadCheck([unanswered(7, now - UNREAD_AFTER, now)], now, now)?.name, '1 réponse non lue')
})
