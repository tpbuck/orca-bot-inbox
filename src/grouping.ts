// The list's order: newest activity first, under Today, Yesterday and Earlier, by the local calendar.
import type { BotItem } from './protocol'

export type Day = 'today' | 'yesterday' | 'earlier'

const DAYS: readonly Day[] = ['today', 'yesterday', 'earlier']

const startOfDay = (at: number) => new Date(new Date(at).toDateString()).getTime()

/** The heading an activity falls under, counted in calendar days, not hours: 23:50 yesterday is Yesterday. */
export function dayOf(at: number, now: number): Day {
  const today = startOfDay(now)
  if (at >= today) return 'today'
  const yesterday = new Date(today)
  yesterday.setDate(yesterday.getDate() - 1)
  return at >= yesterday.getTime() ? 'yesterday' : 'earlier'
}

/** Newest activity first; the higher number breaks a tie so the order never flickers. */
export const newestFirst = (a: BotItem, b: BotItem) => b.activityAt - a.activityAt || b.number - a.number

/** The items newest first, under their day, a day with nothing left out. */
export function byDay(items: readonly BotItem[], now: number): { day: Day; items: BotItem[] }[] {
  const sorted = [...items].sort(newestFirst)
  return DAYS.map((day) => ({ day, items: sorted.filter((item) => dayOf(item.activityAt, now) === day) })).filter(
    (group) => group.items.length > 0
  )
}
