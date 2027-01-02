// What the list of what is not pinned looks like: its head with the filters, which turns into a solid bar while one is
// on, and one line per item. Stateless: the panel keeps the filter and what is open.
import { html } from '../vendor/preact.mjs'
import type { FilterKind, GroupKind } from '../focus'
import { hasYourAnswer, picturesToSee, whenLabel } from '../items'
import { stallLabel } from '../stall'
import { t } from '../i18n'
import { MARK_ROOM, readyCount, readyMark, unsettledWords } from '../merge'
import type { BotItem } from '../protocol'
import type { Hue } from '../topic'
import { standingOf } from './drafts'
import { Icon } from './icon'
import { isOn, type Filter, type Listed } from './list'
import { ItemNumber, NamePill, nudgeAbout, PictureMark, Whose } from './meta-view'
import { ChipMenu } from './nav-view'
import type { TurnLabel } from './turn-label'
import { askOf, moreAsks, moreAsksLabel, standingText } from './view'

/**
 * What is not known yet of what is ready to merge, in words: they take what room the line leaves and no more, so that
 * nothing moves as they change. Always there, for the same reason. What does not fit is left out whole, the first never:
 * cut short, "couldn't check 2" would say the opposite.
 */
const ToMerge = ({ listed }: { listed: Pick<Listed, 'kinds'> }) => {
  const { checking, unread, reading, away } = listed.kinds.find(({ kind }) => kind === 'ready') ?? {}
  const strings = t().list.toMerge
  const parts = [
    checking ? strings.checking(checking) : null,
    unread ? strings.unread(unread) : null,
    reading ? t().merge.count.reading : null,
    away ? t().merge.count.away : null
  ].filter((words) => words !== null)
  return html`<span class="to-merge" title=${parts.join(', ') || undefined}
    >${parts.map((words) => html`<span>${words}</span> `)}</span
  >`
}

/** That a filter is on, what it leaves, and the way out of it, in the opposite colour of the panel. */
export function FilterBar({
  listed,
  name,
  fresh,
  onClear
}: {
  listed: Pick<Listed, 'shown' | 'unsettled' | 'all' | 'hidden' | 'kinds'>
  /** What is on, in words. */
  name: string
  /** How many of those it hides that wait on the person were not opened yet. */
  fresh: number
  onClear: () => void
}) {
  const strings = t().list
  const { shown, unsettled, all, hidden } = listed
  return html`<div class="filter-on">
    <div class="filter-bar">
      <b class="tabular room" data-room=${strings.of(MARK_ROOM, all)}>${strings.of(readyMark(shown, unsettled), all)}</b
      ><span>${name}</span
      ><button onClick=${onClear}><${Icon} name="cross" size=${12} />${strings.showAll(all)}</button>
    </div>
    <p class=${hidden.length ? 'filter-hides need' : 'filter-hides'} role="status">
      <span>${hidden.length ? strings.hides(hidden.length, fresh) : strings.hidesNone}</span
      ><${ToMerge} listed=${listed} />
    </p>
  </div>`
}

/** The filters: one of five, one topic and one bot or group. One that would show nothing keeps its place, in grey. */
function Filters({ listed, filter, onFilter }: { listed: Listed; filter: Filter; onFilter: (filter: Filter) => void }) {
  const strings = t().list
  const { filterByTopic, filterByBot, anyBotChip, groups, bots } = t().panel
  const pick = (kind: FilterKind) => onFilter({ ...filter, kind: filter.kind === kind ? null : kind })
  const named = (all: Listed['topics']) =>
    all.map(({ name, count, ...unsettled }) => ({ value: name, label: name, count: readyCount(count, unsettled) }))
  const byBot = 'bot:'
  const byGroup = 'group:'
  const team = filter.group && listed.teams.find(({ id }) => id === filter.group!.id)
  const pickBot = (value: string) => {
    const id = value.slice(byGroup.length)
    const group = value.startsWith(byGroup) ? listed.teams.find((one) => one.id === id) : undefined
    onFilter({
      ...filter,
      bot: value.startsWith(byBot) ? value.slice(byBot.length) : null,
      group: group ? { id, name: group.name } : null
    })
  }
  return html`<div class="filters" role="group" aria-label=${strings.filters}>
    ${listed.kinds.map(({ kind, count, ...unsettled }) => {
      const words = unsettledWords(unsettled, count > 0)
      const ready = kind === 'ready'
      return html`<button
        key=${kind}
        class=${`chip${count || filter.kind === kind || words ? '' : ' none'}`}
        aria-pressed=${filter.kind === kind}
        aria-label=${words ? `${strings.kinds[kind]}: ${readyCount(count, unsettled)}` : undefined}
        title=${words ? readyCount(count, unsettled) : undefined}
        onClick=${() => pick(kind)}
      >
        ${strings.kinds[kind]}<span
          class=${`n tabular${ready ? ' room' : ''}`}
          data-room=${ready ? MARK_ROOM : undefined}
          >${readyMark(count, unsettled)}</span
        >
      </button>`
    })}
    <${ChipMenu}
      label=${filterByTopic}
      any=${strings.anyTopic}
      value=${filter.topic ?? ''}
      shown=${filter.topic}
      options=${[{ label: null, options: named(listed.topics) }]}
      onPick=${(topic: string) => onFilter({ ...filter, topic: topic || null })}
    />
    <${ChipMenu}
      label=${filterByBot}
      any=${anyBotChip}
      value=${filter.group ? byGroup + filter.group.id : filter.bot === null ? '' : byBot + filter.bot}
      shown=${team?.name ?? filter.bot}
      options=${[
        {
          label: groups,
          options: listed.teams.map(({ id, name, count, ...unsettled }) => ({
            value: byGroup + id,
            label: name,
            count: readyCount(count, unsettled)
          }))
        },
        { label: bots, options: named(listed.bots).map((one) => ({ ...one, value: byBot + one.value })) }
      ]}
      onPick=${pickBot}
    />
  </div>`
}

