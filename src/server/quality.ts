// Reads what a pull request does to the code health counts, with the person's own `gh` login: its
// head, the factory-quality run of that head, and the quality.json that run publishes as an artifact.
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { PrQuality, QualityMetric } from '../protocol.ts'
import { prKey, type PrRef } from '../quality.ts'

type Gh = (args: string[]) => Promise<string>

const WORKFLOW = 'factory-quality'
const ARTIFACT = 'factory-quality'
const FILE = 'quality.json'
/** Runs that stop before measuring anything. */
const UNCHECKED = new Set(['cancelled', 'skipped'])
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

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

/**
 * The quality of the pull request's head, or null once it is merged or closed. `measured` keeps each
 * head measured, by `headKey`: a head seen before costs only the read of the pull request.
 */
export async function readPrQuality(gh: Gh, pr: PrRef, measured: Map<string, PrQuality>): Promise<PrQuality | null> {
  const { repo, number } = pr
  try {
    const view = JSON.parse(
      await gh(['pr', 'view', String(number), '-R', repo, '--json', 'headRefOid,isDraft,state'])
    ) as { headRefOid?: unknown; isDraft?: unknown; state?: unknown }
    if (view.state !== 'OPEN') return null
    if (view.isDraft === true) return { repo, number, state: 'draft' }
    const head = typeof view.headRefOid === 'string' ? view.headRefOid : ''
    const known = measured.get(headKey(repo, head))
    if (known) return known
    const runs = JSON.parse(
      await gh([
        'run',
        'list',
        '-R',
        repo,
        '--workflow',
        WORKFLOW,
        '--commit',
        head,
        '--json',
        'databaseId,conclusion,status'
      ])
    ) as { databaseId?: unknown; conclusion?: unknown; status?: unknown }[]
    // newest first: a run started again replaces the one before
    const run = runs[0]
    if (!run || typeof run.databaseId !== 'number') return { repo, number, state: 'none' }
    if (run.status !== 'completed') return { repo, number, state: 'running' }
    if (UNCHECKED.has(String(run.conclusion))) return { repo, number, state: 'none' }
    const metrics = await artifactOf(gh, repo, run.databaseId)
    // a run started again may still leave one: only a measured head is kept
    if (!metrics) return { repo, number, state: 'none' }
    const quality: PrQuality = { repo, number, state: 'measured', head, metrics }
    measured.set(headKey(repo, head), quality)
    return quality
  } catch (error) {
    return { repo, number, state: 'failed', reason: reasonOf(error) }
  }
}

/**
 * The last read of each pull request asked for, read again once `everyMs` has passed, or at once when
 * one is asked for that was never read. Heads stay measured while a pull request still points at them.
 */
export function qualityReader(gh: Gh, everyMs: number, now: () => number = Date.now) {
  let results = new Map<string, PrQuality | null>()
  const measured = new Map<string, PrQuality>()
  let readAt = -Infinity
  let reading: Promise<boolean> | null = null
  return {
    /** The pull request's last read: null once merged or closed, undefined before its first read. */
    lastRead: (pr: PrRef) => results.get(prKey(pr)),
    /** Reads what is due; true when what the panel shows changed. Two refreshes at once share one read. */
    refresh(prs: readonly PrRef[]): Promise<boolean> {
      if (reading) return reading
      if (now() - readAt < everyMs && prs.every((pr) => results.has(prKey(pr)))) return Promise.resolve(false)
      readAt = now()
      reading = (async () => {
        const found = new Map<string, PrQuality | null>()
        // one at a time: each is a few calls to GitHub, and a card waits on none of them
        for (const pr of prs) if (!found.has(prKey(pr))) found.set(prKey(pr), await readPrQuality(gh, pr, measured))
        const heads = new Set(
          [...found.values()].flatMap((one) => (one?.state === 'measured' ? [headKey(one.repo, one.head)] : []))
        )
        for (const key of measured.keys()) if (!heads.has(key)) measured.delete(key)
        const changed = JSON.stringify([...found]) !== JSON.stringify([...results])
        results = found
        return changed
      })().finally(() => {
        reading = null
      })
      return reading
    }
  }
}
