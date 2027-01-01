// Focus: the pinned threads, each a line that says who has to act and opens into its card. Stateless: the panel keeps
// what is open and typed.
import { html } from '../vendor/preact.mjs'
import { MAX_NAME, MAX_THREADS, inOrder, isYourTurn, type ThreadEntry, type ThreadView } from '../focus'
import { itemKey, type ItemKey } from '../items'
import type { BotItem, PrQuality } from '../protocol'
import { clock } from '../stall'
import type { Hue } from '../topic'
import { t } from '../i18n'
import { Icon } from './icon'
import { ItemNumber, NamePill, Whose, WorkBadge } from './meta-view'
import type { ItemRef } from './requests-view'
import { unreadLabel, type TurnLabel } from './turn-label'

type Colors = Readonly<Record<string, Hue>>

/** The new items of one bot a card names before it points to the list for the rest. */
const STRAYS_SHOWN = 3

/** An item's title as a link-like button that opens its card. */
const OpenItem = ({ item, onOpenItem }: { item: ItemRef & { title: string }; onOpenItem: (item: ItemRef) => void }) =>
  html`<button class="link item-link" onClick=${() => onOpenItem({ bot: item.bot, number: item.number })}>
    ${item.title}
  </button>`

/** The bot of a thread, by name; the several of one with items of several. */
const botsOf = (view: ThreadView) => [...new Set(view.entries.map((one) => one.bot))]

/** A thread in one line, as the row of the item it opens says it: the item's number, its bot, its name, who has to act. */
export function ThreadLine({
  view,
  item,
  room,
  label,
  colors
}: {
  view: ThreadView
  /** The item its press opens; null when none can be. */
  item: BotItem | null
  /** The group whose room the item was raised in, by name. */
  room: string | null
  label: TurnLabel
  colors: Colors
}) {
  const { bot, number } = item ?? view.entries[0]!
  const pictures = view.entries.reduce((sum, one) => sum + (one.state === 'you' ? one.item!.pictures : 0), 0)
  return html`<${ItemNumber} number=${number} /><${NamePill}
      name=${bot}
      label=${room ? t().panel.inGroup(bot, room) : bot}
      colors=${colors}
    />
    <span class="line-main"><span class="line-name">${view.name}</span><${Also} label=${label} /></span>
    <${Whose} label=${label} pictures=${pictures} />`
}

/** What else there is to know of the thread, in quiet words beside its label. */
const Also = ({ label: { more } }: { label: TurnLabel }) =>
  more ? html`<span class="also" title=${more.join('\n')}>${more.join(' · ')}</span>` : null

/** Whether an open thread is drawn in parts, itself apart from the item open in it: not one that is only that item. */
export const inParts = (view: ThreadView, item: BotItem) => view.entries.length > 1 || view.name !== item.title

/** The head of an open thread: its name, whose press folds it, who has to act and what for, and what changes it. */
export function ThreadHead({
  view,
  label,
  colors,
  acts,
  form = null,
  onFold
}: {
  view: ThreadView
  label: TurnLabel
  colors: Colors
  /** The buttons that change the thread, and close its card. */
  acts: unknown
  /** The form that changes it, while it is edited. */
  form?: unknown
  onFold: () => void
}) {
  const bots = botsOf(view)
  const several = bots.length > 1
  return html`<header class="thread-head">
    <h3><button class="thread-name" aria-expanded=${true} onClick=${onFold}>${view.name}</button></h3>
    <span class="head-end"><${Whose} label=${label} />${acts}</span>
    ${
      several || label.more
        ? html`<div class="thread-facts">
            ${
              several
                ? html`<span class="thread-bots"
                    >${bots.map((bot) => html`<${NamePill} name=${bot} colors=${colors} />`)}</span
                  >`
                : null
            }
            <${Also} label=${label} />
          </div>`
        : null
    }
    ${form}
  </header>`
}

/** The head of the item open in a thread, on its own sheet: its number, its bot, the bot's own title, how far its work is, who has to act. */
export function ItemHead({
  item,
  quality,
  room,
  label,
  colors
}: {
  item: BotItem
  /** What GitHub last said of its pull requests. */
  quality: readonly PrQuality[]
  /** The group whose room the item was raised in, by name. */
  room: string | null
  label: TurnLabel
  colors: Colors
}) {
  return html`<${ItemNumber} number=${item.number} /><${NamePill}
      name=${item.bot}
      label=${room ? t().panel.inGroup(item.bot, room) : item.bot}
      colors=${colors}
    />
    <span class="line-name">${item.title}</span>
    <${WorkBadge} item=${item} quality=${quality} /><${Whose} label=${label} />`
}

