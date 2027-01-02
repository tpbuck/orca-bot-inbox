// What each unfolded card's detail is at, kept out of the panel so its rules are tested in Node.
import type { BotItem, ItemDetail } from '../protocol'
import { itemKey, type ItemKey } from '../items'
import { checklistSteps } from '../request-lines'

/** Past this many characters the description folds under "Details", so the decision stays on screen. */
const LONG_DESCRIPTION = 480

export type DetailState =
  | { status: 'loading' }
  /** `listed`: what the list said the item asked as it was read. `unread`: why it could not be read again since. */
  | { status: 'ready'; detail: ItemDetail; listed?: string | null; unread?: string }
  | { status: 'failed'; reason: string }
/** Each read card's detail, by item key. */
export type Details = Record<ItemKey, DetailState>

/**
 * The details once the board is read again: each card's detail is read again when it next unfolds,
 * except those `shown`, the one open now and one that an Undo opens again, which keep what they show meanwhile.
 */
export function detailsAfterBoardRead(details: Details, items: BotItem[], shown: readonly ItemKey[]): Details {
  const kept = items.map(itemKey).filter((key) => shown.includes(key) && details[key])
  return Object.fromEntries(kept.map((key) => [key, details[key]!]))
}

/** A card whose detail is being read shows loading, unless it already shows its content, kept until the read lands. */
export function detailsReading(details: Details, key: ItemKey): Details {
  return details[key]?.status === 'ready' ? details : { ...details, [key]: { status: 'loading' } }
}

/**
 * A card whose read failed keeps what it shows, with the field being typed in, and says why it may be out of date. An
 * answer from it is safe: the worker reads the item again before it sends one.
 */
export function detailsUnread(details: Details, key: ItemKey, reason: string): Details {
  const was = details[key]
  return { ...details, [key]: was?.status === 'ready' ? { ...was, unread: reason } : { status: 'failed', reason } }
}

/**
 * Whether a card opens with its description shown. A brief unfolds everything; a checklist is the
 * plan the card is about, so it shows whatever its length; otherwise a long description folds, and one
 * under an explanation folds even when short, so the same facts are not shown twice.
 */
export function descriptionOpensFirst(detail: Pick<ItemDetail, 'brief' | 'description' | 'explanation'>): boolean {
  if (detail.brief !== null || checklistSteps(detail.description).total > 0) return true
  return (detail.description?.length ?? 0) <= LONG_DESCRIPTION && !detail.explanation
}
