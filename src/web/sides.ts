// What scrolls. Under 1,000 px the page does. From there the page stands still: the left side, with the threads and the
// list, and the details of the open item beside it each scroll by themselves, and the end of one never moves the other.
import { useEffect, useRef } from '../vendor/preact.mjs'
import { isTypedIn } from './keys'

/** The left side, where it has a scroll of its own. */
const leftSide = () => document.querySelector<HTMLElement>('.wide .left-side')
const DETAILS = '.ev-body'

/** What the threads and the list scroll in: their own side, else the page. */
export const listScroller = (): HTMLElement => leftSide() ?? document.documentElement
/** Whether it is that which scrolled, and not the details or a box within a card. */
export const isListScroll = ({ target }: Event): boolean =>
  !(target as Partial<Element> | null)?.matches || target === listScroller()
/** Where on the screen what scrolls begins. */
export const scrollerTop = (): number => leftSide()?.getBoundingClientRect().top ?? 0
/** Where what can be seen of the threads and the list begins: under the header, or at the top of their side. */
export const listViewTop = (): number =>
  (leftSide() ? scrollerTop() : document.querySelector('.header')?.getBoundingClientRect().bottom) ?? 0

/** An arrow scrolls this far, and a page this much of what is seen, as in the browser. */
const LINE_PX = 40
const pageOf = (height: number) => Math.max(height * 0.875, height - LINE_PX)
/** How far a key scrolls a side, less than nothing for up; null for a key that is for something else. */
function wayOf({ key, shiftKey }: KeyboardEvent, { clientHeight, scrollHeight }: HTMLElement): number | null {
  if (key === 'PageDown' || (key === ' ' && !shiftKey)) return pageOf(clientHeight)
  if (key === 'PageUp' || key === ' ') return -pageOf(clientHeight)
  if (key === 'ArrowDown') return LINE_PX
  if (key === 'ArrowUp') return -LINE_PX
  if (key === 'End') return scrollHeight
  return key === 'Home' ? -scrollHeight : null
}

/**
 * With the keyboard on nothing, or on a button over both sides, a browser scrolls the page, which stands still here: the
 * left side takes those keys, or the details once they were pressed on last. Inside a side the browser scrolls that one.
 */
export function useSideKeys(): void {
  const inDetails = useRef(false)
  useEffect(() => {
    const pressed = ({ target }: PointerEvent) => {
      inDetails.current = !!(target as Element).closest('.side')
    }
    document.addEventListener('pointerdown', pressed, true)
    return () => document.removeEventListener('pointerdown', pressed, true)
  }, [])
  // heard after the keys of the panel, which are heard anew with each drawing too
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const left = leftSide()
      const target = event.target as HTMLElement
      if (!left || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || isTypedIn(target)) return
      if (target.closest(`.left-side, ${DETAILS}, .above, dialog`)) return
      // on a button it is a press
      if (event.key === ' ' && target.closest('button, a, summary')) return
      const details = inDetails.current ? document.querySelector<HTMLElement>(`.side ${DETAILS}`) : null
      const side = details ?? left
      const by = wayOf(event, side)
      if (by === null) return
      event.preventDefault()
      side.scrollTop = Math.max(0, Math.min(side.scrollHeight, side.scrollTop + by))
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  })
}
