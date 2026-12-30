// What is not pinned: one line that counts what waits on the person, a button for each pile of it, and the
// list a button opens. Stateless: the panel keeps which list is open.
import { html } from '../vendor/preact.mjs'
import { PILES, countOf, isOverdue, type PileKind, type Piles } from '../focus'
import { asksForYou, whenLabel } from '../items'
import { t } from '../i18n'
import type { BotItem } from '../protocol'
import type { Hue } from '../topic'
import type { QuickState } from './card-view'
import { Icon } from './icon'
import type { ListKind } from './layout'
import { NamePill } from './meta-view'
import { moreAsksLabel } from './view'

/** What a pile's button says, what is overdue apart in red; the questions are the other ones only beside another pile. */
function pileLabel(kind: PileKind, piles: Piles) {
  const strings = t().turn.piles
  if (kind === 'ready') return counted(strings.ready(piles.ready.length))
  if (kind === 'questions')
    return counted(
      (piles.due.length || piles.ready.length ? strings.others : strings.questions)(piles.questions.length)
    )
  const late = piles.overdue ? html`<span class="late">${counted(strings.overdue(piles.overdue))}</span>` : null
  const today = piles.today ? counted(strings.today(piles.today)) : null
  return html`${late}${late && today ? ', ' : null}${today}`
}

/** What the open list is called. */
export function listName(kind: ListKind, piles: Piles): string {
  const { lists, ready, allNotPinned } = t().turn
  if (kind === 'all') return allNotPinned
  if (kind === 'ready') return ready
  if (kind === 'questions') return piles.due.length || piles.ready.length ? lists.others : lists.questions
  return piles.overdue && piles.today ? lists.both : piles.overdue ? lists.overdue : lists.today
}

/** The words with their numbers in bold. */
const counted = (text: string) =>
  text.split(/(\d+)/).map((part, at) => (at % 2 ? html`<b class="tabular">${part}</b>` : part))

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
                html`<button
                  key=${kind}
                  class=${`pile ${kind}${kind === 'due' && !piles.today ? ' all-late' : ''}`}
                  ...${state(kind)}
                >
                  ${kind === 'ready' ? html`<${Icon} name="prMerged" size=${14} />` : null}
                  <span>${pileLabel(kind, piles)}</span>${sign(kind)}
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

/** One item in a pile's list: its bot, its title and when it last moved, or when it is due; its question under it. */
export function PileLine({
  item,
  due,
  ready,
  fresh,
  expanded,
  quick,
  room,
  now,
  colors
}: {
  item: BotItem
  /** In the list of what is due: its date stands in the place of its last activity. */
  due: boolean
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
        : due && ready
          ? { tone: 'go', text: t().turn.ready }
          : null
  return html`<span class=${fresh ? 'unread on' : 'unread'} title=${fresh ? strings.newSince : undefined}
      >${fresh ? html`<span class="visually-hidden">${strings.newPrefix}</span>` : null}</span
    ><${NamePill} name=${item.bot} label=${room ? strings.inGroup(item.bot, room) : item.bot} colors=${colors} />
    <span class="title">${item.title}</span>
    ${
      expanded
        ? null
        : html`<span class=${`when tabular${due ? (isOverdue(item, now) ? ' late' : ' need') : ''}`}
            >${due ? item.deadline?.label : whenLabel(item.activityAt, now)}</span
          >`
    }
    <span class=${`row-arrow chevron${expanded ? ' up' : ''}`}><${Icon} name="chevron" size=${12} /></span>
    ${under?.text && !expanded ? html`<span class=${`under ${under.tone}`}>${under.text}</span>` : null}`
}
