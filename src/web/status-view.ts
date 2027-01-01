// The status line at the top of the panel and what it opens on: each check with its last time and
// the items behind it, then each project's code health, only the counts that changed in 30 days unless
// asked for all. Stateless: the panel keeps whether it is open and which projects show every count.
import { html } from '../vendor/preact.mjs'
import type { CountRow, ProjectStatus } from '../codehealth'
import type { StatusView } from '../status'
import { t } from '../i18n'

export function StatusLine({ status, open, onToggle }: { status: StatusView; open: boolean; onToggle: () => void }) {
  return html`<button
    class=${`status-line ${status.tone}`}
    data-aimed="status"
    aria-expanded=${open}
    aria-controls="status-panel"
    title=${status.summary}
    onClick=${onToggle}
  >
    <span class="status-dot" aria-hidden="true"></span><span class="status-text">${status.summary}</span>
  </button>`
}

function Count({ row }: { row: CountRow }) {
  return html`<li class=${row.warn ? 'count warn' : 'count'}>
    <span>${row.name} ${row.value} · ${row.change}</span>
    ${row.rises.map(
      (rise) =>
        html`<div class="rise">
          ${rise.by}${' '}<a
            href=${rise.url}
            title=${rise.url}
            onClick=${(event: MouseEvent) => {
              event.preventDefault()
              void orca.shell?.openExternal(rise.url)
            }}
            >${rise.title}</a
          >
        </div>`
    )}
  </li>`
}

function Project({ project, all, onShowAll }: { project: ProjectStatus; all: boolean; onShowAll: () => void }) {
  const strings = t().statusPanel
  const rows = all ? [...project.changed, ...project.unchanged] : project.changed
  const total = project.changed.length + project.unchanged.length
  return html`<section class="status-project">
    <p class=${`project-head ${project.tone}`}>
      <span class="status-dot" aria-hidden="true"></span><b>${strings.project(project.name)}</b>${' '}<span
        class="muted"
        >${project.detail}</span
      >
    </p>
    ${
      rows.length
        ? html`<ul class="counts">
            ${rows.map((row) => html`<${Count} row=${row} />`)}
          </ul>`
        : null
    }
    ${
      project.unchanged.length
        ? html`<p class="counts-more">
            ${all ? null : html`${strings.unchanged(project.unchanged.length, project.changed.length > 0)} · `}<button
              class="link"
              aria-expanded=${all}
              onClick=${onShowAll}
            >
              ${all ? t().panel.showLess : strings.showAll(total)}
            </button>
          </p>`
        : null
    }
  </section>`
}

export function StatusPanel({
  status,
  showAll,
  onShowAll,
  onOpenItem
}: {
  status: StatusView
  /** The projects that show every count, by name. */
  showAll: readonly string[]
  onShowAll: (project: string) => void
  /** Opens an item a check lists, unfolded in the list. */
  onOpenItem: (item: { number: number; bot: string }) => void
}) {
  return html`<div class="status-panel" id="status-panel" role="group" aria-label=${t().health.title}>
    <ul class="status-checks">
      ${status.checks.map(
        (check) =>
          html`<li class=${`status-check ${check.tone}`}>
            <span class="status-dot" aria-hidden="true"></span><b>${check.name}</b>${' '}<span class="muted"
              >${check.detail}</span
            >
            ${check.note ? html`<p class="status-note">${check.note}</p>` : null}
            ${
              check.items?.length
                ? html`<ul class="status-items">
                    ${check.items.map(
                      (item) =>
                        html`<li class="status-item">
                          <button class="link" onClick=${() => onOpenItem({ number: item.number, bot: item.bot })}>
                            ${item.bot} <span class="tabular">${item.number}</span> ${item.title}
                          </button>
                          <span class="muted">${item.detail}</span>
                        </li>`
                    )}
                  </ul>`
                : null
            }
          </li>`
      )}
    </ul>
    ${status.projects.map(
      (project) =>
        html`<${Project}
          project=${project}
          all=${showAll.includes(project.name)}
          onShowAll=${() => onShowAll(project.name)}
        />`
    )}
    ${status.hint ? html`<p class="status-hint">${status.hint}</p>` : null}
  </div>`
}
