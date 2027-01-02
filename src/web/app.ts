// The panel: a header with the Inbox and Requests switch, then the pinned threads, those that wait on the person first, and the list of
// everything else under them, all in one column. One item is open at a time; it stands whole at the right
// where there is room, else under its row. What is open, picked and typed is kept in the plugin's store: Orca closes this page whenever its sidebar is collapsed.
import { html, useEffect, useMemo, useRef, useState } from '../vendor/preact.mjs'
import { asksForYou, asOf, findItem, isSilent, isSnoozed, itemKey, waitsForYou, type ItemKey } from '../items'
import { t } from '../i18n'
import type { QuestionFile } from '../files'
import type { Board, BotItem, FocusRequest, PrQuality, ThreadChange } from '../protocol'
import { detailsAfterBoardRead, detailsReading, detailsUnread, type DetailState } from './details'
import { afterAnswer, foldsOnAnswer } from './answering'
import { failedChecks } from '../factory'
import { plainText } from '../detail'
import { Detail, type EvidenceHere, type MergeActions, type QuickState } from './card-view'
import {
  afterMerge,
  asksOn,
  begun,
  carried,
  detailFor,
  detailWith,
  lastWins,
  leftAfter,
  progressOf,
  sentOn,
  standingOf,
  startDraft,
  stayingOn,
  unsentWords,
  type Answer,
  type Draft
} from './drafts'
import { ItemAtRight, questionOf, questionOfFile } from './evidence-view'
import { NO_PLACE, folded, mergedPlace, opened, placeFrom, roomOf, type Place, type Spot } from './layout'
import { NO_FILTER, filterName, isOn, listOf, type Filter } from './list'
import { FilterBar, ItemsList, LineActs, ListLine } from './list-view'
import { NudgeButton, nudgeAbout, StallLine, type NudgeState } from './meta-view'
import { itemLabel, threadLabel, type Held, type TurnLabel } from './turn-label'
import { StatusLine, StatusPanel } from './status-view'
import { closeConfirms, isMerging, nextMerge, requestMerge, type MergeEntry, type MergeStep } from './merge-view'
import { prRef, readyCount, readyPrs, type MergeablePr } from '../merge'
import { prKey } from '../quality'
import { ViewSwitch, type Tab } from './nav-view'
import { changedDrafts, stillKept, type DraftNote } from './draft-notes'
import { LargePictures, type Large } from './marks-view'
import { asSent } from './notes-state'
import { ClosedNotes, noteField, type NotesHere } from './notes-view'
import { useNotes } from './use-notes'
import { useNotesKeyboard } from './notes-keyboard'
import { Icon } from './icon'
import { followBoard } from './live-updates'
import type { BoxFolds } from './questions-view'
import { readNotice } from './read-notice'
import { isFresh as isFreshAsk, markSeen as markRead, seenFrom, type Seen } from './seen'
import { answerField, isInField, useKeyboard } from './keyboard'
import { isTypedIn, itemAround, keyOf, keyRows, openCard } from './keys'
import { newerOf, stillIn, type OpenFile } from './files-view'
import { useAimedPresses, useAtHand, useOnePress, useReadFirst, useSettledKeys } from './at-hand'
import { listViewTop, useSideKeys } from './sides'
import { useSteadyCards } from './steady'
import { useCutLabels } from './cut-labels'
import { useDrafts } from './use-drafts'
import { cut, KEPT, named, ToldBar, type Undo } from './told-view'
import {
  GROUPS,
  MAX_THREADS,
  groupOf,
  inTurn,
  isYourTurn,
  itemOnCard,
  mergesOf,
  needsYouNow,
  readyOn,
  threadView,
  type GroupKind,
  type ThreadEntry,
  type ThreadView
} from '../focus'
import {
  EditButton,
  EditThread,
  RowActs,
  ThreadCard,
  ThreadChooser,
  ThreadLine,
  ThreadHead,
  Strays,
  ItemHead,
  ItemList,
  inParts,
  type Choosing
} from './focus-view'
import { UNDO_MS, type Note } from '../notes'
import { ANSWER_WAIT_MS } from '../time-limits'
import { buildRequests } from '../request'
import { RequestsList, type ItemRef } from './requests-view'
import type { Hue } from '../topic'
import { askOf, machineStallsOf, snoozeChoices, statusView, waitsOnYou, standingText } from './view'

const REFRESH_EVERY_MS = 3 * 60_000
/** For how long another open panel takes an answer to be on its way: past the time to take it back, and once it leaves. */
const LATE_MS = 3_000
const LEAVING_MS = ANSWER_WAIT_MS + LATE_MS
/** How long after its item could not be read again an open card waits for the next list: as often as the worker reads one. */
const UNREAD_AGAIN_MS = 45_000
/** How often the counts and ages follow the clock while nothing is read. */
const CLOCK_EVERY_MS = 30_000
const SEEN_KEY = 'seen'
const TAB_KEY = 'tab'
const PLACE_KEY = 'place'
/** How long a thread's card says an answer was sent before it goes on to the thread's next question. */
const SENT_SHOWN_MS = 5_000
/** Several calls to GitHub, a message, and maybe another merge before this one: the longest Orca waits. */
const MERGE_TIMEOUT_MS = 120_000
/** How long the panel says what was just done. */
const SAID_MS = 6_000
const FIRST_READ_RETRIES = 3
/** How long the keyboard is on a row before its item shows at the right. */
const REST_MS = 150
const RETRY_AFTER_MS = 3_000

const rowId = (item: BotItem) => `item-${itemKey(item)}`

/** What the card of an item is drawn with, in its row or at the right. */
type CardProps = {
  item: BotItem
  /** The group whose room the item was raised in, by name. */
  room: string | null
  now: number
  detail: DetailState | undefined
  openNote: string | null
  /** That the chat could not be opened. */
  chatNote: string | null
  folds: { open: FocusRequest['open']; seq: number } | null
  snoozedHere: boolean
  /** What the item's pull requests do to the code health counts. */
  quality: PrQuality[]
  quick: QuickState | undefined
  answers: Answer[] | undefined
  onOpenChat: () => void
  onSnooze: (until: number | null) => void
  onAnswer: (answers: Answer[], question: string | null) => void
  onUndo: () => void
  onFold: () => void
  boxFolds: BoxFolds | undefined
  draft: Draft | undefined
  /** What was written or picked last is not stored. */
  unsaved: boolean
  onDraft: (draft: Draft | null) => void
  evidence: EvidenceHere
  nudge: NudgeState | undefined
  onNudge: (event: MouseEvent) => void
  merge: MergeActions
  /** The notes put on its pictures. */
  notes: NotesHere
}

/** The card of an item: that its bot is silent, then what it asks and is answered with. */
function OpenCard({
  now,
  detail,
  folds,
  nudge,
  onNudge,
  ...card
}: CardProps & {
  /** What the end of the card offers beside, and that the item takes nothing any more. */
  foot?: unknown
  closed?: boolean
}) {
  const { item } = card
  return html`${
      item.stalled ? html`<${StallLine} item=${item} now=${now} nudge=${nudge} onNudge=${onNudge} />` : null
    }<${Detail} key=${`${itemKey(item)} ${folds?.seq ?? 0}`} state=${detail} folds=${folds?.open ?? []} ...${card} />`
}

export function Row({
  thread = null,
  group = null,
  order,
  acts = null,
  expanded,
  here = false,
  apart,
  fresh,
  label,
  unsent,
  answeredAs,
  onToggle,
  colors,
  ...card
}: CardProps & {
  /** The pinned thread whose card this row is in: the card says its name and turn, the row the rest. */
  thread?: ThreadView | null
  /** The group of the list this row is in. */
  group?: GroupKind | null
  /** What orders this row among the others, as it is drawn now. */
  order?: string | undefined
  /** What takes an answer back; on an open card also what changes its thread, or pins the item. */
  acts?: unknown
  /** Its card is open in it. */
  expanded: boolean
  /** Its item is open at the right. */
  here?: boolean
  /** An open item stands at the right, apart from its row. */
  apart: boolean
  fresh: boolean
  /** Who has to act on the item, or on the thread whose row this is, and what for. */
  label: TurnLabel
  /** That an answer given to it did not leave, and why. */
  unsent: string | null
  /** The item as it was answered, while the answer is on its way and its bot asks something else: the row says that. */
  answeredAs: BotItem | null
  onToggle: (event: MouseEvent) => void
  /** The colours the Bot colors setting chooses, by name in lower case. */
  colors: Readonly<Record<string, Hue>>
}) {
  const { item, room, now, quality } = card
  // open in a thread of several, or of another name, it is a sheet on the ground of the thread, under the head of that
  const sheet = thread !== null && expanded && inParts(thread, item)
  const said = (!expanded && answeredAs) || item
  const ask = askOf(said, now)
  return html`<li id=${rowId(item)} class=${expanded ? 'expanded' : here ? 'here' : ''}>
    <button
      class="item"
      data-key=${itemKey(item)}
      data-asks=${item.questionId ?? undefined}
      data-order=${order}
      data-aimed=${thread ? undefined : 'open'}
      aria-expanded=${here ? undefined : expanded}
      aria-current=${here ? 'true' : undefined}
      title=${`${item.number} ${said.title}${ask ? `\n${ask}` : ''}`}
      onClick=${onToggle}
    >
      ${
        sheet
          ? html`<${ItemHead} item=${item} quality=${quality} room=${room} label=${label} colors=${colors} />`
          : thread
            ? html`<${ThreadLine} view=${thread} item=${item} room=${room} label=${label} colors=${colors} />`
            : html`<${ListLine}
                item=${said}
                group=${group}
                fresh=${fresh && said === item}
                expanded=${expanded}
                unsent=${unsent}
                failed=${failedChecks(item, quality)}
                room=${room}
                label=${label}
                apart=${apart}
                now=${now}
                colors=${colors}
              />`
      }
    </button>
    ${group && expanded ? null : acts} ${expanded ? html`<${OpenCard} ...${card} foot=${group ? acts : null} />` : null}
  </li>`
}

type RowActions = {
  fresh: (item: BotItem) => boolean
  labelOf: (item: BotItem) => TurnLabel
  labelOfThread: (view: ThreadView) => TurnLabel
  quick: (item: BotItem) => QuickState | undefined
  unsent: (item: BotItem) => string | null
  answers: (item: BotItem) => Answer[] | undefined
  answeredAs: (item: BotItem) => BotItem | null
  onAnswer: (item: BotItem, answers: Answer[], question: string | null) => void
  onUndo: (item: BotItem) => void
  onFold: () => void
  boxFolds: BoxFolds | undefined
  isOpen: (item: BotItem) => boolean
  /** The open item stands at the right, apart from its row. */
  apart: boolean
  draft: (item: BotItem) => Draft | undefined
  /** What was written or picked last in the cards is not stored. */
  draftsUnsaved: boolean
  onDraft: (item: BotItem, draft: Draft | null) => void
  evidence: (item: BotItem) => EvidenceHere
  details: Record<ItemKey, DetailState>
  openNote: (item: BotItem) => string | null
  chatNote: (item: BotItem) => string | null
  foldsOpen: { key: ItemKey; open: FocusRequest['open']; seq: number } | null
  onToggle: (item: BotItem, event: MouseEvent) => void
  /** What orders a row among the others, as it is drawn now (keyboard.ts). */
  order: (item: BotItem, thread: ThreadView | null) => string | undefined
  /** Makes a press act only on what the pointer was moved on (at-hand.ts). */
  atHand: ReturnType<typeof useAtHand>
  onOpenChat: (item: BotItem) => void
  onSnooze: (item: BotItem, until: number | null) => void
  nudge: (item: BotItem) => NudgeState | undefined
  onNudge: (item: BotItem) => void
  merges: (item: BotItem) => MergeEntry[]
  isMergeAnswer: (item: BotItem) => boolean
  notes: (item: BotItem) => NotesHere
  onMerge: (item: BotItem, pr: MergeablePr, step: MergeStep) => void
  /** The buttons of a row; what pins an item of the list is also in words at the end of its card. */
  acts: (item: BotItem, thread: ThreadView | null, isAtRight?: boolean) => unknown
}

/** The group whose room the item was raised in, by name. */
const roomNameOf = (item: BotItem, board: Board): string | null =>
  board.groups.find((entry) => entry.id === item.groupId)?.name ?? null

/** What the panel holds for the card of an item. */
const cardProps = (item: BotItem, board: Board, actions: RowActions): CardProps => ({
  item,
  room: roomNameOf(item, board),
  now: board.loadedAt,
  detail: actions.details[itemKey(item)],
  openNote: actions.openNote(item),
  chatNote: actions.chatNote(item),
  folds: actions.foldsOpen?.key === itemKey(item) ? actions.foldsOpen : null,
  snoozedHere: board.snoozedHere.includes(itemKey(item)),
  quality: board.quality[itemKey(item)] ?? [],
  quick: actions.quick(item),
  answers: actions.answers(item),
  onOpenChat: () => actions.onOpenChat(item),
  onSnooze: (until) => actions.onSnooze(item, until),
  onAnswer: (answers, question) => actions.onAnswer(item, answers, question),
  onUndo: () => actions.onUndo(item),
  onFold: actions.onFold,
  boxFolds: actions.boxFolds,
  draft: actions.draft(item),
  unsaved: actions.draftsUnsaved,
  onDraft: (draft) => actions.onDraft(item, draft),
  evidence: actions.evidence(item),
  nudge: actions.nudge(item),
  onNudge: actions.atHand(() => actions.onNudge(item)),
  merge: {
    entries: actions.merges(item),
    isAnswer: actions.isMergeAnswer(item),
    onStep: (pr, step) => actions.onMerge(item, pr, step)
  },
  notes: actions.notes(item)
})

