// What the list does once an answer given from the panel ends, kept out of the panel so its rule is tested in Node.
import type { ItemKey } from '../items'

/** How an answer given from the panel ended: taken back within its undo delay, sent, or refused. */
export type AnswerEnd = 'undone' | 'sent' | 'refused'

/** The list once an answer ends: the card left unfolded, and whether the board is read again. */
export type AfterAnswer = { expanded: ItemKey | null; readBoard: boolean }

/**
 * An answer sent from the unfolded card folds it and reads the board again, so the item takes the
 * place the list now gives it and the counts follow. An answer taken back or refused keeps the card
 * open, to change it or send it again; one sent from a folded row leaves the list as it is.
 */
export function afterAnswer(expanded: ItemKey | null, key: ItemKey, end: AnswerEnd): AfterAnswer {
  const folds = end === 'sent' && expanded === key
  return { expanded: folds ? null : expanded, readBoard: folds }
}
