// What is not pinned: one line that counts what waits on the person, a button for each pile of it, and the
// list a button opens. Stateless: the panel keeps which list is open.
import { html } from '../vendor/preact.mjs'
import { PILES, countOf, recentPart, type PileKind, type Piles } from '../focus'
import { asksForYou, picturesToSee, whenLabel } from '../items'
import { t } from '../i18n'
import type { BotItem } from '../protocol'
import type { Hue } from '../topic'
import type { QuickState } from './card-view'
import { Icon } from './icon'
import type { ListKind } from './layout'
import { ItemNumber, NamePill, PictureMark } from './meta-view'
import { moreAsksLabel } from './view'

/** Whether the questions stand beside another pile: they are the other ones then. */
const amongOthers = (piles: Piles) => countOf(piles) > piles.questions.length

/** What a pile's button says; a part of the recent ones with nothing in it is left out. */
function pileLabel(kind: PileKind, piles: Piles): string {
  const strings = t().turn.piles
  if (kind === 'questions') return (amongOthers(piles) ? strings.others : strings.questions)(piles.questions.length)
  if (kind !== 'recent') return strings[kind](piles[kind].length)
  return [
    piles.lastHour ? strings.lastHour(piles.lastHour) : null,
    piles.earlier ? strings.earlier(piles.earlier) : null
  ]
    .filter(Boolean)
    .join(', ')
}

/** What the open list is called. */
export function listName(kind: ListKind, piles: Piles): string {
  const { lists, ready, allNotPinned } = t().turn
  if (kind === 'all') return allNotPinned
  if (kind === 'ready') return ready
  if (kind === 'questions') return amongOthers(piles) ? lists.others : lists.questions
  return lists[kind]
}

/** The small heading a row of the recent list stands under; one kept there past midnight is not of today. */
export function recentHeading(at: number, now: number): string {
  const part = recentPart(at, now)
  return part ? t().turn.lists[part] : t().days.earlier
}

/** The words with their counts in bold; "5+ days" and "1시간" (1 hour) are lengths of time, not counts. */
const counted = (text: string) =>
  text.split(/(\d+)(?!\d|\+|일|시간)/).map((part, at) => (at % 2 ? html`<b class="tabular">${part}</b>` : part))

const LIST_ID = 'not-pinned-list'

/** The line and its buttons: a pile with nothing in it has none. */
export function NotPinned({
  piles,
  fresh,
  all,
  open,
  onPress
}: {
  piles: Piles
  /** How many of those that wait on the person were not opened yet. */
  fresh: number
  /** Every item not pinned, whatever it waits on. */
  all: number
  open: ListKind | null
  onPress: (kind: ListKind) => void
}) {
  const strings = t().turn
  const count = countOf(piles)
  const state = (kind: ListKind) => ({
    'data-list': kind,
    'aria-expanded': open === kind,
    'aria-controls': open === kind ? LIST_ID : undefined,
    onClick: () => onPress(kind)
  })
  // the list opens beside the button or under it, so an open one says that a press closes it, not where it opened
  const sign = (kind: ListKind) =>
    html`<span class="chevron"><${Icon} name=${open === kind ? 'cross' : 'chevron'} size=${12} /></span>`
  return html`<div class="np-head">
      <p>
        ${strings.notPinned}${' '}${
          count
            ? html`<b>${t().focus.needYou(count)}</b>${fresh ? `, ${strings.ofThemNew(fresh, count)}` : ''}`
            : strings.nothingWaits
        }
      </p>
      ${all ? html`<button class="np-all" ...${state('all')}>${strings.allItems(all)}${sign('all')}</button>` : null}
    </div>
    ${
      count
        ? html`<div class="piles">
            ${PILES.filter((kind) => piles[kind].length).map(
              (kind) =>
                html`<button key=${kind} class="pile" ...${state(kind)}>
                  ${kind === 'ready' ? html`<${Icon} name="prMerged" size=${14} />` : null}
                  <span>${counted(pileLabel(kind, piles))}</span>${sign(kind)}
                </button>`
            )}
          </div>`
        : null
    }`
}

/** The list a button opened: beside the threads where there is room, else under the buttons. */
export function ListPane({
  name,
  count,
  fresh,
  beside,
  onClose,
  children
}: {
  name: string
  count: number
  fresh: number
  beside: boolean
  onClose: () => void
  children: unknown
}) {
  return html`<section id=${LIST_ID} class=${`np-list ${beside ? 'beside' : 'under'}`} aria-label=${name} tabindex="-1">
    <div class="ev-head">
      <b>${name}</b><span class="muted tabular">${count || ''}${fresh ? `, ${t().focus.fresh(fresh)}` : ''}</span
      ><button class="link" onClick=${onClose}>${t().turn.close}</button>
    </div>
    <div class="np-body">${children}</div>
  </section>`
}

/** One item in a pile's list: its number, its bot, its title and when it last moved; its question under it. */
export function PileLine({
  item,
  ready,
  fresh,
  expanded,
  quick,
  room,
  now,
  colors
}: {
  item: BotItem
  /** It has a pull request to merge, which the list it is in does not say. */
  ready: boolean
  fresh: boolean
  expanded: boolean
  quick: QuickState | undefined
  /** The group whose room the item was raised in, by name. */
  room: string | null
  now: number
  colors: Readonly<Record<string, Hue>>
}) {
  const strings = t().panel
  const asks = [item.question, item.moreQuestions ? moreAsksLabel(item.moreQuestions) : null].filter(Boolean)
  const under =
    typeof quick === 'object'
      ? { tone: 'need', text: quick.error }
      : asksForYou(item)
        ? { tone: '', text: asks.join(' · ') }
        : ready
          ? { tone: 'go', text: t().turn.ready }
          : null
  return html`<span class=${fresh ? 'unread on' : 'unread'} title=${fresh ? strings.newSince : undefined}
      >${fresh ? html`<span class="visually-hidden">${strings.newPrefix}</span>` : null}</span
    ><${ItemNumber} number=${item.number} /><${NamePill}
      name=${item.bot}
      label=${room ? strings.inGroup(item.bot, room) : item.bot}
      colors=${colors}
    />
    <span class="title">${item.title}</span>
    ${expanded ? null : html`<span class="when tabular">${whenLabel(item.activityAt, now)}</span>`}
    <span class=${`row-arrow chevron${expanded ? ' up' : ''}`}><${Icon} name="chevron" size=${12} /></span>
    ${under?.text && !expanded ? html`<span class=${`under ${under.tone}`}><${PictureMark} count=${picturesToSee(item)} />${under.text}</span>` : null}`
}
