// The rows of the list move by themselves: a bot asks something, an answer leaves, an hour goes by. A press meant for
// one row must not act on the one that slid under the pointer, however long ago. So a row's buttons take a press only
// on the row the person last moved the pointer on; that one is marked, and the buttons of any other look off.
import { useEffect, useLayoutEffect, useRef } from '../vendor/preact.mjs'

/** A hand on the mouse trembles by this many px: it has not moved to the row that slid under the pointer. */
const TREMBLE_PX = 4
const MARK = 'data-at-hand'

/** What a press on the row is about: its item, or the part of a card it is, and the question its check answers, the silence its nudge ends, or that it can be cleared, while it has one. */
const aboutOf = (row: Element) => ({
  item: row.getAttribute('id'),
  asks: row.querySelector('.line-acts, .nudge, .clear')?.getAttribute('data-asks') ?? null
})

/**
 * Follows the pointer; the function it returns makes a press act only on the row the pointer was moved on. `rows`
 * picks what counts as one: the rows of the list, or the question boxes of a card, which fold and move likewise.
 */
export function useAtHand(rows = 'li'): (act: () => void) => (event: MouseEvent) => void {
  const rowOf = (element: Element | null) => element?.closest(rows) ?? null
  const hand = useRef<{ row: Element | null; about: ReturnType<typeof aboutOf> | null }>({ row: null, about: null })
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
  // a key on a button is a click without a count: it acts where the keyboard is. The second press of a double one is
  // the same press: it does not take back what the first did
  return (act) => (event) => {
    if (event.detail > 1) return
    if (!event.detail || rowOf(event.target as Element) === hand.current.row) act()
  }
}
