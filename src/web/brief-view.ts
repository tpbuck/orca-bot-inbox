// A decision brief drawn as a decision page: the scope and the why join the decision box, then the
// risk with its rating and labelled lines, the situation, and the evidence with its links open.
import { html } from '../vendor/preact.mjs'
import type { Brief } from '../brief'
import { t } from '../i18n'
import { parseInline } from './markdown'
import { InlineText, Markdown } from './markdown-view'

const LINKS = { links: true }

/** How far the ask reaches, above the question. */
export function BriefScope({ brief }: { brief: Brief }) {
  return brief.scope
    ? html`<p class="scope"><span class="scope-label">${t().panel.brief.scope}:</span> ${brief.scope}</p>`
    : null
}

/** What "Your decision" says beyond the question and its replies: why it is asked, and why now. */
export function BriefWhy({ brief }: { brief: Brief }) {
  return brief.decision ? html`<div class="why"><${Markdown} source=${brief.decision} links /></div>` : null
}

/** The rest of the brief, under the decision box, nothing folded. */
export function BriefSections({ brief }: { brief: Brief }) {
  const strings = t().panel.brief
  const { risk } = brief
  return html`<section class="brief-section brief-risk" aria-label=${strings.risk}>
      <h3 class="brief-h">
        ${strings.risk}${risk.rating ? html`<span class=${`badge ${risk.rating}`}>${strings.rating[risk.rating]}</span>` : null}
      </h3>
      ${risk.note ? html`<p class="risk-note"><${InlineText} parts=${parseInline(risk.note, LINKS)} /></p>` : null}
      ${
        risk.lines.length
          ? html`<dl class="risk-lines">
              ${risk.lines.map(
                (line) =>
                  html`<dt>${line.label}</dt>
                    <dd><${InlineText} parts=${parseInline(line.text, LINKS)} /></dd>`
              )}
            </dl>`
          : null
      }
    </section>
    ${
      brief.situation
        ? html`<section class="brief-section brief-situation" aria-label=${strings.situation}>
            <h3 class="brief-h">${strings.situation}</h3>
            <${Markdown} source=${brief.situation} links />
          </section>`
        : null
    }
    ${
      brief.evidence
        ? html`<section class="brief-section brief-evidence" aria-label=${strings.evidence}>
            <h3 class="brief-h">${strings.evidence}</h3>
            <${Markdown} source=${brief.evidence} links />
          </section>`
        : null
    }`
}
