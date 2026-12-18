import { readFileSync } from 'node:fs'
import { assert, test } from 'orca/testing'
import { DAY, NOW, inLanguage } from './test-fixtures'
import {
  DEFAULT_CODE_HEALTH_REPOS,
  HEARTBEAT_STALE_AFTER,
  codeHealthLine,
  codeHealthReposOf,
  trendOf,
  type BaselineVersion
} from './codehealth'
import type { CodeHealth } from './protocol'

test('the Code health repos setting is "Name = owner/repo" pairs, in order, defaulting to the three factory projects', () => {
  assert.deepEqual(codeHealthReposOf(undefined), [
    { name: 'TRACE', repo: 'software-aei/trace-app' },
    { name: 'Opal', repo: 'software-aei/opal-app' },
    { name: 'Staffing Guidance', repo: 'software-aei/division-capacity-report' }
  ])
  assert.equal(codeHealthReposOf(undefined).length, codeHealthReposOf(DEFAULT_CODE_HEALTH_REPOS).length)
  // a repo without a name is named by the repo; a part that is not owner/repo is skipped
  assert.deepEqual(codeHealthReposOf(' Garden = example/garden-app ;example/seed-shelf; Weeds = nope; ;'), [
    { name: 'Garden', repo: 'example/garden-app' },
    { name: 'seed-shelf', repo: 'example/seed-shelf' }
  ])
  // emptied by the person, no line is read
  assert.deepEqual(codeHealthReposOf(''), [])
})

test("the manifest's Code health repos default is the list the worker falls back to", () => {
  const manifest = JSON.parse(readFileSync(new URL('../orca-plugin.json', import.meta.url), 'utf8')) as {
    contributes: { settings: { key: string; title: string; default: unknown }[] }
  }
  const setting = manifest.contributes.settings.find((one) => one.key === 'codeHealthRepos')
  assert.equal(setting?.title, 'Code health repos')
  assert.equal(setting?.default, DEFAULT_CODE_HEALTH_REPOS)
})

const version = (
  at: number,
  metrics: Record<string, number>,
  title = 'chore: lock in the counts'
): BaselineVersion => ({
  at,
  title,
  url: `https://github.com/example/garden-app/commit/${at}`,
  metrics
})

test('each metric carries its 30-day change and the commits that raised it', () => {
  const since = NOW - 30 * DAY
  const versions = [
    // the file as it stood when the 30 days began
    version(since - 5 * DAY, { 'design:errors': 225, 'duplication:lines': 1228 }),
    version(since + 2 * DAY, { 'design:errors': 230, 'duplication:lines': 1228 }, 'feat(beds): draw each bed (#71)'),
    version(since + 9 * DAY, { 'design:errors': 228, 'duplication:lines': 1146 }, 'refactor: share the bed list (#80)'),
    version(since + 20 * DAY, { 'design:errors': 232, 'duplication:lines': 1146 }, 'feat(seeds): a shelf page (#93)')
  ]
  const current = { 'design:errors': 232, 'duplication:lines': 1146, 'words:errors': 4 }
  assert.deepEqual(trendOf(current, versions, since), [
    {
      key: 'design:errors',
      value: 232,
      change: 7,
      rises: [
        { by: 5, title: 'feat(beds): draw each bed (#71)', url: versions[1]!.url },
        { by: 4, title: 'feat(seeds): a shelf page (#93)', url: versions[3]!.url }
      ]
    },
    { key: 'duplication:lines', value: 1146, change: -82, rises: [] },
    // a metric new in the window has no change to show
    { key: 'words:errors', value: 4, change: null, rises: [] }
  ])
})

test('a file created inside the 30 days counts from its first version; a rise before the window is not a reason', () => {
  const since = NOW - 30 * DAY
  const created = [
    version(since + DAY, { 'design:errors': 10 }),
    version(since + 3 * DAY, { 'design:errors': 12 }, 'b')
  ]
  assert.deepEqual(trendOf({ 'design:errors': 12 }, created, since), [
    { key: 'design:errors', value: 12, change: 2, rises: [{ by: 2, title: 'b', url: created[1]!.url }] }
  ])
  const old = [
    version(since - 9 * DAY, { 'design:errors': 3 }),
    version(since - 2 * DAY, { 'design:errors': 8 }, 'old')
  ]
  assert.deepEqual(trendOf({ 'design:errors': 8 }, old.slice(1), since), [
    { key: 'design:errors', value: 8, change: 0, rises: [] }
  ])
})

