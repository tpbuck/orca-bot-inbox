import { assert, test } from 'orca/testing'
import { NOW, inLanguage } from './test-fixtures'
import { WATCHDOG_STALE_AFTER, machineStallLabel, parseWatchdog, stalledLine, watchdogLine } from './watchdog'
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

test('the stalled line is always there, with when the bots were last read', async () => {
  await inLanguage('en', () => {
    assert.equal(stalledLine(0, at(14, 30), at(14, 31)), 'None stalled · checked 2:30 PM')
    assert.equal(stalledLine(3, at(14, 30), at(14, 31)), '3 stalled · checked 2:30 PM')
  })
  assert.equal(stalledLine(0, at(14, 30), at(14, 31)), 'Rien au point mort · vérifié à 14:30')
})

test('a fresh NAS watchdog says when it ran and when it checked, unflagged', async () => {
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
    assert.deepEqual(watchdogLine(nas, now), {
      text: 'NAS watchdog · ran 3m ago · checked 2:20 PM',
      warn: false,
      note: null
    })
    assert.deepEqual(watchdogLine({ ...nas, machine: 'laptop', lastRunAt: null }, now), {
      text: 'Laptop watchdog · checked 2:20 PM',
      warn: false,
      note: null
    })
  })
})

test('a watchdog past its time is flagged stale', async () => {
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
    assert.equal(watchdogLine({ ...nas, checkedAt: now - 46 * MINUTE }, now).warn, true)
    assert.equal(watchdogLine({ ...nas, checkedAt: now - 44 * MINUTE }, now).warn, false)
    assert.equal(watchdogLine({ ...laptop, checkedAt: now - 16 * MINUTE }, now).warn, true)
    assert.equal(watchdogLine({ ...laptop, checkedAt: now - 14 * MINUTE }, now).warn, false)
    // a NAS watchdog that never ran is stale whatever its check time
    assert.deepEqual(watchdogLine({ ...nas, lastRunAt: null }, now), {
      text: 'NAS watchdog · never ran · checked 2:20 PM · stale',
      warn: true,
      note: null
    })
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
    assert.deepEqual(watchdogLine(healthy, at(14, 14)), {
      text: 'NAS watchdog · ran 18m ago · checked 2:00 PM',
      warn: false,
      note: null
    })
    // copied at 14:00, but the watchdog's last run was 13:30: it was already 30 minutes late when copied
    const dead = watchdogLine({ ...healthy, lastRunAt: at(13, 30) }, at(14, 5))
    assert.equal(dead.text, 'NAS watchdog · ran 35m ago · checked 2:00 PM · stale')
    assert.equal(dead.warn, true)
  })
})

test('a missing file, a failed read and the watchdog’s own error are said in plain words', async () => {
  const now = at(14, 30)
  await inLanguage('en', () => {
    assert.deepEqual(watchdogLine({ machine: 'nas', state: 'missing' }, now), {
      text: 'NAS watchdog · not reporting',
      warn: true,
      note: null
    })
    assert.deepEqual(
      watchdogLine(
        { machine: 'nas', state: 'failed', reason: 'ssh: connect to host nas port 22: Operation timed out' },
        now
      ),
      {
        text: 'NAS watchdog · could not be read: ssh: connect to host nas port 22: Operation timed out',
        warn: true,
        note: null
      }
    )
    const erred = watchdogLine(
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
      text: 'NAS watchdog · ran 3m ago · checked 2:20 PM',
      warn: true,
      note: 'The devbox did not answer.'
    })
  })
  assert.equal(
    watchdogLine({ machine: 'laptop', state: 'missing' }, now).text,
    'Veille du portable · ne rend pas compte'
  )
})
