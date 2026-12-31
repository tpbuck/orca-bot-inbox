// A row's meta line: its bot as a coloured name, where the work stands, and its topic as a coloured name
// when it is not the bot's own. Names are plain tints; stages keep bolder badges.
import { html } from '../vendor/preact.mjs'
import type { BotItem, LinkedPr, PrQuality, Stalled, YourAnswer as Answered } from '../protocol'
import { factoryMarker, factoryPrs } from '../factory'
import { stageOf, type Stage as StageShown } from '../stage'
import { nameHue, sameName, type Hue } from '../topic'
import { isSnoozed } from '../items'
import { clock, nudgedLabel, stallLabel } from '../stall'
import { t } from '../i18n'
import { Icon } from './icon'
import { LinkedText } from './markdown-view'
import { plainText } from '../detail'

/** Where the item's work stands, coloured by what it asks of you: red broke, green can merge, blue moves, grey waits. */
export function StageBadge({ stage }: { stage: StageShown }) {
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

/** An item's number, said as one. Each computer counts its items from 1, so its bot is named beside it. */
export const ItemNumber = ({ number }: { number: number }) =>
  html`<span
    class="number tabular"
    onClick=${(event: Event) => {
      // letting go of it once selected, to copy it, is not a press on its row
      if (globalThis.getSelection?.()?.isCollapsed === false) event.stopPropagation()
    }}
    ><span class="visually-hidden">${t().panel.itemWord} </span>${number}</span
  >`

/** On a folded row whose question came with pictures: they are seen before it is answered, once the card is open. */
export const PictureMark = ({ count }: { count: number }) =>
  count
    ? html`<span class="has-pictures" title=${t().panel.withPictures(count)}
        ><${Icon} name="picture" size=${13} /><span class="visually-hidden"
          >${t().panel.withPictures(count)}
        </span></span
      >`
    : null

/** Where an item stands: until when it is set aside, else how far its work is. */
export const Stage = ({ item, now }: { item: BotItem; now: number }) =>
  isSnoozed(item, now)
    ? html`<span class="stage snoozed">${t().panel.snoozedUntil(t().dayLabel(item.snoozedUntil!))}</span>`
    : html`<${StageBadge} stage=${stageOf(item)} />`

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
  /** What the item's pull requests do to the code health counts, and their checks, as the board holds it by item key. */
  quality?: readonly PrQuality[]
}) {
  const strings = t()
  const stage = stageOf(item)
  const marker = factoryMarker(item, quality)
  return html`<span class="meta">
    <${NamePill} name=${item.bot} label=${room ? strings.panel.inGroup(item.bot, room) : item.bot} colors=${colors} />
    <${Stage} item=${item} now=${now} />
    ${showStatus && stage.kind !== 'waiting' ? html`<span class="status">${strings.status[item.status]}</span>` : null}
    ${marker ? html`<span class="factory-marker" title=${marker.title}>${marker.label}</span>` : null}
    ${sameName(topic, item.bot) ? null : html`<${NamePill} name=${topic} colors=${colors} />`}
  </span>`
}

/**
 * The card's Factory checks, beside its pull requests: each open one's checks (by name when read) and
 * what it does to the code health counts. Only a failed check or a count made worse is loud.
 */
export function FactoryChecks({ prs, qualities }: { prs: readonly LinkedPr[]; qualities: readonly PrQuality[] }) {
  const shown = factoryPrs(prs, qualities)
  if (!shown.length) return null
  const strings = t().factory
  const parts = (list: readonly { text: string; warn: boolean; title?: string | null }[]) =>
    list.map(
      (part, at) =>
        html`${at ? ' · ' : ''}<span class=${part.warn ? 'part warn' : 'part'} title=${part.title ?? undefined}
            >${part.text}</span
          >`
    )
  return html`<section class="factory" aria-label=${strings.section}>
    <p class="factory-head">${strings.section}</p>
    ${shown.map(
      (pr) =>
        html`<div class="factory-pr">
          ${
            shown.length > 1
              ? html`<p class="factory-ref">
                  <a
                    href=${pr.url}
                    title=${pr.url}
                    onClick=${(event: Event) => {
                      event.preventDefault()
                      void orca.shell?.openExternal(pr.url)
                    }}
                    >#${pr.number}</a
                  >${pr.title ? html` <span class="muted">${pr.title}</span>` : null}
                </p>`
              : null
          }
          <p class="factory-checks">${strings.checks}${' '}${parts(pr.checks)}</p>
          ${pr.quality ? html`<p class="quality">${pr.quality.lead}${' '}${parts(pr.quality.parts)}</p>` : null}
        </div>`
    )}
  </section>`
}

/**
 * What you answered from this panel, and to what: above what the bot asks now, so the card reads in the
 * order of the conversation, or under its question when that is still on the card (`underQuestion`). Orca
 * lets only bots write on an item, so this panel's own record is where it shows.
 */
export function YouSaid({
  answer,
  now,
  underQuestion = false
}: {
  answer: Pick<Answered, 'at' | 'answers'> & Partial<Answered>
  now: number
  underQuestion?: boolean
}) {
  return html`<p class="you-said">
    ${t().panel.youSaid(clock(answer.at, now))}${answer.answers.map(
      ({ question, reply }) =>
        html`${underQuestion ? null : html`<span class="said-to">${question}</span> `}<span class="said"
            ><${LinkedText} text=${reply}
          /></span>`
    )}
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
 * while the bot has done nothing since. A nudge the panel sent itself keeps the button beside it.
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
        ? html`<span class="stall-nudged">${nudgedLabel(stalled.nudgedAt, now, stalled.autoNudged)}</span>`
        : null
    }${
      stalled.nudgedAt !== null && !stalled.autoNudged
        ? null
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