/** An item's row with what the panel holds for it, listed or in the card of its thread. */
function rowOf(
  item: BotItem,
  board: Board,
  actions: RowActions,
  thread: ThreadView | null,
  group: GroupKind | null = null
) {
  const open = actions.isOpen(item)
  const expanded = open && !actions.apart
  const toggle = (event: MouseEvent) => actions.onToggle(item, event)
  // a card's row stays the same one as the thread goes on to its next item, so the keyboard stays on it
  return html`<${Row}
    key=${thread ? undefined : itemKey(item)}
    ...${cardProps(item, board, actions)}
    thread=${thread}
    group=${group}
    order=${actions.order(item, thread)}
    acts=${actions.acts(item, thread)}
    colors=${board.colors}
    expanded=${expanded}
    here=${open && actions.apart}
    apart=${actions.apart}
    fresh=${actions.fresh(item)}
    label=${thread && !(expanded && inParts(thread, item)) ? actions.labelOfThread(thread) : actions.labelOf(item)}
    unsent=${actions.unsent(item)}
    answeredAs=${actions.answeredAs(item)}
    onToggle=${thread ? (event: MouseEvent) => actions.atHand(() => toggle(event))(event) : toggle}
  />`
}

/**
 * A value kept in the plugin's store: read once, with what changed here meanwhile over it, then written as it changes.
 * Without the store it is only kept while the page is open. The third part says it was read, or can't be.
 */
function useStored<Value>(
  key: string,
  none: Value,
  read: (stored: unknown) => Value,
  merge: (stored: Value, now: Value) => Value
) {
  const [value, setValue] = useState<Value>(none)
  const [state, setState] = useState<'loading' | 'ready' | 'unavailable'>('loading')
  const save = useRef(lastWins((next: string) => orca.host.call('storage.set', { key, value: JSON.parse(next) })))
  useEffect(() => {
    orca.host.call('storage.get', { key }).then(
      (stored) => {
        setValue((now) => merge(read(stored.value), now))
        setState('ready')
      },
      () => setState('unavailable')
    )
  }, [])
  const kept = useRef<string | null>(null)
  useEffect(() => {
    if (state !== 'ready') return
    const next = JSON.stringify(value)
    // what was just read is there already
    if (kept.current !== null && kept.current !== next) save.current(next)
    kept.current = next
  }, [value, state])
  return [value, setValue, state !== 'loading'] as const
}

/** An answer on its way: the question it is for, and the item as the board had it when it was given. */
type Leaving = { state: QuickState; answers: Answer[]; question: string | null; item: BotItem }

/** An item's row button, which the keyboard moves between. */
const rowButton = (item: BotItem) =>
  document.querySelector<HTMLButtonElement>(`button.item[data-key="${CSS.escape(itemKey(item))}"]`)

/** An element of an open card by what names it there, and what the card asked then: the same one drawn anew. */
type InCard = { by: string; name: string; asked: string | null; caret: [number, number] | null }
const askedAround = (element: Element) => element.closest('[data-asked]')?.getAttribute('data-asked') ?? null
/** Where the keyboard is in the card of the item; null outside it, and on what has no name. */
function keyboardIn(item: BotItem): InCard | null {
  const on = document.activeElement as (HTMLElement & Partial<HTMLTextAreaElement>) | null
  const by = ['data-field', 'data-aimed'].find((name) => on?.matches(`[${name}]`))
  if (!on || !by || !on.closest('.detail') || keyOf(itemAround(on)) !== itemKey(item)) return null
  const caret =
    typeof on.selectionStart === 'number' ? ([on.selectionStart, on.selectionEnd!] as [number, number]) : null
  return { by, name: on.getAttribute(by)!, asked: askedAround(on), caret }
}
function findIn(item: BotItem, { by, name, asked, caret }: InCard): HTMLElement | null {
  const card = keyOf(openCard()) === itemKey(item) ? openCard() : null
  const found = [...(card?.querySelectorAll<HTMLElement>(`[${by}]`) ?? [])].find(
    (one) => one.getAttribute(by) === name && askedAround(one) === asked
  )
  if (found && caret) Object.assign(found, { selectionStart: caret[0], selectionEnd: caret[1] })
  return found ?? null
}

const numberIn = (key: string) => key.slice(key.lastIndexOf('#') + 1)
/** Every row that can be seen, top to bottom. */
const drawnRows = () => [...document.querySelectorAll<HTMLButtonElement>('button.item[data-key]')]
/** Whether the middle of it can be seen, under what stays at the top of the panel. */
const isInView = (element: Element) => {
  // what stands over the list may have a scroll of its own
  const standing = element.closest('.standing')?.getBoundingClientRect()
  const from = standing?.top ?? listViewTop()
  const { top, bottom } = element.getBoundingClientRect()
  const middle = (top + bottom) / 2
  return middle >= from && middle <= (standing?.bottom ?? globalThis.innerHeight)
}
/** Where the keyboard goes in the list: its first row, else the list itself. */
const listStart = () =>
  document.querySelector<HTMLElement>('.items-list .item') ?? document.querySelector<HTMLElement>('.items-list')

/** A file that is open, of which item and for which question, and where the keyboard was before. */
type OpenedFile = {
  item: BotItem
  file: QuestionFile
  question: Note['question'] | null
  from: HTMLElement | null
  /** How much room the panel had then: unless it is marked it closes as that changes. */
  room: string
  marking: boolean
}

