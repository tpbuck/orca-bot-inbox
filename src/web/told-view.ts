// What the panel says of what was just done, over the status line in the header, which stays in sight: no row is under
// it, no other button is, and nothing moves for it. An answer that is leaving has its Undo there while its card is not open, and that place says it was sent for a
// few seconds after: a press meant for Undo that comes too late lands on words, not on what is under them.
import { html } from '../vendor/preact.mjs'
import { t } from '../i18n'
import { ItemNumber } from './meta-view'

/** The most of a title, and of a reply, the bar has room for. */
const LONGEST = 40
export const cut = (words: string) => (words.length > LONGEST ? `${words.slice(0, LONGEST - 1).trimEnd()}…` : words)
/** The item as it is named where its number is not said apart. */
export const named = ({ number, title }: { number: number; title: string }) => `${number}, ${cut(title)}`

/** The place for why a key did nothing, as the item of what is told. */
export const KEPT = 'keyboard'

/** `answerOf`: the item, where it takes an answer back. */
export type Undo = { label: string; act: () => void; answerOf?: string }
export type Told = {
  /** The item it is about, by key; empty for anything else, and `KEPT`. */
  id: string
  /** Its number, which is never cut; null for anything else. */
  number: number | null
  text: string
  /** What takes it back, while that can be done here: the row or the card of an answer has its own in sight. */
  undo: Undo | null
}

/** Each starts at a third of the bar, one more than three at half of what is left: its Undo, at its start, never moves. */
const placeOf = (at: number, count: number) => {
  const from = (one: number) => (one < 3 ? (one * 100) / 3 : 100 - 100 / 3 / 2 ** (one - 2))
  return `left: ${from(at)}%; right: ${at === count - 1 ? 0 : 100 - from(at + 1)}%`
}

export function ToldBar({ told }: { told: readonly Told[] }) {
  return html`<div class="told" role="status" aria-live="polite">
    ${told.map(
      ({ id, number, text, undo }, at) =>
        html`<p
          key=${id}
          class=${`announce ${id === KEPT ? 'kept' : ''}`}
          style=${placeOf(at, told.length)}
          title=${number === null ? text : `${number}, ${text}`}
        >
          ${number === null ? null : html`<${ItemNumber} number=${number} /> `}<span class="said">${text}</span>${
            undo
              ? html`<button
                  class="small-button take-back"
                  data-undoes=${undo.answerOf}
                  aria-label=${undo.label}
                  onClick=${undo.act}
                >
                  ${t().panel.undo}
                </button>`
              : null
          }
        </p>`
    )}
  </div>`
}
