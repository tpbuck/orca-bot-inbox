// The rows of the list move by themselves: a bot asks something, an answer leaves, an hour goes by. A press meant for
// one row must not act on the one that slid under the pointer, however long ago. So a row's buttons take a press only
// on the row the person last moved the pointer on; that one is marked, and the buttons of any other look off.
import { useEffect, useLayoutEffect, useRef } from '../vendor/preact.mjs'
import type { ItemDetail } from '../protocol'

/** A hand on the mouse trembles by this many px: it has not moved to the row that slid under the pointer. */
const TREMBLE_PX = 4
const MARK = 'data-at-hand'

type About = { item: string | null; asks: string | null }

/** What a press on the row is about: its item, or the part of a card it is, and the question its check answers, the silence its nudge ends, or that it can be cleared, while it has one. */
const aboutRow = (row: Element): About => ({
  item: row.getAttribute('id'),
  asks: row.querySelector('.line-acts, .nudge, .clear')?.getAttribute('data-asks') ?? null
})

/**
 * Follows the pointer; the function it returns says whether an element is in the row the pointer was moved on, and that
 * row still is about what it was then.
 */
function useHand(rows: string, aboutOf: (row: Element) => About): (on: Element) => boolean {
  const rowOf = (element: Element | null) => element?.closest(rows) ?? null
  const hand = useRef<{ row: Element | null; about: About | null }>({ row: null, about: null })
  /** Where the pointer last moved with nothing slid under it. */
  const rest = useRef<{ x: number; y: number } | null>(null)
  const take = (row: Element | null) => {
    if (row !== hand.current.row) {
      hand.current.row?.removeAttribute(MARK)
      row?.setAttribute(MARK, '')
    }
    hand.current = { row, about: row && aboutOf(row) }
  }
  useEffect(() => {
    const moved = ({ clientX: x, clientY: y, target }: PointerEvent) => {
      const from = rest.current
      // a browser also says the pointer moved when only what is under it did
      const slid = from !== null && rowOf(document.elementFromPoint(from.x, from.y)) !== hand.current.row
      if (slid && Math.hypot(x - from.x, y - from.y) <= TREMBLE_PX) return
      rest.current = { x, y }
      take(rowOf(target as Element))
    }
    // a finger comes down without having moved there
    document.addEventListener('pointermove', moved)
    document.addEventListener('pointerdown', moved)
    return () => {
      document.removeEventListener('pointermove', moved)
      document.removeEventListener('pointerdown', moved)
    }
  }, [])
  useLayoutEffect(() => {
    const { row, about } = hand.current
    if (!row || !about) return
    const now = aboutOf(row)
    // the same row goes on to another item or another question, or gets a button it had not: that was not what the
    // pointer was moved to
    if (now.item !== about.item || (now.asks !== null && now.asks !== about.asks)) take(null)
    else hand.current.about = { ...now, asks: now.asks ?? about.asks }
  })
  return (on) => rowOf(on) === hand.current.row
}

/**
 * The function it returns makes a press act only on the row the pointer was moved on. `rows` picks what counts as one:
 * the rows of the list, or the question boxes of a card, which fold and move likewise.
 */
export function useAtHand(rows = 'li'): (act: () => void) => (event: MouseEvent) => void {
  const isAtHand = useHand(rows, aboutRow)
  // a key on a button is a click without a count: it acts where the keyboard is. The second press of a double one is
  // the same press: it does not take back what the first did
  return (act) => (event) => {
    if (event.detail > 1) return
    if (!event.detail || isAtHand(event.target as Element)) act()
  }
}

/**
 * A button for an aimed press alone: one that answers, or takes an answer back. Its attribute says which one it is,
 * `ASKED` around it to what.
 */
const AIMED = '[data-aimed]'
const ASKED = 'data-asked'
const REFUSED = 'data-refused'
const aboutAimed = (button: Element): About => ({
  item: button.getAttribute('data-aimed'),
  asks: button.closest(`[${ASKED}]`)?.getAttribute(ASKED) ?? null
})

/** What a card asks, for `data-asked`: the item, its question, and every reply there is to it. */
export const askedOn = (item: string, question: string | null, asks: ItemDetail['decisions']): string =>
  JSON.stringify([item, question, ...asks.map((ask) => [ask.question, ...ask.replies.map(({ label }) => label)])])

/**
 * Keeps a press from every such button unless the pointer was moved on that very button, while it
 * answered the same: one that slid under a resting pointer, or came to mean something else there, would send an answer
 * nobody gave. The one refused is marked until the pointer moves. Keys and typing go on as usual.
 */
export function useAimedPresses(): void {
  const isAtHand = useHand(AIMED, aboutAimed)
  const latest = useRef(isAtHand)
  latest.current = isAtHand
  useEffect(() => {
    let refused: Element | null = null
    let from = { x: 0, y: 0 }
    const forget = () => {
      refused?.removeAttribute(REFUSED)
      refused = null
    }
    // before any button hears of it
    const pressed = (event: MouseEvent) => {
      const button = (event.target as Element).closest(AIMED)
      if (!button || !event.detail || latest.current(button)) return
      event.preventDefault()
      event.stopPropagation()
      forget()
      refused = button
      from = { x: event.clientX, y: event.clientY }
      button.setAttribute(REFUSED, '')
    }
    const moved = ({ clientX, clientY }: PointerEvent) => {
      if (Math.hypot(clientX - from.x, clientY - from.y) > TREMBLE_PX) forget()
    }
    document.addEventListener('click', pressed, true)
    document.addEventListener('pointermove', moved)
    return () => {
      document.removeEventListener('click', pressed, true)
      document.removeEventListener('pointermove', moved)
    }
  }, [])
}
