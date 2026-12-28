import { readFileSync } from 'node:fs'
import { assert, test } from 'orca/testing'
import { DAY, NOW, inLanguage } from './test-fixtures'
import {
  DEFAULT_CODE_HEALTH_REPOS,
  HEARTBEAT_STALE_AFTER,
  codeHealthReposOf,
  metricName,
  projectStatus,
  trendOf,
  type BaselineVersion
} from './codehealth'
import type { CodeHealth } from './protocol'

test('the Code health repos setting is "Name = owner/repo" pairs, in order, and lists no project until the person names one', () => {
  assert.equal(DEFAULT_CODE_HEALTH_REPOS, '')
  assert.deepEqual(codeHealthReposOf(undefined), [])
  // a repo without a name is named by the repo; a part that is not owner/repo is skipped
  assert.deepEqual(codeHealthReposOf(' Garden = example/garden-app ;example/seed-shelf; Weeds = nope; ;'), [
    { name: 'Garden', repo: 'example/garden-app' },
    { name: 'seed-shelf', repo: 'example/seed-shelf' }
  ])
})

test('the Repos with no GitHub check setting marks the listed repos, by owner/repo in any case; one it does not name is unmarked', () => {
  const repos = 'Garden = example/garden-app; Seeds = example/seed-shelf'
  const garden = { name: 'Garden', repo: 'example/garden-app' }
  const seeds = { name: 'Seeds', repo: 'example/seed-shelf' }
  assert.deepEqual(codeHealthReposOf(repos, 'Example/Seed-Shelf'), [garden, { ...seeds, noCheckByDesign: true }])
  // the same pairs as Code health repos are read too
  assert.deepEqual(codeHealthReposOf(repos, 'Shelf = example/seed-shelf;'), [
    garden,
    { ...seeds, noCheckByDesign: true }
  ])
  // a name alone, a repo not under Code health repos, or nothing marks none
  for (const setting of ['Seeds', 'example/other', '', undefined])
    assert.deepEqual(codeHealthReposOf(repos, setting), [garden, seeds])
})

