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

type StallInput = Pick<BotItem, 'status' | 'activityAt' | 'progress' | 'yourAnswer'>

/**
 * The rule an item breaks, or null: your answer with no reply yet (its delay is `NO_REPLY_AFTER` in
 * the worker), a wake-up missed, then a quiet item with no worker running.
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

/** The rule that caught the item, in plain words: "Missed its 8:24 AM wake-up". */
export function stallLabel(stall: Stall, now: number): string {
  const strings = t().stall
  if (stall.kind === 'missed_wake') return strings.missedWake(clock(stall.at, now))
  if (stall.kind === 'no_reply') return strings.noReply(clock(stall.at, now))
  const hours = Math.floor((now - stall.at) / HOUR)
  return strings.quiet(hours < 48 ? { count: hours, unit: 'hour' } : { count: Math.floor(hours / 24), unit: 'day' })
}

export const nudgedLabel = (at: number, now: number) => t().stall.nudgedAt(clock(at, now))
