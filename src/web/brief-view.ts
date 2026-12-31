// A decision brief drawn in its two parts: what is read before deciding, always open and in full, and
// what can wait. The scope and the why of "Your decision" stand by the question itself.
import { html } from '../vendor/preact.mjs'
import { briefParts, type Brief } from '../brief'
import { t } from '../i18n'
import { InlineOrTable, LinkedText, Markdown } from './markdown-view'

/** How far the ask reaches, above the question. */
export function BriefScope({ brief }: { brief: Pick<Brief, 'scope'> }) {
  return brief.scope
    ? html`<p class="scope">
        <span class="scope-label">${t().panel.brief.scope}:</span> <${LinkedText} text=${brief.scope} />
      </p>`
    : null
}

/** What "Your decision" says beyond the question and its replies: why it is asked, and why now. */
export function BriefWhy({ brief }: { brief: Brief }) {
  return brief.decision ? html`<div class="why"><${Markdown} source=${brief.decision} /></div>` : null
}

type RiskLines = Brief['risk']['lines']

const Lines = ({ lines }: { lines: RiskLines }) =>
  lines.length
    ? html`<dl class="risk-lines">
        ${lines.map(
          (line) =>
            html`<dt>${line.label || null}</dt>
              <dd><${InlineOrTable} source=${line.text} /></dd>`
        )}
      </dl>`
    : null

/** How a text of the brief is drawn: a line of it that names a file can be the button that opens it. */
type Draw = (source: string) => unknown
const asMarkdown: Draw = (source) => html`<${Markdown} source=${source} />`

const Section = ({ name, label, source, draw }: { name: string; label: string; source: string; draw: Draw }) =>
  source
    ? html`<section class=${`brief-section brief-${name}`} aria-label=${label}>
        <h3 class="brief-h">${label}</h3>
        ${draw(source)}
      </section>`
    : null

/** What is read before deciding, in full: the situation, then the risk with its rating and what yes and no lead to. */
export function BriefFirst({ brief, draw = asMarkdown }: { brief: Brief; draw?: Draw }) {
  const strings = t().panel.brief
  const { first } = briefParts(brief)
  const risk = first.rating || first.note || first.lines.length
  return html`<${Section} name="situation" label=${strings.situation} source=${first.situation} draw=${draw} />
    ${
      risk
        ? html`<section class="brief-section brief-risk" aria-label=${strings.risk}>
            <h3 class="brief-h">
              ${strings.risk}${first.rating ? html`<span class=${`badge ${first.rating}`}>${strings.rating[first.rating]}</span>` : null}
            </h3>
            ${first.note ? html`<div class="risk-note"><${InlineOrTable} source=${first.note} /></div>` : null}
            <${Lines} lines=${first.lines} />
          </section>`
        : null
    }
    <${Section} name="evidence" label=${strings.evidence} source=${first.evidence} draw=${draw} />`
}

/** What can wait: how we'd notice and undo it, then the evidence with its links open. */
export function BriefLater({ brief, draw = asMarkdown }: { brief: Brief; draw?: Draw }) {
  const { later } = briefParts(brief)
  return html`${later.lines.length ? html`<section class="brief-section"><${Lines} lines=${later.lines} /></section>` : null}
    <${Section} name="evidence" label=${t().panel.brief.evidence} source=${later.evidence} draw=${draw} />`
}