const read = (fields: Partial<Extract<CodeHealth, { state: 'read' }>> = {}): CodeHealth => ({
  name: 'Garden',
  repo: 'example/garden-app',
  state: 'read',
  reviewedAt: Date.parse('2026-11-24T18:00:00Z'),
  heartbeat: NOW - DAY,
  metrics: [
    { key: 'architecture:exceptions', value: 18, change: 0, rises: [] },
    { key: 'architecture:violations', value: 0, change: 0, rises: [] },
    {
      key: 'design:errors',
      value: 232,
      change: 7,
      rises: [{ by: 7, title: 'feat(seeds): a shelf page (#93)', url: 'u' }]
    },
    { key: 'duplication:clones', value: 61, change: -3, rises: [] },
    { key: 'duplication:lines', value: 1146, change: -82, rises: [] },
    { key: 'smell:long-function', value: 160, change: 0, rises: [] },
    { key: 'smell:large-file', value: 28, change: null, rises: [] },
    { key: 'words:errors', value: 51, change: 0, rises: [] }
  ],
  ...fields
})

test('the line groups the metrics, marks each 30-day change, kept beside its count, and turns amber where a count rose', async () => {
  await inLanguage('en', () => {
    const line = codeHealthLine(read(), NOW)
    assert.equal(line.name, 'Garden')
    assert.deepEqual(line.parts, [
      { text: 'standards 18 exceptions, reviewed Nov 24', warn: false, title: null },
      { text: 'duplication 1,146 lines\u00a0↓82', warn: false, title: '61 clones' },
      { text: 'design 232\u00a0↑7', warn: true, title: null },
      { text: 'smells 188', warn: false, title: null },
      { text: 'words 51', warn: false, title: null },
      {
        text: `checked ${new Date(NOW - DAY).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`,
        warn: false,
        title: null
      }
    ])
    // violations are named once there are any; no review date when the standards were never written down
    const drifted = codeHealthLine(
      read({
        reviewedAt: null,
        metrics: [
          { key: 'architecture:violations', value: 2, change: 2, rises: [] },
          { key: 'architecture:exceptions', value: 18, change: 0, rises: [] }
        ]
      }),
      NOW
    )
    assert.deepEqual(drifted.parts[0], {
      text: 'standards 2 violations, 18 exceptions\u00a0↑2',
      warn: true,
      title: null
    })
    // a group the baseline does not count is left out
    assert.equal(drifted.parts.length, 2)
  })
})

test('unfolded, the line lists every metric with its change and the commit behind each rise', async () => {
  await inLanguage('en', () => {
    const { details } = codeHealthLine(read(), NOW)
    assert.deepEqual(
      details.find((row) => row.key === 'design:errors'),
      {
        key: 'design:errors',
        value: '232',
        change: '↑7 in 30 days',
        warn: true,
        rises: [{ by: '↑7', title: 'feat(seeds): a shelf page (#93)', url: 'u' }]
      }
    )
    assert.equal(details.find((row) => row.key === 'duplication:lines')?.change, '↓82 in 30 days')
    assert.equal(details.find((row) => row.key === 'words:errors')?.change, 'no change in 30 days')
    assert.equal(details.find((row) => row.key === 'smell:large-file')?.change, 'new in 30 days')
    assert.equal(details.length, 8)
  })
})

test('a quality check that has not run on a pull request into main for 7 days is flagged stale', async () => {
  assert.equal(HEARTBEAT_STALE_AFTER, 7 * DAY)
  await inLanguage('en', () => {
    const late = codeHealthLine(read({ heartbeat: NOW - 8 * DAY }), NOW).parts.at(-1)!
    assert.match(late.text, /^checked \w{3} \d+ · stale$/)
    assert.equal(late.warn, true)
    assert.equal(codeHealthLine(read({ heartbeat: NOW - 6 * DAY }), NOW).parts.at(-1)!.warn, false)
    assert.deepEqual(codeHealthLine(read({ heartbeat: null }), NOW).parts.at(-1), {
      text: 'quality check never ran',
      warn: true,
      title: null
    })
  })
})

test('a repo without a baseline, one not read yet, and a failed read each say so on their line', async () => {
  const repo = { name: 'Garden', repo: 'example/garden-app' }
  await inLanguage('en', () => {
    assert.deepEqual(codeHealthLine({ ...repo, state: 'missing' }, NOW).parts, [
      { text: 'no quality-baseline.json on main', warn: true, title: null }
    ])
    assert.deepEqual(codeHealthLine({ ...repo, state: 'reading' }, NOW).parts, [
      { text: 'reading…', warn: false, title: null }
    ])
    assert.deepEqual(
      codeHealthLine({ ...repo, state: 'failed', reason: 'gh: Bad credentials (HTTP 401)' }, NOW).parts,
      [{ text: 'could not be read: gh: Bad credentials (HTTP 401)', warn: true, title: null }]
    )
  })
  assert.equal(
    codeHealthLine({ ...repo, state: 'missing' }, NOW).parts[0]!.text,
    'pas de quality-baseline.json sur main'
  )
})
