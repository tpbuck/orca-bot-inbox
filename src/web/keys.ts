// Which row of the panel, and which question of a card, a key press acts on.

const ROW = 'button.item'
/** The open item where it is drawn at the right, apart from its row. */
const AT_RIGHT = '.open-item'
/** What an item is drawn in: its row, with its card where that opens in it, or the right side. */
const ITEM = `${AT_RIGHT}, li[id^="item-"]`

/** The open card, wherever it is drawn; null while none is open. The one place that looks for it. */
export const openCard = (): HTMLElement | null =>
  document.querySelector<HTMLElement>(AT_RIGHT) ?? document.querySelector<HTMLElement>('li.expanded')
/** What of an item the element is in, which `keyOf` names; null outside them all. */
export const itemAround = (on: Element | null): HTMLElement | null => on?.closest<HTMLElement>(ITEM) ?? null
/** The item that a row, or the open card, is about. */
export const keyOf = (around: Element | null): string | null =>
  (around?.matches(AT_RIGHT) ? around : around?.querySelector(ROW))?.getAttribute('data-key') ?? null
/** The item that is open at the right, apart from its row. */
export const keyAtRight = (): string | null => keyOf(document.querySelector(AT_RIGHT))
/** The row of that item, where it is drawn. */
const rowOfItem = (key: string | null): HTMLButtonElement | null =>
  key === null ? null : document.querySelector<HTMLButtonElement>(`${ROW}[data-key="${CSS.escape(key)}"]`)
/** The row of the item whose card is open; null where a filter hides it. */
export const openRow = (): HTMLButtonElement | null => rowOfItem(keyOf(openCard()))

/** Whether keys pressed there are for the field or the menu itself: a box to tick leaves them to the panel. */
export const isTypedIn = (target: HTMLElement): boolean =>
  !target.matches('[type="checkbox"]') && !!target.closest('input, textarea, select, [role="menu"]')

/** What stands with the open item and may be about another one: the other items of its thread, and a file. */
const BESIDE = '.of-thread, .open-file'

/**
 * `own` is the item the press is in, by key, whose keys act on it: none in the other parts of a
 * thread's card, which may be about another item. `from` is the row J and K go on from, a thread's own
 * when the press is in those parts.
 */
export function keyRows(target: HTMLElement): { own: string | null; from: HTMLButtonElement | null } {
  // each reply of a card stands in an `li` of its own
  const around = itemAround(target)
  if (around?.matches(AT_RIGHT)) return { own: target.closest(BESIDE) ? null : keyOf(around), from: openRow() }
  const row = (around ?? target.closest('li.thread'))?.querySelector<HTMLButtonElement>(ROW) ?? null
  return { own: around && keyOf(around), from: row }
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
  if (card?.contains(target)) return card.contains(block) && !target.closest(BESIDE)
  const row = target.closest<HTMLButtonElement>(ROW)
  if (row && row === openRow()) return !!card?.contains(block)
  return !target.closest('button, a, summary, [tabindex]')
}