/** How many closed items a card lists before the older ones are asked for. */
const CLOSED_SHOWN = 3

/** Every item of a thread by what it needs, closed ones last: its number, the bot's own title, who has to act, and the way out while it is edited. */
export function ItemList({
  view,
  now,
  colors = {},
  onOpenItem,
  onTakeOut,
  labelOf,
  nudgeOf = () => null,
  here = null,
  older = true,
  onOlder
}: {
  view: ThreadView
  now: number
  colors?: Colors
  onOpenItem: (item: ItemRef) => void
  onTakeOut?: (item: ThreadEntry) => void
  labelOf: (item: BotItem) => TurnLabel
  /** The button that nudges its bot, while that is the person's to do. */
  nudgeOf?: (item: BotItem) => unknown
  /** The item whose card is open over the list. */
  here?: ItemKey | null
  /** Whether the older closed items show too, and the press that shows or hides them. */
  older?: boolean
  onOlder?: () => void
}) {
  const strings = t().focus
  const severalBots = botsOf(view).length > 1
  const all = inOrder(view.entries)
  const closed = all.filter((one) => one.state === 'closed')
  const hidden = closed.length - CLOSED_SHOWN
  const canceled = closed.some((one) => one.closed?.status === 'canceled')
  const closedAt = ({ status, at }: NonNullable<ThreadEntry['closed']>) =>
    status === 'done' ? clock(at, now) : strings.closedAt(t().status[status], clock(at, now))
  const row = (one: ThreadEntry) => {
    const open = itemKey(one) === here
    const opens = one.item !== null && !open
    return html`<li
      key=${itemKey(one)}
      data-entry=${itemKey(one)}
      class=${open ? 'here' : one.state === 'closed' ? 'over' : ''}
    >
      <${ItemNumber} number=${one.number} />
      ${severalBots ? html`<${NamePill} name=${one.bot} colors=${colors} />` : null}
      <span class="entry"
        >${opens ? html`<${OpenItem} item=${one} onOpenItem=${onOpenItem} />` : html`<span class="item-name">${one.title}</span>`}${
          open
            ? html`<span class="turn">${strings.openAbove}</span>`
            : one.state === 'closed'
              ? html`<span class="turn">${closedAt(one.closed!)}</span>`
              : html`<span class="row-end"
                  ><${Whose} label=${one.item ? labelOf(one.item) : unreadLabel()} />${
                    one.item && nudgeOf(one.item)
                  }</span
                >`
        }</span
      >
      ${
        onTakeOut
          ? html`<button
              class="link"
              data-aimed=${`take out ${itemKey(one)}`}
              onClick=${() => onTakeOut(one)}
              aria-label=${strings.takeOutItem(one.title)}
            >
              ${t().turn.takeOut}
            </button>`
          : html`<span class="row-arrow">${opens ? html`<${Icon} name="chevron" size=${12} />` : null}</span>`
      }
    </li>`
  }
  return html`<section class="thread-items">
    <h4>${strings.all} <span class="tabular">${all.length}</span></h4>
    <ul class=${severalBots ? 'bots-named' : ''} aria-label=${strings.itemsOf(view.name)}>
      ${all.filter((one) => one.state !== 'closed').map(row)}
      ${
        closed.length
          ? html`<li class="part" key="closed">
              ${canceled ? strings.ended : strings.done} <span class="tabular">${closed.length}</span>
            </li>`
          : null
      }
      ${(older ? closed : closed.slice(0, CLOSED_SHOWN)).map(row)}
    </ul>
    ${
      onOlder && hidden > 0
        ? html`<button class="older" aria-expanded=${older} onClick=${onOlder}>
            <span class="chevron"><${Icon} name="chevron" size=${12} /></span>${strings.older(hidden)}
          </button>`
        : null
    }
  </section>`
}

