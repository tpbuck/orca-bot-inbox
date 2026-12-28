import { assert, test } from 'orca/testing'
import { DAY, NOW } from '../test-fixtures'
import { readCodeHealth } from './codehealth'

const REPO = { name: 'Garden', repo: 'example/garden-app' }
const SINCE = new Date(NOW - 30 * DAY).toISOString()
const file = (metrics: Record<string, number>) => ({
  content: Buffer.from(JSON.stringify({ metrics, note: 'Counts that may only go down.' })).toString('base64'),
  encoding: 'base64'
})
const commit = (sha: string, at: number, title: string) => ({
  sha,
  html_url: `https://github.com/example/garden-app/commit/${sha}`,
  commit: { message: `${title}\n\nLonger body.`, committer: { date: new Date(at).toISOString() } }
})

/** What GitHub answers each `gh api` path with, as the reader asks for it. */
const answers: Record<string, unknown> = {
  'repos/example/garden-app/contents/quality-baseline.json': file({ 'design:errors': 232, 'smell:large-file': 28 }),
  [`repos/example/garden-app/commits?path=quality-baseline.json&since=${SINCE}&per_page=100`]: [
    commit('c3', NOW - 2 * DAY, 'feat(seeds): a shelf page (#93)'),
    commit('c2', NOW - 10 * DAY, 'refactor: share the bed list (#80)')
  ],
  [`repos/example/garden-app/commits?path=quality-baseline.json&until=${SINCE}&per_page=1`]: [
    commit('c1', NOW - 40 * DAY, 'chore: lock in the counts')
  ],
  'repos/example/garden-app/contents/quality-baseline.json?ref=c1': file({ 'design:errors': 225 }),
  'repos/example/garden-app/contents/quality-baseline.json?ref=c2': file({ 'design:errors': 220 }),
  'repos/example/garden-app/contents/quality-baseline.json?ref=c3': file({
    'design:errors': 232,
    'smell:large-file': 28
  }),
  'repos/example/garden-app/commits?path=docs/architecture/CURRENT.md&per_page=1': [
    commit('d1', NOW - 3 * DAY, 'docs: review the standards')
  ],
  'repos/example/garden-app/actions/workflows?per_page=100': {
    workflows: [
      { id: 7, name: 'Build and Deploy' },
      { id: 9, name: 'factory-quality' }
    ]
  },
  'repos/example/garden-app/actions/workflows/9/runs?event=pull_request&per_page=30': {
    workflow_runs: [
      {
        created_at: new Date(NOW - DAY).toISOString(),
        conclusion: 'skipped',
        pull_requests: [{ base: { ref: 'main' } }]
      },
      {
        created_at: new Date(NOW - 2 * DAY).toISOString(),
        conclusion: 'cancelled',
        pull_requests: [{ base: { ref: 'main' } }]
      },
      {
        created_at: new Date(NOW - 3 * DAY).toISOString(),
        conclusion: 'success',
        pull_requests: [{ base: { ref: 'release' } }]
      },
      // GitHub stops naming the pull request once it is merged: a run that names no base counts
      { created_at: new Date(NOW - 3.5 * DAY).toISOString(), conclusion: 'success', pull_requests: [] },
      {
        created_at: new Date(NOW - 4 * DAY).toISOString(),
        conclusion: 'failure',
        pull_requests: [{ base: { ref: 'main' } }]
      }
    ]
  }
}

const gh =
  (table: Record<string, unknown>, calls: string[][] = []) =>
  async (args: string[]): Promise<string> => {
    calls.push(args)
    const path = args[1]!
    if (!(path in table)) throw new Error('gh: Not Found (HTTP 404)')
    return JSON.stringify(table[path])
  }

