// What a card and the list do about an answer given from the panel, kept out of the panel so its rules are tested in Node.
import type { ItemKey } from '../items'
import type { Room } from './layout'

/**
 * A card in its row folds as soon as the answer is given on it, and the row holds the Undo; at the right it stays, with
 * the Undo in it. The one place that decides so; one given from a folded row leaves the card open elsewhere as it is.
 */
export const foldsOnAnswer = (open: ItemKey | null, key: ItemKey, room: Room): boolean =>
  room === 'narrow' && open === key

/**
 * Once the answer left, the board is read again when it was given on a card or that is open again, so the item takes
 * the place the list now gives it and the counts follow; not over another card opened since. One sent from a folded
 * row leaves the list as it is.
 */
export const afterAnswer = (open: ItemKey | null, key: ItemKey, fromCard: boolean): { readBoard: boolean } => ({
  readBoard: open === key || (fromCard && open === null)
})
