// A label of who has to act is made of parts, and on a narrow row not all have room. Where some are left out it ends in
// `…`, so that a row never looks as if what it says were all; a silent bot is left out last.
import { useEffect, useLayoutEffect } from '../vendor/preact.mjs'

/** The parts after the first, in the order they give way: from the end, one marked to stay after the others. */
export const givingWay = <Part>(parts: readonly Part[], stays: (part: Part) => boolean): Part[] => {
  const fromEnd = parts.slice(1).reverse()
  return [...fromEnd.filter((part) => !stays(part)), ...fromEnd.filter(stays)]
}

const LABELS = '.whose-said'
const LEFT_OUT = 'data-left-out'
const MORE = 'data-more'
const TIGHT = 'data-tight'

/** Whether all that is shown of it stands on its one line. */
function fits(label: Element): boolean {
  const end = label.getBoundingClientRect().bottom
  return [...label.children].every((part) => {
    const { top, height } = part.getBoundingClientRect()
    return !height || top < end - height / 2
  })
}

/** Leaves out of every label what has no room, and says that it does. */
function cutLabels(): void {
  const all = [...document.querySelectorAll(LABELS)]
  // also of one that has a single part by now, which leaves nothing out: the next parts it gets are measured anew
  for (const label of all) if (label.getAttribute(TIGHT) !== null) label.removeAttribute(TIGHT)
  const labels = all.filter((label) => label.querySelector('.whose-more'))
  for (const label of labels) {
    if (!label.querySelector(`[${MORE}]`)) continue
    label.querySelector('.whose-more')!.removeAttribute(MORE)
    for (const part of [...label.querySelectorAll('.whose-part')]) part.removeAttribute(LEFT_OUT)
  }
  // all are measured before any is changed
  for (const label of labels.filter((one) => !fits(one))) {
    const parts = givingWay([...label.querySelectorAll('.whose-part')], (part) => part.matches('.stays'))
    label.querySelector('.whose-more')!.setAttribute(MORE, '')
    for (const part of parts) {
      part.setAttribute(LEFT_OUT, '')
      if (fits(label)) break
    }
    // not even the first has room with the sign behind it: it is cut, the sign is not
    if (!fits(label)) label.setAttribute(TIGHT, '')
  }
}

/** Does so after each drawing of the panel, and as its width changes. */
export function useCutLabels(): void {
  useLayoutEffect(cutLabels)
  useEffect(() => {
    globalThis.addEventListener('resize', cutLabels)
    return () => globalThis.removeEventListener('resize', cutLabels)
  }, [])
}
