// The panel: a header with the Inbox and Requests switch, the pinned threads by whose turn it is with the
// evidence of the open question beside them where there is room, then the items grouped by status. What is
// open, picked and typed is kept in the plugin's store: Orca closes this page whenever its sidebar is collapsed.
import { html, useEffect, useLayoutEffect, useMemo, useRef, useState } from '../vendor/preact.mjs'
import { asksForYou, findItem, hasYourAnswer, itemKey, picturesToSee, whenLabel, type ItemKey } from '../items'
import { t } from '../i18n'
import type { Board, BotItem, FocusRequest, PrQuality, ThreadChange } from '../protocol'
import { plainText } from '../detail'
import { detailsAfterBoardRead, detailsReading, type DetailState } from './details'
import { afterAnswer } from './answering'
import { Detail, type EvidenceHere, type MergeActions, type QuickState } from './card-view'
import {
  asksOn,
  carried,
  draftsFrom,
  lastWins,
  startDraft,
  stillWanted,
  unsentWords,
  within,
  type Answer,
  type Draft,
  type Drafts
} from './drafts'
import { EvidencePane, opensByItself } from './evidence-view'
import { NO_PLACE, cardsOpen, placeFrom, roomOf, withEvidence, type ListKind, type Place } from './layout'
import { ListPane, NotPinned, PileLine, listName, recentHeading } from './piles-view'
import { ItemNumber, PictureMark, RowMeta, StallLine, type NudgeState } from './meta-view'
import { StatusLine, StatusPanel } from './status-view'
import { closeConfirms, nextMerge, requestMerge, type MergeEntry, type MergeStep } from './merge-view'
import { prRef, readyPrs, undecided, type MergeablePr } from '../merge'
import { prKey } from '../quality'
import { BotMenu, EVERY_BOT, TopicChips, ViewSwitch, type Scope, type Tab } from './nav-view'
import { Icon } from './icon'
import { followBoard } from './live-updates'
import { readNotice } from './read-notice'
import { isFresh as isFreshAsk, markSeen as markRead, seenFrom, type Seen } from './seen'
import { isTypedIn, keyRows } from './keys'
import {
  MAX_THREADS,
  isYourTurn,
  itemOnCard,
  needsYouNow,
  PILES,
  countOf,
  pilesOf,
  pileOrder,
  readyOn,
  restOf,
  threadView,
  turnsOf,
  type PileKind,
  type ThreadEntry,
  type ThreadView
} from '../focus'
import {
  BotsLine,
  EditButton,
  EditThread,
  RowActs,
  ThreadCard,
  ThreadChooser,
  ThreadLine,
  ThreadHead,
  ThreadNote,
  ItemHead,
  ItemList,
  inParts,
  lineParts,
  type Choosing
} from './focus-view'
import { buildRequests, partOfLine } from '../request'
import { PartOfLine, RequestsList, type ItemRef } from './requests-view'
import { topicOf, type Hue } from '../topic'
import {
  askOf,
  buildView,
  waitsOnYou,
  isSnoozed,
  moreAsks,
  moreAsksLabel,
  moreLabel,
  snoozeChoices,
  type Oldest,
  type SectionKey,
  type SectionView
} from './view'

const REFRESH_EVERY_MS = 3 * 60_000
/** How often the counts and ages follow the clock while nothing is read. */
const CLOCK_EVERY_MS = 30_000
const SEEN_KEY = 'seen'
const SHOW_ALL_KEY = 'showAll'
const TAB_KEY = 'tab'
const DRAFTS_KEY = 'drafts'
const PLACE_KEY = 'place'
/** How long a reply sent from a row can still be taken back. */
const UNDO_MS = 4_000
/** How long a thread's card says an answer was sent before it goes on to the thread's next question. */
const SENT_SHOWN_MS = 5_000
/** Several calls to GitHub, a message, and maybe another merge before this one: the longest Orca waits. */
const MERGE_TIMEOUT_MS = 120_000
const FIRST_READ_RETRIES = 3
const RETRY_AFTER_MS = 3_000

export function Row({
  item,
  thread = null,
  pile = null,
  acts = null,
  room,
  topic,
  partOf,
  showStatus,
  now,
  expanded,
  detail,
  openNote,
  folds,
  snoozedHere,
  quality,
  fresh,
  isNew,
  quick,
  answers,
  selected,
  onToggle,
  onOpenChat,
  onSnooze,
  onQuick,
  onAnswer,
  onUndo,
  draft,
  onDraft,
  evidence,
  nudge,
  onNudge,
  merge,
  colors
}: {
  item: BotItem
  /** The pinned thread whose card this row is in: the card says its name and turn, the row the rest. */
  thread?: ThreadView | null
  /** The list of a pile this row is in: one line, whose card has the plus and the pin at its end. */
  pile?: PileKind | null
  /** The row's plus and pin, and what they ask; in a thread, what changes it or takes an answer back. */
  acts?: unknown
  /** The group whose room the item was raised in, by name. */
  room: string | null
  topic: string
  /** The request the item is part of, by title, when its description names one. */
  partOf: { title: string; found: boolean } | null
  /** Its status beside the stage, in Other work, where statuses mix. */
  showStatus: boolean
  now: number
  expanded: boolean
  detail: DetailState | undefined
  openNote: string | null
  folds: { open: FocusRequest['open']; seq: number } | null
  snoozedHere: boolean
  /** What the item's pull requests do to the code health counts. */
  quality: PrQuality[]
  fresh: boolean
  /** The same of any item of its thread. */
  isNew: (item: BotItem) => boolean
  quick: QuickState | undefined
  answers: Answer[] | undefined
  selected: boolean
  onToggle: () => void
  onOpenChat: () => void
  onSnooze: (until: number | null) => void
  onQuick: () => void
  onAnswer: (answers: Answer[], question: string | null) => void
  onUndo: () => void
  draft: Draft | undefined
  onDraft: (draft: Draft | null) => void
  evidence: EvidenceHere
  nudge: NudgeState | undefined
  onNudge: () => void
  merge: MergeActions
  /** The colours the Bot colors setting chooses, by name in lower case. */
  colors: Readonly<Record<string, Hue>>
}) {
  // what waits on you gets a bar under the row, shown on hover or keyboard focus: one card moves at a time
  const triage = !thread && !pile && !expanded && item.status === 'needs_you' && !isSnoozed(item, now)
  // open in a thread of several, or of another name, it is a sheet on the ground of the thread, under the head of that
  const sheet = thread !== null && expanded && inParts(thread, item)
  const ask = askOf(item, now)
  const strings = t().panel
  /** What a press answers, with the pictures not seen from the row. */
  const withPictures = (reply: string) => (item.pictures ? `${reply}, ${strings.withPictures(item.pictures)}` : reply)
  return html`<li
    id=${`item-${itemKey(item)}`}
    class=${[expanded ? 'expanded' : triage ? 'triage' : '', selected ? 'selected' : ''].join(' ').trim()}
  >
    <button
      class="item"
      data-key=${itemKey(item)}
      aria-expanded=${expanded}
      title=${`${item.number} ${item.title}${ask ? `\n${ask}` : ''}`}
      onClick=${onToggle}
    >
      ${
        sheet
          ? html`<${ItemHead} item=${item} room=${room} now=${now} colors=${colors} />`
          : thread
            ? html`<${ThreadLine}
                view=${thread}
                item=${item}
                room=${room}
                parts=${
                  expanded
                    ? null
                    : lineParts(
                        thread,
                        {
                          leaving: quick === 'pending',
                          draft,
                          fresh: isNew
                        },
                        now
                      )
                }
                colors=${colors}
              />`
            : pile
              ? html`<${PileLine}
                  item=${item}
                  ready=${pile !== 'ready' && readyPrs(item, quality).length > 0}
                  fresh=${fresh}
                  expanded=${expanded}
                  quick=${quick}
                  room=${room}
                  now=${now}
                  colors=${colors}
                />`
              : html` <span class=${fresh ? 'unread on' : 'unread'} title=${fresh ? strings.newSince : undefined}
                    >${fresh ? html`<span class="visually-hidden">${strings.newPrefix}</span>` : null}</span
                  >
                  <${ItemNumber} number=${item.number} />
                  <span class="title">${item.title}</span>
                  <span class="age tabular">${whenLabel(item.activityAt, now)}</span>
                  ${
                    expanded || !ask
                      ? null
                      : html`<span class="ask clamp3"><${PictureMark} count=${picturesToSee(item)} />${ask}</span>${
                            moreAsks(item)
                              ? html`<span class="more-asks">${moreAsksLabel(moreAsks(item))}</span>`
                              : null
                          }`
                  }
                  ${partOf ? html`<${PartOfLine} line=${partOf} />` : null}
                  ${
                    expanded
                      ? null
                      : html`<${RowMeta}
                          item=${item}
                          topic=${topic}
                          room=${room}
                          showStatus=${showStatus}
                          now=${now}
                          colors=${colors}
                          quality=${quality}
                        />`
                  }`
      }
    </button>
    ${pile && expanded ? null : acts} ${thread && expanded && !sheet ? html`<${ThreadNote} view=${thread} />` : null}
    ${
      item.stalled && ((!thread && !pile) || expanded)
        ? html`<${StallLine} stalled=${item.stalled} bot=${item.bot} now=${now} nudge=${nudge} onNudge=${onNudge} />`
        : null
    }
    ${
      triage
        ? html`<div class=${`quickbar${quick ? ' active' : ''}`}>
            ${
              quick === 'pending'
                ? html`<button
                    class="icon-button small undo"
                    onClick=${onUndo}
                    title=${strings.undoTitle(answers?.map((answer) => answer.reply).join(', ') ?? '')}
                    aria-label=${strings.undoLabel(answers?.map((answer) => answer.reply).join(', ') ?? '')}
                  >
                    ${strings.undo}
                  </button>`
                : quick === 'sending'
                  ? html`<span class="quick-note" role="status" aria-label=${strings.sendingNow}>…</span>`
                  : quick === 'sent'
                    ? html`<span class="quick-note sent" role="status" aria-label=${strings.sentShort(item.bot)}
                        ><${Icon} name="check" size=${14}
                      /></span>`
                    : html`${
                          quick
                            ? html`<span
                                class="quick-note error"
                                role="alert"
                                title=${(quick as { error: string }).error}
                                >!</span
                              >`
                            : item.quickReply
                              ? html`${
                                    item.pictures
                                      ? html`<span class="has-pictures" aria-hidden="true"
                                          ><${Icon} name="picture" size=${14}
                                        /></span>`
                                      : null
                                  }<button
                                    class="icon-button small send"
                                    onClick=${onQuick}
                                    data-tip=${withPictures(strings.replyTip(item.quickReply.label, item.bot))}
                                    aria-label=${withPictures(strings.replyLabel(item.quickReply.label, item.bot))}
                                  >
                                    <${Icon} name="check" size=${14} />
                                  </button>`
                              : null
                        }
                        <button
                          class="icon-button small"
                          onClick=${() => onSnooze(snoozeChoices(Date.now())[0]!.until)}
                          title=${strings.snoozeTomorrowKey}
                          aria-label=${strings.snoozeTomorrow}
                        >
                          <${Icon} name="clock" size=${14} />
                        </button>`
            }
          </div>`
        : null
    }
    ${
      expanded
        ? html`<${Detail}
            key=${`${itemKey(item)} ${folds?.seq ?? 0}`}
            item=${item}
            room=${room}
            state=${detail}
            openNote=${openNote}
            quick=${quick}
            answers=${answers}
            onAnswer=${onAnswer}
            onUndo=${onUndo}
            inThread=${thread !== null || pile !== null}
            foot=${pile ? acts : null}
            draft=${draft}
            onDraft=${onDraft}
            evidence=${evidence}
            snoozedHere=${snoozedHere}
            onSnooze=${onSnooze}
            onOpenChat=${onOpenChat}
            folds=${folds?.open ?? []}
            colors=${colors}
            quality=${quality}
            merge=${merge}
          />`
        : null
    }
  </li>`
}

