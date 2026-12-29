// Which asks the person has read, kept in the plugin's store by item key, so the panel marks the rest unread.
import { isItemKey, itemKey } from '../items'
import type { BotItem } from '../protocol'

/** The ask each read item showed when it was read, by item key. */
export type Seen = Record<string, string>

/** What a read item showed: its question, else its status and when it was opened. */
const seenMark = (item: BotItem) => item.questionId ?? `${item.status}:${item.createdAt}`

/** The item shows something not read here: never opened, or asking something new since. */
export const isFresh = (seen: Seen, item: BotItem) => seen[itemKey(item)] !== seenMark(item)

/** The marks with this item read; the same object when it already was, so nothing is written. */
export function markSeen(seen: Seen, item: BotItem): Seen {
  return seen[itemKey(item)] === seenMark(item) ? seen : { ...seen, [itemKey(item)]: seenMark(item) }
}

/**
 * The marks the store holds, less any not kept by bot and number (the laptop and the NAS each count
 * items from 1); null when the store never held any, so what already waits starts read.
 */
export function seenFrom(stored: unknown): Seen | null {
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return null
  return Object.fromEntries(
    Object.entries(stored).filter(([key, mark]) => isItemKey(key) && typeof mark === 'string')
  ) as Seen
}

/** Not in the list, or asking something else, when it was last open; nothing is until the list was once shown. */
export function isNewSince(listed: Seen | null, item: BotItem): boolean {
  const mark = listed?.[itemKey(item)]
  return listed !== null && (mark === undefined || (item.questionId !== null && item.questionId !== mark))
}

/** The marks with these items as the list shows them now; the same object when it already did, so nothing is written. */
export function markListed(listed: Seen, items: readonly BotItem[]): Seen {
  const next = { ...listed, ...Object.fromEntries(items.map((item) => [itemKey(item), item.questionId ?? ''])) }
  return Object.entries(next).every(([key, mark]) => listed[key] === mark) ? listed : next
}
