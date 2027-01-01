// A row's meta line: its bot as a coloured name, where the work stands, and its topic as a coloured name
// when it is not the bot's own. Names are plain tints; stages keep bolder badges.
import { html } from '../vendor/preact.mjs'
import type { BotItem, LinkedPr, PrQuality, YourAnswer as Answered } from '../protocol'
import { factoryPrs } from '../factory'
import { readyPrs } from '../merge'
import { stageOf, type StageKind } from '../stage'
import { nameHue, type Hue } from '../topic'
import { clock, nudgedLabel, stallLabel } from '../stall'
import { t } from '../i18n'
import { Icon } from './icon'
import { LinkedText } from './markdown-view'
import type { TurnLabel } from './turn-label'
import { plainText } from '../detail'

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

/** What the label of who has to act says already. */
const SAID = new Set<StageKind>(['waiting', 'not_started', 'ready_to_merge', 'no_reply'])

/** How far the work of an item is, in a quiet badge, where its links tell. */
export function WorkBadge({ item, quality }: { item: BotItem; quality: readonly PrQuality[] }) {
  const { kind } = stageOf(item, readyPrs(item, quality).length > 0)
  return SAID.has(kind) ? null : html`<span class="work">${t().stage[kind]}</span>`
}

/** Up to how many letters a label is about as wide as the least one may come to. */
const SHORT_LABEL = 13

/**
 * Who has to act and what for, at the end of a row: a filled label when it is the person, plain words when it is not.
 * Where room is short, whole parts go, so that what is left is not misread, and `…` says so (cut-labels.ts); the
 * pointer has all of it.
 * It keeps the room of the longest it may come to say by itself, so that nothing beside it moves.
 */
export function Whose({ label, pictures = 0 }: { label: TurnLabel; pictures?: number }) {
  // a bot's own note is one part, however it is written
  const [whole = '', ...others] = label.who === 'else' ? [label.text] : label.text.split(', ')
  const { brief } = label
  const isLong = brief !== undefined && whole !== brief && whole.startsWith(brief)
  const first = isLong ? brief : whole
  const rest = [
    ...(isLong ? [{ part: whole, words: whole.slice(brief.length) }] : []),
    ...others.map((part) => ({ part, words: `, ${part}` }))
  ]
  const said = html`<span class="whose-said"
    ><span class="whose-part">${first}</span>${rest.map(
      ({ part, words }) => html`<span class=${`whose-part${part === label.stays ? ' stays' : ''}`}>${words}</span>`
    )}${rest.length ? html`<span class="whose-more"></span>` : null}</span
  >`
  // shorter than the width a label may give way to: kept whole
  const short = !label.room && label.text.length <= SHORT_LABEL
  return html`<span class=${`whose ${label.who}`} data-short=${short ? '' : undefined} title=${label.tip}
    ><${PictureMark} count=${pictures} />${
      label.room ? html`<span class="room" data-room=${label.room}>${said}</span>` : said
    }</span
  >`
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
  disabled = false,
  onPick
}: {
  replies: { label: string; recommended: boolean }[]
  sent: string | undefined
  at: number
  now: number
  /** No other reply can be given for now. */
  disabled?: boolean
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
            : html`<button
                class="reply dim"
                data-aimed=${`sent ${label}`}
                disabled=${disabled}
                onClick=${() => onPick(label)}
              >
                ${inner}
              </button>`
        }
      </li>`
    })}
  </ol>`
}

/** A nudge from the row: on its way, or refused with why. */
export type NudgeState = 'sending' | { error: string }

/** What a nudge of the item is about: this silence, since the last nudge. A press is for no other. */
export const nudgeAbout = ({ stalled }: Pick<BotItem, 'stalled'>): string | null =>
  stalled && `nudge ${stalled.kind} ${stalled.at} ${stalled.nudgedAt}`

/** Asks the item's bot to pick the work back up. */
export const NudgeButton = ({
  item,
  nudge,
  onNudge
}: {
  item: Pick<BotItem, 'bot' | 'stalled'>
  nudge: NudgeState | undefined
  onNudge: (event: MouseEvent) => void
}) =>
  html`<button
    class="nudge"
    data-asks=${nudgeAbout(item)}
    disabled=${nudge === 'sending'}
    aria-busy=${nudge === 'sending'}
    onClick=${onNudge}
    data-tip=${t().stall.nudgeTip(item.bot)}
    aria-label=${t().stall.nudgeLabel(item.bot)}
  >
    ${t().stall.nudge}
  </button>`

/**
 * Under a stalled row: the rule that caught it, then a Nudge to its bot, or when the nudge left
 * while the bot has done nothing since. The button stays beside a nudge the panel sent itself, and is
 * back once the bot's silence is the person's again.
 */
export function StallLine({
  item,
  now,
  nudge,
  onNudge
}: {
  item: Pick<BotItem, 'bot' | 'stalled'>
  now: number
  nudge: NudgeState | undefined
  onNudge: (event: MouseEvent) => void
}) {
  const { stalled } = item
  if (!stalled) return null
  const { nudgedAt, autoNudged, yours } = stalled
  return html`<div class="stallbar">
    <span class="stall-why">${stallLabel(stalled, now)}</span>
    ${nudgedAt !== null ? html`<span class="stall-nudged">${nudgedLabel(nudgedAt, now, autoNudged)}</span>` : null}${
      nudgedAt !== null && !autoNudged && !yours
        ? null
        : html`${
              typeof nudge === 'object'
                ? html`<span class="stall-error" role="alert" title=${nudge.error}>${t().stall.notNudged}</span>`
                : null
            }<${NudgeButton} item=${item} nudge=${nudge} onNudge=${onNudge} />`
    }
  </div>`
}
