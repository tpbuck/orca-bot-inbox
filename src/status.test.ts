import { assert, test } from 'orca/testing'
import { DAY, NOW, inLanguage, item } from './test-fixtures'
import { statusOf } from './status'
import { stalledCheck, unreadCheck, watchdogCheck } from './watchdog'
import { projectStatus } from './codehealth'
import type { CodeHealth, MachineWatchdog } from './protocol'

const MINUTE = 60_000
const at = (hours: number, minutes: number) => {
  const date = new Date(NOW)
  date.setHours(hours, minutes, 0, 0)
  return date.getTime()
}
const now = at(15, 40)
const reporting = (machine: 'laptop' | 'nas', checkedAt: number, fields: Partial<MachineWatchdog> = {}) =>
  ({
    machine,
    state: 'reporting',
    checkedAt,
    lastRunAt: checkedAt,
    stalls: [],
    error: null,
    ...fields
  }) as MachineWatchdog
const garden = (fields: Partial<Extract<CodeHealth, { state: 'read' }>> = {}): CodeHealth => ({
  name: 'Garden',
  repo: 'example/garden-app',
  state: 'read',
  reviewedAt: null,
  hasWorkflow: true,
  noCheckByDesign: false,
  heartbeat: NOW - DAY,
  metrics: [{ key: 'design:errors', value: 232, change: 0, rises: [] }],
  ...fields
})

test('when every check is fine the line says so, quietly, with the time of the oldest check', async () => {
  await inLanguage('en', () => {
    const status = statusOf(
      [
        stalledCheck(0, at(15, 36), now),
        watchdogCheck(reporting('laptop', at(15, 33)), now),
        watchdogCheck(reporting('nas', at(15, 30)), now)
      ],
      [projectStatus(garden(), now)],
      null,
      now
    )
    assert.equal(status.tone, 'ok')
    assert.equal(status.summary, 'All checks OK · 3:30 PM')
    assert.deepEqual(
      status.checks.map((check) => check.name),
      ['None stalled', 'Laptop watchdog', 'NAS watchdog']
    )
  })
  assert.equal(statusOf([stalledCheck(0, at(15, 36), now)], [], null, now).summary, 'Tout va bien · 15:36')
})

test('a project with no GitHub check by design leaves the line as it is', async () => {
  await inLanguage('en', () => {
    const checks = [stalledCheck(0, at(15, 36), now)]
    const byDesign = garden({ hasWorkflow: false, noCheckByDesign: true, heartbeat: null })
    const status = statusOf(checks, [projectStatus(byDesign, now)], null, now)
    assert.equal(status.tone, 'ok')
    assert.equal(status.summary, 'All checks OK · 3:36 PM')
  })
})

test('a problem turns the line amber and names it; a check that can’t be read or isn’t reporting turns it red, named first', async () => {
  await inLanguage('en', () => {
    const rose = garden({
      metrics: [{ key: 'design:errors', value: 232, change: 7, rises: [{ by: 7, title: 'feat: a page', url: 'u' }] }]
    })
    const amber = statusOf(
      [
        stalledCheck(0, at(15, 36), now),
        watchdogCheck(reporting('laptop', at(15, 33)), now),
        watchdogCheck(reporting('nas', now - 50 * MINUTE), now)
      ],
      [projectStatus(rose, now)],
      null,
      now
    )
    assert.equal(amber.tone, 'warn')
    assert.equal(amber.summary, 'NAS watchdog stale · design errors up 7 in Garden')
    const red = statusOf(
      [
        stalledCheck(2, at(15, 36), now),
        watchdogCheck({ machine: 'laptop', state: 'missing' }, now),
        watchdogCheck(reporting('nas', at(15, 30)), now)
      ],
      [projectStatus(rose, now), projectStatus({ name: 'Seeds', repo: 'example/seed-shelf', state: 'missing' }, now)],
      null,
      now
    )
    assert.equal(red.tone, 'bad')
    assert.equal(
      red.summary,
      'Laptop watchdog not reporting · Seeds has no quality baseline · 2 stalled · design errors up 7 in Garden'
    )
  })
})

test('with no project listed, the panel keeps the hint on how to list one, and the line is not a problem', async () => {
  await inLanguage('en', () => {
    const status = statusOf([stalledCheck(0, at(15, 36), now)], [], 'Code health: list projects…', now)
    assert.equal(status.tone, 'ok')
    assert.equal(status.hint, 'Code health: list projects…')
  })
})

test('an answer unread turns the line red and is named first, ahead of every other problem', async () => {
  await inLanguage('en', () => {
    const unread = item({
      number: 7,
      bot: 'Seed Keeper',
      status: 'waiting',
      stalled: { kind: 'no_reply', at: now - 3 * 60 * MINUTE, nudgedAt: null, autoNudged: false, yours: true }
    })
    const status = statusOf(
      [
        unreadCheck([unread], at(15, 36), now)!,
        stalledCheck(1, at(15, 36), now),
        watchdogCheck({ machine: 'laptop', state: 'missing' }, now),
        watchdogCheck(reporting('nas', at(15, 30)), now)
      ],
      [projectStatus({ name: 'Seeds', repo: 'example/seed-shelf', state: 'missing' }, now)],
      null,
      now
    )
    assert.equal(status.tone, 'bad')
    assert.equal(
      status.summary,
      '1 answer unread · Laptop watchdog not reporting · Seeds has no quality baseline · 1 stalled'
    )
  })
})
