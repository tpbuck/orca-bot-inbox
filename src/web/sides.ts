// What scrolls. Under 1,000 px the page does. From there the page stands still: the left side, with the threads and the
// list, and the details of the open item beside it each scroll by themselves, and the end of one never moves the other.
import { useEffect } from '../vendor/preact.mjs'
import { isTypedIn, openCard } from './keys'
import { lineTo, MAX_PX } from './page-line'

/** The left side, where it has a scroll of its own. */
const leftSide = () => document.querySelector<HTMLElement>('.wide .left-side')
const DETAILS = '.ev-body'
/** What a file scrolls in that is no page of its own. */
const FILE_TEXT = '.large-stage'

/** What the threads and the list scroll in: their own side, else the page. */
export const listScroller = (): HTMLElement => leftSide() ?? document.documentElement
/** Whether it is that which scrolled, and not the item at the right or a box within a card. */
const isOwnScroll = ({ target }: Event): boolean =>
  !(target as Partial<Element> | null)?.matches || target === listScroller()
/** Whether rows moved by it: the list scrolled, or the pinned threads over it, where they are more than their room. */
export const isListScroll = (event: Event): boolean =>
  isOwnScroll(event) || (event.target as Element).matches('.standing')
/** Whether the wheel turned over the threads and the list, and not over the item at the right. */
export const isListWheel = ({ target }: Event): boolean =>
  leftSide() ? !!(target as Element).closest?.('.left-pane') : true
/** Where on the screen what scrolls begins. */
export const scrollerTop = (): number => leftSide()?.getBoundingClientRect().top ?? 0
/** Where what can be seen of the threads and the list begins: under the header, or at the top of their side. */
export const listViewTop = (): number =>
  (leftSide() ? scrollerTop() : document.querySelector('.header')?.getBoundingClientRect().bottom) ?? 0

/** What scrolls by itself, with the column in it that is held where it is on screen (steady.ts). */
export type Side = {
  scroller: () => HTMLElement
  column: () => HTMLElement | null
  /** Where on the screen it begins, and where what can be seen of it does. */
  top: () => number
  viewTop: () => number
  /** Whether it is that which scrolled. */
  isScroll: (event: Event) => boolean
  /** The open card, where it is drawn in there. */
  card: () => HTMLElement | null
}
const inColumn = (column: HTMLElement | null, card: HTMLElement | null) => (column?.contains(card) ? card : null)
/** The item that is open apart from its row, where it scrolls by itself. */
const itemScroller = () => document.querySelector<HTMLElement>('.wide .open-item .ev-body')
const listColumn = () => document.querySelector<HTMLElement>('.left')
export const LIST: Side = {
  scroller: listScroller,
  column: listColumn,
  top: scrollerTop,
  viewTop: listViewTop,
  isScroll: isOwnScroll,
  card: () => inColumn(listColumn(), openCard())
}
export const ITEM: Side = {
  scroller: () => itemScroller() ?? document.documentElement,
  column: () => itemScroller()?.querySelector<HTMLElement>('.item-body') ?? null,
  top: () => itemScroller()?.getBoundingClientRect().top ?? 0,
  viewTop: () => itemScroller()?.getBoundingClientRect().top ?? 0,
  isScroll: ({ target }) => target === itemScroller(),
  card: () => (itemScroller() ? openCard() : null)
}

/** An arrow scrolls this far, and a page this much of what is seen, as in the browser. */
const LINE_PX = 40
const pageOf = (height: number) => Math.max(height * 0.875, height - LINE_PX)
/** What a key scrolls: how much of it is seen, how much there is, and what moves it, by less than nothing for up. */
type Scrolled = { seen: number; all: number; by: (px: number) => void }
const scrolledBox = (box: HTMLElement): Scrolled => ({
  seen: box.clientHeight,
  all: box.scrollHeight,
  by: (px) => void (box.scrollTop = Math.max(0, Math.min(box.scrollHeight, box.scrollTop + px)))
})
/** No page says how long it is: it goes as far as it can. */
const scrolledPage = (frame: HTMLIFrameElement): Scrolled => ({
  seen: frame.clientHeight,
  all: MAX_PX,
  by: (px) => lineTo(frame)?.scrollBy(0, px)
})

/** How far a key scrolls that, less than nothing for up; null for a key that is for something else. */
function wayOf({ key, shiftKey }: KeyboardEvent, { seen, all }: Pick<Scrolled, 'seen' | 'all'>): number | null {
  if (key === 'PageDown' || (key === ' ' && !shiftKey)) return pageOf(seen)
  if (key === 'PageUp' || key === ' ') return -pageOf(seen)
  if (key === 'ArrowDown') return LINE_PX
  if (key === 'ArrowUp') return -LINE_PX
  if (key === 'End') return all
  return key === 'Home' ? -all : null
}
const OPEN_FILE = '.side .open-file'
/** What is in sight at the right: the open file, else the details it hides; null for a file with nothing to scroll yet. */
function rightSide(): Scrolled | null {
  const file = document.querySelector(OPEN_FILE)
  const frame = file?.querySelector<HTMLIFrameElement>('iframe')
  if (frame) return scrolledPage(frame)
  const box = document.querySelector<HTMLElement>(file ? `${OPEN_FILE} ${FILE_TEXT}` : `.side ${DETAILS}`)
  return box && scrolledBox(box)
}

/** Whether the right side was pressed on last: with the keyboard on nothing the keys are for that one. */
let isAtRight = false
/** Scrolls that side as far as the key goes, when it is one that scrolls and nothing took it. */
export function scrollByKey(event: KeyboardEvent, atRight = isAtRight): void {
  const left = leftSide()
  if (!left || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return
  const side = (atRight ? rightSide() : null) ?? scrolledBox(left)
  const by = wayOf(event, side)
  if (by === null) return
  event.preventDefault()
  side.by(by)
}
/** Whether the key types there, or presses a button. */
const isUsed = ({ key }: KeyboardEvent, on: HTMLElement) =>
  isTypedIn(on) || (key === ' ' && !!on.closest('button, a, summary'))
/** A key pressed in the open file, and not for anything in it; in its text the browser scrolls that. */
export function scrollFile(event: KeyboardEvent): void {
  const on = event.target as HTMLElement
  if (!on.closest(FILE_TEXT) && !isUsed(event, on)) scrollByKey(event, true)
}

/**
 * With the keyboard on nothing, or on a button over both sides, a browser scrolls the page, which stands still here: the
 * left side takes those keys, or the right one once that was pressed on last. Inside a side the browser scrolls that one.
 */
export function useSideKeys(): void {
  useEffect(() => {
    isAtRight = false
    const pressed = ({ target }: PointerEvent) => {
      isAtRight = !!(target as Element).closest('.side')
    }
    document.addEventListener('pointerdown', pressed, true)
    return () => document.removeEventListener('pointerdown', pressed, true)
  }, [])
  // heard after the keys of the panel, which are heard anew with each drawing too
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const on = event.target as HTMLElement
      if (!on.closest(`.left-side, ${DETAILS}, .above, dialog`) && !isUsed(event, on)) scrollByKey(event)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  })
}
