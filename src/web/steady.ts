// Keeps the open card where it is on screen while what stands over it comes, goes or changes height by itself, the head
// of its own thread too: an
// answer that left moves its row and sends its thread to the bots, and a press on its way to a reply must not land on
// the one beside it. A row pressed open stays under the pointer too, whatever card folds over it, and a question
// box or a card stays where it is as it folds, or comes into view when its top was over the panel.
import { useEffect, useLayoutEffect, useRef } from '../vendor/preact.mjs'

const CARD = '.left li.expanded'
/** What of a card is read and pressed: its head over it may grow by itself. */
const BODY = '.detail'
/** What a press is in, the nearest first: a question box, the card under its head, a thread, or a row of the list. */
const PRESSED_IN = ['.qb', BODY, '.thread, .pile-rows > li']
/** How far under the header a box or a row that folded out of view is put. */
const EDGE_PX = 8
/** For how long what is drawn after a press or a key counts as done by it. */
const BY_HAND_MS = 100

/**
 * How a card that moved by that many px is put back: the page is scrolled along, and where that is at its start, a gap
 * over the column takes up the rest; where it is at its end, `below` is the room to add under everything. `most` is how
 * far the page can be scrolled, less than nothing by what is free under a short one.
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
/** It is a card that is open, or a thread with one. */
const isUnfolded = (on: Element) => on.matches('.expanded') || on.querySelector('.expanded') !== null
/** Where a card stands, and where its body does. */
const placeOf = (card: Element) => {
  const body = card.querySelector(BODY)
  return { card: topOf(card), body: body && topOf(body) }
}
/** How far the page can be scrolled; less than nothing where it ends over the end of the panel, by what is free there. */
const canScroll = (page: HTMLElement) =>
  page.scrollHeight > page.clientHeight
    ? page.scrollHeight - page.clientHeight
    : document.body.getBoundingClientRect().bottom + page.scrollTop - page.clientHeight
type Added = { side: 'paddingTop' | 'paddingBottom'; own: number; px: number }

/**
 * Holds the open card; the function it returns says that what is drawn next is not done by the last press. `asked` counts
 * the changes a press asked for that are not drawn yet: a card they put elsewhere did not move by itself.
 */
export function useSteadyCards(asked: { current: number }): () => void {
  const pressed = useRef<{ on: Element | null; at: number; key?: boolean }>({ on: null, at: -BY_HAND_MS })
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
      pressed.current = { on: event.target as Element, at: Date.now(), key: event.type === 'keydown' }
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
  // a digit answers the open card with the keyboard on nothing
  const places =
    byHand && pressed.current.on !== document.body
      ? PRESSED_IN.map((part) => pressed.current.on?.closest(part))
      : [card?.closest('.thread') ?? card]
  const before = {
    places: places.flatMap((on) => (on ? [{ on, top: topOf(on) }] : [])),
    // pressed in its body, or by a key that may come from anywhere: its row may be out of view
    inCard: byHand && card !== null && (pressed.current.key || !!pressed.current.on?.closest(BODY)),
    id: card?.id,
    place: card && placeOf(card),
    width: globalThis.innerWidth
  }
  useLayoutEffect(() => {
    const now = document.querySelector<HTMLElement>(CARD)
    const { id, place, width } = before
    const left = document.querySelector<HTMLElement>('.left')
    if (!before.places.length || !left || width !== globalThis.innerWidth || (!byHand && now?.id !== id)) return
    const held = before.places.find(({ on }) => left.contains(on))
    /** How far the open card went by itself, its body where it had one. */
    const went = () => {
      const to = placeOf(now!)
      return to.body !== null && place!.body !== null ? to.body - place!.body : to.card - place!.card
    }
    const pressedOn = () => {
      if (!held) return 0
      // its choices were on screen, its top was not: folded, all of it would be out of view
      const isShut = held.on.matches('.qb.shut') || (before.inCard && !isUnfolded(held.on))
      const top = isShut ? Math.max(held.top, headBottom() + EDGE_PX) : held.top
      return topOf(held.on) - top
    }
    // an open card that went to another place by itself, into a thread or out of it, is held as it was
    const moved = !asked.current && now !== card && now?.id === id && (!byHand || !held)
    const by = now && place && (moved || (!byHand && now === card)) ? went() : pressedOn()
    if (Math.abs(by) < 1) return
    const page = document.documentElement
    const to = takeUp(by, {
      scrolled: page.scrollTop,
      most: canScroll(page),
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
