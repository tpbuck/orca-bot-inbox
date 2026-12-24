// Parsed Markdown drawn as Preact elements, so no bot text ever reaches the page as HTML.
import { html } from '../vendor/preact.mjs'
import { t } from '../i18n'
import { linkUrls, parseMarkdown, type Inline } from './markdown'

/** A web link opens in the browser, as the panel's pull requests do; never inside the panel. */
function openOutside(event: MouseEvent, href: string): void {
  event.preventDefault()
  void orca.shell?.openExternal(href)
}

export function InlineText({ parts }: { parts: Inline[] }) {
  return parts.map((part) =>
    part.kind === 'strong'
      ? html`<strong>${part.text}</strong>`
      : part.kind === 'em'
        ? html`<em>${part.text}</em>`
        : part.kind === 'code'
          ? html`<code>${part.text}</code>`
          : part.kind === 'link'
            ? html`<a
                href=${part.href}
                title=${part.href}
                onClick=${(event: MouseEvent) => openOutside(event, part.href)}
                >${part.text}</a
              >`
            : part.text
  )
}

/** A line of plain text, its web URLs drawn as links. */
export function LinkedText({ text }: { text: string }) {
  return html`<${InlineText} parts=${linkUrls(text)} />`
}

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
          return html`<pre><code>${block.text}</code></pre>`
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