/** The list with its head: always there, so what narrows it is always said. */
export function ItemsList({
  listed,
  filter,
  name,
  bar,
  onFilter,
  children
}: {
  listed: Listed
  filter: Filter
  name: string
  /** What says so while one is on. */
  bar: unknown
  onFilter: (filter: Filter) => void
  children: unknown
}) {
  const strings = t().list
  const on = isOn(filter)
  const { all, groups, unsettled, pinned, pinnedToo, pinnedUnsettled } = listed
  /** Why the filter has no row, in two sentences: that nothing fits it is said only once it is known. */
  const none =
    unsettled.checking || unsettled.reading
      ? [strings.stillChecking, strings.staysOn]
      : unsettled.unread
        ? [strings.notChecked, strings.triedAgain]
        : unsettled.away
          ? [strings.notAllRead, strings.triedAgain]
          : [strings.noMatch(name), strings.staysOn]
  // it takes the keyboard only for want of a row: a press on a card's text would give it the keys of that card
  return html`<section
    class=${`items-list${on ? ' filtered' : ''}`}
    aria-label=${strings.all}
    tabindex=${groups.length ? undefined : '-1'}
  >
    ${
      on
        ? bar
        : html`<div class="list-head">
            <b>${strings.all}</b><span class="muted tabular">${all}</span><${ToMerge} listed=${listed} />
            ${pinned ? html`<span class="muted list-pinned">${strings.pinnedAbove(pinned)}</span>` : null}
          </div>`
    }
    <${Filters} listed=${listed} filter=${filter} onFilter=${onFilter} />
    <div class="list-body">
      ${children}
      ${on && !groups.length ? html`<p class="empty"><strong>${none[0]}</strong><span class="muted">${none[1]}</span></p>` : null}
      ${
        Object.keys(pinnedUnsettled).length
          ? html`<p class="muted small">${strings.pinnedMaybe(readyCount(pinnedToo, pinnedUnsettled))}</p>`
          : on && pinnedToo
            ? html`<p class="muted small">${strings.pinnedToo(pinnedToo)}</p>`
            : null
      }
    </div>
  </section>`
}

/** What stands under a folded row: an answer that did not leave, what is asked, or what else it waits on. */
function underOf(item: BotItem, group: GroupKind, unsent: string | null, now: number) {
  if (unsent) return { tone: 'need', text: unsent }
  if (item.stalled && (group === 'stalled' || group === 'silent'))
    return { tone: '', text: stallLabel(item.stalled, now) }
  if (item.noLongerAsked.length)
    return {
      tone: '',
      text: [askOf(item, now), t().several.noLongerAsked(item.noLongerAsked)].filter(Boolean).join(' · ')
    }
  const standing = item.part && standingOf(item, undefined)
  if (standing) return { tone: 'need', text: standingText(standing) }
  // its label says what it waits for
  if (group === 'waiting' && item.question === null && !hasYourAnswer(item) && !item.merged.length)
    return { tone: '', text: '' }
  const more = moreAsks(item)
  return { tone: '', text: [askOf(item, now), more ? moreAsksLabel(more) : null].filter(Boolean).join(' · ') }
}

