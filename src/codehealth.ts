// The code health lines: for each project of the Code health repos setting, the counts of its
// quality-baseline.json on main (lower is better) in a few groups, how each moved in 30 days, and the
// commit behind each rise, with when the written standards were reviewed and when the quality check last ran.
import type { CodeHealth, CodeMetric } from './protocol'
import { t } from './i18n.ts'
import type { Tone } from './status.ts'

const DAY = 86_400_000

/** The Code health repos setting's default: no project, until the person lists theirs as "Name = owner/repo" pairs. */
export const DEFAULT_CODE_HEALTH_REPOS = ''

/** How far back a count's change is measured. */
export const TREND_DAYS = 30

/** Quiet repos go days without a pull request: a quality check older than this is flagged. */
export const HEARTBEAT_STALE_AFTER = 7 * DAY

/** `noCheckByDesign` marks a repo the Repos with no GitHub check setting lists. */
export type CodeRepo = { name: string; repo: string; noCheckByDesign?: boolean }

const REPO = /^[\w.-]+\/[\w.-]+$/

/** The settings as the worker reads them: Code health repos, marked by those Repos with no GitHub check lists. */
export function codeHealthReposOf(setting: unknown, noCheckSetting?: unknown): CodeRepo[] {
  const noCheck = new Set(reposOf(noCheckSetting).map(({ repo }) => repo.toLowerCase()))
  return reposOf(setting).map((one) => (noCheck.has(one.repo.toLowerCase()) ? { ...one, noCheckByDesign: true } : one))
}

function reposOf(setting: unknown): CodeRepo[] {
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

/** One count of a project in the status panel, by its plain name: "Design errors 232, up 7 in 30 days". */
export type CountRow = {
  key: string
  name: string
  value: string
  change: string
  /** It rose in the 30 days. */
  warn: boolean
  /** The commits that raised it: "up 5" with the commit's title. */
  rises: { by: string; title: string; url: string }[]
}

/** A project's code health in the status panel, and what the status line says of it. */
export type ProjectStatus = {
  name: string
  /** Neutral when nothing is wrong but no check ran to say it is fine: the repo has none on GitHub, by design. */
  tone: Tone | 'neutral'
  /** When its quality check last ran, or that it has none, and when its standards were reviewed; or why it can't be read. */
  detail: string
  problems: { tone: Exclude<Tone, 'ok'>; text: string }[]
  /** The counts that moved in 30 days: rises first, then falls, then counts new in the window. */
  changed: CountRow[]
  /** The counts that did not, folded behind "Show all". */
  unchanged: CountRow[]
}

/** A count's plain name, "Design errors" for `design:errors`; a key the panel does not know is written out. */
export function metricName(key: string): string {
  const known = t().codeHealth.metricNames[key]
  if (known) return known
  const words = key
    .replace(/^smell:/, '')
    .replace(/[:_-]+/g, ' ')
    .trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

const moved = (by: number) => (by > 0 ? t().codeHealth.up(count(by)) : t().codeHealth.down(count(-by)))
export const count = (value: number) => value.toLocaleString(t().numberLocale)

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

/** Rises first, then falls, then counts new in the window; each in the baseline's order. */
const changeRank = (metric: CodeMetric) => (metric.change === null ? 2 : metric.change > 0 ? 0 : 1)

/**
 * A project's code health in the status panel: each count that changed in 30 days by its plain name,
 * with the commits behind each rise, the rest folded. Amber once a count rose or its quality check is
 * late, red when it can't be read, has no baseline, or its quality check never ran. A repo with no
 * quality check workflow is neutral when the person listed it as such, and red otherwise: a workflow
 * that went missing looks the same on GitHub.
 */
export function projectStatus(health: CodeHealth, now: number): ProjectStatus {
  const strings = t().codeHealth
  const problem = strings.problem
  const alone = (detail: string, problems: ProjectStatus['problems']): ProjectStatus => ({
    name: health.name,
    tone: problems[0]?.tone ?? 'ok',
    detail,
    problems,
    changed: [],
    unchanged: []
  })
  if (health.state === 'missing') return alone(strings.missing, [{ tone: 'bad', text: problem.missing(health.name) }])
  if (health.state === 'reading') return alone(strings.reading, [])
  if (health.state === 'failed')
    return alone(strings.unreadable(health.reason), [{ tone: 'bad', text: problem.unreadable(health.name) }])
  const row = (metric: CodeMetric): CountRow => ({
    key: metric.key,
    name: metricName(metric.key),
    value: count(metric.value),
    change:
      metric.change === null
        ? strings.newInWindow
        : metric.change === 0
          ? strings.unchanged
          : strings.inWindow(moved(metric.change)),
    warn: (metric.change ?? 0) > 0,
    rises: metric.rises.map((rise) => ({ by: moved(rise.by), title: rise.title, url: rise.url }))
  })
  const changed = health.metrics.filter((metric) => metric.change !== 0).sort((a, b) => changeRank(a) - changeRank(b))
  const { hasWorkflow, noCheckByDesign, heartbeat, reviewedAt } = health
  const stale = heartbeat !== null && now - heartbeat > HEARTBEAT_STALE_AFTER
  const detail = [
    !hasWorkflow
      ? noCheckByDesign
        ? strings.noCheck
        : strings.noWorkflow
      : heartbeat === null
        ? strings.neverChecked
        : strings.checked(t().shortDate(heartbeat)),
    ...(stale ? [t().health.stale] : []),
    ...(hasWorkflow && noCheckByDesign ? [strings.wronglyListed] : []),
    ...(reviewedAt === null ? [] : [strings.reviewedOn(t().shortDate(reviewedAt))])
  ].join(' · ')
  const problems: ProjectStatus['problems'] = [
    ...(!hasWorkflow && !noCheckByDesign ? [{ tone: 'bad' as const, text: problem.noWorkflow(health.name) }] : []),
    ...(hasWorkflow && heartbeat === null ? [{ tone: 'bad' as const, text: problem.neverChecked(health.name) }] : []),
    // left on the list, the repo would go quiet the day its workflow is lost
    ...(hasWorkflow && noCheckByDesign ? [{ tone: 'warn' as const, text: problem.wronglyListed(health.name) }] : []),
    ...(stale ? [{ tone: 'warn' as const, text: problem.stale(health.name) }] : []),
    ...changed
      .filter((metric) => (metric.change ?? 0) > 0)
      .map((metric) => ({
        tone: 'warn' as const,
        text: strings.rose(metricName(metric.key), count(metric.change!), health.name)
      }))
  ]
  return {
    ...alone(detail, problems),
    ...(!hasWorkflow && !problems.length ? { tone: 'neutral' as const } : {}),
    changed: changed.map(row),
    unchanged: health.metrics.filter((metric) => metric.change === 0).map(row)
  }
}