test('the manifest names no repo with no GitHub check until the person does', () => {
  const manifest = JSON.parse(readFileSync(new URL('../orca-plugin.json', import.meta.url), 'utf8')) as {
    contributes: { settings: { key: string; title: string; default: unknown }[] }
  }
  const setting = manifest.contributes.settings.find((one) => one.key === 'noCheckRepos')
  assert.equal(setting?.title, 'Repos with no GitHub check')
  assert.equal(setting?.default, '')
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
  hasWorkflow: true,
  noCheckByDesign: false,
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

test('each count has a plain name; one the panel does not know is written out from its key', async () => {
  await inLanguage('en', () => {
    assert.equal(metricName('design:errors'), 'Design errors')
    assert.equal(metricName('duplication:lines'), 'Duplicated lines')
    assert.equal(metricName('smell:long-function'), 'Long functions')
    assert.equal(metricName('architecture:exceptions'), 'Standards exceptions')
    assert.equal(metricName('smell:god-object'), 'God object')
    assert.equal(metricName('tests:skipped_cases'), 'Tests skipped cases')
  })
  assert.equal(metricName('design:errors'), 'Erreurs de conception')
})

const names = (rows: { name: string; change: string; warn: boolean }[]) =>
  rows.map((row) => `${row.warn ? '!' : ''}${row.name} ${row.change}`)

test('a project shows only the counts that changed in 30 days, rises first with their commits, the rest unchanged', async () => {
  await inLanguage('en', () => {
    const project = projectStatus(read(), NOW)
    assert.equal(project.name, 'Garden')
    assert.equal(project.tone, 'warn')
    assert.equal(
      project.detail,
      `checked ${new Date(NOW - DAY).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} · standards reviewed Nov 24`
    )
    assert.deepEqual(names(project.changed), [
      '!Design errors up 7 in 30 days',
      'Duplicated blocks down 3 in 30 days',
      'Duplicated lines down 82 in 30 days',
      'Large files new in 30 days'
    ])
    assert.deepEqual(project.changed[0], {
      key: 'design:errors',
      name: 'Design errors',
      value: '232',
      change: 'up 7 in 30 days',
      warn: true,
      rises: [{ by: 'up 7', title: 'feat(seeds): a shelf page (#93)', url: 'u' }]
    })
    assert.deepEqual(names(project.unchanged), [
      'Standards exceptions no change in 30 days',
      'Standards violations no change in 30 days',
      'Long functions no change in 30 days',
      'Wording errors no change in 30 days'
    ])
    assert.deepEqual(project.problems, [{ tone: 'warn', text: 'design errors up 7 in Garden' }])
  })
  assert.deepEqual(projectStatus(read(), NOW).problems, [
    { tone: 'warn', text: 'erreurs de conception en hausse de 7 dans Garden' }
  ])
})

test('a project where nothing rose is fine', async () => {
  const calm = read({ metrics: [{ key: 'design:errors', value: 10, change: -2, rises: [] }], reviewedAt: null })
  await inLanguage('en', () => {
    const project = projectStatus(calm, NOW)
    assert.equal(project.tone, 'ok')
    assert.deepEqual(project.problems, [])
    assert.match(project.detail, /^checked \w{3} \d+$/)
  })
})

test('a quality check that has not run on a pull request into main for 7 days is stale and amber; one that never ran is red', async () => {
  assert.equal(HEARTBEAT_STALE_AFTER, 7 * DAY)
  const calm = { metrics: [], reviewedAt: null }
  await inLanguage('en', () => {
    const late = projectStatus(read({ ...calm, heartbeat: NOW - 8 * DAY }), NOW)
    assert.match(late.detail, /^checked \w{3} \d+ · stale$/)
    assert.equal(late.tone, 'warn')
    assert.deepEqual(late.problems, [{ tone: 'warn', text: 'Garden quality check stale' }])
    assert.equal(projectStatus(read({ ...calm, heartbeat: NOW - 6 * DAY }), NOW).tone, 'ok')
    const never = projectStatus(read({ ...calm, heartbeat: null }), NOW)
    assert.equal(never.detail, 'quality check never ran')
    assert.deepEqual(never.problems, [{ tone: 'bad', text: 'Garden quality check never ran' }])
    assert.equal(never.tone, 'bad')
  })
})

test('a project listed as having no GitHub check says so in neutral, keeps its counts, and claims no run', async () => {
  const byDesign = { hasWorkflow: false, noCheckByDesign: true, heartbeat: null }
  const calm = [{ key: 'design:errors', value: 10, change: 0, rises: [] }]
  await inLanguage('en', () => {
    const project = projectStatus(read({ ...byDesign, metrics: calm }), NOW)
    assert.equal(project.detail, 'no GitHub check · standards reviewed Nov 24')
    assert.equal(project.tone, 'neutral')
    assert.deepEqual(project.problems, [])
    assert.deepEqual(names(project.unchanged), ['Design errors no change in 30 days'])
    // a count that rose is still worth a look
    const rose = projectStatus(read(byDesign), NOW)
    assert.equal(rose.tone, 'warn')
    assert.deepEqual(rose.problems, [{ tone: 'warn', text: 'design errors up 7 in Garden' }])
  })
})

test('a project with no workflow that is not listed is red: a lost check never goes quiet', async () => {
  const lost = { hasWorkflow: false, noCheckByDesign: false, heartbeat: null, metrics: [], reviewedAt: null }
  await inLanguage('en', () => {
    const project = projectStatus(read(lost), NOW)
    assert.equal(project.tone, 'bad')
    assert.equal(
      project.detail,
      'no factory-quality workflow on GitHub (if on purpose, add it to the "Repos with no GitHub check" setting)'
    )
    assert.deepEqual(project.problems, [{ tone: 'bad', text: 'Garden has no quality check workflow' }])
  })
})

test('a project listed as having no GitHub check that has one is judged by its runs, and amber until it is off the list', async () => {
  const listed = { hasWorkflow: true, noCheckByDesign: true, metrics: [], reviewedAt: null }
  await inLanguage('en', () => {
    const ran = projectStatus(read(listed), NOW)
    assert.equal(ran.tone, 'warn')
    assert.match(ran.detail, /^checked \w{3} \d+ · remove it from the "Repos with no GitHub check" setting$/)
    assert.deepEqual(ran.problems, [{ tone: 'warn', text: 'Garden has a GitHub check but is listed as having none' }])
    const never = projectStatus(read({ ...listed, heartbeat: null }), NOW)
    assert.equal(never.tone, 'bad')
    assert.equal(never.problems[0]!.text, 'Garden quality check never ran')
  })
})

test('a repo without a baseline and a failed read are red; one not read yet is only reading', async () => {
  const repo = { name: 'Garden', repo: 'example/garden-app' }
  await inLanguage('en', () => {
    const missing = projectStatus({ ...repo, state: 'missing' }, NOW)
    assert.equal(missing.detail, 'no quality-baseline.json on main')
    assert.deepEqual(missing.problems, [{ tone: 'bad', text: 'Garden has no quality baseline' }])
    const reading = projectStatus({ ...repo, state: 'reading' }, NOW)
    assert.equal(reading.detail, 'reading…')
    assert.equal(reading.tone, 'ok')
    assert.deepEqual(reading.problems, [])
    const failed = projectStatus({ ...repo, state: 'failed', reason: 'gh: Bad credentials (HTTP 401)' }, NOW)
    assert.equal(failed.detail, 'could not be read: gh: Bad credentials (HTTP 401)')
    assert.deepEqual(failed.problems, [{ tone: 'bad', text: 'Garden code health can’t be read' }])
    assert.deepEqual([missing.changed, missing.unchanged], [[], []])
  })
  assert.equal(projectStatus({ ...repo, state: 'missing' }, NOW).detail, 'pas de quality-baseline.json sur main')
})
