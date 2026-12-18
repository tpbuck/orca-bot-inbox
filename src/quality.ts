// What an item's pull requests do to the code health counts before you merge them: which pull
// requests are weighed, and the quality line the card shows for each, with the row's amber marker.
import type { BotItem, PrQuality, QualityMetric } from './protocol'
import { count, groupLabel, GROUPS, type CodeHealthPart, type CodeRepo } from './codehealth.ts'
import { itemKey } from './items.ts'
import { t } from './i18n.ts'

export type PrRef = { repo: string; number: number }

/** A pull request as the worker keeps its last read: the same whatever case its repo is written in. */
export const prKey = (pr: PrRef) => `${pr.repo.toLowerCase()}#${pr.number}`

/** The item's linked pull requests still open (or not checked by Orca yet) in a repo of the Code health repos setting. */
export function qualityPrs(item: BotItem, repos: readonly CodeRepo[]): PrRef[] {
  const listed = new Set(repos.map((one) => one.repo.toLowerCase()))
  return item.prs
    .filter((pr) => pr.state !== 'merged' && pr.state !== 'closed' && listed.has(pr.repo.toLowerCase()))
    .map(({ repo, number }) => ({ repo, number }))
}

/**
 * Each item's pull request quality, by item key; `lastRead` gives a pull request's last read, null
 * once it was found merged or closed, undefined before its first read.
 */
export function qualityByItem(
  items: readonly BotItem[],
  repos: readonly CodeRepo[],
  lastRead: (pr: PrRef) => PrQuality | null | undefined
): Record<string, PrQuality[]> {
  const byItem: Record<string, PrQuality[]> = {}
  for (const item of items) {
    const qualities = qualityPrs(item, repos).flatMap((pr) => {
      const found = lastRead(pr)
      return found === null ? [] : [found ?? { ...pr, state: 'reading' as const }]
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

/** What the item's pull requests make worse, for the row's marker; null when nothing is. */
export function qualityWorse(qualities: readonly PrQuality[]): string | null {
  const worse = qualities.flatMap((quality) =>
    quality.state === 'measured'
      ? measuredParts(quality.metrics.filter((metric) => metric.worse)).map((part) => part.text)
      : []
  )
  return worse.length ? t().quality.worseTitle(worse.join(' · ')) : null
}
