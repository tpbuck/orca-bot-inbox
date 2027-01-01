// Reads what a pull request does to the code health counts, with the person's own `gh` login: its
// head, the factory-quality run of that head, and the quality.json that run publishes as an artifact.
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { MergeFacts, PrCheck, PrQuality, QualityMetric } from '../protocol.ts'
import { prKey, type PrRead, type PrRef, type PrToRead } from '../quality.ts'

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
export async function runsOf(gh: Gh, repo: string, head: string): Promise<Run[]> {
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
 * What GitHub says of the pull request, with the quality of its head unless it is read for its merge alone.
 * `measured` keeps each head measured, by `headKey`: a head seen before costs only the read of the pull request.
 */
export async function readPrQuality(gh: Gh, pr: PrToRead, measured: Map<string, PrQuality>): Promise<PrRead> {
  const { repo, number, mergeOnly } = pr
  // what the pull request itself says, kept when only its quality fails to read
  let fresh: Pick<PrQuality, 'checks' | 'merge' | 'mergeOnly'> = mergeOnly ? { mergeOnly } : {}
  try {
    const view = await viewPr(gh, pr)
    if (view.state !== 'OPEN') return view.state === 'MERGED' ? 'merged' : 'closed'
    // the checks, reviews and conflicts move while the head stays: they come with every read, never from what was kept
    const found = checksOf(view.statusCheckRollup)
    const merge = mergeFactsOf(view)
    fresh = { ...fresh, ...(found ? { checks: found } : {}), ...(merge ? { merge } : {}) }
    if (view.isDraft === true) return { repo, number, ...fresh, state: 'draft' }
    if (mergeOnly) return { repo, number, ...fresh, state: 'none' }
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
/** GitHub works out whether a pull request can be merged once it is asked: it is asked again after each of these. */
const ASK_AGAIN_MS = [2_000, 4_000, 8_000]

const isUndecided = (read: PrRead | undefined) =>
  typeof read === 'object' && read.state !== 'draft' && read.merge?.mergeable === 'UNKNOWN'

/**
 * The last read of each pull request asked for. One never read is read at once; an open one again once
 * `everyMs` has passed, or once a minute while its card is unfolded, or within minutes when its read
 * failed or GitHub had not worked out its merge; one found merged is never asked about again, one found
 * closed only once its item moves on.
 * The list's are read one at a time, those to be read `first` ahead of the others, a card's at once beside them.
 * `onRead` hears each read that changed.
 */
export function qualityReader(
  gh: Gh,
  everyMs: number,
  now: () => number = Date.now,
  { onRead = () => undefined, askAgainMs = ASK_AGAIN_MS }: { onRead?: () => void; askAgainMs?: readonly number[] } = {}
) {
  const results = new Map<string, PrRead>()
  const readAt = new Map<string, number>()
  const measured = new Map<string, PrQuality>()
  const reading = new Map<string, Promise<boolean>>()
  const askingAgain = new Map<string, ReturnType<typeof setTimeout>>()
  // to read on the next refresh, also when a read begun before was under way
  const stale = new Set<string>()
  // one pass over the list at a time: the next works out what is due once the one before has read it
  let queue: Promise<unknown> = Promise.resolve()
  // what goes ahead of that pass, also of one under way
  let ahead: Promise<unknown> = Promise.resolve()

  /** Reads one pull request, once however many ask; true when what it says changed. */
  function readOne(pr: PrToRead, asks = 0): Promise<boolean> {
    const key = prKey(pr)
    const under = reading.get(key)
    // one asked for again since that read began is read once more
    if (under) return stale.has(key) ? under.then(() => readOne(pr)) : under
    clearTimeout(askingAgain.get(key))
    askingAgain.delete(key)
    stale.delete(key)
    const read = readPrQuality(gh, pr, measured).then((found) => {
      const again = isUndecided(found) && asks < askAgainMs.length
      const kept: PrRead = again && typeof found === 'object' ? { ...found, checking: true } : found
      // a read asked for again is news even when it says the same: what waited for it goes on
      const awaited = readAt.get(key) === -Infinity && !stale.has(key)
      const changed = awaited || JSON.stringify(kept) !== JSON.stringify(results.get(key))
      results.set(key, kept)
      readAt.set(key, stale.has(key) ? -Infinity : now())
      reading.delete(key)
      if (again) {
        const timer = setTimeout(() => void (results.has(key) && readOne(pr, asks + 1)), askAgainMs[asks])
        timer.unref()
        askingAgain.set(key, timer)
      }
      if (changed) onRead()
      return changed
    })
    reading.set(key, read)
    return read
  }

  function isDue(pr: PrToRead, unfolded: boolean): boolean {
    const last = results.get(prKey(pr))
    if (last === undefined) return true
    if (last === 'merged') return false
    const age = now() - readAt.get(prKey(pr))!
    // a merge is for good, a closed one may be opened again: whoever opens its card is to see so
    if (last === 'closed') return stale.has(prKey(pr)) || (unfolded && age >= UNFOLDED_EVERY_MS)
    // a repo added to the Code health repos setting, or taken out of it
    if (last.mergeOnly !== pr.mergeOnly) return true
    const wait = unfolded ? UNFOLDED_EVERY_MS : everyMs
    const soon = last.state === 'failed' || isUndecided(last)
    return age >= (soon ? Math.min(wait, FAILED_EVERY_MS) : wait)
  }

  /** Forgets the pull requests no item links any more; true when there were some. */
  function forgetOthers(prs: readonly PrToRead[]): boolean {
    const asked = new Set(prs.map(prKey))
    const gone = [...results.keys()].filter((key) => !asked.has(key))
    for (const key of gone) {
      results.delete(key)
      readAt.delete(key)
    }
    return gone.length > 0
  }

  /** Reads those due, one at a time: each is a call to GitHub or a few, and no card waits on them. */
  async function readDue(
    prs: readonly PrToRead[],
    before: () => Promise<unknown>,
    only: (pr: PrToRead) => boolean = () => true
  ): Promise<boolean> {
    let changed = false
    for (const pr of prs) {
      await before()
      if (only(pr) && isDue(pr, false) && (await readOne(pr))) changed = true
    }
    return changed
  }

  async function readList(prs: readonly PrToRead[]): Promise<boolean> {
    const changed = await readDue(prs, () => ahead)
    // heads stay measured while a pull request still points at them
    const heads = new Set(
      [...results.values()].flatMap((one) =>
        typeof one === 'object' && one.state === 'measured' ? [headKey(one.repo, one.head)] : []
      )
    )
    for (const key of measured.keys()) if (!heads.has(key)) measured.delete(key)
    return changed
  }

  return {
    /** The pull request's last read; undefined before its first. */
    lastRead: (pr: PrRef) => results.get(prKey(pr)),
    /** That read, unless it is to be read again: one that may be older than what it was asked for is none. */
    readNow(pr: PrRef): PrQuality | undefined {
      const last = results.get(prKey(pr))
      return typeof last === 'object' && readAt.get(prKey(pr))! > -Infinity ? last : undefined
    },
    /** Reads the pull request on the next refresh, whatever its clock says: one just merged, or whose item moved on. */
    readAgain(pr: PrRef): void {
      stale.add(prKey(pr))
      readAt.set(prKey(pr), -Infinity)
    },
    /**
     * Reads what is due, `unfolded` for a card open now, ahead of the list; of a list, those of `first` before any
     * other, and ahead of a pass under way when nothing is known of them yet. True when something changed.
     */
    async refresh(
      prs: readonly PrToRead[],
      { unfolded = false, first = [] }: { unfolded?: boolean; first?: readonly PrToRead[] } = {}
    ): Promise<boolean> {
      if (unfolded)
        return (await Promise.all(prs.filter((pr) => isDue(pr, true)).map((pr) => readOne(pr)))).includes(true)
      // at once: a pass that waits its turn would forget what was read ahead of it since
      const forgot = forgetOthers(prs)
      // only a first read: those that failed are due again within minutes, and many that hang would hold up all others
      const unknown = (pr: PrToRead) => results.get(prKey(pr)) === undefined || stale.has(prKey(pr))
      const urgent = ahead.then(() => readDue(first, async () => undefined, unknown))
      ahead = urgent.catch(() => undefined)
      // each once, and none read ahead just now: one that hangs is due again by its turn, and would hold up the others
      const sooner = new Set(first.map(prKey))
      const list = [...first.filter((pr) => !unknown(pr)), ...prs.filter((pr) => !sooner.has(prKey(pr)))]
      const next = queue.then(() => readList(list))
      queue = next.catch(() => undefined)
      return [forgot, await urgent, await next].includes(true)
    }
  }
}
