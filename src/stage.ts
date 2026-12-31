// Where an item's work stands, worked out from what Orca records for it: its linked pull requests,
// its linked workers, a linked page, its status and its Waiting note. No guess is made: the first
// stage that fits wins, and with several pull requests the one furthest behind sets it.
import type { ItemStatus, PrProgress, Progress } from './protocol'

export type StageKind =
  // never worked out by stageOf: it flags your answer in the unfolded card, and the row sits in Stalled
  | 'no_reply'
  | 'merged'
  | 'fix_needed'
  | 'ready_to_merge'
  /** Out of draft, its checks passed: whether it can be merged is its bot's to say. */
  | 'pr_open'
  | 'checks_running'
  | 'being_built'
  | 'mockup_ready'
  | 'waiting'
  | 'not_started'

/** A stage, with the first words of the Waiting note for `waiting`. */
export type Stage = { kind: StageKind; note: string | null }

/** Worker states Orca gives a linked dispatch while it is under way. */
const RUNNING = new Set(['dispatched', 'working'])
const PR_STATES = new Set(['open', 'draft', 'merged', 'closed'])
const CHECKS = new Set(['success', 'failure', 'pending', 'neutral'])

type RawPr = { shown?: unknown; ref?: unknown; state?: unknown; checks?: unknown; review?: unknown } | null
type RawLink = {
  kind?: unknown
  ref?: unknown
  state?: unknown
  issue?: unknown
  pr?: RawPr
  active?: unknown
  wakesAt?: unknown
}

/** The pull request a ref names, `owner/repo#12`. */
function linkOf(ref: string): Pick<PrProgress, 'link'> {
  const [, repo, number] = /^([\w.-]+\/[\w.-]+)#(\d+)$/.exec(ref) ?? []
  return repo ? { link: { repo, number: Number(number) } } : {}
}

/** A pull request whose state Orca checked, keyed by its ref; one Orca has not checked yet is left out. */
function checkedPr(pr: RawPr | undefined, ref: unknown): [string, PrProgress] | null {
  if (!pr || typeof pr.state !== 'string' || !PR_STATES.has(pr.state) || typeof ref !== 'string') return null
  return [
    ref,
    {
      ...linkOf(ref),
      state: pr.state as PrProgress['state'],
      checks: typeof pr.checks === 'string' && CHECKS.has(pr.checks) ? (pr.checks as PrProgress['checks']) : null,
      changesRequested: pr.review === 'CHANGES_REQUESTED'
    }
  ]
}

/** What an item's links in `orca bot item list --json` say of its work. */
export function progressOf(links: unknown): Progress {
  const prs = new Map<string, PrProgress>()
  let workerRunning = false
  let pageLinked = false
  const wakesAt: number[] = []
  for (const link of Array.isArray(links) ? (links as (RawLink | null)[]) : []) {
    if (!link || typeof link !== 'object') continue
    const found =
      link.kind === 'pr'
        ? checkedPr(link.pr, link.ref)
        : link.kind === 'dispatch' && link.pr?.shown === true
          ? checkedPr(link.pr, link.pr.ref)
          : null
    if (found && !prs.has(found[0])) prs.set(...found)
    if (link.kind === 'dispatch' && typeof link.state === 'string' && RUNNING.has(link.state)) workerRunning = true
    // Orca reads a GitHub issue link as an issue: a page to look at is any other web link
    if (link.kind === 'url' && !link.issue) pageLinked = true
    // Orca deletes a wait once it has run, and then reads its link inactive, with no time
    if (link.kind === 'automation' && link.active === true && typeof link.wakesAt === 'number')
      wakesAt.push(link.wakesAt)
  }
  return { prs: [...prs.values()], workerRunning, pageLinked, wakesAt }
}

const passed = (pr: PrProgress) => pr.checks === 'success' || pr.checks === 'neutral'

/** A note's own opening that says it waits, which the badge already says. */
const WAITS_ON = /^(?:waits|waiting)\s+(?:on|for)\s+/i
/** Words a cut-short phrase should not end on, in lower case: a capital "A" is a name. */
const FILLER = new Set(['a', 'an', 'and', 'at', 'by', 'for', 'in', 'of', 'on', 'or', 'the', 'to', 'with'])

/** The first words of a note, three at most, as the Waiting badge carries them. */
export function firstWords(text: string, count = 3): string | null {
  const line = text.split('\n')[0]!.trim().replace(WAITS_ON, '')
  const words = line.split(/\s+/).filter(Boolean).slice(0, count)
  while (words.length > 1 && FILLER.has(words[words.length - 1]!)) words.pop()
  const joined = words.join(' ').replace(/[\s.,;:!?…—–-]+$/u, '')
  return joined || null
}

/** `ready`: a pull request of the item is ready to merge, by the rule of src/merge.ts and not by what Orca saw. */
export function stageOf(
  item: {
    status: ItemStatus
    waitsOn: string | null
    answeredAt: number | null
    progress: Progress
  },
  ready: boolean
): Stage {
  const stage = (kind: StageKind, note: string | null = null): Stage => ({ kind, note })
  if (ready) return stage('ready_to_merge')
  // a pull request closed without merging carries no work forward
  const prs = item.progress.prs.filter((pr) => pr.state !== 'closed')
  const unmerged = prs.filter((pr) => pr.state !== 'merged')
  if (prs.length && !unmerged.length) return stage('merged')
  if (unmerged.some((pr) => pr.checks === 'failure' || pr.changesRequested)) return stage('fix_needed')
  if (unmerged.some((pr) => pr.state === 'draft' || !passed(pr))) return stage('checks_running')
  if (unmerged.length) return stage('pr_open')
  if (item.progress.workerRunning) return stage('being_built')
  if (item.progress.pageLinked) return stage('mockup_ready')
  // an ask answered here is Waiting only in this panel, until its bot reads the answer: it keeps its own badge
  if (item.status === 'waiting' && item.answeredAt === null)
    return stage('waiting', item.waitsOn === null ? null : firstWords(item.waitsOn))
  return stage('not_started')
}
