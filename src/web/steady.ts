// Keeps the open card where it is on screen while what stands over it comes, goes or changes height by itself: an
// answer that left moves its row and sends its thread to the bots, and a press on its way to a reply must not land on
// the one beside it. A row pressed open stays under the pointer too, whatever card folds over it, and a question
// box stays where it is as it folds, or comes into view when its top was over the panel.
import { useEffect, useLayoutEffect, useRef } from '../vendor/preact.mjs'

const CARD = '.left li.expanded'
/** What a press is in: a thread, or a row of the list. */
const ROWS = '.qb, .thread, .pile-rows > li'
/** How far under the header a box that folded out of view is put. */
const EDGE_PX = 8
/** For how long what is drawn after a press or a key counts as done by it. */
const BY_HAND_MS = 100

/**
 * How a card that moved by that many px is put back: the page is scrolled along, and where that is at its start, a gap
 * over the column takes up the rest; where it is at its end, `below` is the room to add under everything.
 */
export function takeUp(
  by: number,
  { scrolled, most, gap }: { scrolled: number; most: number; gap: number }
): { scrolled: number; gap: number; below: number } {
  if (by < 0) {
    const up = Math.min(scrolled, -by)
    return { scrolled: scrolled - up, gap: gap - by - up, below: 0 }
  }
  const closed = Math.min(gap, by)
  const to = scrolled + by - closed
  return { scrolled: to, gap: gap - closed, below: Math.max(0, to - most) }
}

/** How much of an added room can go without anything moving: what of it is out of sight. */
export const unseen = (room: number, outOfSight: number): number => Math.max(0, Math.min(room, Math.floor(outOfSight)))

/** Where what stays in sight at the top of the panel ends: what is scrolled under it can't be seen. */
export const headBottom = () => document.querySelector('.header')?.getBoundingClientRect().bottom ?? 0
const topOf = (element: Element) => element.getBoundingClientRect().top
type Added = { side: 'paddingTop' | 'paddingBottom'; own: number; px: number }

/**
 * Holds the open card; the function it returns says that what is drawn next is not done by the last press. `asked` counts
 * the changes a press asked for that are not drawn yet: a card they put elsewhere did not move by itself.
 */
export function useSteadyCards(asked: { current: number }): () => void {
  const pressed = useRef<{ on: Element | null; at: number }>({ on: null, at: -BY_HAND_MS })
  const added = useRef(new Map<HTMLElement, Added>())
  const roomIn = (to: HTMLElement) => added.current.get(to)?.px ?? 0
  const add = (to: HTMLElement, side: Added['side'], px: number) => {
    const own = added.current.get(to)?.own ?? parseFloat(getComputedStyle(to)[side])
    if (px) added.current.set(to, { side, own, px })
    else added.current.delete(to)
    to.style[side] = px ? `${own + px}px` : ''
  }
  useEffect(() => {
    const heard = (event: Event) => {
      pressed.current = { on: event.target as Element, at: Date.now() }
    }
    // the only way room goes by itself: what of it was scrolled out of sight, so that nothing moves
    const scrolled = () => {
      const page = document.documentElement
      const below = roomIn(document.body)
      const under = below && unseen(below, page.scrollHeight - page.clientHeight - page.scrollTop)
      if (under) add(document.body, 'paddingBottom', below - under)
      const left = document.querySelector<HTMLElement>('.left')
      const gap = left ? roomIn(left) : 0
      const over = left && gap ? unseen(gap, -topOf(left)) : 0
      if (!left || !over) return
      const to = page.scrollTop - over
      add(left, 'paddingTop', gap - over)
      page.scrollTop = to
    }
    document.addEventListener('click', heard, true)
    document.addEventListener('keydown', heard, true)
    document.addEventListener('scrollend', scrolled)
    return () => {
      document.removeEventListener('click', heard, true)
      document.removeEventListener('keydown', heard, true)
      document.removeEventListener('scrollend', scrolled)
    }
  }, [])
  // read while the panel is still drawn as it was: what was pressed, else the open card
  const byHand = Date.now() - pressed.current.at < BY_HAND_MS
  const card = document.querySelector<HTMLElement>(CARD)
  const held = byHand ? pressed.current.on?.closest<HTMLElement>(ROWS) : (card?.closest('.thread') ?? card)
  const before = {
    held,
    id: card?.id,
    top: held ? topOf(held) : 0,
    cardTop: card ? topOf(card) : 0,
    width: globalThis.innerWidth
  }
  useLayoutEffect(() => {
    const now = document.querySelector<HTMLElement>(CARD)
    const { id, cardTop, width } = before
    // its choices were on screen, its top was not: folded, all of it would be out of view
    const top = before.held?.matches('.qb.shut') ? Math.max(before.top, headBottom() + EDGE_PX) : before.top
    const left = document.querySelector<HTMLElement>('.left')
    if (!before.held || !left || width !== globalThis.innerWidth || (!byHand && now?.id !== id)) return
    // an open card that went to another place by itself, into a thread or out of it, is held as it was
    const moved = !asked.current && now !== card && now?.id === id && (!byHand || !before.held.isConnected)
    const held = moved ? now : before.held
    if (!held || !left.contains(held)) return
    const by = topOf(held) - (moved ? cardTop : top)
    if (Math.abs(by) < 1) return
    const page = document.documentElement
    const to = takeUp(by, {
      scrolled: page.scrollTop,
      most: page.scrollHeight - page.clientHeight,
      gap: roomIn(left)
    })
    add(left, 'paddingTop', to.gap)
    if (to.below) add(document.body, 'paddingBottom', roomIn(document.body) + Math.ceil(to.below))
    page.scrollTop = to.scrolled
  })
  return () => {
    pressed.current = { on: null, at: -BY_HAND_MS }
  }
}
