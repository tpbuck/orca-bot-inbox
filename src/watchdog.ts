// The always-on health lines at the top of the panel: how many items are stalled with when the bots were
// last read, and what each machine's factory watchdog last said, flagged when it is late or unreadable,
// so a broken check never looks the same as "all fine".
import type { Machine, MachineStall, MachineWatchdog } from './protocol'
import { ageLabel } from './items.ts'
import { clock } from './stall.ts'
import { t } from './i18n.ts'

const MINUTE = 60_000

/** How old a watchdog's times may be before its line is flagged stale. */
export const WATCHDOG_STALE_AFTER = {
  /** The laptop's watchdog writes its file every few minutes. */
  laptopChecked: 15 * MINUTE,
  /** The NAS copies its file every 15 minutes, so its check time may be that much older and more. */
  nasChecked: 45 * MINUTE,
  /**
   * How long before the copy the NAS's watchdog may have last run. Its lateness is measured when the
   * file was copied, not now: between copies the last run looks older on every healthy cycle.
   */
  nasRunBeforeCheck: 15 * MINUTE
}

const timeOf = (value: unknown): number | null => {
  if (typeof value !== 'string') return null
  const at = Date.parse(value)
  return Number.isNaN(at) ? null : at
}
const text = (value: unknown) => (typeof value === 'string' ? value : '')

function stallFrom(raw: unknown): MachineStall {
  const fields = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  return {
    session: text(fields.session),
    kind: text(fields.kind),
    since: timeOf(fields.since),
    detail: text(fields.detail),
    repo: text(fields.repo),
    branch: text(fields.branch)
  }
}

/** A watchdog status file, as `{ checked_at, watchdog_last_run?, stalls, error? }`; anything else fails. */
export function parseWatchdog(machine: Machine, file: string): MachineWatchdog {
  const failed = { machine, state: 'failed' as const, reason: t().health.notStatus }
  let parsed: Record<string, unknown>
  try {
    parsed = JSON.parse(file) as Record<string, unknown>
  } catch {
    return failed
  }
  const checkedAt = timeOf(parsed?.checked_at)
  if (checkedAt === null || !Array.isArray(parsed.stalls)) return failed
  return {
    machine,
    state: 'reporting',
    checkedAt,
    lastRunAt: timeOf(parsed.watchdog_last_run),
    stalls: parsed.stalls.map(stallFrom),
    error: typeof parsed.error === 'string' && parsed.error.trim() ? parsed.error.trim() : null
  }
}

/** A kind of stall as the watchdog's banner names it; one it does not name, in words. */
export function machineStallLabel(kind: string): string {
  const kinds: Record<string, string> = t().health.kinds
  return kinds[kind] ?? kind.replace(/_/g, ' ')
}

/** The first health line: how many are stalled, and when the bots were last read. */
export function stalledLine(count: number, loadedAt: number, now: number): string {
  const strings = t().health
  return count ? strings.stalledSome(count, clock(loadedAt, now)) : strings.stalledNone(clock(loadedAt, now))
}

export type HealthLine = {
  text: string
  /** Late, not reporting, unreadable, or the watchdog said something went wrong. */
  warn: boolean
  /** The watchdog's own sentence on what went wrong, as a line of its own. */
  note: string | null
}

function isStale(watchdog: Extract<MachineWatchdog, { state: 'reporting' }>, now: number): boolean {
  if (watchdog.machine === 'laptop') return now - watchdog.checkedAt > WATCHDOG_STALE_AFTER.laptopChecked
  return (
    now - watchdog.checkedAt > WATCHDOG_STALE_AFTER.nasChecked ||
    watchdog.lastRunAt === null ||
    watchdog.checkedAt - watchdog.lastRunAt > WATCHDOG_STALE_AFTER.nasRunBeforeCheck
  )
}

/** One machine's watchdog line: "NAS watchdog · ran 3m ago · checked 2:20 PM", flagged when stale. */
export function watchdogLine(watchdog: MachineWatchdog, now: number): HealthLine {
  const strings = t().health
  const name = strings.machine[watchdog.machine]
  if (watchdog.state === 'missing') return { text: `${name} · ${strings.notReporting}`, warn: true, note: null }
  if (watchdog.state === 'failed')
    return { text: `${name} · ${strings.unreadable(watchdog.reason)}`, warn: true, note: null }
  const stale = isStale(watchdog, now)
  const parts = [
    name,
    ...(watchdog.machine === 'nas'
      ? [watchdog.lastRunAt === null ? strings.neverRan : strings.ran(ageLabel(watchdog.lastRunAt, now))]
      : []),
    strings.checked(clock(watchdog.checkedAt, now)),
    ...(stale ? [strings.stale] : [])
  ]
  return { text: parts.join(' · '), warn: stale || watchdog.error !== null, note: watchdog.error }
}
