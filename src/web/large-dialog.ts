// What opens over the whole panel: a picture made large, or a file, which has a place beside its card where there is room
// for that. Escape, Close or a press beside it closes it.
// The panel's own keys answer, snooze and fold the card behind it: none acts while it is open or right after.
import { html, useEffect, useLayoutEffect, useRef } from '../vendor/preact.mjs'
import { keepKeysQuiet } from './keyboard'
import { scrollByKey, scrollFile } from './sides'

/** On nothing of the panel, where a page in a frame can put the keyboard too. */
const isNowhere = (on: HTMLElement | null) => !on?.localName || ['html', 'body', 'iframe'].includes(on.localName)

export function LargeDialog({
  label,
  keeps,
  beside = false,
  onKey = () => undefined,
  onClosed,
  children
}: {
  label: string
  /** What a press on leaves open, as a selector. */
  keeps: string
  /** It stands where it is drawn, not over the panel. Changed for the other it stays as it is, a page in it too. */
  beside?: boolean
  /** Says whether the key was for what is in it. */
  onKey?: (event: KeyboardEvent) => boolean | void
  onClosed: () => void
  /** What it holds, given what closes it. */
  children: (close: () => void) => unknown
}) {
  const dialog = useRef<HTMLDialogElement | null>(null)
  // a modal dialog keeps the keyboard inside, closes on Escape and gives the focus back to what opened it
  const moving = useRef(false)
  useLayoutEffect(() => {
    const shown = dialog.current!
    const had = shown.open && shown.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null
    if (shown.open) {
      moving.current = true
      shown.close()
      moving.current = false
    }
    if (beside) {
      shown.open = true
      had?.focus({ preventScroll: true })
    } else {
      shown.showModal()
      // not on its first button: a space typed for a page in it would press that, and close it
      ;(had ?? shown).focus({ preventScroll: true })
    }
    // with the keyboard on nothing, where a page in it can put it, a key goes to the page around the dialog, and would
    // answer what is asked there. Beside its card only one pressed on something of the panel is for that; one that scrolls
    // does so from here
    const outside = (event: KeyboardEvent) => {
      const on = event.target as HTMLElement
      if (beside ? !isNowhere(on) : shown.contains(on)) return
      event.stopPropagation()
      if (beside) scrollByKey(event)
    }
    globalThis.addEventListener('keydown', outside, true)
    return () => globalThis.removeEventListener('keydown', outside, true)
  }, [beside])
  const isBeside = useRef(beside)
  isBeside.current = beside
  // what is typed on for what closed is not for the panel, whatever closed it
  useEffect(() => {
    const shown = dialog.current!
    return () => {
      const on = document.activeElement as HTMLElement | null
      if (!isBeside.current || isNowhere(on) || shown.contains(on)) keepKeysQuiet()
    }
  }, [])
  const close = () => dialog.current?.close()
  return html`<dialog
    class=${beside ? 'open-file' : 'large'}
    ref=${dialog}
    tabindex="-1"
    aria-label=${label}
    onClose=${() => {
      // it is told a moment later, when it may be open again in its other place
      if (!moving.current && !dialog.current?.open) onClosed()
    }}
    onClick=${(event: MouseEvent) => {
      if (beside) return
      // a text selected up to beside it ends in a click there
      if (globalThis.getSelection?.()?.isCollapsed === false) return
      // by the way the press went: a button may be gone by now, as what it was pressed for is done
      const way = event.composedPath() as Partial<HTMLElement>[]
      if (!way.some((one) => one.matches?.(keeps))) close()
    }}
    onKeyDown=${(event: KeyboardEvent) => {
      event.stopPropagation()
      const isTaken = onKey(event)
      // one over the panel closes by itself on Escape
      if (!beside || isTaken) return
      if (event.key === 'Escape') close()
      else scrollFile(event)
    }}
  >
    ${children(close)}
  </dialog>`
}
