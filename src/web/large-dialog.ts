// What opens over the whole panel: a picture made large, or a file. Escape, Close or a press beside it closes it.
import { html, useEffect, useRef } from '../vendor/preact.mjs'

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
    if (dialog.current && !dialog.current.open) dialog.current.showModal()
  }, [])
  const close = () => dialog.current?.close()
  return html`<dialog
    class="large"
    ref=${dialog}
    aria-label=${label}
    onClose=${onClosed}
    onClick=${(event: MouseEvent) => {
      // a text selected up to beside it ends in a click there
      if (globalThis.getSelection?.()?.isCollapsed === false) return
      if (!(event.target as HTMLElement).closest(keeps)) close()
    }}
    onKeyDown=${(event: KeyboardEvent) => {
      // the panel's own keys answer, snooze and fold the card behind it
      event.stopPropagation()
      onKey(event)
    }}
  >
    ${children(close)}
  </dialog>`
}
