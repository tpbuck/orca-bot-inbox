// Focus: the pinned threads by whose turn it is, each a line that opens into its card. Stateless: the panel keeps
// what is open and typed.
import { html } from '../vendor/preact.mjs'
import { MAX_NAME, MAX_THREADS, inOrder, isYourTurn, type ThreadEntry, type ThreadView, type TurnState } from '../focus'
import { asksForYou, itemKey, type ItemKey } from '../items'
import type { BotItem, PrQuality } from '../protocol'
import { readyCount, readyMark, unsettledWords } from '../merge'
import { stageStep } from '../request-lines'
import { clock } from '../stall'
import type { Hue } from '../topic'
import { t } from '../i18n'
import { Icon } from './icon'
import { ItemNumber, NamePill, PictureMark, Stage } from './meta-view'
import { StageStrip, type ItemRef } from './requests-view'
import { isAnswering, progressOf, type Draft, standingOf } from './drafts'
import { mergedLine, moreAsksLabel, standingLabel } from './view'

type Colors = Readonly<Record<string, Hue>>

/** The new items of one bot a card names before it points to the list for the rest. */
const STRAYS_SHOWN = 3

/** Where one item of a thread stands, in a few words. */
function stateLabel(one: Pick<ThreadEntry, 'state' | 'ready' | 'closed' | 'item'>, now: number): string {
  const strings = t().focus
  const labels: Record<TurnState, () => string> = {
    you: () => (one.ready ? t().turn.ready : strings.needsAnswer),
    stalled: () => t().stall.group,
    sent: () => strings.sent,
    working: () => strings.working,
    waiting: () => t().status.waiting,
    planned: () => t().status.planned,
    snoozed: () => t().panel.snoozedUntil(t().dayLabel(one.item!.snoozedUntil!)),
    unread: () => strings.unread,
    closed: () => strings.closedAt(t().status[one.closed!.status], clock(one.closed!.at, now))
  }
  return labels[one.state]()
}

/** What a closed thread says at the end of its line, the most pressing first; an ask in amber, a merge in green. */
export type LinePart = {
  text: string
  tone: 'need' | 'go' | null
  /** All it may come to say, a line each: it keeps the room of the longest, so that a line of the thread is never added or lost. */
  room?: string
  /** The same in full, for a pointer held on it. */
  title?: string
}

/** Where the merges a thread asks for stand; null when it asks for none. */
function mergesPart({ asked, ready, unsettled }: ThreadView['merges']): LinePart | null {
  if (!asked) return null
  const strings = t().turn
  const words = unsettledWords(unsettled, ready > 0)
  const room = [strings.ready, strings.mergeChecking, strings.mergeUnread, strings.mergeNo]
  // with others not known, at most all but one of those asked for are ready
  for (let known = 1; known < asked; known++) room.push(`${strings.ready} ${known}…`, `${strings.ready} ${known}?`)
  const text = ready
    ? words
      ? `${strings.ready} ${readyMark(ready, unsettled)}`
      : strings.ready
    : unsettled.checking
      ? strings.mergeChecking
      : unsettled.unread
        ? strings.mergeUnread
        : strings.mergeNo
  return {
    text,
    tone: ready ? 'go' : null,
    room: room.join('\n'),
    ...(words ? { title: readyCount(ready, unsettled) } : {})
  }
}

