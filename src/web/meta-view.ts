// A row's meta line: its bot as a coloured name, where the work stands, its topic as a coloured name
// when it is not the bot's own, and its deadline. Names are plain tints; stages keep bolder badges.
import { html } from '../vendor/preact.mjs'
import type { BotItem } from '../protocol'
import { stageOf, type Stage } from '../stage'
import { nameHue, sameName, type Hue } from '../topic'
import { isSnoozed } from '../items'
import { t } from '../i18n'

/** Where the item's work stands, coloured by what it asks of you: red broke, green can merge, blue moves, grey waits. */
export function StageBadge({ stage }: { stage: Stage }) {
  const strings = t()
  const label = stage.kind === 'waiting' && stage.note ? strings.waitingOn(stage.note) : strings.stage[stage.kind]
  return html`<span class=${`stage ${stage.kind}`}>${label}</span>`
}

/** A bot or topic name in its own colour; `label` stands in for the name when it says more. */
export function NamePill({
  name,
  label = name,
  colors
}: {
  name: string
  label?: string
  /** The colours the Bot colors setting chooses, by name in lower case. */
  colors: Readonly<Record<string, Hue>>
}) {
  return html`<span class=${`name hue-${nameHue(name, colors)}`}>${label}</span>`
}

export function RowMeta({
  item,
  topic,
  room,
  showStatus,
  now,
  colors
}: {
  item: BotItem
  topic: string
  /** The group whose room the item was raised in, by name. */
  room: string | null
  /** Its status beside the stage, in Other work, where statuses mix. */
  showStatus: boolean
  now: number
  colors: Readonly<Record<string, Hue>>
}) {
  const strings = t()
  const stage = stageOf(item)
  return html`<span class="meta">
    <${NamePill} name=${item.bot} label=${room ? strings.panel.inGroup(item.bot, room) : item.bot} colors=${colors} />
    ${
      isSnoozed(item, now)
        ? html`<span class="stage snoozed">${strings.panel.snoozedUntil(strings.dayLabel(item.snoozedUntil!))}</span>`
        : html`<${StageBadge} stage=${stage} />`
    }
    ${showStatus && stage.kind !== 'waiting' ? html`<span class="status">${strings.status[item.status]}</span>` : null}
    ${sameName(topic, item.bot) ? null : html`<${NamePill} name=${topic} colors=${colors} />`}
    ${
      item.deadline
        ? html`<span aria-hidden="true">·</span
            ><span class=${item.deadline.overdue ? 'due overdue' : 'due'}>${item.deadline.label}</span>`
        : null
    }
  </span>`
}
