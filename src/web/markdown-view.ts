// Parsed Markdown drawn as Preact elements, so no bot text ever reaches the page as HTML.
import { html } from '../vendor/preact.mjs'
import { t } from '../i18n'
import { inWrittenOrder, linkUrls, parseInline, parseMarkdown, type Inline } from './markdown'

/** A web link opens in the browser, as the panel's pull requests do; never inside the panel. */
function openOutside(event: MouseEvent, href: string): void {
  event.preventDefault()
  void orca.shell?.openExternal(href)
}

export function InlineText({ parts }: { parts: Inline[] }) {
  return parts.map((part) => {
    const text = inWrittenOrder(part.text)
    return part.kind === 'strong'
      ? html`<strong>${text}</strong>`
      : part.kind === 'em'
        ? html`<em>${text}</em>`
        : part.kind === 'code'
          ? html`<code>${text}</code>`
          : part.kind === 'link'
            ? html`<a
                href=${part.href}
                title=${part.href}
                onClick=${(event: MouseEvent) => openOutside(event, part.href)}
                >${text}</a
              >`
            : text
  })
}

/** A line of plain text, its web URLs drawn as links. */
export function LinkedText({ text }: { text: string }) {
  return html`<${InlineText} parts=${linkUrls(text)} />`
}

/** A text drawn in one run, such as a question; one that holds a table, which a run would flatten, as blocks. */
export function InlineOrTable({ source }: { source: string }) {
  return parseMarkdown(source).some((block) => block.kind === 'table')
    ? html`<${Markdown} source=${source} />`
    : html`<${InlineText} parts=${parseInline(source)} />`
}

/** The characters past which a cell's column stays wide enough to read, the table scrolling instead. */
const LONG_CELL = 40
const cellClass = (parts: Inline[]) =>
  parts.reduce((length, part) => length + part.text.length, 0) > LONG_CELL ? 'long' : ''

export function Markdown({ source }: { source: string }) {
  return html`<div class="md">
    ${parseMarkdown(source).map((block) => {
      switch (block.kind) {
        case 'heading':
          return html`<p class=${`md-h md-h${Math.min(block.level, 3)}`}><${InlineText} parts=${block.inline} /></p>`
        case 'paragraph':
          return html`<p><${InlineText} parts=${block.inline} /></p>`
        case 'quote':
          return html`<blockquote><${InlineText} parts=${block.inline} /></blockquote>`
        case 'code':
          return html`<pre><code>${inWrittenOrder(block.text)}</code></pre>`
        case 'table':
          return html`<div class="md-table">
            <table>
              <thead>
                <tr>
                  ${block.head.map((parts) => html`<th class=${cellClass(parts)}><${InlineText} parts=${parts} /></th>`)}
                </tr>
              </thead>
              <tbody>
                ${block.rows.map(
                  (row) =>
                    html`<tr>
                      ${row.map((parts) => html`<td class=${cellClass(parts)}><${InlineText} parts=${parts} /></td>`)}
                    </tr>`
                )}
              </tbody>
            </table>
          </div>`
        case 'rule':
          return html`<hr />`
        case 'tasks':
          return html`<ul class="tasks">
            ${block.items.map(
              (step) =>
                html`<li class=${step.state === 'todo' ? 'task' : `task ${step.state}`}>
                  <input
                    type="checkbox"
                    checked=${step.state === 'done'}
                    indeterminate=${step.state === 'doing'}
                    disabled
                  /><span
                    ><${InlineText} parts=${step.inline} />${
                      step.state === 'doing' ? html` <span class="doing-note">${t().status.in_progress}</span>` : null
                    }</span
                  >
                </li>`
            )}
          </ul>`
        case 'list':
          return block.ordered
            ? html`<ol>
                ${block.items.map((parts) => html`<li><${InlineText} parts=${parts} /></li>`)}
              </ol>`
            : html`<ul>
                ${block.items.map((parts) => html`<li><${InlineText} parts=${parts} /></li>`)}
              </ul>`
      }
    })}
  </div>`
}