/** Where a thread stands, in the few words its line has room for. */
export function lineParts(
  view: ThreadView,
  held: {
    leaving: boolean
    draft: Draft | undefined
    /** It asks something not read here yet. */
    fresh: (item: BotItem) => boolean
  },
  now: number
): LinePart[] {
  const strings = t().turn
  const need = (text: string): LinePart => ({ text, tone: 'need' })
  const plain = (text: string): LinePart => ({ text, tone: null })
  if (held.leaving) return [plain(strings.leaving)]
  if (view.done) {
    const canceled = view.entries.some((one) => one.closed?.status === 'canceled')
    return [plain((canceled ? t().focus.allClosed : t().focus.allDone)(view.entries.length, clock(view.closedAt, now)))]
  }
  const { draft } = held
  const asks = view.entries.filter((one) => one.state === 'you')
  const count = (list: ThreadEntry[]) => list.reduce((sum, one) => sum + 1 + one.item!.moreQuestions, 0)
  const questions = count(asks)
  const unread = count(asks.filter((one) => held.fresh(one.item!)))
  // the questions of the item shown stand as they are answered; those of the thread's other items are said beside them
  const standing = view.state === 'you' && view.shown ? standingOf(view.shown, draft) : null
  if (standing) {
    const others = asks.filter((one) => one.item !== view.shown)
    const fresh = count(others.filter((one) => held.fresh(one.item!)))
    return [
      need(standingLabel(standing)),
      ...(fresh
        ? [need(strings.newQuestions(fresh, fresh))]
        : others.length
          ? [need(moreAsksLabel(count(others)))]
          : [])
    ]
  }
  if (view.state === 'you' && isAnswering(draft)) {
    const { answered, of } = progressOf(draft)
    if (draft.question !== null)
      return [
        need(!answered ? strings.begun : answered < of ? strings.answered(answered, of) : strings.notSent),
        ...(unread ? [need(strings.newQuestions(unread, unread))] : [])
      ]
  }
  const fresh = view.strays.reduce((sum, one) => sum + one.items.length, 0)
  const gone = view.entries.reduce((sum, one) => sum + (one.item?.noLongerAsked.length ?? 0), 0)
  const parts = [
    gone ? plain(t().several.countNoLongerAsked(gone)) : null,
    questions ? need(unread ? strings.newQuestions(unread, questions) : strings.questions(questions)) : null,
    mergesPart(view.merges),
    fresh ? need(strings.newItems(fresh)) : null,
    view.entries.some((one) => one.state === 'stalled') ? need(t().stall.group) : null
  ].filter((part) => part !== null)
  if (parts.length) return parts
  const { shown, state } = view
  const entry = view.entries.find((one) => one.state === state)!
  const merged = shown && state === 'sent' ? mergedLine(shown) : null
  if (merged) return [{ text: merged, tone: 'go' }]
  return [
    plain(
      state === 'sent' && shown?.yourAnswer
        ? strings.notRead(clock(shown.yourAnswer.at, now))
        : state === 'working'
          ? strings.working
          : stateLabel(entry, now)
    ),
    ...(state !== 'unread' && view.unread ? [need(t().focus.moreUnread(view.unread))] : [])
  ]
}

const Turn = ({
  state,
  label,
  small = false,
  title = null
}: {
  /** `merge`: it is your turn, and what it asks for is a merge. */
  state: TurnState | 'merge'
  label: string
  small?: boolean
  title?: string | null
}) =>
  html`<span class=${`turn is-${state}${small ? ' small' : ''}`} title=${title}
    ><span class="turn-dot"></span><span>${label}</span></span
  >`

/** An item's title as a link-like button that opens its card. */
const OpenItem = ({ item, onOpenItem }: { item: ItemRef & { title: string }; onOpenItem: (item: ItemRef) => void }) =>
  html`<button class="link item-link" onClick=${() => onOpenItem({ bot: item.bot, number: item.number })}>
    ${item.title}
  </button>`

/** The bot of a thread, by name; the several of one with items of several. */
const botsOf = (view: ThreadView) => [...new Set(view.entries.map((one) => one.bot))]

const Parts = ({ parts, pictures }: { parts: LinePart[]; pictures: number }) =>
  html`<span class="line-state"
    ><${PictureMark} count=${pictures} />${parts.map(({ text, tone, room, title }) => {
      const said = html`<span class=${tone ?? ''}
        >${tone === 'go' ? html`<${Icon} name="prMerged" size=${13} />` : null}${text}</span
      >`
      return room ? html`<span class="room" data-room=${room} title=${title}>${said}</span>` : said
    })}</span
  >`

