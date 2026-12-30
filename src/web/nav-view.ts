// The panel's two rows of navigation: Inbox and Requests as one two-part switch with their counts in
// the header, then the topic chips with the bot menu as the last chip. Stateless: the panel keeps the choices.
import { html } from '../vendor/preact.mjs'
import { t } from '../i18n'
import type { BotChip, Choices, GroupChip, TopicChip } from './view'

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

/** The list's narrowing: one bot, one group, or neither for every bot. */
export type Scope = Pick<Choices, 'bot' | 'group'>
export const EVERY_BOT: Scope = { bot: null, group: null }

/** The main filter: All, then each topic the list holds, each with how many rows it has, then `last`. They wrap. */
export function TopicChips({
  topics,
  total,
  current,
  onPick,
  last = null
}: {
  topics: TopicChip[]
  total: number
  current: string | null
  onPick: (topic: string | null) => void
  last?: unknown
}) {
  const strings = t().panel
  return html`<div class="topics" role="group" aria-label=${strings.filterByTopic}>
    <button class="topic" aria-pressed=${current === null} onClick=${() => onPick(null)}>
      ${strings.all}<span class="n tabular">${total}</span>
    </button>
    ${topics.map(
      (chip) =>
        html`<button
          class="topic"
          aria-pressed=${current === chip.name}
          onClick=${() => onPick(current === chip.name ? null : chip.name)}
        >
          ${chip.name}<span class="n tabular">${chip.count}</span>
        </button>`
    )}
    ${last}
  </div>`
}

/** The last chip: any bot, one group, or one bot, by its full name; a native menu under a chip's face. */
export function BotMenu({
  bots,
  teams,
  current,
  onPick
}: {
  bots: BotChip[]
  teams: GroupChip[]
  current: Scope
  onPick: (scope: Scope) => void
}) {
  const strings = t().panel
  const value = current.group !== null ? `group:${current.group}` : current.bot !== null ? `bot:${current.bot}` : ''
  const label =
    current.group !== null
      ? (teams.find((team) => team.id === current.group)?.name ?? strings.anyBotChip)
      : (current.bot ?? strings.anyBotChip)
  const pick = (chosen: string) =>
    onPick(
      chosen.startsWith('group:')
        ? { bot: null, group: chosen.slice('group:'.length) }
        : chosen.startsWith('bot:')
          ? { bot: chosen.slice('bot:'.length), group: null }
          : EVERY_BOT
    )
  return html`<label class=${value ? 'topic bot-chip on' : 'topic bot-chip'}>
    <span class="chip-label">${label}</span><span class="caret" aria-hidden="true">▾</span>
    <select
      value=${value}
      aria-label=${strings.filterByBot}
      onChange=${(event: Event) => pick((event.currentTarget as HTMLSelectElement).value)}
    >
      <option value="">${strings.anyBotChip}</option>
      ${
        teams.length
          ? html`<optgroup label=${strings.groups}>
              ${teams.map((team) => html`<option value=${`group:${team.id}`}>${team.name}</option>`)}
            </optgroup>`
          : null
      }
      <optgroup label=${strings.bots}>
        ${bots.map((bot) => html`<option value=${`bot:${bot.name}`}>${bot.name}</option>`)}
      </optgroup>
    </select>
  </label>`
}
