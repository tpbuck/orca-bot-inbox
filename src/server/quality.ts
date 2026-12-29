// Reads what a pull request does to the code health counts, with the person's own `gh` login: its
// head, the factory-quality run of that head, and the quality.json that run publishes as an artifact.
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { MergeFacts, PrCheck, PrQuality, QualityMetric } from '../protocol.ts'
import { prKey, type PrRef } from '../quality.ts'

type Gh = (args: string[]) => Promise<string>

const WORKFLOW = 'factory-quality'
const ARTIFACT = 'factory-quality'
const FILE = 'quality.json'
/** Runs that stop before measuring anything. */
const UNCHECKED = new Set(['cancelled', 'skipped'])
/** What `gh run list` says when the repo has no workflow by that name. */
const NO_WORKFLOW = `could not find any workflows named ${WORKFLOW}`
/** What `gh run download` says when the run left no artifact by that name, or none at all. */
const NO_ARTIFACT = [
  'no artifact matches any of the names or patterns provided',
  'no valid artifacts found to download'
]

/** The key a measured head is kept under: a head's counts never change once measured. */
export const headKey = (repo: string, head: string) => `${repo}@${head}`

const isCount = (value: unknown): value is number | null => value === null || typeof value === 'number'

/** The counts of a quality.json, by key; an entry of another shape is left out. */
export function qualityMetricsOf(parsed: unknown): QualityMetric[] {
  if (!parsed || typeof parsed !== 'object') throw new Error(`${FILE} is not an object`)
  return Object.entries(parsed as Record<string, unknown>)
    .flatMap(([key, value]) => {
      const entry = value && typeof value === 'object' ? (value as Record<string, unknown>) : null
      if (!entry || !isCount(entry.base) || !isCount(entry.current)) return []
      return [{ key, base: entry.base, current: entry.current, worse: entry.worse === true }]
    })
    .sort((a, b) => a.key.localeCompare(b.key))
}

type Run = { databaseId?: unknown; conclusion?: unknown; status?: unknown }

/** The factory-quality runs of the head, newest first; none when the repo has no such workflow. */
async function runsOf(gh: Gh, repo: string, head: string): Promise<Run[]> {
  const fields = 'databaseId,conclusion,status'
  try {
    return JSON.parse(
      await gh(['run', 'list', '-R', repo, '--workflow', WORKFLOW, '--commit', head, '--json', fields])
    ) as Run[]
  } catch (error) {
    if (reasonOf(error).includes(NO_WORKFLOW)) return []
    throw error
  }
}