/** A thread in one line, as the row of the item it opens says it: the item's number, its bot, its name, where it stands. */
export function ThreadLine({
  view,
  item,
  room,
  parts,
  colors
}: {
  view: ThreadView
  /** The item its press opens; null when none can be. */
  item: BotItem | null
  /** The group whose room the item was raised in, by name. */
  room: string | null
  /** None once the thread is open: its card says the rest. */
  parts: LinePart[] | null
  colors: Colors
}) {
  const { bot, number } = item ?? view.entries[0]!
  const pictures = view.entries.reduce((sum, one) => sum + (one.state === 'you' ? one.item!.pictures : 0), 0)
  return html`<${ItemNumber} number=${number} /><${NamePill}
      name=${bot}
      label=${room ? t().panel.inGroup(bot, room) : bot}
      colors=${colors}
    />
    <span class="line-name">${view.name}</span>
    ${parts ? html`<${Parts} parts=${parts} pictures=${pictures} />` : null}`
}

/** Whether an open thread is drawn in parts, itself apart from the item open in it: not one that is only that item. */
export const inParts = (view: ThreadView, item: BotItem) => view.entries.length > 1 || view.name !== item.title

/** How far the request a thread comes from is. */
function RequestPlan({ view }: { view: ThreadView }) {
  const strings = t().requests
  const request = view.entries.find((one) => one.item?.request)?.item?.request
  if (!request) return null
  return html`<span class="plan"
    ><${StageStrip} stage=${request.stage} step=${stageStep(request.stage)} />${
      request.steps.total ? html`<span>${strings.stepsDone(request.steps.done, request.steps.total)}</span>` : null
    }</span
  >`
}

/** What stands under the name of an open thread that is one item: the progress of its request. */
export const ThreadNote = ({ view }: { view: ThreadView }) =>
  view.entries.some((one) => one.item?.request)
    ? html`<p class="from thread-note"><${RequestPlan} view=${view} /></p>`
    : null

/** The head of an open thread: its name, whose press folds it, what changes it, how far it is and what waits on you in it. */
export function ThreadHead({
  view,
  parts,
  colors,
  acts,
  form = null,
  onFold
}: {
  view: ThreadView
  parts: LinePart[]
  colors: Colors
  /** The buttons that change the thread, and close its card. */
  acts: unknown
  /** The form that changes it, while it is edited. */
  form?: unknown
  onFold: () => void
}) {
  const several = view.entries.length > 1
  const bots = botsOf(view)
  // one canceled is listed, and not counted
  const counted = view.entries.filter((one) => one.closed?.status !== 'canceled')
  const done = counted.filter((one) => one.state === 'closed').length
  const planned = view.entries.some((one) => one.item?.request)
  return html`<header class="thread-head">
    <h3><button class="thread-name" aria-expanded=${true} onClick=${onFold}>${view.name}</button></h3>
    ${acts}
    ${
      several || planned
        ? html`<div class="thread-facts">
            ${
              bots.length > 1
                ? html`<span class="thread-bots"
                    >${bots.map((bot) => html`<${NamePill} name=${bot} colors=${colors} />`)}</span
                  >`
                : null
            }
            <${RequestPlan} view=${view} />
            ${
              several
                ? html`<span class="thread-done"
                      ><span class="bar" aria-hidden="true"
                        ><span style=${`width: ${counted.length ? (100 * done) / counted.length : 0}%`}></span></span
                      >${t().requests.itemsDone(done, counted.length)}</span
                    ><${Parts} parts=${parts} pictures=${0} />`
                : null
            }
          </div>`
        : null
    }
    ${form}
  </header>`
}

/** The head of the item open in a thread, on its own sheet: its number, its bot, the bot's own title, how far its work is. */
export function ItemHead({
  item,
  quality,
  room,
  now,
  colors
}: {
  item: BotItem
  /** What GitHub last said of its pull requests. */
  quality: readonly PrQuality[]
  /** The group whose room the item was raised in, by name. */
  room: string | null
  now: number
  colors: Colors
}) {
  return html`<${ItemNumber} number=${item.number} /><${NamePill}
      name=${item.bot}
      label=${room ? t().panel.inGroup(item.bot, room) : item.bot}
      colors=${colors}
    />
    <span class="line-name">${item.title}</span>
    <${Stage} item=${item} quality=${quality} now=${now} />`
}

