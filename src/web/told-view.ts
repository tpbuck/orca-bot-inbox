// What the panel says of what was just done, over the line above the threads and never in its way: nothing moves for
// it. An answer that is leaving has its Undo there while its card is not open, and that place says it was sent for a
// few seconds after: a press meant for Undo that comes too late lands on words, not on what is under them.
import { html } from '../vendor/preact.mjs'
import { t } from '../i18n'
import type { BotItem } from '../protocol'
import { ItemNumber } from './meta-view'

export type Told = {
  /** The item it is about, by key; empty for anything else. */
  id: string
  text: string
  /** The answer it speaks of, while that can be taken back here: its own row or card is not in sight. */
  leaving: { item: BotItem; reply: string } | null
}

export function ToldBar({ told, onUndo }: { told: readonly Told[]; onUndo: (item: BotItem) => void }) {
  const strings = t().panel
  return html`<div class="told" role="status" aria-live="polite">
    ${told.map(
      ({ id, text, leaving }) =>
        html`<p key=${id} class="announce" title=${text}>
          ${leaving ? html`<${ItemNumber} number=${leaving.item.number} />` : null}<span class="clamp1">${text}</span>${
            leaving
              ? html`<button
                  class="small-button"
                  aria-label=${strings.undoLabel(leaving.reply)}
                  onClick=${() => onUndo(leaving.item)}
                >
                  ${strings.undo}
                </button>`
              : null
          }
        </p>`
    )}
  </div>`
}
