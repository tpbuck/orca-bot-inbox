// Which row of the panel a key press acts on.

const ROW = 'button.item'

/**
 * `own` is the row of the item the press is in, whose keys act on it; `from` the row J and K go on
 * from, a thread's own when the press is in another part of its card; `onRow` tells a press on the row
 * itself from one on a button beside it, which Enter must press rather than send an answer.
 */
export function keyRows(target: HTMLElement): {
  own: HTMLButtonElement | null
  from: HTMLButtonElement | null
  onRow: boolean
} {
  const own = target.closest('li')?.querySelector<HTMLButtonElement>(ROW) ?? null
  const from = own ?? target.closest('li.thread')?.querySelector<HTMLButtonElement>(ROW) ?? null
  return { own, from, onRow: own !== null && target.closest(ROW) === own }
}
