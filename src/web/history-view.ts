// One line of an item's history: when, who when it was you, and what was said, its URLs as links.
import { html } from '../vendor/preact.mjs'
import type { ItemDetail } from '../protocol'
import { whenLabel } from '../items'
import { t } from '../i18n'
import { LinkedText } from './markdown-view'

export function HistoryEvent({ event, now }: { event: ItemDetail['history'][number]; now: number }) {
  return html`<li title=${event.text}>
    <span class="muted tabular when">${whenLabel(event.at, now)}</span>
    <span class="clamp2"
      >${event.who === 'owner' ? html`<strong>${t().panel.you} · </strong>` : null}<${LinkedText} text=${event.text}
    /></span>
  </li>`
}
