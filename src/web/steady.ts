// Keeps an open card where it is on screen while what stands over it comes, goes or changes height by itself: an
// answer that left moves its row, folds its card and sends its thread to the bots, and a press on its way to a reply
// must not land on the one beside it. What a press does itself moves the panel as it always did.
import { useEffect, useLayoutEffect, useRef } from '../vendor/preact.mjs'

const CARDS = '.pinned li.expanded, .items-list li.expanded'
/** For how long what is drawn after a press or a key counts as done by it. */
const BY_HAND_MS = 100

/**
 * How a card that moved by that many px is put back: what it scrolls in goes along, and where that is at its start,
 * a gap over the card takes up the rest; where it is at its end, `below` is the room to add under everything.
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

type Seen = { card: HTMLElement; id: string; top: number }
const seenCards = (): Seen[] =>
  [...document.querySelectorAll<HTMLElement>(CARDS)].map((card) => ({
    card,
    id: card.id,
    top: card.getBoundingClientRect().top
  }))

/** What an open card scrolls in: the list where that has a scroll of its own, else the page. */
const scrollerOf = (card: HTMLElement): HTMLElement => {
  const list = card.closest<HTMLElement>('.list-body')
  return list && getComputedStyle(list).overflowY !== 'visible' ? list : document.documentElement
}
/** The room added over a card, on the whole of its thread, and the room added under everything. */
const outer = (card: HTMLElement) => card.closest<HTMLElement>('.thread') ?? card
const inner = (scroller: HTMLElement) => (scroller === document.documentElement ? document.body : scroller)

/** Holds the open cards; the function it returns says that what is drawn next is not done by the last press. */
export function useSteadyCards(): () => void {
  const pressed = useRef<{ on: Node | null; at: number }>({ on: null, at: -BY_HAND_MS })
  const added = useRef(new Map<HTMLElement, { side: 'marginTop' | 'paddingBottom'; own: number; px: number }>())
  useEffect(() => {
    const heard = (event: Event) => {
      pressed.current = { on: event.target as Node, at: Date.now() }
    }
    document.addEventListener('click', heard, true)
    document.addEventListener('keydown', heard, true)
    return () => {
      document.removeEventListener('click', heard, true)
      document.removeEventListener('keydown', heard, true)
    }
  }, [])
  // read while the panel is still drawn as it was
  const before = { cards: seenCards(), width: globalThis.innerWidth }
  useLayoutEffect(() => {
    const now = seenCards()
    const add = (to: HTMLElement, side: 'marginTop' | 'paddingBottom', px: number) => {
      const own = added.current.get(to)?.own ?? parseFloat(getComputedStyle(to)[side])
      if (px) added.current.set(to, { side, own, px })
      else added.current.delete(to)
      to.style[side] = px ? `${own + px}px` : ''
    }
    for (const [to, { side }] of added.current) if (!now.some(({ card }) => to.contains(card))) add(to, side, 0)
    const byHand = Date.now() - pressed.current.at < BY_HAND_MS
    for (const { card, id, top } of before.cards) {
      if (!now.some((one) => one.card === card && one.id === id) || before.width !== globalThis.innerWidth) continue
      if (byHand && !card.contains(pressed.current.on)) continue
      const by = card.getBoundingClientRect().top - top
      if (Math.abs(by) < 1) continue
      const scroller = scrollerOf(card)
      const room = (to: HTMLElement) => added.current.get(to)?.px ?? 0
      const to = takeUp(by, {
        scrolled: scroller.scrollTop,
        most: scroller.scrollHeight - scroller.clientHeight,
        gap: room(outer(card))
      })
      add(outer(card), 'marginTop', to.gap)
      if (to.below) add(inner(scroller), 'paddingBottom', room(inner(scroller)) + Math.ceil(to.below))
      scroller.scrollTop = to.scrolled
    }
  })
  return () => {
    pressed.current = { on: null, at: -BY_HAND_MS }
  }
}
