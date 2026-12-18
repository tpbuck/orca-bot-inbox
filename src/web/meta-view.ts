// A row's meta line: its bot as a coloured name, where the work stands, its topic as a coloured name
// when it is not the bot's own, and its deadline. Names are plain tints; stages keep bolder badges.
import { html } from '../vendor/preact.mjs'
import type { BotItem, Stalled, YourAnswer as Answered } from '../protocol'
import { stageOf, type Stage } from '../stage'
import { nameHue, sameName, type Hue } from '../topic'
import { isSnoozed } from '../items'
import { clock, nudgedLabel, stallLabel } from '../stall'
import { t } from '../i18n'
import { LinkedText } from './markdown-view'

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

/**
 * What you answered from this panel, with when, in the opened card: Orca lets only bots write on an
 * item, so this panel's own record is where it shows. Flagged while the bot has not replied.
 */
export function YourAnswer({ answer, now }: { answer: Answered; now: number }) {
  const strings = t()
  const when = clock(answer.at, now)
  return html`<section class="your-answer" aria-label=${strings.panel.yourAnswerFrom(when)}>
    <p class="your-answer-top">
      <span class="your-answer-head">${strings.panel.yourAnswerFrom(when)}</span>
      ${answer.noReply ? html`<${StageBadge} stage=${{ kind: 'no_reply', note: null }} />` : null}
    </p>
    ${answer.answers.map(
      (given) =>
        html`<p class="your-reply">
          <span class="aq"><${LinkedText} text=${given.question} /></span
          ><span class="ar"><${LinkedText} text=${given.reply} /></span>
        </p>`
    )}
  </section>`
}

/** A nudge from the row: on its way, or refused with why. */
export type NudgeState = 'sending' | { error: string }

/**
 * Under a stalled row: the rule that caught it, then a Nudge to its bot, or when the nudge left
 * while the bot has done nothing since.
 */
export function StallLine({
  stalled,
  bot,
  now,
  nudge,
  onNudge
}: {
  stalled: Stalled
  bot: string
  now: number
  nudge: NudgeState | undefined
  onNudge: () => void
}) {
  const strings = t().stall
  return html`<div class="stallbar">
    <span class="stall-why">${stallLabel(stalled, now)}</span>
    ${
      stalled.nudgedAt !== null
        ? html`<span class="stall-nudged">${nudgedLabel(stalled.nudgedAt, now)}</span>`
        : html`${
              typeof nudge === 'object'
                ? html`<span class="stall-error" role="alert" title=${nudge.error}>${strings.notNudged}</span>`
                : null
            }<button
              class="nudge"
              disabled=${nudge === 'sending'}
              aria-busy=${nudge === 'sending'}
              onClick=${onNudge}
              data-tip=${strings.nudgeTip(bot)}
              aria-label=${strings.nudgeLabel(bot)}
            >
              ${strings.nudge}
            </button>`
    }
  </div>`
}
