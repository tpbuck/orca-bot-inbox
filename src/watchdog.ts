// The checks of the status line: the answers left unread, how many items are stalled with when the
// bots were last read, and what each machine's factory watchdog last said, flagged when it is late or
// unreadable, so a broken check never looks the same as "all fine".
import type { BotItem, Machine, MachineStall, MachineWatchdog } from './protocol'
import { ageLabel, isSilent } from './items.ts'
import { clock, nudgedLabel, stallLabel } from './stall.ts'
import { t } from './i18n.ts'
import type { StatusCheck } from './status.ts'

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

/** The stalled check: how many are stalled, and when the bots were last read; amber once any is. */
export const stalledCheck = (count: number, loadedAt: number, now: number): StatusCheck =>
  countCheck('stalled', count, count ? t().health.stalledSome(count) : t().health.stalledNone, loadedAt, now)

/** How many of something there are that should be none, under the name given. */
export function countCheck(key: string, count: number, name: string, loadedAt: number, now: number): StatusCheck {
  const strings = t().health
  return {
    key,
    name,
    detail: strings.checked(clock(loadedAt, now)),
    tone: count ? 'warn' : 'ok',
    at: loadedAt,
    problem: count ? name : null,
    note: null
  }
}

/**
 * The answers you sent that their bots left unread so long that it is yours to nudge them, the oldest first,
 * each with its rule and its last nudge: red, so it leads the line. Null while there is none.
 */
export function unreadCheck(
  items: readonly Pick<BotItem, 'number' | 'bot' | 'title' | 'stalled'>[],
  loadedAt: number,
  now: number
): StatusCheck | null {
  const unread = items
    .filter((item) => item.stalled?.kind === 'no_reply' && isSilent(item))
    .sort((a, b) => a.stalled!.at - b.stalled!.at)
  if (!unread.length) return null
  const name = t().health.unread(unread.length)
  return {
    key: 'unread',
    name,
    detail: t().health.checked(clock(loadedAt, now)),
    tone: 'bad',
    at: loadedAt,
    problem: name,
    note: null,
    items: unread.map(({ number, bot, title, stalled }) => ({
      number,
      bot,
      title,
      detail: [
        stallLabel(stalled!, now),
        ...(stalled!.nudgedAt === null ? [] : [nudgedLabel(stalled!.nudgedAt, now, stalled!.autoNudged)])
      ].join(' · ')
    }))
  }
}

function isStale(watchdog: Extract<MachineWatchdog, { state: 'reporting' }>, now: number): boolean {
  if (watchdog.machine === 'laptop') return now - watchdog.checkedAt > WATCHDOG_STALE_AFTER.laptopChecked
  return (
    now - watchdog.checkedAt > WATCHDOG_STALE_AFTER.nasChecked ||
    watchdog.lastRunAt === null ||
    watchdog.checkedAt - watchdog.lastRunAt > WATCHDOG_STALE_AFTER.nasRunBeforeCheck
  )
}

/**
 * One machine's watchdog: "ran 3m ago · checked 2:20 PM". Red when it is not reporting or can't be
 * read, amber when it is late or says something went wrong.
 */
export function watchdogCheck(watchdog: MachineWatchdog, now: number): StatusCheck {
  const strings = t().health
  const name = strings.machine[watchdog.machine]
  const check = { key: watchdog.machine, name, note: null }
  if (watchdog.state === 'missing')
    return {
      ...check,
      detail: strings.notReporting,
      tone: 'bad',
      at: null,
      problem: strings.problem.notReporting(name)
    }
  if (watchdog.state === 'failed')
    return {
      ...check,
      detail: strings.unreadable(watchdog.reason),
      tone: 'bad',
      at: null,
      problem: strings.problem.unreadable(name)
    }
  const stale = isStale(watchdog, now)
  const parts = [
    ...(watchdog.machine === 'nas'
      ? [watchdog.lastRunAt === null ? strings.neverRan : strings.ran(ageLabel(watchdog.lastRunAt, now))]
      : []),
    strings.checked(clock(watchdog.checkedAt, now)),
    ...(stale ? [strings.stale] : [])
  ]
  return {
    ...check,
    detail: parts.join(' · '),
    tone: stale || watchdog.error !== null ? 'warn' : 'ok',
    at: watchdog.checkedAt,
    problem: stale ? strings.problem.stale(name) : watchdog.error !== null ? strings.problem.erred(name) : null,
    note: watchdog.error
  }
}