/** How many closed items a card lists before the older ones are asked for. */
const CLOSED_SHOWN = 3

/** Every item of a thread by what it needs, closed ones last: its number, the bot's own title, where it stands, and the way out while it is edited. */
export function ItemList({
  view,
  now,
  colors = {},
  onOpenItem,
  onTakeOut,
  here = null,
  fresh = () => false,
  unsent = () => null,
  older = true,
  onOlder
}: {
  view: ThreadView
  now: number
  colors?: Colors
  onOpenItem: (item: ItemRef) => void
  onTakeOut?: (item: ThreadEntry) => void
  /** The item whose card is open over the list. */
  here?: ItemKey | null
  /** It asks something not read here yet. */
  fresh?: (item: BotItem) => boolean
  /** That an answer given to it did not leave, and why. */
  unsent?: (item: BotItem) => string | null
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
  const label = (one: ThreadEntry) =>
    one.item && unsent(one.item)
      ? one.item.asks.length > 1
        ? t().several.picked
        : t().turn.notSent
      : one.state === 'closed' && one.closed!.status === 'done'
        ? clock(one.closed!.at, now)
        : one.state === 'you' && !one.ready && fresh(one.item!)
          ? t().turn.newQuestions(1, 1)
          : stateLabel(one, now)
  const row = (one: ThreadEntry) => {
    const open = itemKey(one) === here
    const opens = one.item !== null && !open
    return html`<li key=${itemKey(one)} class=${open ? 'here' : one.state === 'closed' ? 'over' : ''}>
      <${ItemNumber} number=${one.number} />
      ${severalBots ? html`<${NamePill} name=${one.bot} colors=${colors} />` : null}
      ${opens ? html`<${OpenItem} item=${one} onOpenItem=${onOpenItem} />` : html`<span class="item-name">${one.title}</span>`}
      ${
        open
          ? html`<span class="turn">${strings.openAbove}</span>`
          : html`<${Turn}
              state=${one.ready ? 'merge' : one.state}
              label=${label(one)}
              small=${true}
              title=${one.item ? unsent(one.item) : null}
            />`
      }
      ${
        onTakeOut
          ? html`<button class="link" onClick=${() => onTakeOut(one)} aria-label=${strings.takeOutItem(one.title)}>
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
  now,
  onOpenItem,
  onAdd,
  onLeaveOut
}: {
  strays: ThreadView['strays']
  now: number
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
              <${Turn}
                state=${asksForYou(item) ? 'you' : item.status === 'in_progress' ? 'working' : item.status}
                label=${asksForYou(item) ? strings.needsAnswer : t().status[item.status]}
                small=${true}
              />
            </p>
            <span class="stray-actions">
              <button class="nudge" aria-label=${strings.addStrayItem(item.title)} onClick=${() => onAdd(item)}>
                ${strings.addStray}
              </button>
              <button
                class="nudge plain"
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
    <${ItemList} view=${view} now=${now} colors=${colors} onOpenItem=${onOpenItem} onTakeOut=${onTakeOut} />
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
  now,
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
  now: number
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
  onUnpin: () => void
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
            <${ThreadLine}
              view=${view}
              item=${null}
              room=${null}
              parts=${lineParts(view, { leaving: false, draft: undefined, fresh: () => false }, now)}
              colors=${colors}
            />
            ${
              view.done
                ? html`<button class="small-button" onClick=${onUnpin} aria-label=${t().focus.clearThread(view.name)}>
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
            now=${now}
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
        html`<button class="chooser-thread" aria-keyshortcuts=${String(at + 1)} onClick=${() => onPick(thread.id)}>
          <span class="k key tabular" aria-hidden="true">${at + 1}</span><span>${thread.name}</span>
        </button>`
    )}
    ${kind === 'pin' ? html`<p class="muted small">${strings.goBack}</p>` : null}
    <button class="link" onClick=${onCancel}>${strings.cancel}</button>
  </div>`
}
