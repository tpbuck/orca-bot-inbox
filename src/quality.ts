// What an item's pull requests do to the code health counts before you merge them: which pull
// requests are weighed, and the quality line the card shows for each, with the row's amber marker.
import type { BotItem, PrQuality, QualityMetric } from './protocol'
import { count, groupLabel, GROUPS, type CodeHealthPart, type CodeRepo } from './codehealth.ts'
import { itemKey } from './items.ts'
import { t } from './i18n.ts'

export type PrRef = { repo: string; number: number }

/** A pull request as the worker keeps its last read: the same whatever case its repo is written in. */
export const prKey = (pr: PrRef) => `${pr.repo.toLowerCase()}#${pr.number}`

/** A pull request to read, for its merge alone when its repo is not one of the Code health repos setting. */
export type PrToRead = PrRef & { mergeOnly?: true }
/** What the last read of a pull request found: once merged, nothing more is read of it; once closed, only when its item moves on or its card is opened. */
export type PrRead = PrQuality | 'merged' | 'closed'
type LastRead = (pr: PrRef) => PrRead | undefined

/** The item's linked pull requests to read: all but those Orca saw merged or closed. */
export function qualityPrs(item: BotItem, repos: readonly CodeRepo[]): PrToRead[] {
  const listed = new Set(repos.map((one) => one.repo.toLowerCase()))
  return item.prs
    .filter((pr) => pr.state !== 'merged' && pr.state !== 'closed')
    .map(({ repo, number }) => ({
      repo,
      number,
      ...(listed.has(repo.toLowerCase()) ? {} : { mergeOnly: true as const })
    }))
}

/**
 * The item with its pull requests as GitHub last said they stand. Orca's own look at a link may be missing,
 * or older than the merge; one it saw merged or closed stays so.
 */
export function withPrsRead(item: BotItem, lastRead: LastRead): BotItem {
  const stateOf = <State extends string | null>(pr: PrRef, state: State) => {
    const read = state === 'merged' || state === 'closed' ? undefined : lastRead(pr)
    if (typeof read === 'string') return read
    return read?.merge ? (read.state === 'draft' ? 'draft' : 'open') : state
  }
  return {
    ...item,
    prs: item.prs.map((pr) => ({ ...pr, state: stateOf(pr, pr.state) })),
    progress: {
      ...item.progress,
      prs: item.progress.prs.map((pr) => (pr.link ? { ...pr, state: stateOf(pr.link, pr.state) } : pr))
    }
  }
}

/** What was read of each item's open pull requests, by item key; `lastRead` gives none before the first read. */
export function qualityByItem(
  items: readonly BotItem[],
  repos: readonly CodeRepo[],
  lastRead: LastRead
): Record<string, PrQuality[]> {
  const byItem: Record<string, PrQuality[]> = {}
  for (const item of items) {
    const qualities = qualityPrs(item, repos).flatMap((pr) => {
      const found = lastRead(pr)
      return typeof found === 'string' ? [] : [found ?? { ...pr, state: 'reading' as const }]
    })
    if (qualities.length) byItem[itemKey(item)] = qualities
  }
  return byItem
}

export type QualityLineView = { lead: string; parts: CodeHealthPart[] }

/** A count that moved: a count the baseline lacks moved when the check finds any; one not measured always did. */
const moved = (metric: QualityMetric) => metric.current === null || metric.current !== (metric.base ?? 0)
const pair = (base: number, current: number) =>
  base === current ? count(current) : `${count(base)} → ${count(current)}`
/** What the metrics give together, `base → current`, or "not measured" when one of them was not. */
function amountOf(metrics: readonly QualityMetric[]): string {
  if (metrics.some((metric) => metric.current === null)) return t().quality.unmeasured
  const total = (pick: (metric: QualityMetric) => number) => metrics.reduce((sum, metric) => sum + pick(metric), 0)
  return pair(
    total((metric) => metric.base ?? 0),
    total((metric) => metric.current ?? 0)
  )
}
function detailOf(metric: QualityMetric): string {
  const strings = t().quality
  const base = metric.base === null ? strings.notInBaseline : count(metric.base)
  const current = metric.current === null ? strings.unmeasured : count(metric.current)
  return `${metric.key} ${base} → ${current}`
}

/** Each group whose counts moved or rose, worse first, then not measured, then the rest; amber for the first two. */
function measuredParts(metrics: readonly QualityMetric[]): CodeHealthPart[] {
  const picked = new Set<string>()
  const groups = GROUPS.flatMap((group) => {
    const inGroup = metrics.filter((metric) => group.picks(metric.key))
    inGroup.forEach((metric) => picked.add(metric.key))
    if (!inGroup.length) return []
    const amount = (key: string | null) =>
      amountOf(key === null ? inGroup : inGroup.filter((metric) => metric.key === key))
    const violations = inGroup.find((metric) => metric.key === 'architecture:violations')
    const anyViolation = Boolean(violations && ((violations.base ?? 0) > 0 || (violations.current ?? 0) > 0))
    return [{ text: groupLabel(group.id, amount, anyViolation), metrics: inGroup }]
  })
  // a count no group names keeps its own
  const alone = metrics
    .filter((metric) => !picked.has(metric.key))
    .map((metric) => ({ text: `${metric.key} ${amountOf([metric])}`, metrics: [metric] }))
  const rank = (shown: { metrics: QualityMetric[] }) =>
    shown.metrics.some((metric) => metric.worse) ? 0 : shown.metrics.some((metric) => metric.current === null) ? 1 : 2
  return [...groups, ...alone]
    .filter((shown) => shown.metrics.some((metric) => moved(metric) || metric.worse))
    .sort((a, b) => rank(a) - rank(b))
    .map((shown) => ({
      text: shown.text,
      warn: rank(shown) < 2,
      title: shown.metrics
        .filter((metric) => moved(metric) || metric.worse)
        .map(detailOf)
        .join(' · ')
    }))
}

/** One line per pull request: what moved, or why nothing was measured. Several are each named by number. */
export function qualityLines(qualities: readonly PrQuality[]): QualityLineView[] {
  const strings = t().quality
  return qualities.map((quality) => {
    const lead = strings.line(qualities.length > 1 ? quality.number : null)
    const alone = (text: string, warn = false) => ({ lead, parts: [{ text, warn, title: null }] })
    switch (quality.state) {
      case 'measured': {
        const parts = measuredParts(quality.metrics)
        return parts.length ? { lead, parts } : alone(strings.noChange)
      }
      case 'reading':
        return alone(strings.reading)
      case 'failed':
        return alone(strings.unreadable(quality.reason), true)
      default:
        return alone(strings.notMeasured[quality.state])
    }
  })
}
