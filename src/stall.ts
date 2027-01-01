// Whether an item's work looks stuck, by fixed rules on what Orca records: no guess is made. The
// first rule that fits names it; an item that needs you is never stalled, it already waits on you.
import type { BotItem, Stall } from './protocol'
import { t } from './i18n.ts'

const MINUTE = 60_000
const HOUR = 60 * MINUTE

/** How long each rule waits before it calls an item stalled. */
export const STALL_AFTER = {
  /** Past the time a Waiting item's linked wait or automation was due, with nothing on the item since. */
  missedWake: 30 * MINUTE,
  /** Without any event on an In progress item, while none of its linked workers runs. */
  quiet: 2 * HOUR
}

/** How long an answer may go without the bot writing on its item before the card says so. */
export const NO_REPLY_AFTER = 30 * MINUTE
/** How long an answer goes without a reply before its bot is nudged, once, without being asked. */
export const AUTO_NUDGE_AFTER = NO_REPLY_AFTER
/** How long an answer goes without a reply before the status line turns red and names it unread. */
export const UNREAD_AFTER = 2 * HOUR

/**
 * Whether the silence of a stuck item's bot is the person's to act on. A missed wake-up is at once: nothing else wakes
 * the bot. An answer with no reply is once `UNREAD_AFTER` went by, in which its bot was reminded with time left to react,
 * or the reminder could not be sent (`unsent`). Once the person nudged, it is again after as long without a reaction.
 * An item that is only quiet never is: what it waits for is not known. All of it is counted less the times its computer
 * was `away`: the bot could not react then.
 */
export function isYours(
  stall: Stall,
  nudge: { at: number; auto?: true } | null,
  unsent: boolean,
  now: number,
  away?: readonly Away[]
): boolean {
  const waited = (at: number) => waitedSince(at, now, away)
  if (stall.kind === 'quiet') return false
  if (nudge && !nudge.auto) return waited(nudge.at) >= UNREAD_AFTER
  if (stall.kind === 'missed_wake') return waited(stall.at) >= STALL_AFTER.missedWake
  if (waited(stall.at) < UNREAD_AFTER) return false
  return nudge ? waited(nudge.at) >= UNREAD_AFTER - AUTO_NUDGE_AFTER : unsent
}

/** A time in which a computer slept, or answered nothing: none of its bots could react. */
export type Away = { from: number; to: number }

/** How long its bot had to react to what happened at that time: what went by, less the times its computer was `away`. */
export function waitedSince(at: number, now: number, away: readonly Away[] = []): number {
  let waited = 0
  let from = at
  for (const gap of [...away].sort((a, b) => a.from - b.from)) {
    if (gap.from >= now) break
    waited += Math.max(0, gap.from - from)
    from = Math.max(from, gap.to)
  }
  return waited + Math.max(0, now - from)
}

type StallInput = Pick<BotItem, 'status' | 'activityAt' | 'progress' | 'yourAnswer'>

/**
 * The rule an item breaks, or null: your answer with no reply yet (after `NO_REPLY_AFTER`, which the
 * worker applies), a wake-up missed, then a quiet item with no worker running.
 */
export function stallOf(item: StallInput, now: number): Stall | null {
  if (item.status === 'needs_you') return null
  if (item.yourAnswer?.noReply) return { kind: 'no_reply', at: item.yourAnswer.at }
  if (item.status === 'waiting') {
    const missed = item.progress.wakesAt
      .filter((at) => now - at > STALL_AFTER.missedWake && item.activityAt <= at)
      .sort((a, b) => a - b)[0]
    return missed === undefined ? null : { kind: 'missed_wake', at: missed }
  }
  if (item.status === 'in_progress' && !item.progress.workerRunning && now - item.activityAt >= STALL_AFTER.quiet)
    return { kind: 'quiet', at: item.activityAt }
  return null
}

/** A time as the panel shows it: the clock alone today, with its day before. */
export function clock(at: number, now: number): string {
  const strings = t()
  return new Date(at).toDateString() === new Date(now).toDateString()
    ? strings.time(at)
    : `${strings.dayLabel(at)} ${strings.time(at)}`
}

/** The same as short as it can be told: the clock today, the weekday within a week, else the date. */
export function dayClock(at: number, now: number): string {
  const strings = t()
  if (new Date(at).toDateString() === new Date(now).toDateString()) return strings.time(at)
  return Math.abs(now - at) < 6 * 24 * HOUR ? strings.weekday(at) : strings.shortDate(at)
}

/** How long nothing happened since, in hours, or in days past two of them. */
export function quietFor(since: number, now: number): { count: number; unit: 'hour' | 'day' } {
  const hours = Math.floor((now - since) / HOUR)
  return hours < 48 ? { count: hours, unit: 'hour' } : { count: Math.floor(hours / 24), unit: 'day' }
}

/** The rule that caught the item, in plain words: "Missed its 8:24 AM wake-up". */
export function stallLabel(stall: Stall, now: number): string {
  const strings = t().stall
  if (stall.kind === 'missed_wake') return strings.missedWake(clock(stall.at, now))
  if (stall.kind === 'no_reply') return strings.noReply(clock(stall.at, now))
  return strings.quiet(quietFor(stall.at, now))
}

/** When the nudge left: "Nudged at 8:40 PM", or "Nudged automatically at 8:40 PM". */
export const nudgedLabel = (at: number, now: number, auto: boolean) =>
  (auto ? t().stall.autoNudgedAt : t().stall.nudgedAt)(clock(at, now))
