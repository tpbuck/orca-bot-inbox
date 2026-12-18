// A row's meta line: its bot as a coloured name, where the work stands, its topic as a coloured name
// when it is not the bot's own, and its deadline. Names are plain tints; stages keep bolder badges.
import { html } from '../vendor/preact.mjs'
import type { BotItem, PrQuality, Stalled, YourAnswer as Answered } from '../protocol'
import { qualityLines, qualityWorse } from '../quality'
import { stageOf, type Stage } from '../stage'
import { nameHue, sameName, type Hue } from '../topic'
import { isSnoozed } from '../items'
import { clock, nudgedLabel, stallLabel } from '../stall'
import { t } from '../i18n'
import { LinkedText } from './markdown-view'
import { plainText } from '../detail'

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
  colors,
  quality = []
}: {
  item: BotItem
  topic: string
  /** The group whose room the item was raised in, by name. */
  room: string | null
  /** Its status beside the stage, in Other work, where statuses mix. */
  showStatus: boolean
  now: number
  colors: Readonly<Record<string, Hue>>
  /** What the item's pull requests do to the code health counts, as the board holds it by item key. */
  quality?: readonly PrQuality[]
}) {
  const strings = t()
  const stage = stageOf(item)
  const worse = qualityWorse(quality)
  return html`<span class="meta">
    <${NamePill} name=${item.bot} label=${room ? strings.panel.inGroup(item.bot, room) : item.bot} colors=${colors} />
    ${
      isSnoozed(item, now)
        ? html`<span class="stage snoozed">${strings.panel.snoozedUntil(strings.dayLabel(item.snoozedUntil!))}</span>`
        : html`<${StageBadge} stage=${stage} />`
    }
    ${showStatus && stage.kind !== 'waiting' ? html`<span class="status">${strings.status[item.status]}</span>` : null}
    ${worse ? html`<span class="quality-worse" title=${worse}>${strings.quality.worse}</span>` : null}
    ${sameName(topic, item.bot) ? null : html`<${NamePill} name=${topic} colors=${colors} />`}
    ${
      item.deadline
        ? html`<span aria-hidden="true">·</span
            ><span class=${item.deadline.overdue ? 'due overdue' : 'due'}>${item.deadline.label}</span>`
        : null
    }
  </span>`
}

/** What each of the item's pull requests does to the code health counts, one line each, above what the bot asks. */
export function QualityLines({ qualities }: { qualities: readonly PrQuality[] }) {
  if (!qualities.length) return null
  // one block: the lines of several pull requests sit together, not spaced like the card's sections
  return html`<div class="qualities">
    ${qualityLines(qualities).map(
      (line) =>
        html`<p class="quality">
          ${line.lead}${' '}${line.parts.map(
            (part, at) =>
              html`${at ? ' · ' : ''}<span class=${part.warn ? 'part warn' : 'part'} title=${part.title ?? undefined}
                  >${part.text}</span
                >`
          )}
        </p>`
    )}
  </div>`
}

/**
 * What you answered from this panel, once its bot has written since: one line above what the bot
 * asks now, so the card reads in the order of the conversation. Orca lets only bots write on an item,
 * so this panel's own record is where it shows.
 */
export function YouSaid({ answer, now }: { answer: Answered; now: number }) {
  return html`<p class="you-said">
    ${t().panel.youSaid(clock(answer.at, now))}<span class="said"
      ><${LinkedText} text=${answer.answers.map((given) => given.reply).join(' · ')}
    /></span>
  </p>`
}

/**
 * The replies of a question answered here that its bot has not read: yours marked with when it left,
 * in the Other place when you wrote it, the others dimmed and still a press away from changing it.
 */
export function SentReplies({
  replies,
  sent,
  at,
  now,
  onPick
}: {
  replies: { label: string; recommended: boolean }[]
  sent: string | undefined
  at: number
  now: number
  onPick: (label: string) => void
}) {
  const labels = replies.map((reply) => plainText(reply.label))
  const shown = sent === undefined || labels.includes(sent) ? labels : [...labels, sent]
  return html`<ol class="replies" aria-label=${t().panel.botAsks}>
    ${shown.map((label, index) => {
      const inner = html`<span class="k tabular" aria-hidden="true">${index + 1}</span>
        <span class="label" title=${label}>${label}</span>`
      return html`<li>
        ${
          label === sent
            ? html`<div class="reply static mine">
                ${inner}<span class="sent-at">${t().panel.sentAt(clock(at, now))}</span>
              </div>`
            : html`<button class="reply dim" onClick=${() => onPick(label)}>${inner}</button>`
        }
      </li>`
    })}
  </ol>`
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
