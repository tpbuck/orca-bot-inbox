// Which row of the panel a key press acts on.

const ROW = 'button.item'

/** Whether keys pressed there are for the field or the menu itself: a box to tick leaves them to the panel. */
export const isTypedIn = (target: HTMLElement): boolean =>
  !target.matches('[type="checkbox"]') && !!target.closest('input, textarea, select, [role="menu"]')

/**
 * `own` is the row of the item the press is in, whose keys act on it: none in the other parts of a
 * thread's card, which may be about another item. `from` is the row J and K go on from, a thread's own
 * when the press is in those parts; `onRow` tells a press on the row
 * itself from one on a button beside it, which Enter must press rather than send an answer.
 */
export function keyRows(target: HTMLElement): {
  own: HTMLButtonElement | null
  from: HTMLButtonElement | null
  onRow: boolean
} {
  const around = target.closest('li')
  const own = around?.matches('.thread') ? null : (around?.querySelector<HTMLButtonElement>(ROW) ?? null)
  const from = own ?? target.closest('li.thread')?.querySelector<HTMLButtonElement>(ROW) ?? null
  return { own, from, onRow: own !== null && target.closest(ROW) === own }
}
