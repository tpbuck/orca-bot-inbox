import { assert, test } from 'orca/testing'
import { DAY, NOW, inLanguage, item } from '../test-fixtures'
import { statusOf } from '../status'
import { stalledCheck, unreadCheck, watchdogCheck } from '../watchdog'
import { projectStatus } from '../codehealth'
import { draw, findAll, textOf, withClass, type Drawn } from './drawn'
import { StatusLine, StatusPanel } from './status-view'
import type { CodeHealth } from '../protocol'

const garden: CodeHealth = {
  name: 'Garden',
  repo: 'example/garden-app',
  state: 'read',
  reviewedAt: null,
  hasWorkflow: true,
  noCheckByDesign: false,
  heartbeat: NOW - DAY,
  metrics: [
    {
      key: 'design:errors',
      value: 232,
      change: 7,
      rises: [{ by: 7, title: 'Count the new shelf rule (#88)', url: 'u' }]
    },
    { key: 'duplication:lines', value: 1146, change: -53, rises: [] },
    { key: 'smell:long-function', value: 160, change: 0, rises: [] },
    { key: 'words:errors', value: 51, change: 0, rises: [] }
  ]
}
const BY_DESIGN = {
  hasWorkflow: false,
  noCheckByDesign: true,
  heartbeat: null,
  metrics: [{ key: 'words:errors', value: 51, change: 0, rises: [] }]
}
const status = () =>
  statusOf(
    [stalledCheck(0, NOW, NOW), watchdogCheck({ machine: 'nas', state: 'missing' }, NOW)],
    [projectStatus(garden, NOW)],
    null,
    NOW
  )

test('the status line is one button: its tone, its words, and whether the panel is open', async () => {
  await inLanguage('en', () => {
    const toggled: boolean[] = []
    const line = draw(StatusLine({ status: status(), open: false, onToggle: () => toggled.push(true) }))[0] as Drawn
    assert.equal(line.type, 'button')
    assert.ok(withClass('bad')(line))
    assert.equal(line.props['aria-expanded'], false)
    assert.equal(textOf([line]), 'NAS watchdog not reporting · design errors up 7 in Garden')
    ;(line.props.onClick as () => void)()
    assert.deepEqual(toggled, [true])
  })
})

test('opened, the panel lists each check with its last time, then each project’s counts that changed, rises first with their commits', async () => {
  await inLanguage('en', () => {
    const shown: string[] = []
    const panel = draw(
      StatusPanel({ status: status(), showAll: [], onShowAll: (name) => shown.push(name), onOpenItem: () => undefined })
    )
    assert.deepEqual(
      findAll(panel, withClass('status-check')).map((row) => textOf([row]).replace(/\s+/g, ' ').trim()),
      [
        'None stalled checked ' + new Date(NOW).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
        'NAS watchdog not reporting'
      ]
    )
    const [project] = findAll(panel, withClass('status-project'))
    assert.match(textOf(findAll([project!], withClass('project-head'))), /^Garden code health/)
    assert.deepEqual(
      findAll([project!], withClass('count')).map((row) => [
        textOf([row.children.find((child) => typeof child !== 'string')!]),
        findAll([row], withClass('rise')).map((rise) => textOf([rise]).replace(/\s+/g, ' ').trim())
      ]),
      [
        ['Design errors 232 · up 7 in 30 days', ['up 7 Count the new shelf rule (#88)']],
        ['Duplicated lines 1,146 · down 53 in 30 days', []]
      ]
    )
    assert.equal(findAll([project!], withClass('warn')).length > 0, true)
    const [more] = findAll([project!], withClass('counts-more'))
    assert.equal(textOf([more!]).replace(/\s+/g, ' ').trim(), '2 other counts unchanged · Show all 4')
    const [button] = findAll([more!], (node) => node.type === 'button')
    ;(button!.props.onClick as () => void)()
    assert.deepEqual(shown, ['Garden'])
    const all = draw(
      StatusPanel({ status: status(), showAll: ['Garden'], onShowAll: () => undefined, onOpenItem: () => undefined })
    )
    assert.equal(findAll(all, withClass('count')).length, 4)
    assert.match(textOf(findAll(all, withClass('counts-more'))), /Show less/)
  })
})

test('a project with no GitHub check by design has a neutral head and still shows its counts', async () => {
  await inLanguage('en', () => {
    const project = projectStatus({ ...garden, ...BY_DESIGN }, NOW)
    const panel = draw(
      StatusPanel({
        status: statusOf([stalledCheck(0, NOW, NOW)], [project], null, NOW),
        showAll: ['Garden'],
        onShowAll: () => undefined,
        onOpenItem: () => undefined
      })
    )
    const [head] = findAll(panel, withClass('project-head'))
    assert.ok(withClass('neutral')(head!))
    assert.equal(textOf([head!]).replace(/\s+/g, ' ').trim(), 'Garden code health no GitHub check')
    assert.equal(findAll(panel, withClass('count')).length, 1)
  })
})

test('the panel keeps the hint on listing projects, and a watchdog’s own error as a note', async () => {
  await inLanguage('en', () => {
    const erred = statusOf(
      [
        watchdogCheck(
          {
            machine: 'nas',
            state: 'reporting',
            checkedAt: NOW,
            lastRunAt: NOW,
            stalls: [],
            error: 'The devbox did not answer.'
          },
          NOW
        )
      ],
      [],
      'Code health: list projects…',
      NOW
    )
    const panel = draw(
      StatusPanel({ status: erred, showAll: [], onShowAll: () => undefined, onOpenItem: () => undefined })
    )
    assert.equal(textOf(findAll(panel, withClass('status-note'))), 'The devbox did not answer.')
    assert.equal(textOf(findAll(panel, withClass('status-hint'))), 'Code health: list projects…')
  })
})

test('the unread check lists its items, and pressing one opens it', async () => {
  await inLanguage('en', () => {
    const answeredAt = NOW - 3 * 3_600_000
    const unread = item({
      number: 7,
      bot: 'Seed Keeper',
      status: 'waiting',
      title: 'Water the seedlings',
      stalled: { kind: 'no_reply', at: answeredAt, nudgedAt: answeredAt + 1_800_000, autoNudged: true, yours: true }
    })
    const opened: { number: number; bot: string }[] = []
    const panel = draw(
      StatusPanel({
        status: statusOf([unreadCheck([unread], NOW, NOW)!, stalledCheck(1, NOW, NOW)], [], null, NOW),
        showAll: [],
        onShowAll: () => undefined,
        onOpenItem: (ref) => opened.push(ref)
      })
    )
    const [row] = findAll(panel, withClass('status-item'))
    const [button] = findAll([row!], (node) => node.type === 'button')
    assert.equal(textOf([button!]).replace(/\s+/g, ' ').trim(), 'Seed Keeper 7 Water the seedlings')
    assert.match(textOf(findAll([row!], withClass('muted'))), /^No reply to your .+ answer · Nudged automatically at /)
    ;(button!.props.onClick as () => void)()
    assert.deepEqual(opened, [{ number: 7, bot: 'Seed Keeper' }])
  })
})
