// Reads one project's code health from GitHub with the person's own `gh` login, only with `gh api`
// GETs: the baseline on main, its commits over 30 days and the file at each, the last review of the
// written standards, and the last factory-quality run on a pull request into main.
import type { CodeHealth } from '../protocol.ts'
import { TREND_DAYS, trendOf, type BaselineVersion, type CodeRepo } from '../codehealth.ts'

type Gh = (args: string[]) => Promise<string>

const DAY = 86_400_000
const BASELINE = 'quality-baseline.json'
const STANDARDS = 'docs/architecture/CURRENT.md'
const QUALITY_WORKFLOW = 'factory-quality'
/** Runs a check leaves without checking anything: a draft's skipped run, or one a newer push replaced. */
const UNCHECKED = new Set(['skipped', 'cancelled'])

type Commit = { sha?: string; html_url?: string; commit?: { message?: string; committer?: { date?: string } } }

const api = async <T>(gh: Gh, path: string): Promise<T> => JSON.parse(await gh(['api', path])) as T

async function baselineAt(gh: Gh, repo: string, ref?: string): Promise<Record<string, number>> {
  const file = await api<{ content?: string }>(gh, `repos/${repo}/contents/${BASELINE}${ref ? `?ref=${ref}` : ''}`)
  const parsed = JSON.parse(Buffer.from(file.content ?? '', 'base64').toString('utf8')) as { metrics?: unknown }
  const metrics = parsed.metrics && typeof parsed.metrics === 'object' ? parsed.metrics : {}
  return Object.fromEntries(
    Object.entries(metrics).filter((entry): entry is [string, number] => typeof entry[1] === 'number')
  )
}

const timeOf = (commit: Commit) => Date.parse(commit.commit?.committer?.date ?? '')

/** The baseline as each commit to it left it: the one in force when the window began, then each since, oldest first. */
async function history(gh: Gh, repo: string, since: string): Promise<BaselineVersion[]> {
  const inWindow = await api<Commit[]>(gh, `repos/${repo}/commits?path=${BASELINE}&since=${since}&per_page=100`)
  const before = await api<Commit[]>(gh, `repos/${repo}/commits?path=${BASELINE}&until=${since}&per_page=1`)
  const commits = [...before.slice(0, 1), ...[...inWindow].reverse()].filter((commit) => commit.sha)
  return Promise.all(
    commits.map(async (commit) => ({
      at: timeOf(commit),
      title: (commit.commit?.message ?? '').split('\n')[0]!,
      url: commit.html_url ?? '',
      metrics: await baselineAt(gh, repo, commit.sha)
    }))
  )
}

async function reviewedAt(gh: Gh, repo: string): Promise<number | null> {
  const [last] = await api<Commit[]>(gh, `repos/${repo}/commits?path=${STANDARDS}&per_page=1`)
  return last ? timeOf(last) : null
}

/**
 * Whether the repo has the factory-quality workflow, and its heartbeat: it runs only on pull requests,
 * so the latest run into main that checked anything. An answer without its list is a failed read, never
 * "no workflow" or "no run".
 */
async function qualityCheck(gh: Gh, repo: string): Promise<{ hasWorkflow: boolean; heartbeat: number | null }> {
  const { workflows } = await api<{ workflows?: { id?: number; name?: string }[] }>(
    gh,
    `repos/${repo}/actions/workflows?per_page=100`
  )
  if (!workflows) throw new Error('GitHub did not list the workflows')
  const workflow = workflows.find((one) => one.name === QUALITY_WORKFLOW)
  if (!workflow) return { hasWorkflow: false, heartbeat: null }
  const { workflow_runs: runs } = await api<{
    workflow_runs?: { created_at?: string; conclusion?: string | null; pull_requests?: { base?: { ref?: string } }[] }[]
  }>(gh, `repos/${repo}/actions/workflows/${workflow.id}/runs?event=pull_request&per_page=30`)
  if (!runs) throw new Error('GitHub did not list the quality check runs')
  // GitHub names a run's pull request only while it is open: a run naming none is taken as into main
  const run = runs.find((one) => {
    const bases = (one.pull_requests ?? []).map((pr) => pr.base?.ref)
    return !UNCHECKED.has(one.conclusion ?? '') && (!bases.length || bases.includes('main'))
  })
  return { hasWorkflow: true, heartbeat: run?.created_at ? Date.parse(run.created_at) : null }
}

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

export async function readCodeHealth(
  gh: Gh,
  { name, repo, noCheckByDesign = false }: CodeRepo,
  now: number
): Promise<CodeHealth> {
  let current: Record<string, number>
  try {
    current = await baselineAt(gh, repo)
  } catch (error) {
    const reason = reasonOf(error)
    return reason.includes('HTTP 404') ? { name, repo, state: 'missing' } : { name, repo, state: 'failed', reason }
  }
  try {
    const since = now - TREND_DAYS * DAY
    const [versions, reviewed, check] = await Promise.all([
      history(gh, repo, new Date(since).toISOString()),
      reviewedAt(gh, repo),
      qualityCheck(gh, repo)
    ])
    return {
      name,
      repo,
      state: 'read',
      metrics: trendOf(current, versions, since),
      reviewedAt: reviewed,
      noCheckByDesign,
      ...check
    }
  } catch (error) {
    return { name, repo, state: 'failed', reason: reasonOf(error) }
  }
}
