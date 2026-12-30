// Which asks the person has read, kept in the plugin's store by item key, so the panel marks the rest unread.
import { isItemKey, itemKey } from '../items'
import type { BotItem } from '../protocol'

/** The ask each read item showed when it was read, by item key. */
export type Seen = Record<string, string>

/** What a read item showed: its question, else the pull requests ready to merge, else its status and when it was opened. */
const seenMark = (item: BotItem, ready: readonly string[]) =>
  item.questionId ?? (ready.length ? `ready:${ready.join(' ')}` : `${item.status}:${item.createdAt}`)

/** The item shows something not read here: never opened, or asking something new or ready to merge since. */
export const isFresh = (seen: Seen, item: BotItem, ready: readonly string[] = []) =>
  seen[itemKey(item)] !== seenMark(item, ready)

/** The marks with this item read; the same object when it already was, so nothing is written. */
export function markSeen(seen: Seen, item: BotItem, ready: readonly string[] = []): Seen {
  return isFresh(seen, item, ready) ? { ...seen, [itemKey(item)]: seenMark(item, ready) } : seen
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
