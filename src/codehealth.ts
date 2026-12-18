// The code health lines: for each project of the Code health repos setting, the counts of its
// quality-baseline.json on main (lower is better) in a few groups, how each moved in 30 days, and the
// commit behind each rise, with when the written standards were reviewed and when the quality check last ran.
import type { CodeHealth, CodeMetric } from './protocol'
import { t } from './i18n.ts'

const DAY = 86_400_000

/** The Code health repos setting's default: no project, until the person lists theirs as "Name = owner/repo" pairs. */
export const DEFAULT_CODE_HEALTH_REPOS = ''

/** How far back a count's change is measured. */
export const TREND_DAYS = 30

/** Quiet repos go days without a pull request: a quality check older than this is flagged. */
export const HEARTBEAT_STALE_AFTER = 7 * DAY

export type CodeRepo = { name: string; repo: string }

const REPO = /^[\w.-]+\/[\w.-]+$/

/** The setting as the worker reads it: its default until the person writes their own. */
export function codeHealthReposOf(setting: unknown): CodeRepo[] {
  const text = typeof setting === 'string' ? setting : DEFAULT_CODE_HEALTH_REPOS
  return text.split(/[;\n]/).flatMap((part) => {
    const at = part.indexOf('=')
    const repo = part.slice(at + 1).trim()
    if (!REPO.test(repo)) return []
    const name = at > 0 ? part.slice(0, at).trim() : ''
    return [{ name: name || repo.split('/')[1]!, repo }]
  })
}

/** The baseline as one commit to it on main left it. */
export type BaselineVersion = { at: number; title: string; url: string; metrics: Record<string, number> }

/**
 * Each count of the current baseline, by name, with its change since the oldest version given (the
 * file as it stood when the 30 days began, else its first version since), and the commits within the
 * window that raised it. `versions` run oldest first.
 */
export function trendOf(
  current: Record<string, number>,
  versions: readonly BaselineVersion[],
  since: number
): CodeMetric[] {
  const start = versions[0]?.metrics ?? {}
  return Object.keys(current)
    .sort()
    .map((key) => {
      const rises = versions.slice(1).flatMap((next, at) => {
        const before = versions[at]!.metrics[key]
        const after = next.metrics[key]
        return next.at >= since && before !== undefined && after !== undefined && after > before
          ? [{ by: after - before, title: next.title, url: next.url }]
          : []
      })
      const value = current[key]!
      return { key, value, change: start[key] === undefined ? null : value - start[key]!, rises }
    })
}

/** The groups the line shows, in its order: each takes the counts its test picks. */
export const GROUPS = [
  { id: 'standards', picks: (key: string) => key === 'architecture:violations' || key === 'architecture:exceptions' },
  { id: 'duplication', picks: (key: string) => key === 'duplication:lines' },
  { id: 'design', picks: (key: string) => key === 'design:errors' },
  { id: 'smells', picks: (key: string) => key.startsWith('smell:') },
  { id: 'words', picks: (key: string) => key === 'words:errors' }
] as const

export type CodeHealthPart = { text: string; warn: boolean; title: string | null }
export type CodeHealthDetail = {
  key: string
  value: string
  change: string
  warn: boolean
  rises: { by: string; title: string; url: string }[]
}
export type CodeHealthView = { name: string; parts: CodeHealthPart[]; details: CodeHealthDetail[] }

const arrow = (change: number) => (change > 0 ? `↑${count(change)}` : `↓${count(-change)}`)
export const count = (value: number) => value.toLocaleString(t().numberLocale)
const sum = (metrics: readonly CodeMetric[]) => metrics.reduce((total, metric) => total + metric.value, 0)

/**
 * A group's name around its amount, as the line writes it: `design 141`, `duplication 812 lines`. `amount`
 * gives one count's by its key, or the group's total for null; standards name their two counts.
 */
export function groupLabel(id: GroupId, amount: (key: string | null) => string, anyViolation: boolean): string {
  const strings = t().codeHealth
  return id === 'standards'
    ? strings.standards(amount('architecture:violations'), amount('architecture:exceptions'), anyViolation)
    : strings[id](amount(null))
}

export type GroupId = (typeof GROUPS)[number]['id']

/** "Garden · standards 12 exceptions, reviewed Dec 17 · duplication 812 lines ↓64 · design 141 ↑6 · …" */
export function codeHealthLine(health: CodeHealth, now: number): CodeHealthView {
  const strings = t().codeHealth
  const alone = (text: string, warn: boolean) => ({
    name: health.name,
    parts: [{ text, warn, title: null }],
    details: []
  })
  if (health.state === 'missing') return alone(strings.missing, true)
  if (health.state === 'reading') return alone(strings.reading, false)
  if (health.state === 'failed') return alone(strings.unreadable(health.reason), true)
  const valueOf = (key: string) => health.metrics.find((metric) => metric.key === key)?.value ?? 0
  const parts: CodeHealthPart[] = GROUPS.flatMap((group) => {
    const metrics = health.metrics.filter((metric) => group.picks(metric.key))
    if (!metrics.length) return []
    const changes = metrics.flatMap((metric) => (metric.change === null ? [] : [metric.change]))
    const change = changes.reduce((total, one) => total + one, 0)
    const label =
      groupLabel(group.id, (key) => count(key ? valueOf(key) : sum(metrics)), valueOf('architecture:violations') > 0) +
      (group.id === 'standards' && health.reviewedAt !== null ? strings.reviewed(t().shortDate(health.reviewedAt)) : '')
    const clones = health.metrics.find((metric) => metric.key === 'duplication:clones')
    return [
      {
        text: change ? `${label}\u00a0${arrow(change)}` : label,
        warn: metrics.some((metric) => (metric.change ?? 0) > 0),
        title: group.id === 'duplication' && clones ? strings.clones(count(clones.value)) : null
      }
    ]
  })
  const heartbeat = health.heartbeat
  const stale = heartbeat !== null && now - heartbeat > HEARTBEAT_STALE_AFTER
  parts.push(
    heartbeat === null
      ? { text: strings.neverChecked, warn: true, title: null }
      : {
          text: strings.checked(t().shortDate(heartbeat)) + (stale ? ` · ${t().health.stale}` : ''),
          warn: stale,
          title: null
        }
  )
  const details = health.metrics.map((metric) => ({
    key: metric.key,
    value: count(metric.value),
    change:
      metric.change === null
        ? strings.newInWindow
        : metric.change === 0
          ? strings.unchanged
          : strings.inWindow(arrow(metric.change)),
    warn: (metric.change ?? 0) > 0,
    rises: metric.rises.map((rise) => ({ by: arrow(rise.by), title: rise.title, url: rise.url }))
  }))
  return { name: health.name, parts, details }
}