test('a repo is read with gh api, read only: the baseline, its 30 days of commits, the standards review and the last quality check', async () => {
  const calls: string[][] = []
  const health = await readCodeHealth(gh(answers, calls), REPO, NOW)
  assert.ok(calls.every((args) => args[0] === 'api' && args.length === 2))
  assert.deepEqual(health, {
    name: 'Garden',
    repo: 'example/garden-app',
    state: 'read',
    reviewedAt: NOW - 3 * DAY,
    // the latest run into main that checked anything: skipped and cancelled runs, and other bases, do not count
    hasWorkflow: true,
    noCheckByDesign: false,
    heartbeat: NOW - 3.5 * DAY,
    metrics: [
      {
        key: 'design:errors',
        value: 232,
        change: 7,
        rises: [
          {
            by: 12,
            title: 'feat(seeds): a shelf page (#93)',
            url: 'https://github.com/example/garden-app/commit/c3'
          }
        ]
      },
      { key: 'smell:large-file', value: 28, change: null, rises: [] }
    ]
  })
})

test('no baseline on main reads as missing; no standards file leaves that part empty', async () => {
  const { 'repos/example/garden-app/contents/quality-baseline.json': _, ...withoutBaseline } = answers
  assert.deepEqual(await readCodeHealth(gh(withoutBaseline), REPO, NOW), { ...REPO, state: 'missing' })
  const bare = {
    ...answers,
    'repos/example/garden-app/commits?path=docs/architecture/CURRENT.md&per_page=1': []
  }
  const health = await readCodeHealth(gh(bare), REPO, NOW)
  assert.equal(health.state === 'read' && health.reviewedAt, null)
})

const WORKFLOWS = 'repos/example/garden-app/actions/workflows?per_page=100'
const RUNS = 'repos/example/garden-app/actions/workflows/9/runs?event=pull_request&per_page=30'
const LISTED = { ...REPO, noCheckByDesign: true }

test('no quality workflow is told apart from one that never ran, with whether the setting lists the repo', async () => {
  const checkOf = async (table: Record<string, unknown>, repo: typeof REPO) => {
    const health = await readCodeHealth(gh(table), repo, NOW)
    assert.ok(health.state === 'read')
    assert.equal(health.metrics.length, 2)
    return [health.hasWorkflow, health.noCheckByDesign, health.heartbeat]
  }
  const none = { ...answers, [WORKFLOWS]: { total_count: 1, workflows: [{ id: 7, name: 'Build and Deploy' }] } }
  assert.deepEqual(await checkOf(none, REPO), [false, false, null])
  assert.deepEqual(await checkOf(none, LISTED), [false, true, null])
  const neverRan = { ...answers, [RUNS]: { workflow_runs: [] } }
  assert.deepEqual(await checkOf(neverRan, REPO), [true, false, null])
  assert.deepEqual(await checkOf(neverRan, LISTED), [true, true, null])
})

test('workflows or runs that can’t be read are a failed read, never "no check", even for a repo listed as having none', async () => {
  const { [WORKFLOWS]: _, ...noWorkflows } = answers
  const { [RUNS]: __, ...noRuns } = answers
  for (const table of [noWorkflows, noRuns])
    assert.deepEqual(await readCodeHealth(gh(table), LISTED, NOW), {
      ...REPO,
      state: 'failed',
      reason: 'gh: Not Found (HTTP 404)'
    })
  // an answer without the list says nothing about whether there is a workflow
  for (const table of [
    { ...answers, [WORKFLOWS]: { message: 'Unavailable' } },
    { ...answers, [RUNS]: { message: 'Unavailable' } }
  ])
    assert.equal((await readCodeHealth(gh(table), LISTED, NOW)).state, 'failed')
})

test('any other failure says why, on the line of its repo', async () => {
  const denied = async () => {
    throw new Error('gh: Bad credentials (HTTP 401)')
  }
  assert.deepEqual(await readCodeHealth(denied, REPO, NOW), {
    ...REPO,
    state: 'failed',
    reason: 'gh: Bad credentials (HTTP 401)'
  })
})
