// The Requests view: one row per open request, with its stage as a five-step strip and how many of
// its own checklist's steps and of its items are done; its title opens its card; unfolded, its items.
// Stateless: the panel keeps what is unfolded.
import { html } from '../vendor/preact.mjs'
import { REQUEST_STAGES, type RequestRow, type RequestsView } from '../request'
import type { Hue } from '../topic'
import { t } from '../i18n'
import { ItemNumber, NamePill } from './meta-view'
import { itemKey } from '../items'

/** An open item, by the bot whose item it is and its number: each computer counts its items from 1. */
export type ItemRef = { bot: string; number: number }

/** A link that opens an item's card instead of following its href, and leaves the row it sits in folded as it was. */
function ItemLink({ item, label, go }: { item: ItemRef; label: string; go: (item: ItemRef) => void }) {
  return html`<a
    href=${`#item-${itemKey(item)}`}
    onClick=${(event: Event) => {
      event.preventDefault()
      event.stopPropagation()
      go({ bot: item.bot, number: item.number })
    }}
    >${label}</a
  >`
}

/** The stage: five steps filled up to it and its name, or the word as written when it is none of the five. */
export function StageStrip({ stage, step }: { stage: string; step: number | null }) {
  const strings = t().requests
  if (step === null) return html`<span class="stage-name">${stage}</span>`
  const name = strings.stages[REQUEST_STAGES[step]!]!
  return html`<span class="stage-strip" role="img" aria-label=${strings.stageOf(name)}>
      ${REQUEST_STAGES.map(
        (each, at) =>
          html`<span
            class=${at < step ? 'step done' : at === step ? 'step current' : 'step'}
            title=${strings.stages[each]}
          ></span>`
      )} </span
    ><span class="stage-name">${name}</span>`
}

export function RequestCard({
  row,
  open,
  colors,
  chevron = null,
  onToggle,
  onOpenItem
}: {
  row: RequestRow
  open: boolean
  colors: Readonly<Record<string, Hue>>
  chevron?: unknown
  onToggle: () => void
  /** Opens an open item's card in the list. */
  onOpenItem: (item: ItemRef) => void
}) {
  const strings = t()
  const counts = [
    ...(row.steps.total ? [strings.requests.stepsDone(row.steps.done, row.steps.total)] : []),
    ...(row.children.length ? [strings.requests.itemsDone(row.done, row.total)] : [])
  ]
  // a press anywhere on the head unfolds it, as the chevron does from the keyboard; the title opens the request's card
  return html`<li class=${open ? 'request open' : 'request'}>
    <div class="request-head" onClick=${onToggle}>
      <button class="request-toggle chevron" aria-expanded=${open} aria-label=${strings.requests.itemsOf(row.title)}>
        ${chevron}
      </button>
      <${ItemNumber} number=${row.number} />
      <span class="request-title"
        >${row.open ? html`<${ItemLink} item=${row} label=${row.title} go=${onOpenItem} />` : row.title}</span
      >
      <span class="meta">
        <${NamePill} name=${row.bot} colors=${colors} />
        <${StageStrip} stage=${row.stage} step=${row.step} />
        <span aria-hidden="true">·</span>
        <span class="request-count">${counts.length ? counts.join(' · ') : strings.requests.noItems}</span>
      </span>
    </div>
    ${
      row.waiting
        ? html`<p class="request-waiting">
            ${strings.requests.waiting}<${ItemNumber} number=${row.waiting.number} />${' '}<${NamePill}
              name=${row.waiting.bot}
              colors=${colors}
            />${' '}<${ItemLink}
              item=${row.waiting}
              label=${row.waiting.title}
              go=${onOpenItem}
            />${row.moreWaiting ? strings.requests.moreWaiting(row.moreWaiting) : ''}
          </p>`
        : null
    }
    ${
      row.factory.summary.length
        ? html`<p class="request-factory warn" title=${strings.factory.section}>${row.factory.summary.join(' · ')}</p>`
        : null
    }
    ${
      open && row.factory.items.length
        ? html`<ul class="request-factory-items" aria-label=${strings.factory.section}>
            ${row.factory.items.map(
              (entry) =>
                html`<li key=${itemKey(entry)}>
                  <${ItemNumber} number=${entry.number} />${' '}<${NamePill}
                    name=${entry.bot}
                    colors=${colors}
                  />${' '}<${ItemLink} item=${entry} label=${entry.title} go=${onOpenItem} />
                  ${entry.prs.map(
                    (pr) =>
                      html` <span class="request-factory-pr"
                        ><a
                          href=${pr.url}
                          onClick=${(event: Event) => {
                            event.preventDefault()
                            void orca.shell?.openExternal(pr.url)
                          }}
                          >#${pr.number}</a
                        >${' '}<span class="warn">${pr.words}</span></span
                      >`
                  )}
                </li>`
            )}
          </ul>`
        : null
    }
    ${
      open && row.children.length
        ? html`<ul class="request-items" aria-label=${strings.requests.itemsOf(row.title)}>
            ${row.children.map(
              (child) =>
                html`<li class="request-item" key=${itemKey(child)}>
                  <${ItemNumber} number=${child.number} />
                  <span class="child-title"
                    >${
                      child.open
                        ? html`<${ItemLink} item=${child} label=${child.title} go=${onOpenItem} />`
                        : child.title
                    }</span
                  >
                  <span class="meta">
                    <${NamePill} name=${child.bot} colors=${colors} />
                    <span class=${`child-status ${child.status}`}>${strings.status[child.status]}</span>
                  </span>
                </li>`
            )}
          </ul>`
        : null
    }
  </li>`
}

/** The open requests, then those released this week behind one folded line; one sentence when there are neither. */
export function RequestsList({
  view,
  unfolded,
  releasedOpen,
  colors,
  chevron = null,
  onToggle,
  onToggleReleased,
  onOpenItem
}: {
  view: RequestsView
  /** The requests unfolded, by uid. */
  unfolded: readonly string[]
  releasedOpen: boolean
  colors: Readonly<Record<string, Hue>>
  chevron?: unknown
  onToggle: (uid: string) => void
  onToggleReleased: () => void
  onOpenItem: (item: ItemRef) => void
}) {
  const strings = t().requests
  const cards = (rows: RequestRow[]) =>
    html`<ul class="requests">
      ${rows.map(
        (row) =>
          html`<${RequestCard}
            key=${row.uid}
            row=${row}
            open=${unfolded.includes(row.uid)}
            colors=${colors}
            chevron=${chevron}
            onToggle=${() => onToggle(row.uid)}
            onOpenItem=${onOpenItem}
          />`
      )}
    </ul>`
  return html`${
    view.open.length
      ? cards(view.open)
      : view.released.length
        ? null
        : html`<div class="empty">
            <strong>${strings.none}</strong>
            <span class="muted">${strings.howTheyAppear}</span>
          </div>`
  }
  ${
    view.released.length
      ? html`<section class="snoozed">
          <button class="snoozed-head" aria-expanded=${releasedOpen} onClick=${onToggleReleased}>
            <span class="chevron">${chevron}</span>${strings.released(view.released.length)}
          </button>
          ${releasedOpen ? cards(view.released) : null}
        </section>`
      : null
  }`
}

/** Under an item of a request: the request's title, and when Bot Inbox cannot see the request, that it is not found. */
export function PartOfLine({ line }: { line: { title: string; found: boolean } }) {
  const strings = t().requests
  return html`<span class="part-of">
    ${strings.partOf(line.title)}${line.found ? '' : html` · <span class="not-found">${strings.notFound}</span>`}
  </span>`
}