/** What a bot of the thread opened since and nothing ties to it: added or left out by a press, by bot. */
export function Strays({
  strays,
  labelOf,
  onOpenItem,
  onAdd,
  onLeaveOut
}: {
  strays: ThreadView['strays']
  labelOf: (item: BotItem) => TurnLabel
  onOpenItem: (item: ItemRef) => void
  onAdd: (item: BotItem) => void
  onLeaveOut: (item: BotItem) => void
}) {
  const strings = t().focus
  return strays.map(({ bot, items }) => {
    const heading = html`<b>${strings.newFrom(items.length, bot)}</b>`
    const alone = items.length === 1
    return html`<div class="stray" key=${bot}>
      ${alone ? null : html`<p>${heading}</p>`}
      ${items.slice(0, STRAYS_SHOWN).map(
        (item) =>
          html`<div class="stray-item" key=${itemKey(item)}>
            <p>
              ${alone ? html`${heading}: ` : null}<${ItemNumber} number=${item.number} />${' '}<${OpenItem}
                item=${item}
                onOpenItem=${onOpenItem}
              />
              <${Whose} label=${labelOf(item)} />
            </p>
            <span class="stray-actions">
              <button
                class="nudge"
                data-aimed=${`add ${itemKey(item)}`}
                aria-label=${strings.addStrayItem(item.title)}
                onClick=${() => onAdd(item)}
              >
                ${strings.addStray}
              </button>
              <button
                class="nudge plain"
                data-aimed=${`leave out ${itemKey(item)}`}
                aria-label=${strings.leaveOutItem(item.title)}
                onClick=${() => onLeaveOut(item)}
              >
                ${strings.leaveOut}
              </button>
            </span>
          </div>`
      )}
      ${items.length > STRAYS_SHOWN ? html`<p class="muted">${strings.moreInList(items.length - STRAYS_SHOWN)}</p>` : null}
    </div>`
  })
}

/**
 * All that changes a thread, behind one press: its name, here only and never written to Orca, its items, and the pin.
 * The name typed is the panel's to keep.
 */
export function EditThread({
  view,
  now,
  colors = {},
  labelOf,
  nudgeOf,
  typed,
  onType,
  onSave,
  onClose,
  onOpenItem,
  onTakeOut,
  onAddItem,
  onUnpin
}: {
  view: ThreadView
  now: number
  colors?: Colors
  labelOf: (item: BotItem) => TurnLabel
  nudgeOf?: (item: BotItem) => unknown
  typed: string
  onType: (name: string) => void
  /** The name given; null takes the bot's title back. */
  onSave: (name: string | null) => void
  onClose: () => void
  onOpenItem: (item: ItemRef) => void
  onTakeOut: (item: ThreadEntry) => void
  onAddItem: () => void
  onUnpin: () => void
}) {
  const strings = t().focus
  return html`<div
    class="edit-thread"
    onKeyDown=${(event: KeyboardEvent) => {
      // the panel's own keys act on the item: none of them from here
      event.stopPropagation()
      if (event.key === 'Escape' && !event.isComposing) onClose()
    }}
  >
    <label class="edit-name">
      <span class="muted small">${t().turn.name}</span>
      <input
        class="own"
        data-field=${`name of ${view.id}`}
        type="text"
        maxlength=${MAX_NAME}
        value=${typed}
        onInput=${(event: Event) => onType((event.target as HTMLInputElement).value)}
        onKeyDown=${(event: KeyboardEvent) => {
          if (event.key !== 'Enter' || event.isComposing) return
          event.preventDefault()
          onSave(typed)
        }}
      />
    </label>
    <div class="edit-actions">
      <button class="answer" onClick=${() => onSave(typed)}>${strings.save}</button>
      <button class="link" title=${view.botTitle} onClick=${() => onSave(null)}>${strings.useBotTitle}</button>
    </div>
    <${ItemList}
      view=${view}
      now=${now}
      colors=${colors}
      labelOf=${labelOf}
      nudgeOf=${nudgeOf}
      onOpenItem=${onOpenItem}
      onTakeOut=${onTakeOut}
    />
    <div class="edit-actions">
      <button class="small-button" onClick=${onAddItem}><${Icon} name="plus" size=${12} />${t().turn.addItem}</button>
      <button class="small-button" onClick=${onUnpin} aria-label=${strings.unpinThread(view.name)}>
        <${Icon} name="pin" size=${12} />${strings.unpin}
      </button>
    </div>
  </div>`
}

/**
 * One pinned thread: a line, or its open card, in which the open item has a sheet of its own. `row` is the row of the item it shows, drawn as the list
 * draws its own; without one, the line stands alone.
 */
