// When a new question ends a snooze. An item set aside, here or in Orca, keeps the question it asked then; once it
// asks something else it waits on the person again, since a question must never sit unseen.
import { createHash } from 'node:crypto'
import { isItemKey, itemKey, unreadBots, type ItemKey } from '../items.ts'
import type { Board, BotItem } from '../protocol.ts'

/** What each snoozed item asked when it was set aside. */
export type AskedAtSnooze = Record<ItemKey, AskedThen>
export type AskedThen = {
  /** When the snooze ends: another date is another snooze. */
  until: number
  /** The hash of the question, null when the item asked nothing. */
  question: string | null
  /** A new question ended it, while Orca still lists its own snooze until that date. */
  over?: true
}

type RawQuestion = { text?: unknown; gist?: unknown; decisions?: unknown } | null | undefined

/** A question by its words and its replies, however often it is posted; null when nothing is asked. */
export function hashOfQuestion(raw: RawQuestion): string | null {
  if (!raw) return null
  const words = (value: unknown) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '')
  const decisions = Array.isArray(raw.decisions) ? (raw.decisions as { question?: unknown; replies?: unknown }[]) : []
  const asked = [
    words(raw.text),
    ...decisions.map((one) => [
      words(one?.question),
      ...(Array.isArray(one?.replies) ? one.replies.map((reply: { label?: unknown }) => words(reply?.label)) : [])
    ])
  ]
  // the gist is a summary, which may read otherwise each time: it speaks only for a question with nothing else
  const all = asked.flat().some(Boolean) ? asked : [words(raw.gist)]
  return all.flat().some(Boolean) ? createHash('sha256').update(JSON.stringify(all)).digest('hex').slice(0, 16) : null
}

/** The question the item waits with now. */
export const askedNow = (item: BotItem) => (item.status === 'needs_you' ? item.questionHash : null)

/** When the item's snooze ends, the one here or the one in Orca, whichever is later. */
export const snoozeEnd = (item: BotItem, here: number | undefined) => Math.max(here ?? 0, item.snoozedUntil ?? 0)

export function askedFrom(stored: unknown): AskedAtSnooze {
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return {}
  return Object.fromEntries(
    Object.entries(stored).filter(
      ([key, one]) =>
        isItemKey(key) && typeof one?.until === 'number' && (one.question === null || typeof one.question === 'string')
    )
  ) as AskedAtSnooze
}

/**
 * The snoozes here less those a new question ended, and what each item left aside asked. One not known yet takes
 * what its item asks now.
 */
export function endedByQuestions(
  board: Board,
  snoozes: Record<ItemKey, number>,
  asked: AskedAtSnooze,
  now: number
): { snoozes: Record<ItemKey, number>; asked: AskedAtSnooze } {
  const left = { ...snoozes }
  const kept = Object.fromEntries(Object.entries(asked).filter(([, one]) => one.until > now)) as AskedAtSnooze
  const unread = unreadBots(board)
  for (const item of board.items) {
    const key = itemKey(item)
    const until = snoozeEnd(item, left[key])
    if (until <= now) {
      delete kept[key]
      continue
    }
    const then = kept[key]
    const question = askedNow(item)
    if (then?.until !== until) {
      // one set here before questions were kept waits for the first it sees; one just set in Orca asked nothing
      if (question !== null || (left[key] ?? 0) <= now) kept[key] = { until, question }
      continue
    }
    // a copy that is not read any more says nothing new
    if (then.over || question === null || question === then.question || unread.has(item.bot)) continue
    delete left[key]
    if ((item.snoozedUntil ?? 0) > now) kept[key] = { until: item.snoozedUntil!, question, over: true }
    else delete kept[key]
  }
  return { snoozes: left, asked: kept }
}
