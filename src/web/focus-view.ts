// Focus: the pinned threads by whose turn it is, each a line that opens into its card, then the line the
// rest folds into. Stateless: the panel keeps what is open and typed.
import { html } from '../vendor/preact.mjs'
import { MAX_NAME, MAX_THREADS, isYourTurn, type ThreadEntry, type ThreadView, type TurnState } from '../focus'
import { asksForYou, itemKey } from '../items'
import type { BotItem } from '../protocol'
import { stageStep } from '../request-lines'
import { clock } from '../stall'
import type { Hue } from '../topic'
import { t } from '../i18n'
import { Icon } from './icon'
import { ItemNumber, NamePill, PictureMark } from './meta-view'
import { StageStrip, type ItemRef } from './requests-view'
import { begun, progressOf, type Draft } from './drafts'
import { mergedLine } from './view'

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
export type LinePart = { text: string; tone: 'need' | 'go' | null }

/** Where a thread stands, in the few words its line has room for. */
export function lineParts(
  view: ThreadView,
  held: {
    leaving: boolean
    draft: Draft | undefined
    ready: (item: BotItem) => boolean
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
  // a question that only asks for its merge is not counted beside it
  const asks = view.entries.filter((one) => one.state === 'you' && !held.ready(one.item!))
  const count = (list: ThreadEntry[]) => list.reduce((sum, one) => sum + 1 + one.item!.moreQuestions, 0)
  const questions = count(asks)
  const unread = count(asks.filter((one) => held.fresh(one.item!)))
  if (view.state === 'you' && begun(draft)) {
    const { answered, of } = progressOf(draft)
    if (draft.question !== null)
      return [
        need(!answered ? strings.begun : answered < of ? strings.answered(answered, of) : strings.notSent),
        ...(unread ? [need(strings.newQuestions(unread, unread))] : [])
      ]
  }
  const fresh = view.strays.reduce((sum, one) => sum + one.items.length, 0)
  const parts = [
    questions ? need(unread ? strings.newQuestions(unread, questions) : strings.questions(questions)) : null,
    view.ready ? { text: strings.ready, tone: 'go' as const } : null,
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

const Turn = ({ state, label, small = false }: { state: TurnState | 'merge'; label: string; small?: boolean }) =>
  html`<span class=${`turn is-${state}${small ? ' small' : ''}`}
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
    ><${PictureMark} count=${pictures} />${parts.map(
      (part) =>
        html`<span class=${part.tone ?? ''}
          >${part.tone === 'go' ? html`<${Icon} name="prMerged" size=${13} />` : null}${part.text}</span
        >`
    )}</span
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

/** What stands under the head of an open thread: the item's own title when the thread is called otherwise, and its progress. */
export function ThreadNote({ view, item }: { view: ThreadView; item: BotItem }) {
  const strings = t()
  const request = view.entries.find((one) => one.item?.request)?.item?.request
  const titled = item.title !== view.name
  if (!titled && !request) return null
  return html`<p class="from thread-note">
    ${titled ? html`<span>${strings.focus.item(`${item.number} ${item.title}`)}</span>` : null}
    ${
      request
        ? html`<span class="plan"
            ><${StageStrip} stage=${request.stage} step=${stageStep(request.stage)} />${
              request.steps.total
                ? html`<span>${strings.requests.stepsDone(request.steps.done, request.steps.total)}</span>`
                : null
            }</span
          >`
        : null
    }
  </p>`
}

/** Every item of a thread, closed ones too: its number, the bot's own title, where it stands, and the way out while it is edited. */
export function ItemList({
  view,
  now,
  onOpenItem,
  onTakeOut
}: {
  view: ThreadView
  now: number
  onOpenItem: (item: ItemRef) => void
  onTakeOut?: (item: ThreadEntry) => void
}) {
  const strings = t().focus
  const severalBots = botsOf(view).length > 1
  return html`<ul class="thread-items" aria-label=${strings.itemsOf(view.name)}>
    ${view.entries.map(
      (one) =>
        html`<li key=${itemKey(one)}>
          <${ItemNumber} number=${one.number} />
          <span class="thread-item">
            ${one.item ? html`<${OpenItem} item=${one} onOpenItem=${onOpenItem} />` : html`<span>${one.title}</span>`}
            <span class="thread-item-state"
              ><${Turn} state=${one.ready ? 'merge' : one.state} label=${stateLabel(one, now)} small=${true} />${
                severalBots ? html`<span class="muted">${one.bot}</span>` : null
              }</span
            >
          </span>
          ${
            onTakeOut
              ? html`<button class="link" onClick=${() => onTakeOut(one)} aria-label=${strings.takeOutItem(one.title)}>
                  ${t().turn.takeOut}
                </button>`
              : null
          }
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
    <${ItemList} view=${view} now=${now} onOpenItem=${onOpenItem} onTakeOut=${onTakeOut} />
    <div class="edit-actions">
      <button class="small-button" onClick=${onAddItem}><${Icon} name="plus" size=${12} />${t().turn.addItem}</button>
      <button class="small-button" onClick=${onUnpin} aria-label=${strings.unpinThread(view.name)}>
        <${Icon} name="pin" size=${12} />${strings.unpin}
      </button>
    </div>
  </div>`
}

/**
 * One pinned thread: a line, or its open card. `row` is the row of the item it shows, drawn as the list
 * draws its own; without one, the line stands alone.
 */
export function ThreadCard({
  view,
  now,
  colors,
  row,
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
  return html`<li class=${`thread ${state}${open ? ' open' : ''}`} data-thread=${view.id}>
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
              parts=${lineParts(view, { leaving: false, draft: undefined, ready: () => false, fresh: () => false }, now)}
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
    ${open && !editing && view.entries.length > 1 ? html`<${ItemList} view=${view} now=${now} onOpenItem=${onOpenItem} />` : null}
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

/** The bots' threads in one line, while something else has their place: how many, and what would wait on a look. */
export function BotsLine({ views, onShow }: { views: readonly ThreadView[]; onShow: () => void }) {
  const strings = t().turn
  const stalled = views.filter((view) => view.entries.some((one) => one.state === 'stalled')).length
  const fresh = views.reduce((sum, view) => sum + view.strays.reduce((all, one) => all + one.items.length, 0), 0)
  return html`<p class="bots-line">
    <span>${strings.bots}: ${strings.threads(views.length)}</span>
    ${stalled ? html`<span class="need">${strings.stalled(stalled)}</span>` : null}
    ${fresh ? html`<span class="need">${strings.newItems(fresh)}</span>` : null}
    <button class="link" onClick=${onShow}>${strings.show}</button>
  </p>`
}

/** What a press on a row's plus or pin still has to ask: the thread to add to, or the one to replace. */
export type Choosing = 'add' | 'pin'

/** For an item outside the threads: a plus to add it to one, once there is one, and a pin to start one from it. */
export function RowActs({
  title,
  threads,
  choosing,
  named = false,
  onAdd,
  onPin
}: {
  title: string
  /** How many threads are pinned. */
  threads: number
  choosing: Choosing | null
  /** In words, at the end of the item's card; else as icons on its row. */
  named?: boolean
  onAdd: () => void
  onPin: () => void
}) {
  const strings = t().focus
  const act = (kind: Choosing, asks: boolean, tip: string, label: string, onPress: () => void) =>
    html`<button
      class=${`${named ? 'act' : 'row-act'}${choosing === kind ? ' on' : ''}`}
      title=${named ? undefined : tip}
      aria-label=${named ? undefined : label}
      aria-expanded=${asks ? choosing === kind : undefined}
      onClick=${onPress}
    >
      <${Icon} name=${kind === 'add' ? 'plus' : 'pin'} size=${kind === 'add' ? 14 : 13} />${named ? tip : null}
    </button>`
  const acts = html`${threads ? act('add', threads > 1, strings.add, strings.addItem(title), onAdd) : null}
  ${act('pin', threads >= MAX_THREADS, strings.pin, strings.pinItem(title), onPin)}`
  return named ? acts : html`<span class="row-acts">${acts}</span>`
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