/** The label beside the one question of an item: whose turn it is, as the question itself says what for. */
function besideQuestion(label: TurnLabel): TurnLabel {
  const { leads, questions } = t().whose
  const asks = [0, 1].map((fresh) => leads.you + questions(1, fresh))
  return asks.includes(label.text) ? { ...label, text: leads.you.replace(/\s*:\s*$/, '') } : label
}

/** One item in the list: its number, its bot, its title, who has to act and when it last moved; its question under it. */
export function ListLine({
  item,
  group,
  fresh,
  expanded,
  unsent,
  failed,
  room,
  label,
  apart = false,
  now,
  colors
}: {
  item: BotItem
  /** The group it stands in. */
  group: GroupKind
  fresh: boolean
  expanded: boolean
  /** That an answer given to it did not leave, and why. */
  unsent: string | null
  /** The checks that failed on its pull requests, in words. */
  failed: string | null
  /** The group whose room the item was raised in, by name. */
  room: string | null
  label: TurnLabel
  /** Its item opens at the right, and the row stays narrow. */
  apart?: boolean
  now: number
  colors: Readonly<Record<string, Hue>>
}) {
  const strings = t().panel
  const under = expanded ? null : underOf(item, group, unsent, now)
  return html`<span class=${fresh ? 'unread on' : 'unread'} title=${fresh ? strings.newSince : undefined}
      >${fresh ? html`<span class="visually-hidden">${strings.newPrefix}</span>` : null}</span
    ><${ItemNumber} number=${item.number} /><${NamePill}
      name=${item.bot}
      label=${room ? strings.inGroup(item.bot, room) : item.bot}
      colors=${colors}
    />
    <span class="top"
      ><span class="title">${item.title}</span
      ><span class="when"
        ><${Whose} label=${apart && under?.text ? besideQuestion(label) : label} />${
          expanded || group === 'snoozed'
            ? null
            : html`<span class="age tabular">${whenLabel(item.activityAt, now)}</span>`
        }</span
      ></span
    >
    <span class=${`row-arrow chevron${expanded ? ' up' : ''}`}><${Icon} name="chevron" size=${12} /></span>
    ${
      !expanded && (under?.text || failed)
        ? html`<span class=${`under ${under?.tone ?? ''}`}
            ><${PictureMark} count=${picturesToSee(item)} />${
              failed ? html`<span class="check-failed" title=${failed}>${t().factory.marker}</span>` : null
            }${under?.text}</span
          >`
        : null
    }`
}

/** What a folded row of the list does in one press, once the pointer or the keyboard is on it. */
export function LineActs({
  item,
  replies,
  notes,
  choosing,
  nudge,
  onReply,
  onSnooze,
  onPin
}: {
  item: BotItem
  /** The recommended reply can be given from here. */
  replies: boolean
  /** How many notes on its pictures are not sent: the reply leaves them. */
  notes: number
  /** The thread to replace is being asked; null when a press pins at once. */
  choosing: boolean | null
  /** The button that nudges its bot, while that is the person's to do: there without the pointer too. */
  nudge: unknown
  onReply: (event: MouseEvent) => void
  /** None for what does not wait on the person. */
  onSnooze: ((event: MouseEvent) => void) | null
  onPin: (event: MouseEvent) => void
}) {
  const strings = t().panel
  const reply = replies ? item.quickReply?.label : undefined
  /** The reply is given without seeing them. */
  const withPictures = (words: string) =>
    [words, item.pictures ? strings.withPictures(item.pictures) : null, notes ? t().marks.stayHere(notes) : null]
      .filter(Boolean)
      .join(', ')
  return html`<span class="line-acts" data-asks=${item.questionId ?? nudgeAbout(item) ?? undefined}>
    ${
      reply
        ? html`<button
            class="icon-button small send"
            onClick=${onReply}
            data-tip=${withPictures(strings.replyTip(reply, item.bot))}
            aria-label=${withPictures(strings.replyLabel(reply, item.bot))}
          >
            <${Icon} name="check" size=${14} />
          </button>`
        : null
    }
    ${
      onSnooze
        ? html`<button
            class="icon-button small"
            onClick=${onSnooze}
            title=${strings.snoozeTomorrowKey}
            aria-label=${strings.snoozeTomorrow}
          >
            <${Icon} name="clock" size=${14} />
          </button>`
        : null
    }
    <button
      class="icon-button small"
      onClick=${onPin}
      title=${t().focus.pin}
      aria-label=${t().focus.pinItem(item.title)}
      aria-expanded=${choosing ?? undefined}
    >
      <${Icon} name="pin" size=${13} />
    </button>
    ${nudge}
  </span>`
}