export function ThreadCard({
  view,
  label,
  labelOf,
  colors,
  row,
  head = null,
  list = null,
  open,
  editing,
  edit,
  onEdit,
  onOpenItem,
  onUnpin,
  onAdd,
  onLeaveOut
}: {
  view: ThreadView
  label: TurnLabel
  labelOf: (item: BotItem) => TurnLabel
  colors: Colors
  row: unknown
  /** Its head and the list of its items, where it is drawn apart from the item open in it. */
  head?: unknown
  list?: unknown
  open: boolean
  editing: boolean
  /** The form that changes the thread, for one without a row to hold it. */
  edit: unknown
  onEdit: () => void
  onOpenItem: (item: ItemRef) => void
  onUnpin: (event: MouseEvent) => void
  onAdd: (item: BotItem) => void
  onLeaveOut: (item: BotItem) => void
}) {
  const state = view.done ? 'closed' : isYourTurn(view) ? 'yours' : ''
  return html`<li class=${`thread ${state}${open ? ' open' : ''}${head ? ' parts' : ''}`} data-thread=${view.id}>
    ${head}
    ${
      row
        ? html`<ul class="rows">
            ${row}
          </ul>`
        : html`<div class="line">
            <${ThreadLine} view=${view} item=${null} room=${null} label=${label} colors=${colors} />
            ${
              view.done
                ? html`<button
                    class="small-button clear"
                    data-asks="clear"
                    onClick=${onUnpin}
                    aria-label=${t().focus.clearThread(view.name)}
                  >
                    ${t().focus.clear}
                  </button>`
                : html`<${EditButton} name=${view.name} on=${editing} onPress=${onEdit} />`
            }
          </div>`
    }
    ${edit}
    ${
      open || !row
        ? html`<${Strays}
            strays=${view.strays}
            labelOf=${labelOf}
            onOpenItem=${onOpenItem}
            onAdd=${onAdd}
            onLeaveOut=${onLeaveOut}
          />`
        : null
    }
    ${list}
  </li>`
}

export const EditButton = ({ name, on, onPress }: { name: string; on: boolean; onPress: () => void }) =>
  html`<button
    class=${`act edit${on ? ' on' : ''}`}
    aria-expanded=${on}
    aria-label=${t().turn.editThread(name)}
    onClick=${onPress}
  >
    <${Icon} name="pencil" size=${13} />${t().turn.edit}
  </button>`

/** What a press to add or pin an item still has to ask: the thread to add to, or the one to replace. */
export type Choosing = 'add' | 'pin'

/** At the end of the card of an item outside the threads: adds it to one, once there is one, or starts one from it. */
export function RowActs({
  threads,
  choosing,
  onAdd,
  onPin
}: {
  /** How many threads are pinned. */
  threads: number
  choosing: Choosing | null
  onAdd: () => void
  onPin: () => void
}) {
  const strings = t().focus
  const act = (kind: Choosing, asks: boolean, label: string, onPress: () => void) =>
    html`<button
      class=${`act${choosing === kind ? ' on' : ''}`}
      data-aimed=${kind}
      aria-expanded=${asks ? choosing === kind : undefined}
      onClick=${onPress}
    >
      <${Icon} name=${kind === 'add' ? 'plus' : 'pin'} size=${kind === 'add' ? 14 : 13} />${label}
    </button>`
  return html`${threads ? act('add', threads > 1, strings.add, onAdd) : null}
  ${act('pin', threads >= MAX_THREADS, strings.pin, onPin)}`
}

/** The threads by number, to add an item to one or to pin it in the place of one: a press or its digit picks. */
export function ThreadChooser({
  kind,
  threads,
  onPick,
  onCancel
}: {
  kind: Choosing
  threads: readonly { id: string; name: string }[]
  onPick: (id: string) => void
  onCancel: () => void
}) {
  const strings = t().focus
  // the panel's own keys would act on the row, and a digit would answer an open question; a press on
  // the words of the chooser keeps the keyboard in it, as it can hold the focus itself
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return
    event.stopPropagation()
    const picked = /^[1-9]$/.test(event.key) ? threads[Number(event.key) - 1] : undefined
    if (event.key === 'Escape') onCancel()
    else if (picked) onPick(picked.id)
    else return
    event.preventDefault()
  }
  return html`<div
    class="chooser"
    tabindex="-1"
    role="group"
    aria-label=${kind === 'add' ? strings.addToWhich : `${strings.holdsThree} ${strings.inPlaceOf}`}
    onKeyDown=${onKeyDown}
  >
    <p>
      ${kind === 'add' ? html`<b>${strings.addToWhich}</b>` : html`<b>${strings.holdsThree}</b> ${strings.inPlaceOf}`}
    </p>
    ${threads.map(
      (thread, at) =>
        html`<button
          class="chooser-thread"
          data-aimed=${`${kind} ${thread.id}`}
          aria-keyshortcuts=${String(at + 1)}
          onClick=${() => onPick(thread.id)}
        >
          <span class="k key tabular" aria-hidden="true">${at + 1}</span><span>${thread.name}</span>
        </button>`
    )}
    ${kind === 'pin' ? html`<p class="muted small">${strings.goBack}</p>` : null}
    <button class="link" onClick=${onCancel}>${strings.cancel}</button>
  </div>`
}
