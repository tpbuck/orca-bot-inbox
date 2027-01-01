// What the panel says of what was just done, over the status line in the header, which stays in sight: no row is under
// it, no other button is, and nothing moves for it. An answer that is leaving has its Undo there while its card is not open, and that place says it was sent for a
// few seconds after: a press meant for Undo that comes too late lands on words, not on what is under them.
import { html } from '../vendor/preact.mjs'
import { t } from '../i18n'

/** The most of a title, and of a reply, the bar has room for. */
const LONGEST = 40
export const cut = (words: string) => (words.length > LONGEST ? `${words.slice(0, LONGEST - 1).trimEnd()}…` : words)
/** The item as the bar names it. */
export const named = ({ number, title }: { number: number; title: string }) => `${number}, ${cut(title)}`

export type Undo = { label: string; act: () => void }
export type Told = {
  /** The item it is about, by key; empty for anything else. */
  id: string
  text: string
  /** What takes it back, while that can be done here: the row or the card of an answer has its own in sight. */
  undo: Undo | null
}

/** Each has the left half of what the ones before it leave, the last all of it: its Undo, at its start, never moves. */
const placeOf = (at: number, count: number) => {
  const from = (one: number) => 100 - 100 / 2 ** one
  return `left: ${from(at)}%; right: ${at === count - 1 ? 0 : 100 - from(at + 1)}%`
}

export function ToldBar({ told }: { told: readonly Told[] }) {
  return html`<div class="told" role="status" aria-live="polite">
    ${told.map(
      ({ id, text, undo }, at) =>
        html`<p key=${id} class="announce" style=${placeOf(at, told.length)} title=${text}>
          <span class="said">${text}</span>${
            undo
              ? html`<button class="small-button" aria-label=${undo.label} onClick=${undo.act}>
                  ${t().panel.undo}
                </button>`
              : null
          }
        </p>`
    )}
  </div>`
}