type RowActions = {
  fresh: (item: BotItem) => boolean
  quick: (item: BotItem) => QuickState | undefined
  answers: (item: BotItem) => Answer[] | undefined
  onQuick: (item: BotItem) => void
  onAnswer: (item: BotItem, answers: Answer[], question: string | null) => void
  onUndo: (item: BotItem) => void
  selected: ItemKey | null
  isOpen: (item: BotItem) => boolean
  draft: (item: BotItem) => Draft | undefined
  onDraft: (item: BotItem, draft: Draft | null) => void
  evidence: (item: BotItem) => EvidenceHere
  details: Record<ItemKey, DetailState>
  openNote: { key: ItemKey; text: string } | null
  foldsOpen: { key: ItemKey; open: FocusRequest['open']; seq: number } | null
  onToggle: (item: BotItem) => void
  onOpenChat: (item: BotItem) => void
  onSnooze: (item: BotItem, until: number | null) => void
  nudge: (item: BotItem) => NudgeState | undefined
  onNudge: (item: BotItem) => void
  merges: (item: BotItem) => MergeEntry[]
  onMerge: (item: BotItem, pr: MergeablePr, step: MergeStep) => void
  /** A row's plus and pin, and what they ask, in words at the end of a card in a pile; the buttons of a thread's row. */
  acts: (item: BotItem, thread: ThreadView | null, pile: PileKind | null) => unknown
}

/** An item's row with what the panel holds for it, listed or in the card of its thread. */
function rowOf(
  item: BotItem,
  board: Board,
  showStatus: boolean,
  actions: RowActions,
  thread: ThreadView | null = null,
  pile: PileKind | null = null
) {
  // a card's row stays the same one as the thread goes on to its next item, so the keyboard stays on it
  return html`<${Row}
    key=${thread ? undefined : itemKey(item)}
    item=${item}
    thread=${thread}
    pile=${pile}
    acts=${actions.acts(item, thread, pile)}
    room=${board.groups.find((entry) => entry.id === item.groupId)?.name ?? null}
    topic=${topicOf(item, board.areas)}
    partOf=${partOfLine(item, board)}
    colors=${board.colors}
    showStatus=${showStatus}
    now=${board.loadedAt}
    expanded=${actions.isOpen(item)}
    detail=${actions.details[itemKey(item)]}
    openNote=${actions.openNote?.key === itemKey(item) ? actions.openNote.text : null}
    folds=${actions.foldsOpen?.key === itemKey(item) ? actions.foldsOpen : null}
    snoozedHere=${board.snoozedHere.includes(itemKey(item))}
    quality=${board.quality[itemKey(item)] ?? []}
    fresh=${actions.fresh(item)}
    isNew=${actions.fresh}
    quick=${actions.quick(item)}
    answers=${actions.answers(item)}
    selected=${actions.selected === itemKey(item)}
    onToggle=${() => actions.onToggle(item)}
    onOpenChat=${() => actions.onOpenChat(item)}
    onSnooze=${(until: number | null) => actions.onSnooze(item, until)}
    onQuick=${() => actions.onQuick(item)}
    onAnswer=${(answers: Answer[], question: string | null) => actions.onAnswer(item, answers, question)}
    onUndo=${() => actions.onUndo(item)}
    draft=${actions.draft(item)}
    onDraft=${(draft: Draft | null) => actions.onDraft(item, draft)}
    evidence=${actions.evidence(item)}
    nudge=${actions.nudge(item)}
    onNudge=${() => actions.onNudge(item)}
    merge=${{
      entries: actions.merges(item),
      onStep: (pr: MergeablePr, step: MergeStep) => actions.onMerge(item, pr, step)
    }}
  />`
}

/** One list of rows, as a section's day or the snoozed items show them. */
function Rows({
  items,
  label,
  board,
  showStatus,
  actions
}: {
  items: BotItem[]
  label: string
  board: Board
  showStatus: boolean
  actions: RowActions
}) {
  return html`<ul class="rows" aria-label=${label}>
    ${items.map((item) => rowOf(item, board, showStatus, actions))}
  </ul>`
}

/** Needs you, Stalled or Other work: rows newest first under their day, the section's name only beside another one. */
function Section({
  section,
  board,
  titled,
  actions,
  onMore
}: {
  section: SectionView
  board: Board
  titled: boolean
  actions: RowActions
  onMore: () => void
}) {
  const strings = t()
  return html`<section class="group" aria-label=${section.label}>
    ${
      titled
        ? html`<h2 class="section-head">
            <span class="group-label">${section.label}</span>
            <span class="group-count tabular">${section.count}</span>
          </h2>`
        : null
    }
    ${
      section.key === 'other'
        ? html`<p class="legend">
            ${(['in_progress', 'waiting', 'planned'] as const).map(
              (status) => html`<b>${strings.status[status]}</b>: ${strings.panel.legend[status]} `
            )}
          </p>`
        : null
    }
    ${section.days.map(
      (day) =>
        html`<h3 class="day">${day.label}</h3>
          <${Rows}
            items=${day.rows}
            label=${`${section.label}, ${day.label}`}
            board=${board}
            showStatus=${section.key === 'other'}
            actions=${actions}
          />`
    )}
    ${
      section.machineStalls.length
        ? html`<ul class="rows" aria-label=${t().health.watchdogStalls}>
            ${section.machineStalls.map(
              (stall) =>
                html`<li key=${stall.key}>
                  <details class="machine-stall" title=${stall.detail}>
                    <summary>
                      <span class="stall-why">${stall.label}</span><span class="muted">${stall.machine}</span>
                    </summary>
                    ${stall.detail ? html`<p>${stall.detail}</p>` : null}
                  </details>
                </li>`
            )}
          </ul>`
        : null
    }
    ${
      section.hidden > 0 || section.canCollapse
        ? html`<button class="more" onClick=${onMore}>
            ${section.hidden > 0 ? moreLabel(section.hidden) : strings.panel.showLess}
          </button>`
        : null
    }
  </section>`
}
/**
 * A value kept in the plugin's store: read once, with what changed here meanwhile over it, then written as it changes.
 * Without the store it is only kept while the page is open. The third part says it was read, or can't be.
 */
