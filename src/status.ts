// The one status line at the top of the panel: every check the panel reads (what is stalled, each
// machine's watchdog, each project's code health) summed up as "All checks OK" or the problems in
// words, worst first; pressed, it opens on each check with its last time and each project's counts.
import type { ProjectStatus } from './codehealth.ts'
import { clock } from './stall.ts'
import { t } from './i18n.ts'

/** Fine, worth a look (late, or a count rose), or broken (a check that can't be read or isn't reporting). */
export type Tone = 'ok' | 'warn' | 'bad'

/** One check the status panel lists, with when it last checked. */
export type StatusCheck = {
  key: string
  /** "None stalled", "3 stalled", "NAS watchdog". */
  name: string
  /** When it last checked, and why it is late or unreadable: "ran 3m ago · checked 2:20 PM". */
  detail: string
  tone: Tone
  /** When it last checked, for the summary's time; null when it could not be read. */
  at: number | null
  /** What the summary says of it when it is not fine: "NAS watchdog stale". */
  problem: string | null
  /** The watchdog's own sentence on what went wrong, as a line of its own. */
  note: string | null
  /** The items behind it, each a press away, with why it is listed: "No reply to your 6:10 PM answer". */
  items?: { number: number; bot: string; title: string; detail: string }[]
}

/** What the status panel lists, and the line that sums it up. */
export type StatusView = {
  tone: Tone
  /** "All checks OK · 3:30 PM", the oldest check's time; else each problem in words, the red ones first. */
  summary: string
  checks: StatusCheck[]
  projects: ProjectStatus[]
  /** Where to list projects, while the Code health repos setting names none. */
  hint: string | null
}

const RANK: Record<Tone, number> = { bad: 0, warn: 1, ok: 2 }

export function statusOf(
  checks: StatusCheck[],
  projects: ProjectStatus[],
  hint: string | null,
  now: number
): StatusView {
  const problems = [
    ...checks.flatMap((check) =>
      check.problem && check.tone !== 'ok' ? [{ tone: check.tone, text: check.problem }] : []
    ),
    ...projects.flatMap((project) => project.problems)
  ].sort((a, b) => RANK[a.tone] - RANK[b.tone])
  const times = checks.flatMap((check) => (check.at === null ? [] : [check.at]))
  return {
    tone: problems[0]?.tone ?? 'ok',
    summary: problems.length
      ? problems.map((problem) => problem.text).join(' · ')
      : t().health.allOk(clock(Math.min(...times), now)),
    checks,
    projects,
    hint
  }
}
