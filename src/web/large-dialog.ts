// What opens over the whole panel: a picture made large, or a file. Escape, Close or a press beside it closes it.
// The panel's own keys answer, snooze and fold the card behind it: none acts while it is open or right after.
import { html, useEffect, useRef } from '../vendor/preact.mjs'

/** How long nothing was typed once it closed until the panel has its keys back. */
const QUIET_MS = 1_000

/** Keeps the keys from the panel until none was pressed for a moment: what is typed on, or a key held down, was for what closed. */
export function keepKeysQuiet() {
  let last = Date.now()
  const hush = (event: KeyboardEvent) => {
    if (Date.now() - last >= QUIET_MS) return globalThis.removeEventListener('keydown', hush, true)
    // a file opened meanwhile beside its card takes its own, and lets none through to the panel
    if ((event.target as HTMLElement).closest('.open-file')) return
    last = Date.now()
    event.stopPropagation()
  }
  globalThis.addEventListener('keydown', hush, true)
}

export function LargeDialog({
  label,
  keeps,
  onKey = () => undefined,
  onClosed,
  children
}: {
  label: string
  /** What a press on leaves open, as a selector. */
  keeps: string
  onKey?: (event: KeyboardEvent) => void
  onClosed: () => void
  /** What it holds, given what closes it. */
  children: (close: () => void) => unknown
}) {
  const dialog = useRef<HTMLDialogElement | null>(null)
  // a modal dialog keeps the keyboard inside, closes on Escape and gives the focus back to what opened it
  useEffect(() => {
    const shown = dialog.current!
    if (!shown.open) shown.showModal()
    // not on its first button: a space typed for a page in it would press that, and close it
    shown.focus()
    // with the keyboard on nothing, a key goes to the page around the dialog
    const outside = (event: KeyboardEvent) => {
      if (!shown.contains(event.target as Node)) event.stopPropagation()
    }
    globalThis.addEventListener('keydown', outside, true)
    return () => {
      globalThis.removeEventListener('keydown', outside, true)
      keepKeysQuiet()
    }
  }, [])
  const close = () => dialog.current?.close()
  return html`<dialog
    class="large"
    ref=${dialog}
    tabindex="-1"
    aria-label=${label}
    onClose=${onClosed}
    onClick=${(event: MouseEvent) => {
      // a text selected up to beside it ends in a click there
      if (globalThis.getSelection?.()?.isCollapsed === false) return
      if (!(event.target as HTMLElement).closest(keeps)) close()
    }}
    onKeyDown=${(event: KeyboardEvent) => {
      event.stopPropagation()
      onKey(event)
    }}
  >
    ${children(close)}
  </dialog>`
}
