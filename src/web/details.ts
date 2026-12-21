// What each unfolded card's detail is at, kept out of the panel so its rules are tested in Node.
import type { BotItem, ItemDetail } from '../protocol'
import { itemKey, type ItemKey } from '../items'
import { checklistSteps } from '../request-lines'

/** Past this many characters the description folds under "Details", so the decision stays on screen. */
const LONG_DESCRIPTION = 480

export type DetailState =
  { status: 'loading' } | { status: 'ready'; detail: ItemDetail } | { status: 'failed'; reason: string }
/** Each read card's detail, by item key. */
export type Details = Record<ItemKey, DetailState>

/**
 * The details once the board is read again: each card's detail is read again when it next unfolds,
 * except the card unfolded now, which keeps what it shows while its own read runs, since nothing
 * else would read it and it would stay an empty box.
 */
export function detailsAfterBoardRead(details: Details, items: BotItem[], open: ItemKey | null): Details {
  const kept = open !== null && details[open] && items.some((item) => itemKey(item) === open)
  return kept ? { [open]: details[open]! } : {}
}

/** A card whose detail is being read shows loading, unless it already shows its content, kept until the read lands. */
export function detailsReading(details: Details, key: ItemKey): Details {
  return details[key]?.status === 'ready' ? details : { ...details, [key]: { status: 'loading' } }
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
