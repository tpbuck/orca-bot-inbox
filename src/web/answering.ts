// What the list does once an answer given from the panel is sent, kept out of the panel so its rule is tested in Node.
import type { ItemKey } from '../items'

/**
 * An answer sent from an open card folds it and reads the board again, so the item takes the
 * place the list now gives it and the counts follow; one sent from a folded row leaves the list as it is.
 */
export const afterAnswer = (open: readonly ItemKey[], key: ItemKey): { readBoard: boolean } => ({
  readBoard: open.includes(key)
})
