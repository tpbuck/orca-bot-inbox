import { assert, test } from 'orca/testing'
import { NOW } from '../test-fixtures'
import { NAS_STATUS, laptopWatchdog, nasWatchdog } from './watchdogs'

const file = JSON.stringify({ checked_at: new Date(NOW).toISOString(), watchdog_last_run: null, stalls: [] })

test('the NAS status is read over the nas alias, without a prompt, within a short wait, and only read', async () => {
  const calls: string[][] = []
  const read = await nasWatchdog(async (args) => {
    calls.push(args)
    return file
  })
  assert.deepEqual(calls, [
    ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=5', '-o', 'LogLevel=ERROR', 'nas', 'cat', NAS_STATUS]
  ])
  assert.equal(NAS_STATUS, '/volume1/appdata/orca-devbox/watchdog-status.json')
  assert.equal(read.state, 'reporting')
})

test('no status file on the NAS yet reads as not reporting; any other failure says why', async () => {
  const missing = await nasWatchdog(async () => {
    throw new Error(`cat: ${NAS_STATUS}: No such file or directory`)
  })
  assert.deepEqual(missing, { machine: 'nas', state: 'missing' })
  const down = await nasWatchdog(async () => {
    throw new Error('ssh: connect to host 192.0.2.1 port 22: Operation timed out')
  })
  assert.deepEqual(down, {
    machine: 'nas',
    state: 'failed',
    reason: 'ssh: connect to host 192.0.2.1 port 22: Operation timed out'
  })
})

test('the laptop status is the local file; a missing file reads as not reporting', async () => {
  assert.equal((await laptopWatchdog(async () => file)).state, 'reporting')
  const missing = await laptopWatchdog(async () => {
    throw Object.assign(new Error('ENOENT: no such file or directory'), { code: 'ENOENT' })
  })
  assert.deepEqual(missing, { machine: 'laptop', state: 'missing' })
  const denied = await laptopWatchdog(async () => {
    throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' })
  })
  assert.deepEqual(denied, { machine: 'laptop', state: 'failed', reason: 'EACCES: permission denied' })
})
