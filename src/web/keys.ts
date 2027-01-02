// Which row of the panel, and which question of a card, a key press acts on.

const ROW = 'button.item'

/** The open card, wherever it is drawn; null while none is open. The one place that looks for it. */
export const openCard = (): HTMLElement | null => document.querySelector<HTMLElement>('li.expanded')
/** The row of the item whose card is open. */
export const openRow = (): HTMLButtonElement | null => openCard()?.querySelector<HTMLButtonElement>(ROW) ?? null

/** Whether keys pressed there are for the field or the menu itself: a box to tick leaves them to the panel. */
export const isTypedIn = (target: HTMLElement): boolean =>
  !target.matches('[type="checkbox"]') && !!target.closest('input, textarea, select, [role="menu"]')

/**
 * `own` is the row of the item the press is in, whose keys act on it: none in the other parts of a
 * thread's card, which may be about another item. `from` is the row J and K go on from, a thread's own
 * when the press is in those parts.
 */
export function keyRows(target: HTMLElement): {
  own: HTMLButtonElement | null
  from: HTMLButtonElement | null
} {
  // each reply of a card stands in an `li` of its own
  const around = target.closest('li[id^="item-"]')
  const own = around?.querySelector<HTMLButtonElement>(ROW) ?? null
  const from = own ?? target.closest('li.thread')?.querySelector<HTMLButtonElement>(ROW) ?? null
  return { own, from }
}

/** Whether the middle of the element can be seen: on screen, and with nothing over it. */
export function inView(element: Element | null | undefined): boolean {
  if (!element) return false
  const { left, top, width, height } = element.getBoundingClientRect()
  return element.contains(document.elementFromPoint(left + width / 2, top + height / 2))
}

/**
 * Whether a key pressed on `target` is for that open question, never one out of sight: the keyboard is in its
 * card or on nothing. One that is only read aloud is never seen: there the reply in sight, which whoever asks looks for
 * too, is enough.
 */
export function hasKeys(block: Element, target: HTMLElement): boolean {
  const question = block.querySelector('.q')
  if (!question?.matches('.visually-hidden') && !inView(question)) return false
  const card = openCard()
  if (card?.contains(target)) return card.contains(block)
  return !target.closest('button, a, summary, [tabindex]')
}
