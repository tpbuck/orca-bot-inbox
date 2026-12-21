// Which of an item's pull requests the card offers to merge: open, not a draft, no conflict with its
// base, every check passed or skipped, and no review asking for changes. The worker asks GitHub again
// by the same rule before it merges, so a button drawn from an older read never merges what is not ready.
import type { LinkedPr, PrQuality } from './protocol'
import { prKey } from './quality.ts'

/** Why a pull request is not ready to merge; `unread` when the worker has not read what the rule needs. */
export type NotReady = 'draft' | 'conflict' | 'unknown' | 'checks' | 'changes' | 'unread'

/** Why the pull request's last read is not ready to merge, or null when it is. */
export function notReady(quality: PrQuality): NotReady | null {
  if (quality.state === 'draft') return 'draft'
  if (quality.state === 'reading' || quality.state === 'failed' || !quality.checks || !quality.merge) return 'unread'
  if (quality.merge.mergeable === 'CONFLICTING') return 'conflict'
  if (quality.merge.mergeable !== 'MERGEABLE') return 'unknown'
  if (quality.checks.some((check) => check.state !== 'pass' && check.state !== 'skipped')) return 'checks'
  if (quality.merge.changesRequested) return 'changes'
  return null
}

/** A pull request the card offers to merge, with the base its confirm names. */
export type MergeablePr = Pick<LinkedPr, 'repo' | 'number' | 'url'> & { base: string }

/** The item's linked pull requests ready to merge, in the item's order. */
export function mergeablePrs(prs: readonly LinkedPr[], qualities: readonly PrQuality[]): MergeablePr[] {
  return prs.flatMap((pr) => {
    if (pr.state !== 'open') return []
    const quality = qualities.find((one) => prKey(one) === prKey(pr))
    if (!quality?.merge || notReady(quality) !== null) return []
    return [{ repo: pr.repo, number: pr.number, url: pr.url, base: quality.merge.base }]
  })
}
