// The panel's navigation: Inbox and Requests as one two-part switch with their counts in the header, and the menus
// among the filters of the list. Stateless: the panel keeps the choices.
import { html } from '../vendor/preact.mjs'
import { t } from '../i18n'

export type Tab = 'inbox' | 'requests'

export function ViewSwitch({
  tab,
  inbox,
  pinned = null,
  requests,
  onPick
}: {
  tab: Tab
  /** What needs you on the whole board. */
  inbox: number
  /** How many of those are in a pinned thread; null while nothing is pinned. */
  pinned?: number | null
  /** The open requests. */
  requests: number
  onPick: (tab: Tab) => void
}) {
  const strings = t().requests
  const sum = inbox ? t().turn.inboxSum(t().focus.needYou(inbox), pinned, inbox - (pinned ?? 0)) : undefined
  const part = (key: Tab, label: string, count: number, says?: string) =>
    html`<button
      role="tab"
      class="view"
      aria-selected=${tab === key}
      title=${says}
      aria-label=${says && `${label}, ${says}`}
      onClick=${() => onPick(key)}
    >
      ${label}${count ? html`<span class="n tabular">${count}</span>` : null}
    </button>`
  return html`<div class="views" role="tablist" aria-label=${strings.views}>
    ${part('inbox', strings.inbox, inbox, sum)}${part('requests', strings.tab, requests)}
  </div>`
}

type Option = { value: string; label: string; count: number }

/** A filter with many choices: a native menu under a chip's face, each choice with what it would show. */
export function ChipMenu({
  label,
  any,
  value,
  shown,
  options,
  onPick
}: {
  label: string
  /** Its face and first choice while it filters nothing. */
  any: string
  /** The choice made, or '' for none. */
  value: string
  /** That choice in words. */
  shown: string | null
  /** The choices, under a heading when they have one. */
  options: { label: string | null; options: Option[] }[]
  onPick: (value: string) => void
}) {
  const choice = ({ value: each, label: name, count }: Option) =>
    html`<option key=${each} value=${each}>${`${name} (${count})`}</option>`
  return html`<label class=${value ? 'chip menu-chip on' : 'chip menu-chip'}>
    <span class="chip-label">${shown ?? any}</span><span class="caret" aria-hidden="true">▾</span>
    <select
      value=${value}
      aria-label=${label}
      onChange=${(event: Event) => onPick((event.currentTarget as HTMLSelectElement).value)}
    >
      <option value="">${any}</option>
      ${options
        .filter((one) => one.options.length)
        .map((one) =>
          one.label === null
            ? one.options.map(choice)
            : html`<optgroup key=${one.label} label=${one.label}>${one.options.map(choice)}</optgroup>`
        )}
    </select>
  </label>`
}