/** The run's quality.json, downloaded into a folder of its own and removed once read; null when it left none. */
async function artifactOf(gh: Gh, repo: string, runId: number): Promise<QualityMetric[] | null> {
  const dir = await mkdtemp(join(tmpdir(), 'bot-inbox-quality-'))
  try {
    try {
      await gh(['run', 'download', String(runId), '-R', repo, '-n', ARTIFACT, '-D', dir])
    } catch (error) {
      if (NO_ARTIFACT.some((words) => reasonOf(error).includes(words))) return null
      throw error
    }
    return qualityMetricsOf(JSON.parse(await readFile(join(dir, FILE), 'utf8')))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

/** What a CheckRun's conclusion, or a commit status's state, says once it is done. */
const DONE: Record<string, PrCheck['state']> = {
  SUCCESS: 'pass',
  NEUTRAL: 'skipped',
  SKIPPED: 'skipped',
  CANCELLED: 'cancelled',
  FAILURE: 'fail',
  ERROR: 'fail',
  TIMED_OUT: 'fail',
  ACTION_REQUIRED: 'fail',
  STARTUP_FAILURE: 'fail',
  STALE: 'fail'
}

/**
 * The head's checks, from `statusCheckRollup`: each CheckRun by its name, each commit status by its
 * context. A check run again is listed once per run, so the latest run of each name speaks.
 */
export function checksOf(rollup: unknown): PrCheck[] | null {
  if (!Array.isArray(rollup)) return null
  const latest = new Map<string, { check: PrCheck; startedAt: string }>()
  for (const raw of rollup as Record<string, unknown>[]) {
    const run = raw?.__typename === 'CheckRun'
    const name = run ? raw.name : raw?.context
    if (typeof name !== 'string' || !name) continue
    const finished = run ? raw.status === 'COMPLETED' : raw.state !== 'PENDING' && raw.state !== 'EXPECTED'
    const state = finished ? (DONE[String(run ? raw.conclusion : raw.state)] ?? 'fail') : 'running'
    const startedAt = typeof raw.startedAt === 'string' ? raw.startedAt : ''
    const key = `${run ? String(raw.workflowName ?? '') : 'status'}/${name}`
    const before = latest.get(key)
    if (!before || startedAt > before.startedAt) latest.set(key, { check: { name, state }, startedAt })
  }
  return [...latest.values()].map((entry) => entry.check)
}

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** The fields of `gh pr view` a read asks for: its state, its checks, and what GitHub says of merging it. */
const VIEW_FIELDS = 'baseRefName,headRefOid,isDraft,mergeable,reviewDecision,state,statusCheckRollup'

/** A pull request as `gh pr view --json` gives `VIEW_FIELDS`, each field unchecked. */
export type PrView = Record<string, unknown>

/** The pull request read with `gh pr view`, by number in its repo. */
export async function viewPr(gh: Gh, pr: PrRef): Promise<PrView> {
  return JSON.parse(await gh(['pr', 'view', String(pr.number), '-R', pr.repo, '--json', VIEW_FIELDS])) as PrView
}

const MERGEABLE = new Set<MergeFacts['mergeable']>(['MERGEABLE', 'CONFLICTING'])

/** What the view says of merging the pull request; null when it names no base. */
export function mergeFactsOf(view: PrView): MergeFacts | null {
  if (typeof view.baseRefName !== 'string' || !view.baseRefName) return null
  const mergeable = MERGEABLE.has(view.mergeable as MergeFacts['mergeable'])
    ? (view.mergeable as MergeFacts['mergeable'])
    : 'UNKNOWN'
  return {
    base: view.baseRefName,
    head: typeof view.headRefOid === 'string' ? view.headRefOid : '',
    mergeable,
    changesRequested: view.reviewDecision === 'CHANGES_REQUESTED'
  }
}

/**
 * The quality of the pull request's head, or null once it is merged or closed. `measured` keeps each
 * head measured, by `headKey`: a head seen before costs only the read of the pull request.
 */
export async function readPrQuality(gh: Gh, pr: PrRef, measured: Map<string, PrQuality>): Promise<PrQuality | null> {
  const { repo, number } = pr
  // what the pull request itself says, kept when only its quality fails to read
  let fresh: Pick<PrQuality, 'checks' | 'merge'> = {}
  try {
    const view = await viewPr(gh, pr)
    if (view.state !== 'OPEN') return null
    // the checks, reviews and conflicts move while the head stays: they come with every read, never from what was kept
    const found = checksOf(view.statusCheckRollup)
    const merge = mergeFactsOf(view)
    fresh = { ...(found ? { checks: found } : {}), ...(merge ? { merge } : {}) }
    if (view.isDraft === true) return { repo, number, ...fresh, state: 'draft' }
    const head = typeof view.headRefOid === 'string' ? view.headRefOid : ''
    const known = measured.get(headKey(repo, head))
    if (known) return { ...known, ...fresh }
    // a run started again replaces the one before
    const [run] = await runsOf(gh, repo, head)
    if (!run || typeof run.databaseId !== 'number') return { repo, number, ...fresh, state: 'none' }
    if (run.status !== 'completed') return { repo, number, ...fresh, state: 'running' }
    if (UNCHECKED.has(String(run.conclusion))) return { repo, number, ...fresh, state: 'none' }
    const metrics = await artifactOf(gh, repo, run.databaseId)
    // a run started again may still leave one: only a measured head is kept
    if (!metrics) return { repo, number, ...fresh, state: 'none' }
    const quality: PrQuality = { repo, number, state: 'measured', head, metrics }
    measured.set(headKey(repo, head), quality)
    return { ...quality, ...fresh }
  } catch (error) {
    return { repo, number, ...fresh, state: 'failed', reason: reasonOf(error) }
  }
}

/** An unfolded card's pull requests are read at once, but the panel asks again with each read of the list. */
const UNFOLDED_EVERY_MS = 60_000
/** A read that failed, as one made before the network is back after a sleep, is made again within minutes. */
const FAILED_EVERY_MS = 3 * 60_000

/**
 * The last read of each pull request asked for. One never read is read at once; an open one again once
 * `everyMs` has passed, or once a minute while its card is unfolded, or within minutes when its read
 * failed; one found merged or closed is never asked about again. Heads stay measured while a pull
 * request still points at them.
 */
export function qualityReader(gh: Gh, everyMs: number, now: () => number = Date.now) {
  const results = new Map<string, PrQuality | null>()
  const readAt = new Map<string, number>()
  const measured = new Map<string, PrQuality>()
  // one refresh at a time: the next works out what is due once the one before has read it
  let queue: Promise<unknown> = Promise.resolve()

  async function read(prs: readonly PrRef[], unfolded: boolean): Promise<boolean> {
    const asked = new Map(prs.map((pr) => [prKey(pr), pr] as const))
    let changed = false
    // a card's read is of its own pull requests: only the whole list's forgets those no item links
    if (!unfolded)
      for (const key of [...results.keys()])
        if (!asked.has(key)) {
          results.delete(key)
          readAt.delete(key)
          changed = true
        }
    const wait = unfolded ? UNFOLDED_EVERY_MS : everyMs
    // one at a time: each is a few calls to GitHub, and a card waits on none of them
    for (const [key, pr] of asked) {
      const last = results.get(key)
      const due = last?.state === 'failed' ? Math.min(wait, FAILED_EVERY_MS) : wait
      if (last === null || (last !== undefined && now() - readAt.get(key)! < due)) continue
      const found = await readPrQuality(gh, pr, measured)
      readAt.set(key, now())
      if (JSON.stringify(found) !== JSON.stringify(last)) changed = true
      results.set(key, found)
    }
    const heads = new Set(
      [...results.values()].flatMap((one) => (one?.state === 'measured' ? [headKey(one.repo, one.head)] : []))
    )
    for (const key of measured.keys()) if (!heads.has(key)) measured.delete(key)
    return changed
  }

  return {
    /** The pull request's last read: null once merged or closed, undefined before its first read. */
    lastRead: (pr: PrRef) => results.get(prKey(pr)),
    /** Reads the pull request on the next refresh, whatever its clock says: one just merged from the card. */
    readAgain(pr: PrRef): void {
      readAt.set(prKey(pr), -Infinity)
    },
    /** Reads what is due, `unfolded` for a card open now; true when what the panel shows changed. */
    refresh(prs: readonly PrRef[], { unfolded = false }: { unfolded?: boolean } = {}): Promise<boolean> {
      const next = queue.then(() => read(prs, unfolded))
      queue = next.catch(() => undefined)
      return next
    }
  }
}