function useStored<Value>(
  key: string,
  none: Value,
  read: (stored: unknown) => Value,
  merge: (stored: Value, now: Value) => Value,
  write: (value: Value) => unknown = (value) => value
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
    const next = JSON.stringify(write(value))
    // what was just read is there already
    if (kept.current !== null && kept.current !== next) save.current(next)
    kept.current = next
  }, [value, state])
  return [value, setValue, state !== 'loading'] as const
}
const NO_DRAFTS: Drafts = {}

/** An answer on its way: the question it is for, and the one the board said was asked when it was given. */
type Leaving = { state: QuickState; answers: Answer[]; question: string | null; board: string | null }

/** An item's row button, which the keyboard moves between. */
const rowButton = (item: BotItem) =>
  document.querySelector<HTMLButtonElement>(`button.item[data-key="${CSS.escape(itemKey(item))}"]`)

const toggle = (list: SectionKey[], key: SectionKey) =>
  list.includes(key) ? list.filter((one) => one !== key) : [...list, key]

export function App() {
  const [board, setBoard] = useState<Board | null>(null)
  // time goes by between two reads, and a saved board may be days old: what counts by age or snooze goes by the clock
  const now = Date.now()
  const live = board && { ...board, loadedAt: now }
  const [, tick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => tick((count) => count + 1), CLOCK_EVERY_MS)
    return () => clearInterval(timer)
  }, [])
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [scope, setScope] = useState<Scope>(EVERY_BOT)
  const [topic, setTopic] = useState<string | null>(null)
  const [uncapped, setUncapped] = useState<SectionKey[]>([])
  const [snoozedOpen, setSnoozedOpen] = useState(false)
  // only what needs you, until the person asks for all the work; remembered in the plugin's store
  const [showAll, setShowAll] = useState(false)
  useEffect(() => {
    orca.host.call('storage.get', { key: SHOW_ALL_KEY }).then(
      (stored) => setShowAll(stored.value === true),
      () => undefined
    )
  }, [])
  function switchShowAll(): void {
    const next = !showAll
    setShowAll(next)
    void orca.host.call('storage.set', { key: SHOW_ALL_KEY, value: next }).catch(() => undefined)
  }
  // the list of items, or the requests they belong to; remembered in the plugin's store, as Show all work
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
  const [room, setRoom] = useState(() => roomOf(globalThis.innerWidth ?? 0))
  /** The field typed in as the width changed: an open list moves in the page then, and is drawn anew. */
  const typedIn = useRef<{ field: HTMLTextAreaElement; at: number; from: number; to: number } | null>(null)
  const fields = () => [...document.querySelectorAll<HTMLTextAreaElement>('.np-list textarea')]
  useEffect(() => {
    let last = room
    const measure = () => {
      const next = roomOf(globalThis.innerWidth)
      if (next === last) return
      last = next
      const field = document.activeElement as HTMLTextAreaElement
      const at = fields().indexOf(field)
      typedIn.current = at < 0 ? null : { field, at, from: field.selectionStart, to: field.selectionEnd }
      setRoom(next)
    }
    globalThis.addEventListener('resize', measure)
    return () => globalThis.removeEventListener('resize', measure)
  }, [])
  useLayoutEffect(() => {
    const was = typedIn.current
    typedIn.current = null
    const field = was && fields()[was.at]
    if (!field || field === was.field) return
    field.focus()
    field.selectionStart = was.from
    field.selectionEnd = was.to
  }, [room])
  const [choosing, setChoosing] = useState<{ key: ItemKey; kind: Choosing } | null>(null)
  const [answering, setAnswering] = useState<ItemKey[]>([])
  /** The threads whose older closed items show. */
  const [olderIn, setOlderIn] = useState<string[]>([])
  const [threadError, setThreadError] = useState<string | null>(null)
  // where the person is in the panel, and what they have begun to answer: read back when the page opens again
  const [place, setPlace, placeRead] = useStored<Place>(PLACE_KEY, NO_PLACE, placeFrom, (stored, now) =>
    now === NO_PLACE ? stored : now
  )
  const [drafts, setDrafts, draftsRead] = useStored<Drafts>(
    DRAFTS_KEY,
    NO_DRAFTS,
    draftsFrom,
    (stored, now) => ({ ...stored, ...now }),
    within
  )
  const moveTo = (change: Partial<Place>) => setPlace((now) => ({ ...now, ...change }))
  const { editing } = place
  useEffect(() => {
    if (board && draftsRead) setDrafts((all) => stillWanted(all, board))
  }, [board, draftsRead])
  const changeDraft = (item: BotItem, change: (draft: Draft | undefined) => Draft | null) =>
    setDrafts((all) => {
      const { [itemKey(item)]: before, ...others } = all
      const draft = change(before)
      return draft ? { ...others, [itemKey(item)]: draft } : others
    })
  const setDraft = (item: BotItem, draft: Draft | null) => changeDraft(item, () => draft)

  const pinned = (board?.threads.length ?? 0) > 0
  const threads = live ? live.threads.map((thread) => threadView(thread, live, answering)) : []
  const { yours, bots } = turnsOf(threads)
  const open = cardsOpen(
    place,
    threads.map((view) => ({ state: view.state, keys: view.entries.map(itemKey) })),
    // with threads pinned, an item in none of them opens in the list, beside whatever is open here
    new Set(pinned ? board!.threads.flatMap((thread) => thread.items.map(itemKey)) : board?.items.map(itemKey)),
    pinned ? room : 'narrow'
  )
  // whose turn a thread is may change with each bot still to be read, and so may the card that gives its place
  const unsure =
    !!board?.reading?.length ||
    threads.some((view) =>
      view.entries.some((one) => one.state === 'unread' && [place.chosen, place.aside].includes(itemKey(one)))
    )
  // a card that gave its place to another is let go, so that it does not open again by itself once that one closes
  useEffect(() => {
    if (
      board &&
      placeRead &&
      pinned &&
      !unsure &&
      room !== 'narrow' &&
      (place.chosen !== open.main || place.aside !== open.aside)
    )
      moveTo({ chosen: open.main, aside: open.aside })
  }, [board, placeRead, pinned, unsure, room, place.chosen, place.aside, open.main, open.aside])
  const rest = board && pinned ? restOf(board).items : []
  /** The item open in the list of what is not pinned. */
  const listItem = place.list ? (rest.find((item) => itemKey(item) === place.item) ?? null) : null
  const openKeys = [open.main, open.aside, listItem && itemKey(listItem)].filter((key) => key !== null)
  const isOpen = (item: BotItem) => openKeys.includes(itemKey(item))
  const piles = board && pinned ? pilesOf(board, now) : null
  const listOf = (item: BotItem): ListKind =>
    PILES.find((kind) => piles?.[kind].some((one) => itemKey(one) === itemKey(item))) ?? 'all'
  /** What the open pile showed last, with the time each row was placed by. */
  const lastShown = useRef<{ list: ListKind | null; at: Map<ItemKey, number> }>({ list: null, at: new Map() })
  const openedIn = (kind: PileKind) => (lastShown.current.list === kind ? lastShown.current.at : null)
  /** The time that places a row: one no longer of the open pile keeps its place, whatever moved it. */
  const placedAt = (kind: PileKind, item: BotItem): number =>
    (piles?.[kind].includes(item) ? null : openedIn(kind)?.get(itemKey(item))) ?? item.activityAt
  // the item open in a pile stays in it once answered or merged, until it folds; a row whose item went to another
  // pile stays until the list closes; one whose pull request GitHub works out again, until that is known
  const staysIn = (kind: PileKind, item: BotItem) =>
    item === listItem ||
    (openedIn(kind)?.has(itemKey(item)) &&
      (needsYouNow(item, live!) || (!isSnoozed(item, now) && undecided(item, board!.quality[itemKey(item)]))))
  const inPile = PILES.flatMap((kind) =>
    kind !== place.list || !piles
      ? []
      : rest
          .filter((item) => piles[kind].includes(item) || staysIn(kind, item))
          .sort((a, b) => pileOrder(kind, placedAt(kind, a), placedAt(kind, b)))
  )
  /** The open list: a pile with nothing left in it has none, as it has no button. */
  const list: ListKind | null = !piles ? null : place.list === 'all' || inPile.length ? place.list : null
  // a pile emptied while it was open does not open by itself with the next item, nor the recent one if time
  // emptied it while the panel was closed
  const lastList = useRef<ListKind | null>(null)
  const recentOver = place.list === 'recent' && piles !== null && !board?.reading?.length
  useEffect(() => {
    if (list === null && place.list !== null && (recentOver || lastList.current === place.list))
      moveTo({ list: null, item: null })
    lastList.current = list
  }, [list, place.list, recentOver])
  useEffect(() => {
    const at = new Map(list && list !== 'all' ? inPile.map((item) => [itemKey(item), placedAt(list, item)]) : [])
    lastShown.current = { list, at }
  })
  /** Opens a list with the keyboard on its first item, or closes it with the keyboard back on its button. */
  function showList(next: ListKind | null): void {
    const back = list
    moveTo({ list: next, item: null })
    focusSoon(() =>
      next
        ? (document.querySelector<HTMLElement>('.np-list .item') ?? document.querySelector<HTMLElement>('.np-list'))
        : (document.querySelector<HTMLElement>(`[data-list="${back}"]`) ??
          document.querySelector<HTMLElement>('.np-all'))
    )
  }
  const threadOf = (key: ItemKey) => threads.find((one) => one.entries.some((each) => itemKey(each) === key))
  /** Folds the card if it is open. Where one card shows at a time, the one it hid stays away too. */
  const fold = (key: ItemKey) =>
    setPlace((now) => ({
      ...now,
      chosen: now.chosen === key ? null : now.chosen,
      aside: now.aside === key || (now.chosen === key && room === 'narrow') ? null : now.aside,
      item: now.item === key ? null : now.item
    }))
  const [details, setDetails] = useState<Record<ItemKey, DetailState>>({})
  const [openNote, setOpenNote] = useState<{ key: ItemKey; text: string } | null>(null)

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
      const shown = latest.current.openKeys
      setDetails((all) => detailsAfterBoardRead(all, next.items, shown))
      for (const item of next.items) if (shown.includes(itemKey(item))) void readDetail(item)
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
    seen !== null && live !== null && needsYouNow(item, live) && isFreshAsk(seen, item, readyRefs(item))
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

  // a reply from the row leaves after a few seconds, so a slip of the finger can still be taken back
  const [quick, setQuick] = useState<Record<ItemKey, Leaving>>({})
  const timers = useRef<Record<ItemKey, ReturnType<typeof setTimeout>>>({})
  /**
   * The answer on its way from here, whatever the board says is asked: a card may have read a new question
   * before the board did. One that left is said until the board shows it as given, or asks something else;
   * one refused also for as long as its replies are on the card.
   */
  const quickOf = (item: BotItem): QuickState | undefined => {
    const leaving = quick[itemKey(item)]
    if (!leaving) return undefined
    const { state, question, board: asks } = leaving
    if (state === 'pending' || state === 'sending') return state
    if (state === 'sent' && item.answeredAt !== null) return undefined
    const refused = typeof state === 'object' && drafts[itemKey(item)]?.question === question
    return refused || item.questionId === question || item.questionId === asks ? state : undefined
  }
  const setState = (key: ItemKey, state: QuickState) =>
    setQuick((all) => (all[key] ? { ...all, [key]: { ...all[key], state } } : all))
  const isLeaving = (item: BotItem) => quickOf(item) === 'pending'
  const [announce, setAnnounce] = useState<string | null>(null)
  function say(text: string): void {
    setAnnounce(text)
    setTimeout(() => setAnnounce((current) => (current === text ? null : current)), 6_000)
  }
  /** The row's one gesture sends the recommended reply. It is a draft until it left, as what a card picks is. */
  function quickAnswer(item: BotItem): void {
    if (!item.quickReply) return
    const { question, label } = item.quickReply
    const answers = [{ question: plainText(question), reply: plainText(label) }]
    const before = drafts[itemKey(item)]
    const asks = [{ question, replies: [{ label, recommended: true }] }]
    if (!sendAnswer(item, answers, item.questionId)) return
    beforeQuick.current[itemKey(item)] = before ?? null
    // words typed in its card stay beside the reply, for its Undo
    const from = before ?? startDraft(item.questionId, asks, Date.now())
    setDraft(item, {
      ...(from.question === item.questionId ? from : carried(from, item.questionId, asks, Date.now())),
      held: { [answers[0]!.question]: answers[0]!.reply },
      reopened: null,
      at: Date.now()
    })
  }
  // what a card held before its row's one gesture, for its Undo
  const beforeQuick = useRef<Record<ItemKey, Draft | null>>({})
  /** Lets the answers leave after the time to take them back; false when there is nothing to send or one is on its way. */
  function sendAnswer(item: BotItem, answers: Answer[], question: string | null): boolean {
    const key = itemKey(item)
    // a refused answer can be sent again; one waiting or gone cannot be sent twice
    if (!answers.length || typeof quickOf(item) === 'string') return false
    sawQuestion(item, question)
    stopAnswering(item)
    delete beforeQuick.current[key]
    setAnswering((list) => [...list, key])
    setQuick((all) => ({ ...all, [key]: { state: 'pending', answers, question, board: item.questionId } }))
    // an open card says it itself; a folded row has only this line to say so
    if (!isOpen(item)) say(t().panel.answerLeaves(answers.map((answer) => answer.reply).join(', ')))
    timers.current[key] = setTimeout(() => void deliver(item, key, answers, question), UNDO_MS)
    return true
  }
  // by item: when its card goes on after an answer sent, called off when the item is answered again. A refused
  // answer keeps its card, so that it is not missed
  const sentTimers = useRef<Record<ItemKey, ReturnType<typeof setTimeout>>>({})
  function stopAnswering(item: BotItem): void {
    clearTimeout(sentTimers.current[itemKey(item)])
    setAnswering((list) => list.filter((key) => key !== itemKey(item)))
  }
  function undoQuick(item: BotItem): void {
    const key = itemKey(item)
    clearTimeout(timers.current[key])
    delete timers.current[key]
    stopAnswering(item)
    setAnnounce(null)
    if (key in beforeQuick.current) setDraft(item, beforeQuick.current[key]!)
    setQuick((all) => {
      const next = { ...all }
      delete next[key]
      return next
    })
    // an unfolded card puts the keyboard back on the question itself
    const thread = threadOf(key)
    if (!isOpen(item)) (rowButton(item) ?? (thread && inCard(thread.id, '.item')))?.focus()
  }
  async function deliver(item: BotItem, key: ItemKey, answers: Answer[], question: string | null): Promise<void> {
    delete timers.current[key]
    setState(key, 'sending')
    // the card is about to leave Needs you: the keyboard goes on with the next one
    const rows = [...document.querySelectorAll<HTMLButtonElement>('button.item[data-key]')]
    const at = rows.findIndex((row) => row.dataset.key === itemKey(item))
    const hadFocus = at >= 0 && rows[at]!.closest('li')?.contains(document.activeElement)
    try {
      const answer = await orca.plugin.request('item.answer', {
        number: item.number,
        bot: item.bot,
        server: item.server,
        answers,
        // Orca refuses a request holding an undefined value
        ...(question === null ? {} : { asked: question })
      })
      setState(key, answer.sent ? 'sent' : { error: answer.reason ?? t().panel.notSent })
      if (!answer.sent) return
      changeDraft(item, (draft) => unsentWords(draft, answers, Date.now()))
      say(t().panel.quickSent(answers.map((answer) => answer.reply).join(', '), item.bot, item.number))
      sentTimers.current[itemKey(item)] = setTimeout(() => stopAnswering(item), SENT_SHOWN_MS)
      const wasOpen = goOnAfter(item)
      if (rows[at]?.closest('.thread')) {
        // the keyboard goes on with the first thread of yours, once the board says whose turn each is
        await wasOpen
        if (hadFocus) focusSoon(nextOfYours)
        return
      }
      // the list keeps its place: once the card has folded, the row after it is in view, with the keyboard if it had it
      const next = rows[at + 1] ?? rows[at - 1]
      if (hadFocus) next?.focus({ preventScroll: true })
      if (hadFocus || wasOpen) setTimeout(() => next?.scrollIntoView({ block: 'nearest' }))
    } catch (failure) {
      setState(key, { error: failure instanceof Error ? failure.message : String(failure) })
    }
  }

  /** After an answer sent, its open card folds and the board is read again; null when it was folded, and the list stays. */
  function goOnAfter(item: BotItem): Promise<void> | null {
    const { readBoard } = afterAnswer(latest.current.openKeys, itemKey(item))
    if (!readBoard) return null
    fold(itemKey(item))
    return refresh()
  }
  const nextOfYours = () => document.querySelector<HTMLElement>('.yours .item, .np-all')

  // a card opened while it needed you stays in Needs you until folded, so an answer does not move it out of sight
  const [openedFromNeedsYou, setOpenedFromNeedsYou] = useState<ItemKey | null>(null)
  const openInView = pinned ? listItem && itemKey(listItem) : open.main
  const keep = openInView !== null && openInView === openedFromNeedsYou ? openInView : null
  async function toggleItem(item: BotItem): Promise<void> {
    const key = itemKey(item)
    if (isOpen(item)) {
      sawCard(item)
      return fold(key)
    }
    delete readFor.current[key]
    pressed.current = key
    const view = threadOf(key)
    // an item not pinned opens in the list, whatever the threads show; a thread of the bots beside yours
    if (pinned && !view) moveTo({ item: key, list: place.list ?? listOf(item) })
    else
      setPlace((now) => ({
        ...now,
        ...(room !== 'narrow' && view && !isYourTurn(view)
          ? { aside: key }
          : { chosen: key, ...(room === 'narrow' ? { aside: null } : {}) })
      }))
    setOpenedFromNeedsYou(item.status === 'needs_you' ? key : null)
    setOpenNote(null)
    if (details[key]?.status !== 'ready') await readDetail(item)
  }
  /** The card opened by a press, until what it asks is on screen. */
  const pressed = useRef<ItemKey | null>(null)
  // a card found open is read as one just opened, and one whose bot asks something else is read again. That question
  // is seen once the person does something with it: the card may have been left open with nobody there
  const readFor = useRef<Record<ItemKey, string | null>>({})
  useEffect(() => {
    for (const item of board?.items ?? []) {
      const key = itemKey(item)
      if (item.questionId !== null && seenAhead.current[key] === item.questionId && isFresh(item)) markSeen(item)
      if (!openKeys.includes(key)) continue
      const state = details[key]
      const stale =
        state?.status === 'ready' &&
        item.questionId !== null &&
        state.detail.questionId !== item.questionId &&
        readFor.current[key] !== item.questionId
      if (state && !stale) {
        if (pressed.current !== key || state.status === 'loading') continue
        pressed.current = null
        sawCard(item)
        continue
      }
      readFor.current[key] = item.questionId
      void readDetail(item)
    }
  }, [board, details, openKeys.join(' ')])

  /** The header's oldest ask, unfolded where it sits in Needs you, past the section's cap and any other topic. */
  function openOldest(oldest: Oldest): void {
    const item = board ? findItem(board.items, oldest) : undefined
    if (!item) return
    if (topic !== null && topicOf(item, board!.areas) !== topic) setTopic(null)
    setUncapped((list) => (list.includes('needs_you') ? list : [...list, 'needs_you']))
    if (!isOpen(item)) void toggleItem(item)
    setTimeout(() => document.getElementById(`item-${itemKey(item)}`)?.scrollIntoView({ block: 'start' }), 100)
  }

  async function readDetail(item: BotItem): Promise<void> {
    const key = itemKey(item)
    setDetails((all) => detailsReading(all, key))
    try {
      const detail = await orca.plugin.request('item.show', {
        number: item.number,
        bot: item.bot,
        server: item.server
      })
      setDetails((all) => ({ ...all, [key]: { status: 'ready', detail } }))
    } catch (failure) {
      const reason = failure instanceof Error ? failure.message : String(failure)
      setDetails((all) => ({ ...all, [key]: { status: 'failed', reason } }))
    }
  }

  async function openChat(item: BotItem): Promise<void> {
    if (!item.chatId) return
    try {
      const answer = await orca.plugin.request('chat.open', {
        chatId: item.chatId,
        bot: item.bot,
        server: item.server
      })
      setOpenNote(answer.opened ? null : { key: itemKey(item), text: answer.reason ?? t().panel.chatNotOpened })
    } catch (failure) {
      setOpenNote({ key: itemKey(item), text: failure instanceof Error ? failure.message : String(failure) })
    }
  }

  const [nudges, setNudges] = useState<Record<string, NudgeState>>({})
  /** Asks a stalled item's bot to pick it back up; the row then says when, from the board the worker sends. */
  async function nudge(item: BotItem): Promise<void> {
    const key = itemKey(item)
    if (nudges[key] === 'sending') return
    setNudges((all) => ({ ...all, [key]: 'sending' }))
    let outcome: NudgeState | null
    try {
      const answer = await orca.plugin.request('item.nudge', {
        number: item.number,
        bot: item.bot,
        server: item.server
      })
      outcome = answer.sent ? null : { error: answer.reason ?? t().stall.notNudged }
    } catch (failure) {
      outcome = { error: failure instanceof Error ? failure.message : String(failure) }
    }
    setNudges((all) => {
      const next = { ...all }
      if (outcome) next[key] = outcome
      else delete next[key]
      return next
    })
  }

  // by item key, then by pull request: what each card asked about merging, kept while the panel is open
  const [merges, setMerges] = useState<Record<string, Record<string, MergeEntry>>>({})
  /** What the item's card read is asked: a card may know of a new question before the board does. */
  const readAs = (item: BotItem) => {
    const state = details[itemKey(item)]
    return state?.status === 'ready' ? state.detail.questionId : item.questionId
  }
  const setMerge = (item: BotItem, pr: MergeablePr, state: MergeEntry['state'] | null) =>
    setMerges((all) => {
      const entries = { ...all[itemKey(item)] }
      if (state) entries[prKey(pr)] = { pr, state, asks: [item.questionId, readAs(item)] }
      else delete entries[prKey(pr)]
      return { ...all, [itemKey(item)]: entries }
    })
  // a confirm holds for the commit and base it was pressed for
  useEffect(() => {
    if (!board) return
    setMerges((all) => {
      const next = Object.entries(all).map(
        ([key, entries]) => [key, closeConfirms(entries, board.quality[key] ?? [])] as const
      )
      return next.some(([key, entries]) => entries !== all[key]) ? Object.fromEntries(next) : all
    })
  }, [board])
  // the merges under way, by item and pull request: a second press before the card redraws sends nothing
  const mergingNow = useRef(new Set<string>())
  /** A press asks to confirm; only the confirm merges, and the card then says how it went. */
  async function mergeStep(item: BotItem, pr: MergeablePr, step: MergeStep): Promise<void> {
    const key = `${itemKey(item)} ${prKey(pr)}`
    const next = nextMerge(mergingNow.current.has(key) ? 'merging' : merges[itemKey(item)]?.[prKey(pr)]?.state, step)
    if (next === undefined) return
    setMerge(item, pr, next)
    if (step === 'look') void readDetail(item)
    if (next !== 'merging') return
    mergingNow.current.add(key)
    try {
      const { state, answered } = await requestMerge(
        (input) => orca.plugin.request('pr.merge', input, { timeoutMs: MERGE_TIMEOUT_MS }),
        item,
        pr
      )
      setMerge(item, pr, state)
      if (!answered) return
      // the merge was the answer: the card leaves Needs you as after an answer sent, and says so for a moment
      say(t().merge.answered(prRef(pr), item.bot))
      stopAnswering(item)
      setAnswering((list) => [...list, itemKey(item)])
      sentTimers.current[itemKey(item)] = setTimeout(() => stopAnswering(item), SENT_SHOWN_MS)
      changeDraft(item, (draft) => unsentWords(draft, [], Date.now()))
      void goOnAfter(item)
    } finally {
      mergingNow.current.delete(key)
    }
  }

  async function snooze(item: BotItem, until: number | null): Promise<void> {
    if (until !== null) markSeen(item)
    try {
      setBoard(await orca.plugin.request('item.snooze', { number: item.number, bot: item.bot, until }))
      // set aside, it leaves its group: fold it rather than follow it to Snoozed
      if (until !== null) fold(itemKey(item))
    } catch (failure) {
      setOpenNote({ key: itemKey(item), text: failure instanceof Error ? failure.message : String(failure) })
    }
  }

  /** The element once the change it follows is drawn, with the keyboard, the panel staying where it is. */
  const focusSoon = (find: () => HTMLElement | null | undefined) =>
    setTimeout(() => find()?.focus({ preventScroll: true }), 100)
  const inCard = (thread: string, part: string) =>
    document.querySelector<HTMLElement>(`[data-thread="${CSS.escape(thread)}"] ${part}`)
  /** Changes the pinned threads, as the worker keeps them; the board with them, or null when it failed. */
  async function changeThread(change: ThreadChange): Promise<Board | null> {
    setChoosing(null)
    try {
      const next = await orca.plugin.request('thread.change', change)
      setBoard(next)
      setThreadError(null)
      return next
    } catch (failure) {
      setThreadError(failure instanceof Error ? failure.message : String(failure))
      return null
    }
  }
  /** Whether a thread holds the item: one that closed in the meantime can't be pinned or added. */
  const isPinned = (next: Board | null, item: BotItem) =>
    next?.threads.some((thread) => thread.items.some((one) => itemKey(one) === itemKey(item))) ?? false
  /** Folds whichever item of the thread is open: once it is not pinned any more, none opens in the list. */
  const foldAll = (thread: ThreadView) => thread.entries.forEach((one) => fold(itemKey(one)))
  async function pinItem(item: BotItem, replace?: string): Promise<void> {
    const { bot, number, title } = item
    const replaced = threads.find((one) => one.id === replace)
    // the first pin folds the rest away; with others pinned, an open list stays open
    if (!board?.threads.length) moveTo({ list: null })
    // Orca refuses a request holding an undefined value, so `replace` is left out when there is none
    const change: ThreadChange = { do: 'pin', bot, number, ...(replace === undefined ? {} : { replace }) }
    if (!isPinned(await changeThread(change), item)) return
    say(t().focus.pinned(title))
    fold(itemKey(item))
    if (replaced) foldAll(replaced)
    setTimeout(() => {
      rowButton(item)?.focus()
      rowButton(item)?.closest('.thread')?.scrollIntoView({ block: 'nearest' })
    }, 100)
  }
  async function addItem(item: BotItem, thread: { id: string; name: string }, fromCard = false): Promise<void> {
    const rows = [...document.querySelectorAll<HTMLButtonElement>('button.item[data-key]')]
    const at = rows.findIndex((row) => row.dataset.key === itemKey(item))
    const { bot, number, title } = item
    if (!isPinned(await changeThread({ do: 'add', thread: thread.id, bot, number }), item)) return
    say(t().focus.added(title, thread.name))
    fold(itemKey(item))
    focusSoon(() =>
      fromCard ? inCard(thread.id, '.item') : (rows[at + 1] ?? document.querySelector<HTMLElement>('.np-all'))
    )
  }
  async function unpin(thread: ThreadView): Promise<void> {
    if (!(await changeThread({ do: 'unpin', thread: thread.id }))) return
    foldAll(thread)
    if (!thread.done) say(t().focus.backInList(thread.name))
    focusSoon(() => document.querySelector<HTMLElement>('.thread .item, .np-all, button.item'))
  }
  async function takeOut(thread: ThreadView, { bot, number, title, item }: ThreadEntry): Promise<void> {
    if (!(await changeThread({ do: 'take_out', thread: thread.id, bot, number }))) return
    if (item) say(t().focus.backInList(title))
    fold(itemKey({ bot, number }))
    focusSoon(() => inCard(thread.id, '.edit') ?? document.querySelector<HTMLElement>('.np-all, button.item'))
  }
  async function leaveOut(thread: ThreadView, { bot, number }: BotItem): Promise<void> {
    if (await changeThread({ do: 'leave_out', thread: thread.id, bot, number }))
      focusSoon(() => inCard(thread.id, '.item'))
  }
  /** Ends the name's form: a name is kept, null takes the bot's title back, none leaves it as it was. */
  async function endRename(thread: ThreadView, name?: string | null): Promise<void> {
    // refused, the form stays with what was typed
    if (name !== undefined && !(await changeThread({ do: 'rename', thread: thread.id, name }))) return
    moveTo({ editing: null })
    focusSoon(() => inCard(thread.id, '.edit'))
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
  const shownIn = (view: ThreadView) =>
    itemOnCard(view, isLeaving, openKeys.find((key) => view.entries.some((one) => itemKey(one) === key)) ?? null)
  useEffect(() => {
    if (focus === null || !board || !placeRead) return
    const item = findItem(board.items, focus, board.servers)
    // an item no longer open is dropped rather than unfolded on a later refresh
    if (!item) return setFocus(null)
    setFoldsOpen({ key: itemKey(item), open: focus.open ?? [], seq: Date.now() })
    setFocus(null)
    setScope(EVERY_BOT)
    setTopic(null)
    // the list widens to hold it, without changing what the switch remembers
    const mine = asksForYou(item) || hasYourAnswer(item)
    const thread = board.threads.find((one) => one.items.some((each) => itemKey(each) === itemKey(item)))
    if (thread) setTab('inbox')
    else if (board.threads.length) moveTo({ list: listOf(item) })
    if (isSnoozed(item, Date.now())) setSnoozedOpen(true)
    else if (!mine && !item.stalled && !board.threads.length) setShowAll(true)
    const key: SectionKey = mine ? 'needs_you' : item.stalled ? 'stalled' : 'other'
    setUncapped((list) => (list.includes(key) ? list : [...list, key]))
    // unfold: false only selects the card, as J and K do, so its triage bar shows
    // a card shows one item of its thread: another one is only seen unfolded
    const card = thread && shownIn(threadView(thread, board, answering))
    const drawn = !card || itemKey(card) === itemKey(item)
    if (focus.unfold === false && drawn) {
      setSelected(itemKey(item))
      setTimeout(() => rowButton(item)?.focus(), 100)
      return
    }
    if (isOpen(item)) sawCard(item)
    else void toggleItem(item)
    // with the head of its thread, which stands over it, and the keyboard, unless it is in a field
    setTimeout(() => {
      if (!document.activeElement || !isTypedIn(document.activeElement as HTMLElement))
        rowButton(item)?.focus({ preventScroll: true })
      const row = document.getElementById(`item-${itemKey(item)}`)
      ;(row?.closest('.thread') ?? row)?.scrollIntoView({ block: 'start' })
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

  // with threads pinned, the list is the rest: everything in none of them
  const view = useMemo(
    () =>
      board
        ? buildView(restOf(board), { ...scope, topic, showAll: showAll || pinned, uncapped, keep, open: openInView })
        : null,
    [board, scope, topic, showAll, pinned, uncapped, keep, openInView]
  )
  // the status line and the Inbox count speak for the whole board, the threads included
  const whole = useMemo(
    () =>
      board && pinned
        ? buildView(board, { ...EVERY_BOT, topic: null, showAll: true, uncapped: [], keep: null, open: null })
        : view,
    [board, pinned, view]
  )
  const requests = useMemo(() => (board ? buildRequests(board, board.loadedAt) : null), [board])

  // the keyboard walks the rows on screen, top to bottom; a row's own keys act on the selected card
  const [keysShown, setKeysShown] = useState(false)
  // the card J and K reached: Enter sends only there, never on a card focused by a click or Tab
  const [selected, setSelected] = useState<ItemKey | null>(null)
  const latest = useRef({ board, openKeys, selected })
  latest.current = { board, openKeys, selected }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement
      if (event.metaKey || event.ctrlKey || event.altKey || isTypedIn(target)) return
      const rows = [...document.querySelectorAll<HTMLButtonElement>('button.item[data-key]')]
      const { own, from, onRow } = keyRows(target)
      const at = from ? rows.indexOf(from) : -1
      const { board: current, openKeys: shown, selected: picked } = latest.current
      const threaded = !!own?.closest('.thread, .pile-rows')
      const item = own ? current?.items.find((one) => itemKey(one) === own.dataset.key) : undefined
      const move = (step: number) => {
        const next = rows[at < 0 ? (step > 0 ? 0 : rows.length - 1) : Math.max(0, Math.min(rows.length - 1, at + step))]
        if (!next) return
        next.focus()
        next.scrollIntoView({ block: 'nearest' })
        setSelected(next.dataset.key ?? null)
      }
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key
      // arrows scroll the panel as usual until a card has the focus; J and K start from the top
      if (key === 'j' || (key === 'ArrowDown' && at >= 0)) move(1)
      else if (key === 'k' || (key === 'ArrowUp' && at >= 0)) move(-1)
      else if (key === '?') setKeysShown((shown) => !shown)
      else if (key === 'Escape' && keysShown) setKeysShown(false)
      else if (!item) return
      else if (
        key === 'Enter' &&
        onRow &&
        !event.repeat &&
        picked === itemKey(item) &&
        // a thread's line, or a pile's, says too little of the question to answer it blind: there Enter opens it
        !threaded &&
        !shown.includes(itemKey(item)) &&
        item.quickReply
      )
        quickAnswer(item)
      else if (key === 'ArrowRight' && !shown.includes(itemKey(item))) void toggleItem(item)
      else if ((key === 'ArrowLeft' || key === 'Escape') && shown.includes(itemKey(item))) void toggleItem(item)
      else if (key === 'r' && (item.status === 'needs_you' || readyRefs(item).length))
        void snooze(item, snoozeChoices(Date.now())[0]!.until)
      else if (key === 'c' && item.chatId) void openChat(item)
      else return
      event.preventDefault()
    }
    // a click elsewhere ends the keyboard selection, so Enter goes back to unfolding
    const onPointer = () => setSelected(null)
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onPointer)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onPointer)
    }
  })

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

  if (!board || !view || !whole) {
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
  // beside the question is where its evidence goes, once threads are pinned and there is room; else it is in its card
  const docks = pinned && room !== 'narrow' && tab === 'inbox'
  const evidenceKey = (item: BotItem) => `${itemKey(item)}:${item.questionId ?? ''}`
  /** Whether a card's evidence opens by itself, and whether it is open. */
  const evidenceOf = (item: BotItem, beside: boolean) => {
    const state = details[itemKey(item)]
    const byItself = (beside || room !== 'narrow') && (state?.status !== 'ready' || opensByItself(item, state.detail))
    return { byItself, open: place.evidence[evidenceKey(item)] ?? byItself }
  }
  const showEvidence = (item: BotItem, shown: boolean, beside: boolean) =>
    setPlace((all) => ({
      ...all,
      evidence: withEvidence(all.evidence, evidenceKey(item), shown, evidenceOf(item, beside).byItself)
    }))
  // a card keeps the item just answered while it can be taken back, and its evidence with it
  const mainThread = threads.find((view) => view.entries.some((one) => itemKey(one) === open.main))
  const mainItem = !docks
    ? undefined
    : ((mainThread && shownIn(mainThread)) ?? board.items.find((item) => itemKey(item) === open.main))
  const unread = mainItem && details[itemKey(mainItem)]?.status === 'failed'
  // one thing at a time stands beside the question: the open list takes the evidence's place, as does a thread of
  // the bots in two parts
  const givesWay = list !== null || (room === 'two' && open.aside !== null)
  const docked =
    mainItem !== undefined && !unread && !givesWay && evidenceOf(mainItem, true).open ? mainItem : undefined
  const evidenceHere = (item: BotItem): EvidenceHere => {
    const beside = item === mainItem
    const shown = evidenceOf(item, beside).open && !(beside && givesWay)
    return {
      beside,
      open: shown,
      onToggle: () => {
        if (beside && givesWay) moveTo({ list: null, ...(room === 'two' ? { aside: null } : {}) })
        showEvidence(item, !shown, beside)
      }
    }
  }
  /** What changes the thread, while it is edited: right under the head of its card. */
  const editForm = (view: ThreadView) =>
    editing?.thread === view.id
      ? html`<${EditThread}
          view=${view}
          now=${now}
          colors=${board.colors}
          typed=${editing.name}
          onType=${(name: string) => moveTo({ editing: { thread: view.id, name } })}
          onSave=${(name: string | null) => void endRename(view, name)}
          onClose=${() => void endRename(view)}
          onOpenItem=${setFocus}
          onTakeOut=${(one: ThreadEntry) => void takeOut(view, one)}
          onAddItem=${() => {
            moveTo({ list: 'all' })
            focusSoon(() => document.querySelector<HTMLElement>('.row-act'))
          }}
          onUnpin=${() => void unpin(view)}
        />`
      : null
  /** A thread's line or card, about the item open in it, else the one that matters most. */
  const cardOf = (view: ThreadView) => {
    const item = shownIn(view)
    const inEdit = editing?.thread === view.id
    const parts = item && isOpen(item) && inParts(view, item)
    return html`<${ThreadCard}
      key=${view.id}
      view=${view}
      now=${now}
      colors=${board.colors}
      row=${item ? rowOf(item, live!, false, actions, view) : null}
      head=${
        parts
          ? html`<${ThreadHead}
              view=${view}
              parts=${lineParts(
                view,
                {
                  leaving: false,
                  draft: undefined,
                  fresh: isFresh
                },
                now
              )}
              colors=${board.colors}
              acts=${threadActs(view, item)}
              form=${editForm(view)}
              onFold=${() => foldCard(view, item)}
            />`
          : null
      }
      list=${
        parts && !inEdit && view.entries.length > 1
          ? html`<${ItemList}
              view=${view}
              now=${now}
              colors=${board.colors}
              onOpenItem=${setFocus}
              here=${itemKey(item)}
              fresh=${isFresh}
              older=${olderIn.includes(view.id)}
              onOlder=${() =>
                setOlderIn((all) => (all.includes(view.id) ? all.filter((id) => id !== view.id) : [...all, view.id]))}
            />`
          : null
      }
      leaving=${view.entries.flatMap(({ item: one }) =>
        one && one !== item && isLeaving(one)
          ? [{ item: one, reply: quick[itemKey(one)]!.answers.map((answer) => answer.reply).join(', ') }]
          : []
      )}
      onUndo=${undoQuick}
      open=${item !== null && isOpen(item)}
      editing=${inEdit}
      edit=${item ? null : editForm(view)}
      onEdit=${() => editThread(view)}
      onOpenItem=${setFocus}
      onUnpin=${() => void unpin(view)}
      onAdd=${(one: BotItem) => void addItem(one, view, true)}
      onLeaveOut=${(one: BotItem) => void leaveOut(view, one)}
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
  /** The buttons that change a thread, and close the card of one open beside. */
  const threadActs = (view: ThreadView, item: BotItem) =>
    html`<${EditButton} name=${view.name} on=${editing?.thread === view.id} onPress=${() => editThread(view)} />${
        itemKey(item) === open.aside
          ? html`<button class="act" onClick=${() => foldCard(view, item)}>${t().turn.close}</button>`
          : null
      }`
  const actions: RowActions = {
    isOpen,
    draft: (item: BotItem) => drafts[itemKey(item)],
    onDraft: (item: BotItem, draft: Draft | null) => {
      setDraft(item, draft)
      sawCard(item, draft)
    },
    evidence: evidenceHere,
    details,
    openNote,
    foldsOpen,
    fresh: isFresh,
    quick: quickOf,
    answers: (item: BotItem) => quick[itemKey(item)]?.answers,
    onQuick: quickAnswer,
    onAnswer: (item: BotItem, answers: Answer[], question: string | null) => void sendAnswer(item, answers, question),
    onUndo: undoQuick,
    selected,
    onToggle: toggleItem,
    onOpenChat: openChat,
    onSnooze: snooze,
    nudge: (item: BotItem) => nudges[itemKey(item)],
    onNudge: nudge,
    merges: (item: BotItem) =>
      Object.values(merges[itemKey(item)] ?? {}).filter(
        ({ state, asks }) =>
          item.questionId === null ||
          asks.includes(item.questionId) ||
          !(typeof state === 'object' && 'merged' in state)
      ),
    onMerge: (item: BotItem, pr: MergeablePr, step: MergeStep) => void mergeStep(item, pr, step),
    acts: (item: BotItem, thread: ThreadView | null, pile: PileKind | null) => {
      if ((thread || pile) && !isOpen(item))
        return isLeaving(item)
          ? html`<button class="small-button" onClick=${() => undoQuick(item)}>${strings.undo}</button>`
          : null
      if (thread) return inParts(thread, item) ? null : html`${threadActs(thread, item)}${editForm(thread)}`
      const kind = choosing?.key === itemKey(item) ? choosing.kind : null
      const ask = (next: Choosing) => {
        setChoosing(kind === next ? null : { key: itemKey(item), kind: next })
        if (kind !== next) focusSoon(() => document.querySelector<HTMLElement>('.chooser button'))
      }
      const cancel = () => {
        setChoosing(null)
        focusSoon(() => rowButton(item))
      }
      const pick = (id: string) =>
        void (kind === 'pin'
          ? pinItem(item, id)
          : addItem(
              item,
              threads.find((one) => one.id === id)!
            ))
      return html`<${RowActs}
          title=${item.title}
          threads=${threads.length}
          choosing=${kind}
          named=${pile !== null}
          onAdd=${() => (threads.length > 1 ? ask('add') : void addItem(item, threads[0]!))}
          onPin=${() => (threads.length >= MAX_THREADS ? ask('pin') : void pinItem(item))}
        />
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
  // on the other tab the header holds the All work switch in its place
  const statusInHeader = pinned && tab === 'inbox'
  const statusLine = html`<${StatusLine}
    status=${whole.status}
    open=${statusOpen}
    onToggle=${() => setStatusOpen(!statusOpen)}
  />`
  const openAt = yours.findIndex((view) => {
    const item = shownIn(view)
    return item !== null && isOpen(item)
  })
  const snoozedShown = view.snoozed.filter((item) => snoozedOpen || itemKey(item) === openInView)
  // the list: everything, or with threads pinned what is in none of them
  const allItems = html`<div class="filters">
      <${TopicChips}
        topics=${view.topics}
        total=${view.total}
        current=${view.topic}
        onPick=${setTopic}
        last=${html`<${BotMenu}
          bots=${view.bots}
          teams=${view.teams}
          current=${{ bot: view.bot, group: view.team }}
          onPick=${setScope}
        />`}
      />
    </div>
    ${pinned ? null : notices}
    ${
      view.empty && (!pinned || view.empty === 'filtered')
        ? html`<div class="empty">
            <strong>${view.empty === 'filtered' ? strings.noneFiltered : strings.nothing}</strong>
            <span class="muted">${view.empty === 'filtered' ? strings.pickOther : strings.carryOn}</span>
          </div>`
        : view.sections.map(
            (section) =>
              html`<${Section}
                key=${section.key}
                section=${section}
                board=${board}
                titled=${showAll || pinned || view.sections.length > 1 || section.key !== 'needs_you'}
                actions=${actions}
                onMore=${() => setUncapped((list) => toggle(list, section.key))}
              />`
          )
    }
    ${
      view.snoozed.length
        ? html`<section class="snoozed">
            <button class="snoozed-head" aria-expanded=${snoozedOpen} onClick=${() => setSnoozedOpen(!snoozedOpen)}>
              <span class="chevron"><${Icon} name="chevron" size=${12} /></span>
              <${Icon} name="clock" size=${13} />${strings.snoozedCount(view.snoozed.length)}
            </button>
            ${
              snoozedShown.length
                ? html`<${Rows}
                    items=${snoozedShown}
                    label=${t().snoozedGroup}
                    board=${board}
                    showStatus=${true}
                    actions=${actions}
                  />`
                : null
            }
          </section>`
        : null
    }`
  const freshIn = (items: readonly BotItem[]) => items.filter(isFresh).length
  const pane =
    list &&
    html`<${ListPane}
      key=${list}
      name=${listName(list, piles!)}
      count=${list === 'all' ? rest.length : piles![list].length}
      fresh=${list === 'all' ? 0 : freshIn(piles![list])}
      beside=${docks}
      onClose=${() => showList(null)}
    >
      ${
        list === 'all'
          ? allItems
          : html`<ul class="pile-rows" aria-label=${listName(list, piles!)}>
              ${inPile.flatMap((item, at) => {
                const heading = (one: BotItem | undefined) =>
                  one && list === 'recent' ? recentHeading(placedAt(list, one), now) : null
                const row = rowOf(item, live!, false, actions, null, list)
                const says = heading(item)
                return says === heading(inPile[at - 1]) ? [row] : [html`<li key=${says} class="part">${says}</li>`, row]
              })}
            </ul>`
      }
    </${ListPane}>`
  const needsYou = waitsOnYou(board.items, live!)
  const mainDetail = docked && details[itemKey(docked)]
  // one width for every number, so that the titles after them start at one edge
  const numbers = [...board.items, ...board.closed, ...board.threads.flatMap((thread) => thread.items)]
  const digits = Math.max(...numbers.map((one) => String(one.number).length), 1)
  return html`<main class=${docks ? `wide ${room}` : ''} style=${`--number: ${digits}ch`}>
    <div class="header">
      <${ViewSwitch}
        tab=${tab}
        inbox=${needsYou}
        pinned=${piles && needsYou - countOf(piles)}
        requests=${requests?.open.length ?? 0}
        onPick=${switchTab}
      />
      ${statusInHeader ? statusLine : null}
      <div class="header-tools">
        ${
          // with threads pinned, the folded rest always holds all the work
          pinned && tab === 'inbox'
            ? null
            : html`<button class="switch" role="switch" aria-checked=${showAll} onClick=${switchShowAll}>
                <span class="track" aria-hidden="true"><span class="thumb"></span></span>${strings.showAll}
              </button>`
        }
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
    ${
      !pinned && (view.oldest || view.answered)
        ? html`<p class="since">
            ${
              view.oldest
                ? html`${view.oldest.before}<a
                      href=${`#item-${itemKey(view.oldest)}`}
                      onClick=${(event: Event) => {
                        event.preventDefault()
                        openOldest(view.oldest!)
                      }}
                      >${view.oldest.title}</a
                    >${view.oldest.after}`
                : null
            }${view.oldest && view.answered ? ' ' : ''}${view.answered ?? ''}
          </p>`
        : null
    }
    ${statusInHeader ? null : statusLine}
    ${
      statusOpen
        ? html`<${StatusPanel}
            status=${whole.status}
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
            <dt><kbd>↵</kbd></dt>
            <dd>${strings.keys.send}</dd>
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
    <p class="announce" role="status" aria-live="polite">${announce ?? ''}</p>
    ${
      tab === 'requests'
        ? html`${notices}
            <${RequestsList}
              view=${requests!}
              unfolded=${unfoldedRequests}
              releasedOpen=${releasedOpen}
              colors=${board.colors}
              chevron=${html`<${Icon} name="chevron" size=${12} />`}
              onToggle=${(uid: string) =>
                setUnfoldedRequests((list) =>
                  list.includes(uid) ? list.filter((one) => one !== uid) : [...list, uid]
                )}
              onToggleReleased=${() => setReleasedOpen(!releasedOpen)}
              onOpenItem=${showInInbox}
            />`
        : html`${pinned ? notices : null}
          ${
            threadError
              ? html`<div class="notice danger" role="alert"><strong>${t().focus.notSaved}</strong>${threadError}</div>`
              : null
          }
          ${
            pinned
              ? html`<div class="turns">
                  <section class="yours" aria-label=${t().turn.yours}>
                    <h2 class=${`turn-head${yours.length ? ' need' : ''}`}>
                      <span>${t().turn.yours}</span>
                      ${
                        room === 'narrow' && openAt >= 0
                          ? html`<button
                              class="act"
                              onClick=${() => foldCard(yours[openAt]!, shownIn(yours[openAt]!)!)}
                            >
                              <span class="chevron up"><${Icon} name="chevron" size=${12} /></span>${t().turn.fold}
                            </button>`
                          : null
                      }
                    </h2>
                    ${yours.length ? null : html`<p class="turn-none">${t().turn.none}</p>`}
                    <ul class="threads">
                      ${
                        // one list, so that a card stays the same element, with the keyboard, as it opens
                        yours.flatMap((view, at) => [
                          cardOf(view),
                          ...(at === openAt && at < yours.length - 1
                            ? [html`<li class="turn-next" key="next">${t().turn.next}</li>`]
                            : [])
                        ])
                      }
                    </ul>
                  </section>
                  <div class="side">
                    ${
                      !bots.length
                        ? null
                        : (docked || (docks && list)) && room === 'two'
                          ? html`<${BotsLine}
                              views=${bots}
                              onShow=${() => (docked ? showEvidence(docked, false, true) : showList(null))}
                            />`
                          : html`<section class="bots" aria-label=${t().turn.bots}>
                              <h2 class="turn-head">${t().turn.bots}</h2>
                              <ul class="threads">
                                ${bots.map(cardOf)}
                              </ul>
                            </section>`
                    }
                    ${
                      docked && mainDetail?.status === 'ready'
                        ? html`<${EvidencePane}
                            key=${`${evidenceKey(docked)} ${foldsOpen?.key === itemKey(docked) ? foldsOpen.seq : 0}`}
                            item=${docked}
                            detail=${mainDetail.detail}
                            quality=${board.quality[itemKey(docked)] ?? []}
                            folds=${foldsOpen?.key === itemKey(docked) ? foldsOpen.open : []}
                            split=${room === 'three'}
                            onClose=${() => showEvidence(docked, false, true)}
                          />`
                        : null
                    }
                    ${docks ? pane : null}
                  </div>
                  <section class="rest" aria-label=${t().turn.notPinned}>
                    <${NotPinned}
                      piles=${piles!}
                      fresh=${freshIn(PILES.flatMap((kind) => piles![kind]))}
                      all=${rest.length}
                      open=${list}
                      onPress=${(kind: ListKind) => showList(kind === list ? null : kind)}
                    />
                    ${docks ? null : pane}
                  </section>
                </div>`
              : html`${
                  board.items.length
                    ? html`<p class="focus-hint"><${Icon} name="pin" size=${12} /><span>${t().focus.hint}</span></p>`
                    : null
                }${allItems}`
          }`
    }
  </main>`
}
