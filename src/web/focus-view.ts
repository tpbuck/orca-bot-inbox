// Focus: the pinned threads on top of the list, each a card with its name, whose turn it is and the item
// that matters most now, then the line the rest folds into. Stateless but for the name being typed.
import { html, useEffect, useRef, useState } from '../vendor/preact.mjs'
import { MAX_NAME, MAX_THREADS, type RestLine, type ThreadEntry, type ThreadView, type TurnState } from '../focus'
import { asksForYou, itemKey, whenLabel } from '../items'
import type { BotItem } from '../protocol'
import { stageStep } from '../request-lines'
import { clock } from '../stall'
import type { Hue } from '../topic'
import { t } from '../i18n'
import { Icon } from './icon'
import { NamePill } from './meta-view'
import { StageStrip, type ItemRef } from './requests-view'
import { mergedLine, moreAsks, moreAsksLabel } from './view'

type Colors = Readonly<Record<string, Hue>>

/** The new items of one bot a card names before it points to the list for the rest. */
const STRAYS_SHOWN = 3

/** Where one item of a thread stands, in a few words. */
function stateLabel(one: Pick<ThreadEntry, 'state' | 'closed' | 'item'>, now: number): string {
  const strings = t().focus
  const labels: Record<TurnState, () => string> = {
    you: () => strings.needsAnswer,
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

/** Whose turn the whole thread is, with what else its other items hold. */
function turnLabel(view: ThreadView, now: number): string {
  const strings = t().focus
  if (view.done) {
    const canceled = view.entries.some((one) => one.closed?.status === 'canceled')
    return (canceled ? strings.allClosed : strings.allDone)(view.entries.length, clock(view.closedAt, now))
  }
  const { shown: item, state } = view
  const turn =
    state === 'sent' && item?.yourAnswer
      ? strings.sentAt(clock(item.yourAnswer.at, now))
      : state === 'waiting' && item?.waitsOn
        ? t().waitsOn(item.waitsOn)
        : stateLabel({ state, closed: null, item }, now)
  return [
    turn,
    state === 'you' && view.needsYou > 1 ? strings.moreAfter(view.needsYou - 1) : null,
    state !== 'unread' && view.unread ? strings.moreUnread(view.unread) : null
  ]
    .filter(Boolean)
    .join(' · ')
}

const Turn = ({ state, label, small = false }: { state: TurnState; label: string; small?: boolean }) =>
  html`<span class=${`turn is-${state}${small ? ' small' : ''}`}
    ><span class="turn-dot"></span><span>${label}</span></span
  >`

/** An item's title as a link-like button that opens its card. */
const OpenItem = ({ item, onOpenItem }: { item: ItemRef & { title: string }; onOpenItem: (item: ItemRef) => void }) =>
  html`<button class="link item-link" onClick=${() => onOpenItem({ bot: item.bot, number: item.number })}>
    ${item.title}
  </button>`

/**
 * What the row of a thread's item says in its card, in place of a listed row's title, ask and badges:
 * the card's name and turn stand above it. The thread's progress shows only while nothing is asked.
 */
export function ThreadRowText({
  view,
  item,
  room,
  expanded,
  now,
  colors
}: {
  view: ThreadView
  item: BotItem
  /** The group whose room the item was raised in, by name. */
  room: string | null
  expanded: boolean
  now: number
  colors: Colors
}) {
  const strings = t()
  const renamed = item.title !== view.name
  const request = view.entries.find((one) => one.item?.request)?.item?.request
  const plan =
    request && view.state !== 'you'
      ? html`<span class="plan"
          ><${StageStrip} stage=${request.stage} step=${stageStep(request.stage)} />${
            request.steps.total
              ? html`<span>${strings.requests.stepsDone(request.steps.done, request.steps.total)}</span>`
              : null
          }</span
        >`
      : null
  if (expanded)
    return html`<span class="title"
        >${
          renamed
            ? html`<span class="number tabular">${item.number}</span>${item.title}`
            : html`<span class="number tabular">${strings.focus.itemNumber(item.number)}</span
                ><span class="visually-hidden">${item.title}</span>`
        }</span
      >
      ${plan ? html`<span class="meta">${plan}</span>` : null}`
  const said = view.state === 'sent' ? item.yourAnswer?.answers.map((answer) => answer.reply).join(' · ') : null
  const merged = mergedLine(item)
  const ask =
    merged || said
      ? [merged, said ? strings.focus.youSaid(said) : null].filter(Boolean).join(' · ')
      : asksForYou(item) && view.state === 'you'
        ? item.question
        : null
  return html`<span class="visually-hidden">${item.title}</span>
    ${ask ? html`<span class="ask clamp3">${ask}</span>` : null}
    ${ask && !said && !merged && moreAsks(item) ? html`<span class="more-asks">${moreAsksLabel(moreAsks(item))}</span>` : null}
    ${renamed ? html`<span class="from">${strings.focus.item(item.title)}</span>` : null}
    <span class="meta"
      ><${NamePill}
        name=${item.bot}
        label=${room ? strings.panel.inGroup(item.bot, room) : item.bot}
        colors=${colors}
      />${plan}</span
    >`
}

/** Every item of a thread, closed ones too: its number, the bot's own title, where it stands, and the way out. */
export function ItemList({
  view,
  now,
  onOpenItem,
  onTakeOut
}: {
  view: ThreadView
  now: number
  onOpenItem: (item: ItemRef) => void
  onTakeOut: (item: ThreadEntry) => void
}) {
  const strings = t().focus
  const severalBots = new Set(view.entries.map((one) => one.bot)).size > 1
  return html`<ul class="thread-items" aria-label=${strings.itemsOf(view.name)}>
    ${view.entries.map(
      (one) =>
        html`<li key=${itemKey(one)}>
          <span class="muted tabular">${one.number}</span>
          <span class="thread-item">
            ${one.item ? html`<${OpenItem} item=${one} onOpenItem=${onOpenItem} />` : html`<span>${one.title}</span>`}
            <span class="thread-item-state"
              ><${Turn} state=${one.state} label=${stateLabel(one, now)} small=${true} />${
                severalBots ? html`<span class="muted">${one.bot}</span>` : null
              }</span
            >
          </span>
          <button
            class="icon-button small"
            onClick=${() => onTakeOut(one)}
            title=${strings.takeOut}
            aria-label=${strings.takeOutItem(one.title)}
          >
            <${Icon} name="cross" size=${12} />
          </button>
        </li>`
    )}
  </ul>`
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
              ${alone ? html`${heading}: ` : null}<${OpenItem} item=${item} onOpenItem=${onOpenItem} />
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

/** The card's name being changed, here only: nothing is written to Orca. An empty name takes the bot's title back. */
export function RenameForm({
  name,
  botTitle,
  onSave,
  onCancel
}: {
  name: string
  botTitle: string
  onSave: (name: string | null) => void
  onCancel: () => void
}) {
  const strings = t().focus
  const [typed, setTyped] = useState(name)
  const input = useRef<HTMLInputElement | null>(null)
  useEffect(() => input.current?.select(), [])
  return html`<div
    class="rename"
    onKeyDown=${(event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing) return
      event.stopPropagation()
      onCancel()
    }}
  >
    <input
      class="own"
      ref=${input}
      type="text"
      maxlength=${MAX_NAME}
      aria-label=${strings.nameOfCard}
      value=${typed}
      onInput=${(event: Event) => setTyped((event.target as HTMLInputElement).value)}
      onKeyDown=${(event: KeyboardEvent) => {
        if (event.key !== 'Enter' || event.isComposing) return
        event.preventDefault()
        onSave(typed)
      }}
    />
    <div class="rename-actions">
      <button class="answer" onClick=${() => onSave(typed)}>${strings.save}</button>
      <button class="quiet" onClick=${onCancel}>${strings.cancel}</button>
      <button class="link" onClick=${() => onSave(null)}>${strings.useBotTitle}</button>
    </div>
    <p class="from">${strings.onlyHere(botTitle)}</p>
  </div>`
}

/** One pinned thread. `row` is the row of the item it shows, drawn as the list draws its own. */
export function ThreadCard({
  view,
  now,
  colors,
  row,
  listOpen,
  renaming,
  onOpen,
  onOpenItem,
  onToggleList,
  onRename,
  onRenamed,
  onUnpin,
  onTakeOut,
  onAdd,
  onLeaveOut
}: {
  view: ThreadView
  now: number
  colors: Colors
  row: unknown
  listOpen: boolean
  renaming: boolean
  /** Unfolds or folds the item the card shows, for a press on the card's head. */
  onOpen: () => void
  onOpenItem: (item: ItemRef) => void
  onToggleList: () => void
  /** Opens the name's form. */
  onRename: () => void
  /** The name given, null for the bot's title; undefined when it stays as it was. */
  onRenamed: (name?: string | null) => void
  onUnpin: () => void
  onTakeOut: (item: ThreadEntry) => void
  onAdd: (item: BotItem) => void
  onLeaveOut: (item: BotItem) => void
}) {
  const strings = t().focus
  // the name and the turn open the item as a listed row's title does, for the pointer; the row under them does for the
  // keyboard. The buttons beside them are not part of what is pressed: one that redraws the card would press it too
  const opens = row ? { class: 'opens', onClick: onOpen } : {}
  return html`<li class=${`thread${view.done ? ' closed' : ''}`} data-thread=${view.id}>
    <div class="thread-head">
      <div class="f-top">
        ${
          renaming
            ? html`<${RenameForm}
                name=${view.name}
                botTitle=${view.botTitle}
                onSave=${onRenamed}
                onCancel=${() => onRenamed()}
              />`
            : html`<span class="f-name"
                  ><span ...${opens} class=${`f-title ${opens.class ?? ''}`.trim()}>${view.name}</span
                  ><button
                    class="icon-button small pencil"
                    onClick=${onRename}
                    title=${strings.rename}
                    aria-label=${strings.renameThread(view.name)}
                  >
                    <${Icon} name="pencil" size=${12} /></button
                ></span>
                ${view.activityAt === null ? null : html`<span class="age tabular">${whenLabel(view.activityAt, now)}</span>`}`
        }
        ${
          view.done
            ? html`<button class="nudge" onClick=${onUnpin} aria-label=${strings.clearThread(view.name)}>
                ${strings.clear}
              </button>`
            : html`<button
                class="icon-button small pinned"
                onClick=${onUnpin}
                title=${strings.unpin}
                aria-label=${strings.unpinThread(view.name)}
              >
                <${Icon} name="pin" size=${14} />
              </button>`
        }
      </div>
      <div class="f-turn">
        <span ...${opens}><${Turn} state=${view.state} label=${turnLabel(view, now)} /></span>
        <button class="items-toggle" aria-expanded=${listOpen} onClick=${onToggleList}>
          <span class="chevron"><${Icon} name="chevron" size=${11} /></span>${strings.items(view.entries.length)}
        </button>
      </div>
    </div>
    ${
      row
        ? html`<ul class="rows">
            ${row}
          </ul>`
        : html`<p class="f-bots">
            ${[...new Set(view.entries.map((one) => one.bot))].map((bot) => html`<${NamePill} name=${bot} colors=${colors} />`)}
          </p>`
    }
    <${Strays} strays=${view.strays} now=${now} onOpenItem=${onOpenItem} onAdd=${onAdd} onLeaveOut=${onLeaveOut} />
    ${listOpen ? html`<${ItemList} view=${view} now=${now} onOpenItem=${onOpenItem} onTakeOut=${onTakeOut} />` : null}
  </li>`
}

/** What a press on a row's plus or pin still has to ask: the thread to add to, or the one to replace. */
export type Choosing = 'add' | 'pin'

/** On every row outside the threads: a plus to add it to one, once there is one, and a pin to start one from it. */
export function RowActs({
  title,
  threads,
  choosing,
  onAdd,
  onPin
}: {
  title: string
  /** How many threads are pinned. */
  threads: number
  choosing: Choosing | null
  onAdd: () => void
  onPin: () => void
}) {
  const strings = t().focus
  const act = (kind: Choosing, asks: boolean, tip: string, label: string, onPress: () => void) =>
    html`<button
      class=${`row-act${choosing === kind ? ' on' : ''}`}
      title=${tip}
      aria-label=${label}
      aria-expanded=${asks ? choosing === kind : undefined}
      onClick=${onPress}
    >
      <${Icon} name=${kind === 'add' ? 'plus' : 'pin'} size=${kind === 'add' ? 14 : 13} />
    </button>`
  return html`<span class="row-acts">
    ${threads ? act('add', threads > 1, strings.add, strings.addItem(title), onAdd) : null}
    ${act('pin', threads >= MAX_THREADS, strings.pin, strings.pinItem(title), onPin)}
  </span>`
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

/** The line the items in no thread fold into: how many, how many are new, and by name what can't wait. */
export function RestSummary({
  line,
  open,
  onToggle,
  onOpenItem
}: {
  line: RestLine
  open: boolean
  onToggle: () => void
  onOpenItem: (item: ItemRef) => void
}) {
  const strings = t().focus
  const words = [
    line.needsYou ? strings.needYou(line.needsYou) : null,
    line.snoozed ? t().panel.snoozedCount(line.snoozed) : null
  ].filter(Boolean)
  return html`<div class="rest-line">
    <button class="rest-main" aria-expanded=${open} onClick=${onToggle}>
      <span class="chevron"><${Icon} name="chevron" size=${13} /></span>
      <span class="rest-count">${strings.others(line.count)}</span>
      ${words.length ? html`<span class="muted">${words.join(' · ')}</span>` : null}
      ${line.fresh && !open ? html`<span class="rest-new">${strings.fresh(line.fresh)}</span>` : null}
    </button>
    ${
      line.dues.length && !open
        ? html`<div class="rest-dues">
            ${line.dues.map(
              (item) =>
                html`<button
                  class=${`rest-due${item.deadline!.overdue ? ' late' : ''}`}
                  key=${itemKey(item)}
                  onClick=${() => onOpenItem({ bot: item.bot, number: item.number })}
                >
                  <b>${item.deadline!.overdue ? item.deadline!.label : strings.dueToday}:</b> ${item.title}
                </button>`
            )}
            ${line.moreDues ? html`<p class="muted">${strings.moreDues(line.moreDues)}</p>` : null}
          </div>`
        : null
    }
  </div>`
}