export function App() {
  /** The changes of a thread that a press asked for and that are not drawn yet. */
  const asked = useRef(0)
  /** The pointer rests on the pinned threads. */
  const pointerOn = useRef(false)
  /** A button of the mouse, or a finger, is down anywhere: what it is pressed on must not move before it is let go. */
  const pressing = useRef(false)
  /** The threads in the order they were last drawn; none while that was made from a board not read in full. */
  const drawnOrder = useRef<string[]>([])
  /** They were drawn in the order before, for a hand that was on them. */
  const orderHeld = useRef(false)
  /** The item that each thread's row was about when its card was last folded: the one a card is opened from. */
  const foldedOn = useRef(new Map<string, ItemKey>())
  /** Whose turn each thread was as it took its place in that order. */
  const drawnTurns = useRef(new Map<string, string>())
  // before the open card is held: what it leaves out changes how high a row is
  useCutLabels()
  const [room, setRoom] = useState(() => roomOf(globalThis.innerWidth ?? 0))
  useEffect(() => {
    const measure = () => setRoom(roomOf(globalThis.innerWidth))
    globalThis.addEventListener('resize', measure)
    return () => globalThis.removeEventListener('resize', measure)
  }, [])
  /** The open item stands at the right, apart from its row. */
  const wide = room === 'wide'
  const holdCards = useSteadyCards(asked, room)
  const atHand = useAtHand('li, .open-item .stallbar')
  // first: a press it keeps is none for the others
  const onePress = useOnePress(UNDO_MS)
  const { setsAside, foldsMerged } = useAimedPresses()
  /** The new questions of threads out of sight beside an open card, in words. */
  const [asksAway, setAsksAway] = useState<string | null>(null)
  /** Brings the first of them into view. */
  const showAway = useRef(() => {})
  const lookAway = useRef(() => {})
  useNotesKeyboard()
  /** That the keyboard went on to another item by itself, in words, until the person goes on from there. */
  const [keyboardWent, setKeyboardWent] = useState<{ said: string; why: string } | null>(null)
  /** A key did nothing there: the header says why, for as long as the next one would do nothing. */
  const [keyKept, setKeyKept] = useState(false)
  const keyboard = useKeyboard(asked, (given) => {
    setKeyboardWent(given && wentOn(given))
    setKeyKept(false)
  })
  const oneKey = useSettledKeys(keyboard.isGiven, () => setKeyKept(true))
  /** A press or a key folds or opens a card by an answer or its Undo: twice, it does no more than once. */
  const onlyOnce = (folded?: BotItem) => {
    onePress(folded && rowId(folded))
    oneKey()
  }
  const [board, setBoard] = useState<Board | null>(null)
  // time goes by between two reads, and a saved board may be days old: what counts by age or snooze goes by the clock
  const now = Date.now()
  const live = board && { ...board, loadedAt: now }
  /** What each item was last called: one that closed is still to be named. */
  const names = useRef(new Map<string, string>())
  for (const item of board?.items ?? []) names.current.set(itemKey(item), `${item.number}, ${item.title}`)
  const wentOn = ({ from, to }: { from: string; to: string }) => {
    const nameOf = (key: string) => names.current.get(key) ?? ''
    const isOver = !latest.current.board?.items.some((one) => itemKey(one) === from)
    return {
      said: t().panel.keyboardWent(isOver ? nameOf(from) : null, nameOf(to)),
      why: t().told.keyKept(numberIn(from), numberIn(to), isOver)
    }
  }
  const [, tick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => tick((count) => count + 1), CLOCK_EVERY_MS)
    return () => clearInterval(timer)
  }, [])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [snoozedOpen, setSnoozedOpen] = useState(false)
  // the list of items, or the requests they belong to; remembered in the plugin's store
  const [tab, setTab] = useState<Tab>('inbox')
  useEffect(() => {
    orca.host.call('storage.get', { key: TAB_KEY }).then(
      (stored) => setTab(stored.value === 'requests' ? 'requests' : 'inbox'),
      () => undefined
    )
  }, [])
  function switchTab(next: Tab): void {
    setTab(next)
    void orca.host.call('storage.set', { key: TAB_KEY, value: next }).catch(() => undefined)
  }
  const [unfoldedRequests, setUnfoldedRequests] = useState<string[]>([])
  const [releasedOpen, setReleasedOpen] = useState(false)
  // the status line opens on its checks; a project shows every count only when asked
  const [statusOpen, setStatusOpen] = useState(false)
  const [allCounts, setAllCounts] = useState<string[]>([])
  /** An item a request or a check names, shown unfolded in the list, the way another surface asks for one. */
  function showInInbox(item: ItemRef): void {
    switchTab('inbox')
    setFocus(item)
  }
  const [choosing, setChoosing] = useState<{ key: ItemKey; kind: Choosing } | null>(null)
  const [answering, setAnswering] = useState<ItemKey[]>([])
  /** The threads whose older closed items show. */
  const [olderIn, setOlderIn] = useState<string[]>([])
  const [threadError, setThreadError] = useState<string | null>(null)
  // where the person is in the panel, and what they have begun to answer: read back when the page opens again
  const [place, setPlace, placeRead] = useStored<Place>(PLACE_KEY, NO_PLACE, placeFrom, mergedPlace)
  const keptDrafts = useDrafts(board)
  const drafts = keptDrafts.drafts()
  const draftReads = keptDrafts.reads()
  useReadFirst((key, field) => {
    const item = board?.items.find((one) => itemKey(one) === key)
    const unread = item ? keptDrafts.unread(itemKey(item)) : []
    return field === null ? unread.length > 0 : unread.some((question) => answerField(question, item!) === field)
  })
  /** The picture open over the panel. It stays with its question, whatever the bot asks meanwhile. */
  const [large, setLarge] = useState<Large | null>(null)
  const notes = useNotes({
    board,
    setBoard,
    drafts,
    setDrafts: keptDrafts.change,
    tell: (key, text, undo) => tell(key, text, false, undo, !!undo),
    untell: (key) => endTold((one) => one.id === key),
    onLarge: setLarge
  })
  const moveTo = (change: Partial<Place>) => setPlace((now) => ({ ...now, ...change }))
  const { editing } = place
  useEffect(() => {
    if (board && draftReads && notes.reads) keptDrafts.follow((all) => stillKept(all, board))
  }, [board, draftReads, notes.reads])
  const changeDraft = (item: BotItem, change: (draft: Draft | undefined) => Draft | null) =>
    keptDrafts.change((all) => changedDrafts(all, itemKey(item), change, Date.now()))
  /** The item as its details may tell it: beside questions the bot no longer asks, nothing of the new ones. */
  const besideOf = (key: ItemKey): DetailState | undefined => {
    const state = details[key]
    if (state?.status !== 'ready') return state
    const questionId = board?.items.find((item) => itemKey(item) === key)?.questionId ?? null
    const detail = detailWith(state, drafts[key], questionId)
    const { asks, replaced } = asksOn(drafts[key], detail)
    return { ...state, detail: detailFor(detail, asks, replaced) }
  }
  const setDraft = (item: BotItem, draft: Draft | null) => changeDraft(item, () => draft)

  const pinned = (board?.threads.length ?? 0) > 0
  const threads = live ? live.threads.map((thread) => threadView(thread, live, answering)) : []
  const threadOf = (key: ItemKey) => threads.find((one) => one.entries.some((each) => itemKey(each) === key))
  /** The item whose card is open, in a thread or in the list. */
  const openItem = board?.items.find((item) => itemKey(item) === place.chosen) ?? null
  const openKey = openItem && itemKey(openItem)
  /** The open item as it was last read: one that closes at the right stays there to read, until another one is opened. */
  const lastOpen = useRef<BotItem | null>(null)
  if (openItem) lastOpen.current = openItem
  const gone =
    wide && !openItem && lastOpen.current && itemKey(lastOpen.current) === place.chosen ? lastOpen.current : null
  /** Its bot was read since the worker started: until then items may be missing. */
  const isBotRead = (bot: string) => board?.readAt?.[bot] !== undefined && !board.reading?.includes(bot)
  const isOpen = (item: BotItem) => itemKey(item) === openKey
  const listItem = openKey !== null && !threadOf(openKey) ? openItem : null
  const fold = (key: ItemKey) => setPlace((all) => folded(all, key))
  // an item that is over folds its card, so that none opens by itself if it is asked again; not while its bot was
  // never read since the worker started, whose items may be missing until then
  useEffect(() => {
    const key = place.chosen
    if (key === null || !board || !placeRead || openItem || gone) return
    if (isBotRead(key.slice(0, key.lastIndexOf('#')))) fold(key)
  }, [board, placeRead, place.chosen, gone])
  /** Where the items answered in the list stood then: their rows stay there until the panel has said it was sent. */
  const spots = useRef(new Map<ItemKey, Spot>())
  const spotOf = (item: BotItem): Spot => ({ kind: groupOf(item, board!, Date.now()), at: item.activityAt })
  const held = new Map([...spots.current].filter(([key]) => answering.includes(key)))
  /** Where each row of the list was last drawn. */
  const drawnSpots = useRef(new Map<ItemKey, Spot>())
  /** The row the keyboard is in belongs elsewhere by now: it goes there once the person leaves it. */
  const rowHeld = useRef(false)
  /** The row that keeps its place for the keyboard, also while a press elsewhere is not done yet. */
  const keptRow = useRef<ItemKey | null>(null)
  if (!pressing.current) keptRow.current = keyboard.keptRow() as ItemKey | null
  const keptKey = keptRow.current
  const keptSpot = keptKey && drawnSpots.current.get(keptKey)
  if (keptKey && keptSpot) held.set(keptKey, keptSpot)
  const keptItem = keptSpot && board?.items.find((item) => itemKey(item) === keptKey)
  rowHeld.current =
    !!keptItem && (keptSpot.at !== keptItem.activityAt || keptSpot.kind !== groupOf(keptItem, live!, now))
  // apart from its row, the open item stays whatever the filter hides
  if (wide && listItem && place.spot && !held.has(openKey!)) held.set(openKey!, place.spot)
  const openIn = wide ? null : listItem && { key: itemKey(listItem), spot: place.spot }
  const listed = live && listOf(live, place.filter, now, openIn, held)
  drawnSpots.current = new Map(
    listed?.groups.flatMap(({ kind, items }) =>
      items.map((item) => {
        const key = itemKey(item)
        const at = (item === listItem ? place.spot : held.get(key))?.at ?? item.activityAt
        return [key, { kind, at }] as const
      })
    )
  )
  const [details, setDetails] = useState<Record<ItemKey, DetailState>>({})
  const lastState = useRef<DetailState | undefined>(undefined)
  if (openKey !== null) lastState.current = details[openKey] ?? lastState.current
  const scrolled = useRef(new Map<ItemKey, number>())
  /** Which question boxes of each item at the right were folded as it left: only Undo brings them back so. */
  const boxFolds = useRef<BoxFolds>(new Map())
  if (!wide) boxFolds.current.clear()
  /** Why the open item was not set aside, and the question that was for: with another one it is over. */
  const [openNote, setOpenNote] = useState<{ key: ItemKey; about: string | null; text: string } | null>(null)
  /** That a chat could not be opened, and the question its item asked then: with another one it is over. */
  const [chatNote, setChatNote] = useState<{ key: ItemKey; about: string | null; text: string } | null>(null)

  /** The picture its bot attached since under the same name as the one that is open, with the question that is for. */
  const newerThan = ({ item, pictures, id }: Large): Large | null => {
    const state = details[itemKey(item)]
    const current = pictures.find((one) => one.id === id)
    if (state?.status !== 'ready' || !current) return null
    const { detail } = state
    const newer = detail.pictures.filter(({ name, at = 0 }) => name === current.name && at > (current.at ?? 0)).at(-1)
    if (!newer) return null
    const part = detail.parts?.parts.findIndex((one) => one?.pictures.includes(newer.id)) ?? -1
    const ofPart = detail.parts?.parts[part]?.pictures
    return {
      item,
      pictures: ofPart ? detail.pictures.filter((one) => ofPart.includes(one.id)) : detail.pictures,
      id: newer.id,
      question: questionOf(detail, Math.max(part, 0))
    }
  }
  const retry = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  /** A worker that restarts (an update, a reload) drops the first read: retried a few times, quickly. */
  async function refresh(attempt = 0): Promise<void> {
    setLoading(true)
    let retrying = false
    // what the worker holds shows at once: the read below may wait on a computer that is slow to answer
    if (!latest.current.board)
      void orca.plugin.request('board.latest').then(
        (held) => setBoard((now) => now ?? held),
        () => undefined
      )
    try {
      const next = await orca.plugin.request('board.load', undefined, { timeoutMs: 45_000 })
      setBoard(next)
      // an open card keeps its detail while it is read again; the others are read when they open
      const shown = latest.current.openKey
      const back = [...before.current].flatMap(([key, was]) => (was.card ? [key] : []))
      setDetails((all) => detailsAfterBoardRead(all, next.items, shown === null ? back : [shown, ...back]))
      for (const item of next.items) if (itemKey(item) === shown) void readDetail(item, next)
      setError(null)
    } catch (failure) {
      if (attempt < FIRST_READ_RETRIES) {
        retrying = true
        retry.current = setTimeout(() => void refresh(attempt + 1), RETRY_AFTER_MS)
        return
      }
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      // between attempts the read is still under way, so the refresh button stays busy
      if (!retrying) setLoading(false)
    }
  }

  // unread: a card whose current question was never opened, answered or set aside here
  const [seen, setSeen] = useState<Seen | null>(null)
  const readyRefs = (item: BotItem) => (live ? readyOn(item, live).map(prRef) : [])
  const isFresh = (item: BotItem) =>
    seen !== null &&
    live !== null &&
    asksForYou(item) &&
    needsYouNow(item, live) &&
    isFreshAsk(seen, item, readyRefs(item))
  function markSeen(item: BotItem): void {
    setSeen((all) => {
      const next = all && markRead(all, item, readyRefs(item))
      if (!next || next === all) return all
      void orca.host.call('storage.set', { key: SEEN_KEY, value: next }).catch(() => undefined)
      return next
    })
  }
  /** The questions seen on a card before the board had them: they are not new once it has. */
  const seenAhead = useRef<Record<ItemKey, string>>({})
  /** The person had that question of the item on screen. */
  function sawQuestion(item: BotItem, question: string | null): void {
    if (question === item.questionId) markSeen(item)
    else if (question !== null) seenAhead.current[itemKey(item)] = question
  }
  /** The person did something with the item's open card: they saw what stands on it, not what is asked since. */
  function sawCard(item: BotItem, draft: Draft | null = drafts[itemKey(item)] ?? null): void {
    const state = details[itemKey(item)]
    if (state?.status === 'ready') sawQuestion(item, asksOn(draft ?? undefined, state.detail).question)
    else if (state?.status === 'failed') markSeen(item)
  }
  // null until read; 'first' when the store never held anything, so what already waits starts read
  const [seenState, setSeenState] = useState<'loading' | 'first' | 'ready' | 'unavailable'>('loading')
  useEffect(() => {
    orca.host.call('storage.get', { key: SEEN_KEY }).then(
      (stored) => {
        const found = seenFrom(stored.value)
        setSeen(found ?? {})
        setSeenState(found ? 'ready' : 'first')
      },
      // without the store, nothing is marked unread rather than everything
      () => setSeenState('unavailable')
    )
  }, [])
  useEffect(() => {
    // a board still being read would leave the items on their way unread
    if (seenState !== 'first' || !board || board.reading?.length) return
    const first = board.items
      .filter((item) => item.status === 'needs_you' || needsYouNow(item, board))
      .reduce<Seen>((all, item) => markRead(all, item, readyRefs(item)), {})
    setSeen(first)
    setSeenState('ready')
    void orca.host.call('storage.set', { key: SEEN_KEY, value: first }).catch(() => undefined)
  }, [board, seenState])

  // an answer leaves after a few seconds, so a slip of the finger can still be taken back
  const [quick, setQuick] = useState<Record<ItemKey, Leaving>>({})
  const timers = useRef<Record<ItemKey, ReturnType<typeof setTimeout>>>({})
  /**
   * The answer on its way from here, whatever the board says is asked: a card may have read a new question
   * before the board did. One that left is said until the board shows it as given, or asks something else;
   * one refused also for as long as its replies are on the card.
   */
  const quickOf = (item: BotItem): QuickState | undefined => {
    const leaving = quick[itemKey(item)]
    if (!leaving) return keptDrafts.isLeavingThere(itemKey(item)) ? 'sending' : undefined
    const { state, question } = leaving
    if (state === 'pending' || state === 'sending') return state
    const onBoard = item.answeredAt !== null || (item.questionId === question && isSent(item, leaving.answers))
    if (state === 'sent' && onBoard) return undefined
    const refused = typeof state === 'object' && drafts[itemKey(item)]?.question === question
    return refused || item.questionId === question || item.questionId === leaving.item.questionId ? state : undefined
  }
  /** The board shows those answers among the ones sent to the questions asked now. */
  const isSent = (item: BotItem, answers: readonly Answer[]) => {
    const sent = sentOn(item)
    return answers.every(({ question, reply }) => sent.some((one) => one.question === question && one.reply === reply))
  }
  const setState = (key: ItemKey, state: QuickState) =>
    setQuick((all) => (all[key] ? { ...all, [key]: { ...all[key], state } } : all))
  const isLeaving = (item: BotItem) => quickOf(item) === 'pending'
  /** The item as its answer was given, while that is on its way and the bot asks something else; null otherwise. */
  const answeredAs = (item: BotItem): BotItem | null => {
    const state = quickOf(item)
    // one on its way from another panel is not held here
    const was = state === 'pending' || state === 'sending' ? (quick[itemKey(item)]?.item ?? item) : item
    return was.questionId === item.questionId ? null : was
  }
  const repliesOf = (answers: readonly Answer[]) => answers.map((answer) => answer.reply).join(', ')
  /** That an answer given to what the item asks did not leave, and why where that is known; null when none is left behind. */
  const unsentOf = (item: BotItem): string | null => {
    const state = quickOf(item)
    if (typeof state === 'object') return `${t().turn.notSent}: ${state.error}`
    const draft = drafts[itemKey(item)]
    if (item.asks.length > 1) {
      const standing = state ? null : standingOf(item, draft)
      return standing?.unsent ? standingText(standing) : null
    }
    if (state || !begun(draft) || item.questionId === null || draft.question !== item.questionId) return null
    const { answered, of } = progressOf(draft)
    return of > 0 && answered === of ? t().turn.notSent : null
  }
  // what was just done, by item, each in a place of its own: one that is over keeps it as long as another is under it,
  // so that no Undo moves by itself
  const [told, setTold] = useState<{ id: ItemKey | ''; text: string; over: boolean; undo?: Undo; onCard?: boolean }[]>(
    []
  )
  const endTold = (which: (one: { id: string; text: string }) => boolean) =>
    setTold((all) => {
      const next = all.map((one) => (which(one) ? { ...one, over: true } : one))
      while (next.at(-1)?.over) next.pop()
      return next
    })
  /**
   * Says it of the item, in the place of what was said of it; `stays` until something else is. `onCard`: its open card
   * says it too.
   */
  function tell(id: ItemKey | '', text: string, stays = false, undo?: Undo, onCard = false): void {
    setTold((all) => {
      const own = all.findIndex((one) => one.id === id)
      const at = own >= 0 ? own : all.findIndex((one) => one.over)
      const one = { id, text, over: false, undo, onCard }
      return at < 0 ? [...all, one] : all.map((old, nth) => (nth === at ? one : old))
    })
    if (!stays) setTimeout(() => endTold((one) => one.id === id && one.text === text), SAID_MS)
    // the words stay a little longer: a press that comes too late lands on them
    if (undo)
      setTimeout(
        () => setTold((all) => all.map((one) => (one.undo === undo ? { ...one, undo: undefined } : one))),
        UNDO_MS
      )
  }
  const say = (text: string) => tell('', text)
  /** That words typed beside a choice are kept: first, as a narrow panel cuts the end. The boxes of several say it themselves. */
  const aboutWords = (item: BotItem, draft: Draft | undefined, answers: readonly Answer[]) =>
    item.asks.length < 2 && unsentWords(draft, answers, Date.now()) ? `${t().told.wordsStay} ` : ''
  /**
   * Lets the answers leave after the time to take them back, with the notes on their questions unless these are not
   * in sight; false when there is nothing to send or one is on its way.
   */
  function sendAnswer(item: BotItem, answers: Answer[], question: string | null, withNotes = true): boolean {
    const key = itemKey(item)
    // a refused answer can be sent again; one waiting or gone cannot be sent twice
    const state = quickOf(item)
    // but once some of several questions are answered, the next answers can follow
    if (!answers.length || state === 'pending' || state === 'sending' || (state === 'sent' && item.asks.length < 2))
      return false
    // a reply given while a merge runs would reach the bot after it was told of the merge
    if ([...mergingNow.current.values()].includes(key)) return false
    // from its row it was not opened: it is seen once the answer has left
    if (isOpen(item)) sawQuestion(item, question)
    stopAnswering(item)
    keptDrafts.leaves(key, Date.now() + UNDO_MS + LATE_MS)
    if (!threadOf(key)) spots.current.set(key, (isOpen(item) ? place.spot : null) ?? held.get(key) ?? spotOf(item))
    const folds = foldsOnAnswer(openKey, key)
    before.current.set(key, {
      // what is picked and typed to several questions stays on the card as they are sent, and goes on there
      ...(isOpen(item) && asksNow(item).length < 2 ? { draft: drafts[key] ?? null } : {}),
      quick: quick[key],
      card: folds ? { spot: place.spot, details: place.details, at: keyboardIn(item) } : null
    })
    onlyOnce(folds ? item : undefined)
    setAnswering((list) => [...list, key])
    setQuick((all) => ({ ...all, [key]: { state: 'pending', answers, question, item } }))
    const marked = withNotes ? notes.withAnswer.begin(item, answers, question) : []
    // those on an earlier question stay, and all do where they are not in sight
    const stay = notes.left(key).unsent
    const ofNotes = [marked.length ? t().marks.goWithIt(marked.length) : null, stay ? t().marks.stayHere(stay) : null]
    // an open card says it itself while it is in sight
    const leaves = [t().told.leaves(cut(repliesOf(answers)), cut(item.title)), ...ofNotes].filter(Boolean).join(', ')
    tell(key, aboutWords(item, drafts[key], answers) + leaves, true)
    timers.current[key] = setTimeout(() => void deliver(item, key, answers, question, marked), UNDO_MS)
    if (folds) {
      fold(key)
      // a row is not its Undo: the key that answered may be pressed once more
      // apart from it the list stays where it was scrolled: the header has the Undo of a row out of sight
      focusSoon(() => (wide ? rowButton(item) : intoView(rowButton(item))), keyboard.afterPress(), 0)
    }
    return true
  }
  /**
   * By item whose answer can be taken back, what Undo brings back: the `draft`, unless it stayed as it was, what was
   * said of an answer before, and the card that folded, with where the keyboard was in it.
   */
  const before = useRef(
    new Map<
      ItemKey,
      {
        draft?: Draft | null
        quick: Leaving | undefined
        card: (Pick<Place, 'spot' | 'details'> & { at: InCard | null }) | null
      }
    >()
  )
  /** What the card of the item asks as it is drawn. */
  const asksNow = (item: BotItem) => {
    const state = details[itemKey(item)]
    return state?.status === 'ready' ? asksOn(drafts[itemKey(item)], state.detail).asks : []
  }
  /** The element, once it is in view. */
  const intoView = (element: HTMLElement | null) => {
    if (element && !isInView(element)) element.scrollIntoView({ block: 'center' })
    return element
  }
  /** Gives the recommended reply from the item's row, with the keyboard on its Undo. */
  function quickAnswer(item: BotItem): void {
    if (!item.quickReply) return
    const key = itemKey(item)
    const { question, label } = item.quickReply
    const answers = [{ question: plainText(question), reply: plainText(label) }]
    const draft = drafts[key]
    const asks = [{ question, replies: [{ label, recommended: true }] }]
    if (!sendAnswer(item, answers, item.questionId, false)) return
    before.current.get(key)!.draft = draft ?? null
    // words typed in its card stay beside the reply
    const from = draft ?? startDraft(item.questionId, asks, Date.now())
    setDraft(item, {
      ...(from.question === item.questionId ? from : carried(from, item.questionId, asks, Date.now())),
      held: { [answers[0]!.question]: answers[0]!.reply },
      reopened: null,
      at: Date.now()
    })
    focusSoon(() => rowButton(item)?.closest('li')?.querySelector<HTMLElement>('.row-undo'))
  }
  // by item: when its card goes on after an answer sent, called off when the item is answered again. A refused
  // answer keeps its card, so that it is not missed
  const sentTimers = useRef<Record<ItemKey, ReturnType<typeof setTimeout>>>({})
  function stopAnswering(item: BotItem): void {
    clearTimeout(sentTimers.current[itemKey(item)])
    setAnswering((list) => list.filter((key) => key !== itemKey(item)))
  }
  /** The item's row goes where the board has it once the panel has said for a while that its answer was sent. */
  function goOnLater(item: BotItem): void {
    sentTimers.current[itemKey(item)] = setTimeout(() => {
      holdCards()
      stopAnswering(item)
    }, SENT_SHOWN_MS)
  }
  function undoQuick(item: BotItem): void {
    const key = itemKey(item)
    clearTimeout(timers.current[key])
    delete timers.current[key]
    onlyOnce()
    stopAnswering(item)
    notes.withAnswer.stays(key)
    keptDrafts.stays(key)
    holdCards()
    if (inSight(item)) endTold(({ id }) => id === key)
    else tell(key, t().told.takenBack(cut(repliesOf(quick[key]?.answers ?? [])), cut(item.title)))
    const was = before.current.get(key)
    before.current.delete(key)
    if (was?.draft !== undefined) setDraft(item, was.draft)
    setQuick((all) => {
      const { [key]: _, ...others } = all
      return was?.quick ? { ...others, [key]: was.quick } : others
    })
    // an unfolded card puts the keyboard back on the question itself
    if (isOpen(item)) return
    if (was?.card) {
      const { spot, details: open, at } = was.card
      setPlace((all) => ({ ...opened(all, key, spot), details: open }))
      return void focusSoon(() => intoView(at && findIn(item, at)) ?? rowButton(item), keyboard.afterPress(), 0)
    }
    const thread = threadOf(key)
    ;(rowButton(item) ?? (thread && inCard(thread.id, '.item')))?.focus({ preventScroll: openKey !== null })
  }
  async function deliver(
    item: BotItem,
    key: ItemKey,
    answers: Answer[],
    question: string | null,
    marked: readonly DraftNote[]
  ): Promise<void> {
    delete timers.current[key]
    const fromCard = !!before.current.get(key)?.card
    before.current.delete(key)
    holdCards()
    setState(key, 'sending')
    notes.withAnswer.leaves(key)
    keptDrafts.leaves(key, Date.now() + LEAVING_MS)
    const refused = (error: string) => {
      notes.withAnswer.stays(key)
      keptDrafts.stays(key)
      setState(key, { error })
      tell(key, `${cut(item.title)}: ${t().turn.notSent}: ${error}`)
    }
    try {
      const answer = await orca.plugin.request(
        'item.answer',
        {
          number: item.number,
          bot: item.bot,
          server: item.server,
          answers,
          // Orca refuses a request holding an undefined value
          ...(question === null ? {} : { asked: question }),
          ...(marked.length ? { notes: marked.map(asSent) } : {})
        },
        { timeoutMs: ANSWER_WAIT_MS }
      )
      holdCards()
      if (!answer.sent) {
        refused(answer.reason ?? t().panel.notSent)
        // the bot may ask something else by now, which the card is to show
        if (fromCard || latest.current.openKey === key) void readDetail(item)
        return
      }
      const ofNotes = answer.notes ?? { went: [], stayed: [] }
      notes.withAnswer.left(key, ofNotes)
      setState(key, 'sent')
      sawQuestion(item, question)
      const ofWords = aboutWords(item, latest.current.drafts[key], answers)
      keptDrafts.stays(key)
      changeDraft(item, (draft) =>
        draft && draft.asks.length > 1 && draft.question === question
          ? leftAfter(draft, answers, Date.now())
          : unsentWords(draft, answers, Date.now())
      )
      const { stayed } = ofNotes
      const stay = latest.current.notesLeft(key).unsent
      // first, as a narrow panel cuts the end
      const left = stay ? `${t().marks.onRow(stay)}${stayed.length === stay ? `: ${stayed[0]!.reason}` : ''}. ` : ''
      tell(key, ofWords + left + t().told.sent(cut(repliesOf(answers)), cut(item.title), item.bot))
      goOnLater(item)
      // a card opened again meanwhile stays open: only the person folds it
      if (afterAnswer(latest.current.openKey, key, fromCard).readBoard) await refresh()
    } catch (failure) {
      refused(failure instanceof Error ? failure.message : String(failure))
    }
  }

  async function toggleItem(item: BotItem): Promise<void> {
    const key = itemKey(item)
    if (isOpen(item)) {
      sawCard(item)
      // back on the item the thread was opened from, keys act at once; not on another one that came instead
      const from = foldedOn.current.get(threadOf(key)?.id ?? '')
      if (from) keyboard.expect(from)
      return fold(key)
    }
    return showItem(item)
  }
  /** Opens the item, in the place of the one open. */
  async function showItem(item: BotItem): Promise<void> {
    const key = itemKey(item)
    delete readFor.current[key]
    boxFolds.current.delete(key)
    pressed.current = key
    const spot = threadOf(key) ? null : (held.get(key) ?? spotOf(item))
    setPlace((all) => opened(all, key, spot))
    // nothing was said to what it showed when it was folded: it opens on what is asked now
    changeDraft(item, (draft) => (begun(draft) ? draft : null))
    setOpenNote(null)
    setChatNote(null)
    const state = details[key]
    if (state?.status !== 'ready' || state.unread !== undefined) await readDetail(item)
  }
  /** A press on its row: apart from that, an open item stays, and Enter or Space goes into it. */
  function pressRow(item: BotItem, { detail }: Pick<MouseEvent, 'detail'>): void {
    if (!wide) return void toggleItem(item)
    if (isOpen(item)) sawCard(item)
    else void showItem(item)
    if (detail === 0) goInto()
  }
  /** The keyboard goes back to the row of the open item. */
  const leaveItem = () => ((openItem && rowButton(openItem)) ?? listStart())?.focus()
  const goInto = () => void focusSoon(detailsBody, keyboard.afterPress(), 0)
  /** Where the keyboard goes as a button of the item is gone. */
  const homeOf = (item: BotItem) => (wide && isOpen(item) ? detailsBody() : rowButton(item))
  const resting = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  /** Shows the item of a row that the keyboard came to, once it rests there: those it only passes are not opened. */
  const showOnceAtRest = (row: HTMLElement) => {
    clearTimeout(resting.current)
    resting.current = setTimeout(() => {
      const { board: current, openKey: shown, show } = latest.current
      const item = current?.items.find((one) => itemKey(one) === row.dataset.key)
      if (item && itemKey(item) !== shown && document.activeElement === row) void show(item)
    }, REST_MS)
  }
  /** The card opened by a press, until what it asks is on screen. */
  const pressed = useRef<ItemKey | null>(null)
  // a card found open is read as one just opened, and one whose bot asks something else is read again. That question
  // is seen once the person does something with it: the card may have been left open with nobody there
  const readFor = useRef<Record<ItemKey, string | null>>({})
  /** The items being read, each with the one to read right after, where that was asked for meanwhile. */
  const reading = useRef<Record<ItemKey, { next: BotItem | null }>>({})
  /** With which read of its bot each item was last read: one that can't be read is tried once with each. */
  const readWith = useRef<Record<ItemKey, number | undefined>>({})
  const listedAt = (item: BotItem, of: Board | null) => of?.readAt?.[item.bot] ?? of?.loadedAt
  useEffect(() => {
    for (const item of board?.items ?? []) {
      const key = itemKey(item)
      if (item.questionId !== null && seenAhead.current[key] === item.questionId && isFresh(item)) markSeen(item)
      // what is marked over the panel is followed too: a newer picture is offered there
      if (key !== openKey && key !== fileKey && !(large && key === itemKey(large.item))) continue
      const state = details[key]
      const stale =
        state?.status === 'ready' &&
        (state.unread === undefined
          ? item.questionId !== null &&
            state.detail.questionId !== item.questionId &&
            readFor.current[key] !== item.questionId
          : !reading.current[key] && readWith.current[key] !== listedAt(item, board))
      if (state && !stale) {
        if (pressed.current !== key || state.status === 'loading') continue
        pressed.current = null
        sawCard(item)
        continue
      }
      readFor.current[key] = item.questionId
      void readDetail(item)
    }
  }, [board, details, openKey])

  // the worker tells of a list only when it changed: while the open card can't be read, the panel asks for the next one
  const openState = openKey === null ? undefined : details[openKey]
  useEffect(() => {
    if (openState?.status !== 'ready' || openState.unread === undefined) return
    const timer = setTimeout(() => {
      if (document.visibilityState === 'visible') void refresh(FIRST_READ_RETRIES)
    }, UNREAD_AGAIN_MS)
    return () => clearTimeout(timer)
  }, [openState])

  /** Reads what the item's card shows; one read at a time for an item, and one more after it when asked meanwhile. */
  async function readDetail(item: BotItem, listed: Board | null = latest.current.board): Promise<void> {
    const key = itemKey(item)
    const underWay = reading.current[key]
    if (underWay) {
      underWay.next = item
      return
    }
    const own: { next: BotItem | null } = { next: null }
    reading.current[key] = own
    readWith.current[key] = listedAt(item, listed)
    setDetails((all) => detailsReading(all, key))
    try {
      const detail = await orca.plugin.request('item.show', {
        number: item.number,
        bot: item.bot,
        server: item.server
      })
      const { details: shown, drafts: kept, openKey: openNow, wide: isApart } = latest.current
      const was = shown[key]
      // at the right a question is never changed for another one before the eyes of who reads it: they ask for the new one
      const isRead = isApart && openNow === key && pressed.current !== key
      const isIn = (question: string) =>
        isRead ||
        isInField(answerField(question, item)) ||
        (kept[key]?.notes ?? []).some((note) => note.question.text === question && isInField(noteField(note.id)))
      const staying = was?.status === 'ready' ? stayingOn(kept[key], was.detail, detail, isIn, Date.now()) : null
      if (staying) setDraft(item, staying)
      setDetails((all) => ({ ...all, [key]: { status: 'ready', detail, listed: item.questionId } }))
    } catch (failure) {
      const reason = failure instanceof Error ? failure.message : String(failure)
      // not read for what it asks now: that is tried again with the next list
      delete readFor.current[key]
      setDetails((all) => detailsUnread(all, key, reason))
    }
    delete reading.current[key]
    if (own.next) await readDetail(own.next)
  }

  async function openChat(item: BotItem): Promise<void> {
    if (!item.chatId) return
    const key = itemKey(item)
    // a place of its own in the header: that of the item may hold an answer not sent, or an Undo
    const place = `chat ${key}`
    const notOpened = (why: string | null) => {
      const text = t().panel.chatNotOpened(why)
      const { board: current, openKey: shown } = latest.current
      const asks = current?.items.find((one) => itemKey(one) === key)?.questionId
      if (shown === key && asks === item.questionId) return setChatNote({ key, about: asks, text })
      // folded, nothing else would say it; beside another question it would seem to be about that one
      tell(place, t().told.chatNotOpened(cut(item.title), text))
    }
    try {
      const answer = await orca.plugin.request('chat.open', {
        chatId: item.chatId,
        bot: item.bot,
        server: item.server
      })
      if (!answer.opened) return notOpened(null)
      setChatNote(null)
      endTold(({ id }) => id === place)
    } catch (failure) {
      notOpened(failure instanceof Error ? failure.message : String(failure))
    }
  }

  // each about the silence it was pressed for: once the board shows that the nudge left, or the bot did something, it is over
  const [nudges, setNudges] = useState<Record<ItemKey, { about: string | null; state: NudgeState }>>({})
  const nudging = useRef(new Set<string>())
  const nudgeOf = (item: BotItem): NudgeState | undefined => {
    const last = nudges[itemKey(item)]
    return last?.about === nudgeAbout(item) ? last?.state : undefined
  }
  /** Asks a stalled item's bot to pick it back up; the row then says when, from the board the worker sends. */
  async function nudge(item: BotItem): Promise<void> {
    const key = itemKey(item)
    const about = nudgeAbout(item)
    const press = `${key} ${about}`
    // a second press before the card redraws sends nothing
    if (nudging.current.has(press) || nudgeOf(item) === 'sending') return
    nudging.current.add(press)
    const setNudge = (state: NudgeState) => setNudges((all) => ({ ...all, [key]: { about, state } }))
    const mayMove = keyboard.afterPress()
    const onButton = !!document.activeElement?.matches('.nudge')
    setNudge('sending')
    const refused = (error: string) => {
      setNudge({ error })
      tell(key, t().told.notNudged(cut(item.title), error))
    }
    try {
      const { number, bot, server } = item
      const answer = await orca.plugin.request('item.nudge', { number, bot, server })
      if (!answer.sent) return refused(answer.reason ?? t().stall.notNudged)
      tell(key, t().told.nudged(cut(item.title), bot))
      // its button goes
      if (onButton) focusSoon(() => homeOf(item), mayMove)
    } catch (failure) {
      refused(failure instanceof Error ? failure.message : String(failure))
    } finally {
      nudging.current.delete(press)
    }
  }

  // by item key, then by pull request: what each card asked about merging, kept while the panel is open
  const [merges, setMerges] = useState<Record<string, Record<string, MergeEntry>>>({})
  /** What the item's card read is asked: a card may know of a new question before the board does. */
  const readAs = (item: BotItem) => {
    const state = details[itemKey(item)]
    return state?.status === 'ready' ? state.detail.questionId : item.questionId
  }
  const asking = (item: BotItem): MergeEntry['asks'] => [item.questionId, readAs(item)]
  const setMerge = (item: BotItem, pr: MergeablePr, state: MergeEntry['state'] | null) =>
    setMerges((all) => {
      const entries = { ...all[itemKey(item)] }
      // what it asked is that of the press on its button, whatever it asks by the confirm or the end of the merge
      const before = state === 'confirming' ? undefined : entries[prKey(pr)]
      if (state) entries[prKey(pr)] = { pr, state, asks: before?.asks ?? asking(item) }
      else delete entries[prKey(pr)]
      return { ...all, [itemKey(item)]: entries }
    })
  // a confirm holds for the question, the commit and the base it was pressed for
  useEffect(() => {
    if (!board) return
    setMerges((all) => {
      const next = Object.entries(all).map(([key, entries]) => {
        const item = board.items.find((one) => itemKey(one) === key)
        const quality = board.quality[key] ?? []
        return [
          key,
          closeConfirms(entries, quality, item ? readyPrs(item, quality) : [], item ? asking(item) : [])
        ] as const
      })
      return next.some(([key, entries]) => entries !== all[key]) ? Object.fromEntries(next) : all
    })
  }, [board, details])
  // the merges under way, by item and pull request, each with its item: a second press before the card redraws sends
  // nothing, and neither does a reply
  const mergingNow = useRef(new Map<string, ItemKey>())
  /** The open items a merge has answered, until the board is read again. */
  const [mergeAnswers, setMergeAnswers] = useState<Record<ItemKey, boolean>>({})
  /** A press asks to confirm; only the confirm merges, and the card then says how it went. */
  async function mergeStep(item: BotItem, pr: MergeablePr, step: MergeStep): Promise<void> {
    const key = `${itemKey(item)} ${prKey(pr)}`
    const entry = merges[itemKey(item)]?.[prKey(pr)]
    const next = nextMerge(mergingNow.current.has(key) ? 'merging' : entry?.state, step)
    if (next === undefined) return
    if (next === 'merging') {
      // the merge is said to be the answer: another one that has not left yet is taken back, so that the bot gets one
      if (quickOf(item) === 'sending') return setMerge(item, pr, { error: t().merge.answeredFirst(item.bot) })
      if (isLeaving(item)) undoQuick(item)
    }
    setMerge(item, pr, next)
    if (step === 'look') void readDetail(item)
    if (next !== 'merging') return
    mergingNow.current.set(key, itemKey(item))
    try {
      const { state, answered } = await requestMerge(
        (input) => orca.plugin.request('pr.merge', input, { timeoutMs: MERGE_TIMEOUT_MS }),
        item,
        pr,
        entry!.asks.at(-1)!
      )
      setMerge(item, pr, state)
      if (!answered) return
      // the merge was the answer: the card folds as after an answer sent, and says so for a moment
      holdCards()
      say(t().merge.answered(prRef(pr), named(item), item.bot))
      stopAnswering(item)
      setAnswering((list) => [...list, itemKey(item)])
      goOnLater(item)
      changeDraft(item, (draft) => (draft ? afterMerge(draft, Date.now()) : null))
      if (latest.current.openKey !== itemKey(item)) return
      const isAnswer = (is: boolean) => setMergeAnswers((all) => ({ ...all, [itemKey(item)]: is }))
      // opened again at the right, it takes no other answer until the board shows this one
      if (latest.current.wide) isAnswer(true)
      const isDrawn = foldsMerged()
      fold(itemKey(item))
      isDrawn()
      void refresh().finally(() => isAnswer(false))
    } finally {
      mergingNow.current.delete(key)
    }
  }

  async function snooze(item: BotItem, until: number | null): Promise<void> {
    const key = itemKey(item)
    const before = board?.snoozedHere.includes(key) ? item.snoozedUntil : null
    const state = details[key]
    const onCard = isOpen(item) && state?.status === 'ready' ? asksOn(drafts[key], state.detail) : null
    // what it is about: the question on the open card, else the one its row names
    const asked = onCard ? onCard.question : item.questionId
    if (
      until !== null &&
      item.questionId !== null &&
      asked !== item.questionId &&
      (onCard?.replaced || (state?.status === 'ready' && state.unread !== undefined))
    ) {
      // the question of now is not on the card: set aside, it would not have been seen
      setOpenNote({ key, about: item.questionId, text: t().notSnoozedAsksElse(item.bot) })
      return readDetail(item)
    }
    // from its row it was not opened: a new question is still new when it comes back
    if (until !== null && isOpen(item)) sawCard(item)
    const isAside = until !== null && !isOpen(item) ? setsAside() : null
    try {
      setBoard(await orca.plugin.request('item.snooze', { number: item.number, bot: item.bot, until, asked }))
      // set aside, it leaves its group: fold it rather than keep it there
      if (until === null) return tell(key, t().told.awake(cut(item.title)))
      fold(key)
      // an answer still leaving keeps its place, and its Undo
      if (isLeaving(item)) return
      tell(key, t().told.snoozed(cut(item.title), t().dayLabel(until)), false, {
        label: t().told.undoSnooze(named(item)),
        act: () => {
          const mayMove = keyboard.afterPress()
          void snooze(item, before).then(() => focusSoon(() => rowButton(item), mayMove))
        }
      })
    } catch (failure) {
      const why = failure instanceof Error ? failure.message : String(failure)
      if (latest.current.openKey === key) setOpenNote({ key, about: asked, text: why })
      // folded, nothing else would say it
      else tell(key, (until === null ? t().told.notAwake : t().told.notSnoozed)(cut(item.title), why))
    } finally {
      isAside?.()
    }
  }

  /** The element once the change it follows is drawn, with the keyboard if it may still move, the panel staying where it is. */
  const focusSoon = (find: () => HTMLElement | null | undefined, mayMove = keyboard.afterPress(), after = 100) =>
    setTimeout(() => keyboard.give(find(), mayMove), after)
  const inCard = (thread: string, part: string) =>
    document.querySelector<HTMLElement>(`[data-thread="${CSS.escape(thread)}"] ${part}`)
  /** Changes the pinned threads, as the worker keeps them; the board with them, or null when it failed. */
  async function changeThread(change: ThreadChange): Promise<Board | null> {
    setChoosing(null)
    asked.current++
    try {
      const next = await orca.plugin.request('thread.change', change)
      setBoard(next)
      setThreadError(null)
      return next
    } catch (failure) {
      setThreadError(failure instanceof Error ? failure.message : String(failure))
      return null
    } finally {
      setTimeout(() => asked.current--, 100)
    }
  }
  /** Whether a thread holds the item: one that closed in the meantime can't be pinned or added. */
  const isPinned = (next: Board | null, item: BotItem) =>
    next?.threads.some((thread) => thread.items.some((one) => itemKey(one) === itemKey(item))) ?? false
  /** What was pinned or taken out moves, and folds; not apart from its row, where it stays as it was. */
  const foldMoved = (key: ItemKey) => void (wide || fold(key))
  /** Folds whichever item of the thread is open: once it is not pinned any more, none opens in the list. */
  const foldAll = (thread: ThreadView) => thread.entries.forEach((one) => foldMoved(itemKey(one)))
  async function pinItem(item: BotItem, replace?: string): Promise<void> {
    const mayMove = keyboard.afterPress()
    const { bot, number } = item
    const replaced = threads.find((one) => one.id === replace)
    // Orca refuses a request holding an undefined value, so `replace` is left out when there is none
    const change: ThreadChange = { do: 'pin', bot, number, ...(replace === undefined ? {} : { replace }) }
    const isAside = isOpen(item) ? null : setsAside()
    const changed = await changeThread(change)
    isAside?.()
    if (!isPinned(changed, item)) return
    say(t().focus.pinned(named(item)))
    foldMoved(itemKey(item))
    if (replaced) foldAll(replaced)
    setTimeout(() => {
      if (!mayMove()) return
      homeOf(item)?.focus()
      rowButton(item)?.closest('.thread')?.scrollIntoView({ block: 'nearest' })
    }, 100)
  }
  async function addItem(item: BotItem, thread: { id: string; name: string }, fromCard = false): Promise<void> {
    const mayMove = keyboard.afterPress()
    const rows = drawnRows()
    const at = rows.findIndex((row) => row.dataset.key === itemKey(item))
    const { bot, number } = item
    if (!isPinned(await changeThread({ do: 'add', thread: thread.id, bot, number }), item)) return
    say(t().focus.added(named(item), thread.name))
    foldMoved(itemKey(item))
    if (wide && isOpen(item)) return void focusSoon(() => homeOf(item), mayMove)
    focusSoon(() => (fromCard ? inCard(thread.id, '.item') : (rows[at + 1] ?? listStart())), mayMove)
  }
  async function unpin(thread: ThreadView): Promise<void> {
    const mayMove = keyboard.afterPress()
    if (!(await changeThread({ do: 'unpin', thread: thread.id }))) return
    foldAll(thread)
    const [first] = thread.entries
    // a thread of one item that has no name of its own is that item
    const alone = thread.entries.length === 1 && first?.title === thread.name
    if (!thread.done) say(t().focus.backInList(alone ? named(first) : thread.name))
    const isHere = wide && thread.entries.some((one) => itemKey(one) === openKey)
    focusSoon(
      () => (isHere ? detailsBody() : (document.querySelector<HTMLElement>('.thread .item') ?? listStart())),
      mayMove
    )
  }
  async function takeOut(thread: ThreadView, { bot, number, title, item }: ThreadEntry): Promise<void> {
    const mayMove = keyboard.afterPress()
    if (!(await changeThread({ do: 'take_out', thread: thread.id, bot, number }))) return
    if (item) say(t().focus.backInList(named({ number, title })))
    foldMoved(itemKey({ bot, number }))
    focusSoon(() => inCard(thread.id, '.edit') ?? listStart(), mayMove)
  }
  async function leaveOut(thread: ThreadView, { bot, number }: BotItem): Promise<void> {
    const mayMove = keyboard.afterPress()
    if (await changeThread({ do: 'leave_out', thread: thread.id, bot, number }))
      focusSoon(() => inCard(thread.id, '.item'), mayMove)
  }
  /** Ends the name's form: a name is kept, null takes the bot's title back, none leaves it as it was. */
  async function endRename(thread: ThreadView, name?: string | null): Promise<void> {
    const mayMove = keyboard.afterPress()
    // refused, the form stays with what was typed
    if (name !== undefined && !(await changeThread({ do: 'rename', thread: thread.id, name }))) return
    moveTo({ editing: null })
    focusSoon(() => inCard(thread.id, '.edit'), mayMove)
  }

  // the worker reads the bots on its own and says when what they show changed
  useEffect(() => {
    const subscription = followBoard(
      (changed) => orca.plugin.on('board.changed', changed),
      () => orca.plugin.request('board.latest'),
      setBoard
    )
    return () => subscription.dispose()
  }, [])

  // an item another surface asked to show: unfolded once the board holds it
  const [focus, setFocus] = useState<FocusRequest | null>(null)
  const [foldsOpen, setFoldsOpen] = useState<{ key: ItemKey; open: FocusRequest['open']; seq: number } | null>(null)
  useEffect(() => {
    const subscription = orca.plugin.on('item.focus', (request) => setFocus(request))
    return () => subscription.dispose()
  }, [])
  /** The item a thread's row is about: the one open in it, else the one that matters most. */
  const shownIn = (view: ThreadView) => {
    const leaving = view.entries.flatMap(({ item }) => (item && isLeaving(item) ? [itemKey(item)] : []))
    const last = answering.filter((key) => leaving.includes(key)).at(-1)
    return itemOnCard(view, (item) => itemKey(item) === last, openKey)
  }
  // a file open beside its card, or over the panel where there is no room for that, and what had the keyboard as it
  // was opened. It goes with its card, and with the question that had it: it stays through one that still has it, and
  // shows what is attached anew under its name. One that is marked, or has notes on it, stays as it is, for the
  // question it was opened for, whatever its bot asks meanwhile
  const [file, setFile] = useState<OpenedFile | null>(null)
  const fileKey = file && itemKey(file.item)
  const isOpenHere = fileKey !== null && fileKey === openKey
  const fileState = fileKey === null ? undefined : details[fileKey]
  const detailNow = fileState?.status === 'ready' ? fileState.detail : null
  const filesNow = detailNow?.files.attached ?? null
  const isHeld = !!file && (file.marking || notes.here(file.item).notes.some((note) => note.file.id === file.file.id))
  /** The file as it is shown now, for its question now; null once it is to close. */
  const fileNow = ((): Pick<OpenedFile, 'file' | 'question'> | null => {
    if (!file) return null
    if (isHeld) return file
    if (!isOpenHere || file.room !== room) return null
    const one = filesNow ? stillIn(filesNow, file.file) : file.file
    return one && { file: one, question: detailNow ? questionOfFile(detailNow, one) : file.question }
  })()
  /** Its item closed since: what is marked of it stays, beside no card. */
  const isCardGone = isHeld && !!board && !board.items.some((one) => itemKey(one) === fileKey)
  // beside its card it goes with that, held or not: another one is opened, or none
  useEffect(() => {
    if (file && (!fileNow || (wide && !isOpenHere && !isCardGone))) setFile(null)
    // it stayed through the change, and does so once nothing holds it any more
    else if (file && file.room !== room) setFile({ ...file, room })
  }, [file, !fileNow, wide, isOpenHere, isCardGone, room])
  /**
   * What the right side is about: the open item, or one that closed while it was open. Without
   * room for it, it holds only the file that is open over the panel, which is the same one as the panel gets wider.
   */
  const sideItem = wide ? (openItem ?? gone ?? (isCardGone ? file!.item : null)) : fileNow && file!.item
  const sideKey = sideItem && itemKey(sideItem)
  function openFile(item: BotItem, one: QuestionFile, question: Note['question'] | null): void {
    const from = document.activeElement as HTMLElement | null
    setFile({ item, file: one, question, from, room, marking: false })
    // what is typed next is not for the card: only a press opens a file, and gives it the keyboard
    if (wide) focusSoon(() => document.querySelector<HTMLElement>('.open-file'), keyboard.afterPress(), 0)
  }
  /** The question of a file among the details, as these show it. */
  const besideQuestion = (key: ItemKey, one: QuestionFile) => {
    const state = besideOf(key)
    return state?.status === 'ready' ? questionOfFile(state.detail, one) : null
  }
  /** The open file with its marks, as its view needs it. */
  function shownFile(): OpenFile | null {
    if (!file || !fileNow) return null
    const newer = filesNow && newerOf(filesNow, fileNow.file)
    return {
      ...fileNow,
      marking: file.marking,
      onMarking: (marking) => setFile({ ...file, ...fileNow, room, marking }),
      onNewer: newer && (() => setFile({ ...file, file: newer, question: questionOfFile(detailNow!, newer) }))
    }
  }
  function closeFile(): void {
    const from = file?.from
    setFile(null)
    // drawn again first: the details, where its button may be, are hidden behind it
    focusSoon(() => (from?.isConnected ? from : openItem && homeOf(openItem)), keyboard.afterPress(), 0)
  }
  const detailsBody = () => document.querySelector<HTMLElement>('.ev-body')
  /** Its own card is on screen, which says what becomes of an answer: at the right a file may stand in its place. */
  const inSight = (item: BotItem) => tab === 'inbox' && isOpen(item) && !(wide && file)
  /** So is its row, folded or not, with an Undo of its own while an answer leaves. */
  const rowInSight = (item: BotItem) => {
    const thread = threadOf(itemKey(item))
    if (tab !== 'inbox') return false
    if (thread) return shownIn(thread) === item
    return listed!.groups.some(({ kind, items }) => items.includes(item) && (kind !== 'snoozed' || snoozedOpen))
  }
  useEffect(() => {
    if (focus === null || !board || !placeRead) return
    const item = findItem(board.items, focus, board.servers)
    // an item no longer open is dropped rather than unfolded on a later refresh
    if (!item) return setFocus(null)
    setFoldsOpen({ key: itemKey(item), open: focus.open ?? [], seq: Date.now() })
    setFocus(null)
    setTab('inbox')
    const thread = board.threads.find((one) => one.items.some((each) => itemKey(each) === itemKey(item)))
    if (isSnoozed(item, Date.now())) setSnoozedOpen(true)
    // unfold: false only puts the keyboard on the row, as J and K do; one that is not drawn is only seen unfolded:
    // a card shows one item of its thread, and the list may be filtered
    const card = thread && shownIn(threadView(thread, board, answering))
    const drawn = thread
      ? !card || itemKey(card) === itemKey(item)
      : listed!.groups.some(({ items }) => items.includes(item))
    const mayMove = keyboard.byItself()
    // asked for by name, it takes keys as soon as the keyboard is there
    const goTo = (scrolls: boolean) => {
      keyboard.expect(itemKey(item))
      setTimeout(() => keyboard.give(rowButton(item), mayMove, scrolls), 100)
    }
    if (focus.unfold === false && drawn) return goTo(true)
    goTo(false)
    if (isOpen(item)) sawCard(item)
    else void toggleItem(item)
    // what it is asked to unfold is among the details
    if (focus.open?.length) moveTo({ details: true })
    // with the head of its thread, which stands over it
    setTimeout(() => {
      const row = document.getElementById(rowId(item))
      ;(row?.closest('.thread') ?? row)?.scrollIntoView({ block: wide ? 'nearest' : 'start' })
    }, 100)
  }, [focus, board, placeRead])

  useEffect(() => {
    void refresh()
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void refresh(FIRST_READ_RETRIES)
    }, REFRESH_EVERY_MS)
    return () => {
      clearInterval(timer)
      clearTimeout(retry.current)
    }
  }, [])

  const status = useMemo(() => board && statusView(board), [board])
  const requests = useMemo(() => (board ? buildRequests(board, board.loadedAt) : null), [board])

  // the keyboard walks the rows on screen, top to bottom; a row's own keys act on the one the keyboard is on
  const [keysShown, setKeysShown] = useState(false)
  const asDrawn = { board, openKey, details, drafts, notesLeft: notes.left, wide, show: showItem }
  const latest = useRef(asDrawn)
  latest.current = asDrawn
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement
      if (event.metaKey || event.ctrlKey || event.altKey || isTypedIn(target)) return
      const rows = drawnRows()
      const { own, from } = keyRows(target)
      const at = from ? rows.indexOf(from) : -1
      const { board: current, openKey: shown } = latest.current
      const item = own === null ? undefined : current?.items.find((one) => itemKey(one) === own)
      const move = (step: number) => {
        const next =
          keyboard.beside(step) ??
          rows[at < 0 ? (step > 0 ? 0 : rows.length - 1) : Math.max(0, Math.min(rows.length - 1, at + step))]
        if (!next) return
        next.focus()
        next.scrollIntoView({ block: 'nearest' })
        if (wide) showOnceAtRest(next)
      }
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key
      // arrows scroll the panel as usual until a card has the focus, and the right side always; J and K start from the top
      const isAtRight = !!target.closest('.side')
      const onRow = !isAtRight && (at >= 0 || keyboard.hasPlace())
      if (key === 'j' || (key === 'ArrowDown' && onRow)) move(1)
      else if (key === 'k' || (key === 'ArrowUp' && onRow)) move(-1)
      else if (key === '?') setKeysShown((shown) => !shown)
      else if (key === 'Escape' && keysShown) setKeysShown(false)
      else if (!item) return
      else if (key === 'ArrowRight' && wide && !isAtRight) pressRow(item, { detail: 0 })
      else if (key === 'ArrowRight' && itemKey(item) !== shown) void toggleItem(item)
      else if (key === 'ArrowLeft' && isAtRight) leaveItem()
      else if ((key === 'ArrowLeft' || key === 'Escape') && itemKey(item) === shown) void toggleItem(item)
      else if (key === 'r' && !isSnoozed(item, Date.now()) && (waitsForYou(item) || readyRefs(item).length))
        void snooze(item, snoozeChoices(Date.now())[0]!.until)
      else if (key === 'c' && item.chatId) void openChat(item)
      else return
      event.preventDefault()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  })
  useSideKeys()

  const strings = t().panel
  const refreshButton = html`<button
    class="icon-button"
    aria-label=${strings.refresh}
    title=${strings.refresh}
    aria-disabled=${loading}
    aria-busy=${loading}
    onClick=${() => !loading && void refresh(FIRST_READ_RETRIES)}
  >
    <${Icon} name="refresh" spin=${loading} />
  </button>`

  /**
   * While a hand is on the threads each row keeps its place, whatever it comes to say: the pointer rests on them, a
   * field of theirs has the keyboard, a key brought it there, or something is being pressed. An open card alone does not hold them: it stays where it is on screen (steady.ts).
   */
  const handOnThreads = (): boolean => {
    const on = document.activeElement as HTMLElement | null
    const typed = !!on?.closest('.threads') && isTypedIn(on)
    // the open item at the right has the keyboard for its row
    const keyed = keyboard.keptRow() as ItemKey | null
    return pointerOn.current || pressing.current || typed || (keyed !== null && !!threadOf(keyed))
  }
  /** The threads may take their places again: a hand went. */
  const letGo = () => tick((count) => count + 1)
  useEffect(() => {
    // threads taken off the page never say that the pointer left them
    if (!document.querySelector('.threads')) pointerOn.current = false
    if (orderHeld.current && !handOnThreads()) letGo()
  })
  lookAway.current = () => {
    const away =
      openKey === null
        ? []
        : threads.flatMap((view) => {
            const fresh = view.entries.find(({ item }) => item && itemKey(item) !== openKey && isFresh(item))?.item
            const thread = document.querySelector<HTMLElement>(`.thread[data-thread="${view.id}"]`)
            if (!fresh || !thread) return []
            // in the open thread its line is among the items, and the head over the card says the question too
            const own = wide ? null : thread.querySelector<HTMLElement>(`[data-entry="${CSS.escape(itemKey(fresh))}"]`)
            const says = own ? [own, thread.querySelector('.thread-head')] : [thread]
            return says.some((one) => one && isInView(one)) ? [] : [{ fresh, row: own ?? thread }]
          })
    const [first] = away
    setAsksAway(first ? t().turn.asksAway(away.length, first.fresh.number, first.fresh.title) : null)
    showAway.current = () => {
      first?.row.scrollIntoView({ block: 'center' })
      first?.row.querySelector<HTMLElement>('.item, .item-link')?.focus({ preventScroll: true })
    }
  }
  useEffect(() => lookAway.current())
  useEffect(() => {
    const look = () => lookAway.current()
    // a side tells of its scroll only on the way down to it
    globalThis.addEventListener('scroll', look, { passive: true, capture: true })
    return () => globalThis.removeEventListener('scroll', look, true)
  }, [])
  useEffect(() => {
    // by then the keyboard is where it went, which may be another field of theirs, and a press has done what it does
    const left = () =>
      setTimeout(() => {
        if (!orderHeld.current && !rowHeld.current) return
        // the row that was left by a key goes by itself: the page stays where it is, and does not go along with it
        if (rowHeld.current) holdCards()
        letGo()
      })
    const down = () => void (pressing.current = true)
    const up = () =>
      setTimeout(() => {
        pressing.current = false
        // drawn while it was pressed, a row that was left is held by this too
        if (orderHeld.current) letGo()
      })
    const moved = ({ buttons }: PointerEvent) => void (buttons === 0 && pressing.current && up())
    document.addEventListener('focusout', left)
    document.addEventListener('pointerdown', down)
    document.addEventListener('pointerup', up)
    document.addEventListener('pointercancel', up)
    // the menu of a right click takes the release of the button with it, and so may a window outside the panel
    document.addEventListener('contextmenu', up)
    document.addEventListener('pointermove', moved)
    return () => {
      document.removeEventListener('focusout', left)
      document.removeEventListener('pointerdown', down)
      document.removeEventListener('pointerup', up)
      document.removeEventListener('pointercancel', up)
      document.removeEventListener('contextmenu', up)
      document.removeEventListener('pointermove', moved)
    }
  }, [])

  if (!board || !listed || !status) {
    return html`<main>
      <div class="header">
        <div style="flex:1">
          <p class="headline">${strings.title}</p>
          <p class="since">${error ? strings.readFailed : strings.reading}</p>
        </div>
        ${refreshButton}
      </div>
      ${
        error
          ? html`<div class="notice danger" role="alert"><strong>${strings.cannotRead}</strong>${error}</div>`
          : html`<div class="skeleton"></div>
              <div class="skeleton"></div>
              <div class="skeleton"></div>`
      }
    </main>`
  }

  const notice = readNotice(board)
  const isAway = (bot: string) =>
    board.failures.some((one) => one.bot === bot) || board.unreached.some(({ bots }) => bots.includes(bot))
  const heldOf = (item: BotItem): Held => {
    const state = quickOf(item)
    return {
      leaving: state === 'pending' || state === 'sending',
      unsent: typeof state === 'object' ? `${t().turn.notSent}: ${state.error}` : null,
      draft: drafts[itemKey(item)],
      notes: notes.left(itemKey(item)),
      fresh: isFresh(item),
      merges: mergesOf([item], live!),
      readAt: isAway(item.bot) ? asOf(board, now)(item.bot) : null,
      nudge: nudgeOf(item)
    }
  }
  const labelOf = (item: BotItem) => itemLabel(item, heldOf(item), now)
  /** Folded by an answer it says that this one leaves until it has; what else waits in the thread comes back after. */
  const labelOfThread = (view: ThreadView) => {
    const item = shownIn(view)
    return threadLabel(view, heldOf, now, item && (wide || !isOpen(item)) && heldOf(item).leaving ? item : null)
  }
  /** The button that nudges the item's bot from a row, while that is the person's to do. */
  const nudgeButton = (item: BotItem) =>
    isSilent(item) && !isSnoozed(item, now)
      ? html`<${NudgeButton} item=${item} nudge=${nudgeOf(item)} onNudge=${atHand(() => void nudge(item))} />`
      : null
  const openedFile = shownFile()
  const evidenceHere = (item: BotItem): EvidenceHere => ({
    onFile: (one, question) => openFile(item, one, question),
    ...(wide
      ? {
          beside: true as const,
          onPictures: () => {
            setFile(null)
            // hidden behind the file, they can't be scrolled
            setTimeout(() => document.querySelector('.side .ev-pictures')?.scrollIntoView({ block: 'nearest' }))
          },
          onQuestion: (index) => {
            setFile(null)
            setTimeout(() => {
              const part = document.querySelector<HTMLElement>(`.side [data-question="${index}"]`)
              part?.focus({ preventScroll: true })
              const body = detailsBody()
              // its own column scrolls, never the page: the card stays where it is
              if (part && body)
                body.scrollTop += part.getBoundingClientRect().top - body.getBoundingClientRect().top - 10
            })
          }
        }
      : { beside: false as const, open: place.details, onToggle: () => moveTo({ details: !place.details }) })
  })
  /** What changes the thread, while it is edited: right under the head of its card. */
  const editForm = (view: ThreadView) =>
    editing?.thread === view.id
      ? html`<${EditThread}
          view=${view}
          now=${now}
          colors=${board.colors}
          labelOf=${labelOf}
          nudgeOf=${nudgeButton}
          typed=${editing.name}
          onType=${(name: string) => moveTo({ editing: { thread: view.id, name } })}
          onSave=${(name: string | null) => void endRename(view, name)}
          onClose=${() => void endRename(view)}
          onOpenItem=${setFocus}
          onTakeOut=${(one: ThreadEntry) => void takeOut(view, one)}
          onAddItem=${() => void focusSoon(listStart)}
          onUnpin=${view.done ? atHand(() => void unpin(view)) : () => void unpin(view)}
        />`
      : null
  /** The items of a thread of several, for the card of the one that is open. */
  const itemsIn = (view: ThreadView, item: BotItem) =>
    editing?.thread !== view.id && view.entries.length > 1
      ? html`<${ItemList}
          view=${view}
          now=${now}
          colors=${board.colors}
          onOpenItem=${setFocus}
          here=${itemKey(item)}
          labelOf=${labelOf}
          nudgeOf=${nudgeButton}
          older=${olderIn.includes(view.id)}
          onOlder=${() =>
            setOlderIn((all) => (all.includes(view.id) ? all.filter((id) => id !== view.id) : [...all, view.id]))}
        />`
      : null
  /** What the bots of the thread opened since. */
  const straysOf = (view: ThreadView) => ({
    strays: view.strays,
    labelOf,
    onOpenItem: setFocus,
    onAdd: (one: BotItem) => void addItem(one, view, true),
    onLeaveOut: (one: BotItem) => void leaveOut(view, one)
  })
  /** The open item at the right: what its card is drawn with, and the thread it is in. */
  const atRight = (item: BotItem) => {
    const view = threadOf(itemKey(item))
    const items = view && itemsIn(view, item)
    const isGone = item !== openItem
    const state = isGone ? lastState.current : details[itemKey(item)]
    return {
      card: html`<${OpenCard}
        ...${cardProps(item, live!, actions)}
        detail=${state}
        closed=${isGone}
        foot=${view || isGone ? null : actions.acts(item, null, true)}
      />`,
      closed: isGone && isBotRead(item.bot),
      state: isGone ? state : besideOf(itemKey(item)),
      label: labelOf(item),
      thread: view
        ? {
            id: view.id,
            name: view.name === item.title ? null : view.name,
            act: threadActs(view),
            form: editForm(view),
            items: items || view.strays.length ? html`<${Strays} ...${straysOf(view)} />${items}` : null
          }
        : null
    }
  }
  /** A thread's line or card, about the item open in it, else the one that matters most. */
  const cardOf = (view: ThreadView) => {
    const item = shownIn(view)
    const inEdit = editing?.thread === view.id
    const parts = !wide && item && isOpen(item) && inParts(view, item)
    return html`<${ThreadCard}
      key=${view.id}
      view=${view}
      label=${labelOfThread(view)}
      labelOf=${labelOf}
      colors=${board.colors}
      row=${item ? rowOf(item, live!, actions, view) : null}
      head=${
        parts
          ? html`<${ThreadHead}
              view=${view}
              label=${labelOfThread(view)}
              colors=${board.colors}
              acts=${threadActs(view)}
              form=${editForm(view)}
              onFold=${() => foldCard(view, item)}
            />`
          : null
      }
      list=${parts ? itemsIn(view, item) : null}
      open=${!wide && item !== null && isOpen(item)}
      editing=${inEdit}
      edit=${item ? null : editForm(view)}
      onEdit=${() => editThread(view)}
      onUnpin=${view.done ? atHand(() => void unpin(view)) : () => void unpin(view)}
      ...${straysOf(view)}
    />`
  }
  const editThread = (view: ThreadView) => {
    if (editing?.thread === view.id) return moveTo({ editing: null })
    moveTo({ editing: { thread: view.id, name: view.name } })
    focusSoon(() => inCard(view.id, '.edit-name input'))
  }
  /** Folds an open thread by a press outside its row, with the keyboard on its line. */
  const foldCard = (view: ThreadView, item: BotItem) => {
    void toggleItem(item)
    focusSoon(() => inCard(view.id, '.item'))
  }
  /** The buttons of an open thread: what changes it, and what folds it where the card is as wide as the panel. */
  const threadActs = (view: ThreadView) => {
    const open = shownIn(view)
    return html`<${EditButton}
        name=${view.name}
        on=${editing?.thread === view.id}
        onPress=${() => editThread(view)}
      />${
        !wide && open
          ? html`<button class="act" onClick=${() => foldCard(view, open)}>
              <span class="chevron up"><${Icon} name="chevron" size=${12} /></span>${t().turn.fold}
            </button>`
          : null
      }`
  }
  const actions: RowActions = {
    order: (item, thread) => {
      if (thread) return drawnTurns.current.get(thread.id)
      const spot = drawnSpots.current.get(itemKey(item))
      return spot && `${spot.kind} ${spot.at}`
    },
    isOpen,
    apart: wide,
    atHand,
    labelOf,
    labelOfThread,
    draft: (item: BotItem) => drafts[itemKey(item)],
    draftsUnsaved: keptDrafts.isUnsaved(),
    onDraft: (item: BotItem, draft: Draft | null) => {
      setDraft(item, draft)
      sawCard(item, draft)
    },
    evidence: evidenceHere,
    details,
    openNote: (item) => {
      if (openNote?.key !== itemKey(item)) return null
      const state = details[itemKey(item)]
      const shown = state?.status === 'ready' ? asksOn(drafts[itemKey(item)], state.detail).question : item.questionId
      return [shown, item.questionId].includes(openNote.about) ? openNote.text : null
    },
    chatNote: (item) => (chatNote?.key === itemKey(item) && chatNote.about === item.questionId ? chatNote.text : null),
    foldsOpen,
    fresh: isFresh,
    quick: quickOf,
    unsent: unsentOf,
    answers: (item: BotItem) => quick[itemKey(item)]?.answers,
    answeredAs,
    onAnswer: (item: BotItem, answers: Answer[], question: string | null) => void sendAnswer(item, answers, question),
    onUndo: undoQuick,
    // the page is held by what is drawn with the whole panel (steady.ts)
    onFold: () => tick((count) => count + 1),
    boxFolds: wide ? boxFolds.current : undefined,
    onToggle: pressRow,
    onOpenChat: openChat,
    onSnooze: snooze,
    nudge: nudgeOf,
    onNudge: nudge,
    merges: (item: BotItem) =>
      Object.values(merges[itemKey(item)] ?? {}).filter(
        ({ state, asks }) =>
          item.questionId === null ||
          asks.includes(item.questionId) ||
          !(typeof state === 'object' && 'merged' in state)
      ),
    isMergeAnswer: (item: BotItem) => mergeAnswers[itemKey(item)] === true,
    onMerge: (item: BotItem, pr: MergeablePr, step: MergeStep) => void mergeStep(item, pr, step),
    notes: (item: BotItem) => notes.here(item),
    acts: (item: BotItem, thread: ThreadView | null, isAtRight = false) => {
      const state = quick[itemKey(item)]?.state
      if (!isOpen(item) && isLeaving(item))
        return html`<button
          class="small-button take-back row-undo"
          aria-label=${strings.undoLabel(repliesOf(quick[itemKey(item)]!.answers))}
          title=${strings.undoTitle(repliesOf(quick[itemKey(item)]!.answers))}
          onClick=${atHand(() => undoQuick(item))}
        >
          ${strings.undo}
        </button>`
      // the place of Undo stays for a while: a press that comes too late reaches nothing
      if (!isOpen(item) && answering.includes(itemKey(item)) && (state === 'sending' || state === 'sent'))
        return html`<span
          class="small-button row-undo gone"
          aria-label=${state === 'sent' ? strings.sentShort(item.bot) : strings.sendingNow}
          >${state === 'sent' ? html`<${Icon} name="check" size=${12} />${strings.sentHere}` : '…'}</span
        >`
      // beside the item at the right, a row only opens it
      if (wide && !isAtRight) return null
      if (thread && !isOpen(item)) return nudgeButton(item)
      if (thread) return inParts(thread, item) ? null : html`${threadActs(thread)}${editForm(thread)}`
      const kind = choosing?.key === itemKey(item) ? choosing.kind : null
      const ask = (next: Choosing) => {
        setChoosing(kind === next ? null : { key: itemKey(item), kind: next })
        if (kind !== next) focusSoon(() => document.querySelector<HTMLElement>('.chooser button'))
      }
      const cancel = () => {
        setChoosing(null)
        focusSoon(() => homeOf(item))
      }
      const pick = (id: string) =>
        void (kind === 'pin'
          ? pinItem(item, id)
          : addItem(
              item,
              threads.find((one) => one.id === id)!
            ))
      const pin = () => (threads.length >= MAX_THREADS ? ask('pin') : void pinItem(item))
      const waits = waitsForYou(item) || readyRefs(item).length > 0
      return html`${
        isOpen(item)
          ? html`<${RowActs}
              threads=${threads.length}
              choosing=${kind}
              onAdd=${() => (threads.length > 1 ? ask('add') : void addItem(item, threads[0]!))}
              onPin=${pin}
            />`
          : kind
            ? null
            : html`<${LineActs}
                item=${item}
                replies=${unsentOf(item) === null && !isMerging(Object.values(merges[itemKey(item)] ?? {}))}
                notes=${notes.left(itemKey(item)).unsent}
                choosing=${threads.length >= MAX_THREADS ? false : null}
                nudge=${nudgeButton(item)}
                onReply=${atHand(() => quickAnswer(item))}
                onSnooze=${
                  waits && !isSnoozed(item, now)
                    ? atHand(() => void snooze(item, snoozeChoices(Date.now())[0]!.until))
                    : null
                }
                onPin=${atHand(pin)}
              />`
      }
      ${kind ? html`<${ThreadChooser} kind=${kind} threads=${threads} onPick=${pick} onCancel=${cancel} />` : null}`
    }
  }
  // why some bots could not be read, and why the last refresh failed: above the list or the requests
  const notices = html`${
    notice
      ? html`<div class="notice" role="status">
          ${notice.heading ? html`<strong>${notice.heading}</strong>` : null}${notice.lines.map(
            ({ text, why }) => html`<div title=${why}>${text}</div>`
          )}
        </div>`
      : null
  }
  ${error ? html`<div class="notice danger" role="alert"><strong>${strings.refreshFailed}</strong>${error}</div>` : null}`
  orderHeld.current = handOnThreads()
  const inOrder = inTurn(threads, orderHeld.current && drawnOrder.current.length ? drawnOrder.current : null)
  drawnOrder.current = board.reading?.length ? [] : inOrder.map((view) => view.id)
  if (!orderHeld.current) drawnTurns.current = new Map(threads.map((view) => [view.id, String(isYourTurn(view))]))
  for (const view of threads) {
    const shown = shownIn(view)
    if (shown && !isOpen(shown)) foldedOn.current.set(view.id, itemKey(shown))
  }
  const { filter } = place
  const list = t().list
  const filtered = isOn(filter)
  const freshHidden = listed.hidden.filter(isFresh).length
  const filterBy = (next: Filter) => {
    // the card open in a row of the list goes with what the filter hides
    const stays = listOf(live!, next, now, null).groups.some(({ items }) => listItem && items.includes(listItem))
    setPlace((all) => ({ ...(!wide && listItem && !stays ? folded(all, itemKey(listItem)) : all), filter: next }))
    // other rows are read from the first one, with what narrows them in view
    setTimeout(() => {
      const shown = document.querySelector<HTMLElement>('.items-list')
      if (shown && shown.getBoundingClientRect().top < listViewTop()) shown.scrollIntoView({ block: 'start' })
    })
  }
  /** Clears the filter, with the keyboard on what follows its button, which goes. */
  const clearFilter = () => {
    filterBy(NO_FILTER)
    focusSoon(() => document.querySelector<HTMLElement>('.items-list .chip'))
  }
  /**
   * What was just done, less what an open card says itself, with the Undo of an answer: in a wide panel always, where
   * its row may be scrolled out of sight, else where that is not drawn.
   */
  const toldNow = told.flatMap(({ id, text, undo, onCard }) => {
    const item = live!.items.find((one) => itemKey(one) === id)
    const state = item && quickOf(item)
    if (item && ((state && state !== 'sent') || onCard) && inSight(item)) return []
    const reply =
      item && state === 'pending' && (wide || isOpen(item) || !rowInSight(item))
        ? repliesOf(quick[id as ItemKey]!.answers)
        : null
    const takeBack = item && reply !== null ? { label: strings.undoLabel(reply), act: () => undoQuick(item) } : undo
    return [{ id, number: id ? Number(numberIn(id)) : null, text, undo: takeBack ?? null }]
  })
  // last, so that no Undo moves for it, and not beside an answer that was not sent: that one needs the room
  const isUnsent = toldNow.some(
    ({ id }) => id && (typeof quick[id as ItemKey]?.state === 'object' || notes.left(id as ItemKey).unsent)
  )
  if (keyKept && keyboardWent && !isUnsent) toldNow.push({ id: KEPT, number: null, text: keyboardWent.why, undo: null })
  const machineStalls = filtered ? [] : machineStallsOf(board)
  /** The rows of a group under its heading, which a filter for that group has said already. */
  const groupRows = (kind: GroupKind) => {
    const { items, count, ...unsettled } = listed.groups.find((group) => group.kind === kind) ?? { items: [], count: 0 }
    if (!items.length) return []
    const rows = (some: readonly BotItem[]) => some.map((item) => rowOf(item, live!, actions, null, kind))
    if (kind === 'snoozed')
      return [
        html`<li key=${kind} class="part">
          <button class="snoozed-head" aria-expanded=${snoozedOpen} onClick=${() => setSnoozedOpen(!snoozedOpen)}>
            <span class="chevron"><${Icon} name="chevron" size=${12} /></span>
            <${Icon} name="clock" size=${13} />${strings.snoozedCount(count)}
          </button>
        </li>`,
        ...rows(items.filter((item) => snoozedOpen || item === listItem))
      ]
    return filter.kind === null || listed.groups.length > 1
      ? [
          html`<li key=${kind} class="part">
            ${list.kinds[kind]} <span class="tabular">${readyCount(count, unsettled)}</span>
          </li>`,
          ...rows(items)
        ]
      : rows(items)
  }
  const stallRows = machineStalls.length
    ? [
        html`<li key="machines" class="part">${t().health.watchdogStalls}</li>`,
        ...machineStalls.map(
          (stall) =>
            html`<li key=${stall.key}>
              <details class="machine-stall" title=${stall.detail}>
                <summary>
                  <span class="stall-why">${stall.label}</span><span class="muted">${stall.machine}</span>
                </summary>
                ${stall.detail ? html`<p>${stall.detail}</p>` : null}
              </details>
            </li>`
        )
      ]
    : []
  const nothing = board.items.length
    ? html`<strong>${list.allPinned}</strong>`
    : html`<strong>${strings.nothing}</strong><span class="muted">${strings.carryOn}</span>`
  const needsYou = waitsOnYou(board.items, live!)
  // one width for every number, so that the titles after them start at one edge
  const numbers = [...board.items, ...board.closed, ...board.threads.flatMap((thread) => thread.items)]
  const digits = Math.max(...numbers.map((one) => String(one.number).length), 1)
  const filterBar = html`<${FilterBar}
    listed=${listed}
    name=${filterName(filter, board)}
    fresh=${freshHidden}
    onClear=${clearFilter}
  />`
  /** What is over the list: at a side of its own it stands still, and only the list is scrolled. */
  const standing = html`<${ClosedNotes} items=${notes.ofClosed()} /> ${
      !pinned && board.items.length
        ? html`<p class="focus-hint"><${Icon} name="pin" size=${12} /><span>${t().focus.hint}</span></p>`
        : null
    }
    ${
      pinned
        ? html`<section class="pinned" aria-label=${t().turn.pinned}>
            <ul
              class="threads"
              onPointerEnter=${() => void (pointerOn.current = true)}
              onPointerLeave=${() => {
                pointerOn.current = false
                letGo()
              }}
            >
              ${inOrder.map(cardOf)}
            </ul>
          </section>`
        : null
    }`
  return html`<main class=${tab === 'inbox' && wide ? 'wide' : ''} style=${`--number: ${digits}ch`}>
    <div class="header">
      <${ViewSwitch}
        tab=${tab}
        inbox=${needsYou}
        pinned=${pinned ? needsYou - listed.waiting : null}
        requests=${requests?.open.length ?? 0}
        onPick=${switchTab}
      />
      <div class="status-place">
        ${asksAway ? html`<button class="asks-away" title=${asksAway} onClick=${() => showAway.current()}>${asksAway}</button>` : null}
        <${StatusLine} status=${status} open=${statusOpen} onToggle=${() => setStatusOpen(!statusOpen)} />
        <${ToldBar} told=${toldNow} />
        <p class="visually-hidden keyboard-went" role="status" aria-live="polite">${keyboardWent?.said}</p>
      </div>
      <div class="header-tools">
        <button
          class="icon-button"
          aria-label=${strings.keysTitle}
          title=${`${strings.keysTitle} (?)`}
          aria-expanded=${keysShown}
          onClick=${() => setKeysShown(!keysShown)}
        >
          <${Icon} name="keyboard" />
        </button>
        ${refreshButton}
      </div>
    </div>
    <div class="above">
      ${
        statusOpen
          ? html`<${StatusPanel}
              status=${status}
              showAll=${allCounts}
              onShowAll=${(name: string) =>
                setAllCounts((list) => (list.includes(name) ? list.filter((one) => one !== name) : [...list, name]))}
              onOpenItem=${(item: ItemRef) => {
                setStatusOpen(false)
                showInInbox(item)
              }}
            />`
          : null
      }
      ${
        keysShown
          ? html`<dl class="keys" aria-label=${strings.keysTitle}>
              <dt><kbd>J</kbd> <kbd>K</kbd></dt>
              <dd>${strings.keys.move}</dd>
              <dt><kbd>1</kbd>…<kbd>9</kbd></dt>
              <dd>${strings.keys.pick}</dd>
              <dt><kbd>→</kbd> <kbd>←</kbd></dt>
              <dd>${strings.keys.fold}</dd>
              <dt><kbd>R</kbd></dt>
              <dd>${strings.keys.snooze}</dd>
              <dt><kbd>C</kbd></dt>
              <dd>${strings.keys.chat}</dd>
              <dt><kbd>?</kbd></dt>
              <dd>${strings.keys.help}</dd>
            </dl>`
          : null
      }
      ${notices}
      ${
        tab === 'inbox' && threadError
          ? html`<div class="notice danger" role="alert"><strong>${t().focus.notSaved}</strong>${threadError}</div>`
          : null
      }
    </div>
    ${
      tab === 'requests'
        ? html`<${RequestsList}
            view=${requests!}
            unfolded=${unfoldedRequests}
            releasedOpen=${releasedOpen}
            colors=${board.colors}
            chevron=${html`<${Icon} name="chevron" size=${12} />`}
            onToggle=${(uid: string) =>
              setUnfoldedRequests((list) => (list.includes(uid) ? list.filter((one) => one !== uid) : [...list, uid]))}
            onToggleReleased=${() => setReleasedOpen(!releasedOpen)}
            onOpenItem=${showInInbox}
          />`
        : html`<div class="turns">
            <div class="left-pane">
              ${wide ? html`<div class="standing">${standing}</div>` : null}
              <div class="left-side"><div class="left">
                ${wide ? null : standing}
              <${ItemsList}
                listed=${listed}
                filter=${filter}
                bar=${filtered ? filterBar : null}
                name=${filterName(filter, board)}
                onFilter=${filterBy}
              >
                <ul class="pile-rows" aria-label=${list.all}>
                  ${GROUPS.flatMap((kind) => [...groupRows(kind), ...(kind === 'stalled' ? stallRows : [])])}
                </ul>
                ${listed.all || filtered ? null : html`<p class="empty">${nothing}</p>`}
              </${ItemsList}>
              </div></div>
            </div>
            ${
              wide || sideItem
                ? html`<div class=${wide ? 'side' : 'side over'}>
                    ${
                      sideItem
                        ? html`<${ItemAtRight}
                            ...${wide ? atRight(sideItem) : { label: labelOf(sideItem), closed: false, card: null, thread: null, state: besideOf(sideKey!) }}
                            opened=${`${sideKey} ${foldsOpen?.key === sideKey ? foldsOpen.seq : 0}`}
                            scrolled=${scrolled.current}
                            item=${sideItem}
                            room=${roomNameOf(sideItem, board)}
                            quality=${board.quality[sideKey!] ?? []}
                            folds=${foldsOpen?.key === sideKey ? foldsOpen.open : []}
                            file=${openedFile}
                            notes=${notes.here(sideItem)}
                            onFile=${{
                              over: false,
                              open: (one: QuestionFile) => openFile(sideItem, one, besideQuestion(sideKey!, one))
                            }}
                            over=${!wide}
                            onFileClosed=${closeFile}
                            onLarge=${notes.here(sideItem).onLarge}
                            onLeave=${leaveItem}
                            colors=${board.colors}
                          />`
                        : html`<p class="muted side-none">${t().turn.opensHere}</p>`
                    }
                  </div>`
                : null
            }
          </div>`
    }
    ${
      large
        ? html`<${LargePictures}
            key=${itemKey(large.item)}
            large=${large}
            here=${notes.here(large.item)}
            newer=${newerThan(large)}
            onChange=${setLarge}
            onClosed=${() => setLarge(null)}
          />`
        : null
    }
  </main>`
}
