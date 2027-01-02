// Focus: up to three pinned threads, each the items of one piece of work. The worker keeps them by these
// rules and stores them; the panel works out from the board what each card shows.
import type { Board, BotItem, Thread, ThreadChange, ThreadItem } from './protocol'
import {
  asksForYou,
  hasYourAnswer,
  isSilent,
  isSnoozed,
  itemKey,
  unreadBots,
  waitsForYou,
  type ItemKey
} from './items.ts'
import { calledReadyPrs, readyPrs, waitingPrs, type Unsettled } from './merge.ts'

export const MAX_THREADS = 3
/** The longest name a card takes. */
export const MAX_NAME = 200

/** The same threads when the change made none, so nothing is stored or drawn again. */
const changed = (before: readonly Thread[], after: Thread[]): Thread[] =>
  JSON.stringify(before) === JSON.stringify(after) ? (before as Thread[]) : after

const threadItem = (item: BotItem, now: number): ThreadItem => ({
  bot: item.bot,
  number: item.number,
  uid: item.uid,
  title: item.title,
  addedAt: now,
  closed: null
})

const holds = (thread: Thread, key: ItemKey) => thread.items.some((one) => itemKey(one) === key)

/** The threads without the item, those it leaves empty gone. */
const without = (threads: readonly Thread[], key: ItemKey): Thread[] =>
  threads
    .map((thread) => ({ ...thread, items: thread.items.filter((one) => itemKey(one) !== key) }))
    .filter((thread) => thread.items.length)

const withOut = (thread: Thread, key: ItemKey): Thread =>
  thread.out.includes(key) ? thread : { ...thread, out: [...thread.out, key] }

function renamed(thread: Thread, name: string | null): Thread {
  const given = (name ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME).trim()
  return { ...thread, name: given && given !== thread.items[0]?.title ? given : null }
}

/** The threads once the person changed them; the same ones when the change no longer applies. */
export function changeThreads(
  threads: Thread[],
  change: ThreadChange,
  items: readonly BotItem[],
  now: number,
  id: string
): Thread[] {
  const update = (thread: string, make: (one: Thread) => Thread, among: readonly Thread[] = threads) =>
    changed(
      threads,
      among.map((one) => (one.id === thread ? make(one) : one))
    )
  if (change.do === 'unpin')
    return changed(
      threads,
      threads.filter((one) => one.id !== change.thread)
    )
  if (change.do === 'rename') return update(change.thread, (one) => renamed(one, change.name))
  const key = itemKey(change)
  if (change.do === 'leave_out') return update(change.thread, (one) => withOut(one, key))
  if (change.do === 'take_out') {
    if (!threads.some((one) => one.id === change.thread && holds(one, key))) return threads
    // out of every thread: linked to an item of another one, it would join that one instead
    return without(threads, key).map((one) => withOut(one, key))
  }
  const item = items.find((one) => itemKey(one) === key)
  if (!item) return threads
  if (change.do !== 'pin') {
    const into = threads.find((one) => one.id === change.thread)
    if (!into || holds(into, key)) return threads
    const add = (one: Thread) => ({
      ...one,
      items: [...one.items, threadItem(item, now)],
      out: one.out.filter((other) => other !== key)
    })
    return update(change.thread, add, without(threads, key))
  }
  if (threads.some((one) => holds(one, key))) return threads
  const thread: Thread = { id, name: null, items: [threadItem(item, now)], out: [] }
  if (threads.length < MAX_THREADS) return [...threads, thread]
  return changed(
    threads,
    threads.map((one) => (one.id === change.replace ? thread : one))
  )
}

/**
 * The threads brought up to date with the open items: what an open item is called now and whose it is, one that was
 * closed and is open again, and every item whose "Part of request:" line names one of the thread.
 */
export function withItems(threads: Thread[], items: readonly BotItem[], now: number): Thread[] {
  const open = new Map(items.map((item) => [itemKey(item), item] as const))
  const held = new Set(threads.flatMap((thread) => thread.items.map(itemKey)))
  // an item given to another bot has a new bot, and maybe a new number, but the same uid
  const moved = new Map(items.flatMap((item) => (item.uid && !held.has(itemKey(item)) ? [[item.uid, item]] : [])))
  const next = threads.map((thread) => ({
    ...thread,
    items: thread.items.map((one) => {
      const item = open.get(itemKey(one)) ?? (one.uid ? moved.get(one.uid) : undefined)
      return item ? { ...one, bot: item.bot, number: item.number, uid: item.uid, title: item.title, closed: null } : one
    })
  }))
  const taken = new Set(next.flatMap((thread) => thread.items.map(itemKey)))
  for (const thread of next) {
    // the list grows as it is walked, so what is linked to an item that just joined joins too
    for (const one of thread.items) {
      if (!one.uid) continue
      for (const item of items) {
        const key = itemKey(item)
        if (item.partOf?.uid !== one.uid || taken.has(key) || thread.out.includes(key)) continue
        taken.add(key)
        thread.items.push(threadItem(item, now))
      }
    }
  }
  return changed(threads, next)
}

/** The threads' items the board does not list and that are not known closed, less those of a bot that could not be read. */
export function missingItems(
  threads: readonly Thread[],
  board: Pick<Board, 'items' | 'failures' | 'reading'>
): ThreadItem[] {
  const open = new Set(board.items.map(itemKey))
  const unread = unreadBots(board)
  return threads
    .flatMap((thread) => thread.items)
    .filter((one) => !one.closed && !open.has(itemKey(one)) && !unread.has(one.bot))
}

/** The threads once Orca said which of their items are closed, by item key. */
export function withClosed(
  threads: Thread[],
  closed: ReadonlyMap<ItemKey, NonNullable<ThreadItem['closed']>>
): Thread[] {
  return changed(
    threads,
    threads.map((thread) => ({
      ...thread,
      items: thread.items.map((one) => ({ ...one, closed: closed.get(itemKey(one)) ?? one.closed }))
    }))
  )
}

const isThreadItem = (value: unknown): value is ThreadItem => {
  const one = value as Partial<ThreadItem> | null
  return (
    !!one &&
    typeof one.bot === 'string' &&
    typeof one.number === 'number' &&
    (one.uid === null || typeof one.uid === 'string') &&
    typeof one.title === 'string' &&
    typeof one.addedAt === 'number' &&
    (one.closed === null ||
      ((one.closed?.status === 'done' || one.closed?.status === 'canceled') && typeof one.closed.at === 'number'))
  )
}

/** The threads the plugin's store holds, less anything not in the shape they are written in. */
export function threadsFrom(stored: unknown): Thread[] {
  if (!Array.isArray(stored)) return []
  return (stored as (Partial<Thread> | null)[]).flatMap((one) => {
    const items = Array.isArray(one?.items) ? one.items.filter(isThreadItem) : []
    if (!one || typeof one.id !== 'string' || !items.length) return []
    return [
      {
        id: one.id,
        name: typeof one.name === 'string' ? one.name : null,
        items,
        out: Array.isArray(one.out) ? one.out.filter((key) => typeof key === 'string') : []
      }
    ]
  })
}

/** Whose turn an item is, the one that matters most to the card first: what asks, what is stuck, then what moves. */
const STATES = [
  'you',
  /** Its bot is silent: yours to nudge. */
  'silent',
  'stalled',
  'sent',
  'working',
  'waiting',
  'planned',
  'snoozed',
  /** Not listed, and nothing said it closed: its bot can't be read, or Orca does not know it any more. */
  'unread',
  'closed'
] as const
export type TurnState = (typeof STATES)[number]

/** An item of a thread as its card lists it. */
export type ThreadEntry = Pick<ThreadItem, 'bot' | 'number' | 'title' | 'closed'> & {
  state: TurnState
  /** How many of its pull requests are ready to merge. */
  ready: number
  /** The open item, whose card can be opened; null once closed, or while it can't be read. */
  item: BotItem | null
}

export type ThreadView = {
  id: string
  /** What the card is called: the person's name for it, else its first item's title. */
  name: string
  /** The first item's own title, which the name can go back to. */
  botTitle: string
  entries: ThreadEntry[]
  /** The most pressing state of its items. */
  state: TurnState
  /** The item the card shows, whose question or state it is; null when none can be opened. */
  shown: BotItem | null
  /** How many of its items ask for you, or have a silent bot to nudge. */
  needsYou: number
  /** How many questions those items ask in all. */
  questions: number
  /** How many pull requests of its items are ready to merge. */
  ready: number
  /** Where the merges its items ask for stand. */
  merges: Merges
  /** How many of its items can't be read now. */
  unread: number
  /** Every item is closed. */
  done: boolean
  /** When the last item closed, once done. */
  closedAt: number
  /** The latest activity on its open items; null when it has none. */
  activityAt: number | null
  /** Items opened since by a bot of the thread, in no thread and not left out, by bot. */
  strays: { bot: string; items: BotItem[] }[]
}

/** The item's pull requests to merge now: none while it is set aside. */
export const readyOn = (item: BotItem, board: Pick<Board, 'quality' | 'loadedAt'>) =>
  isSnoozed(item, board.loadedAt) ? [] : readyPrs(item, board.quality[itemKey(item)])

/** What is known of the merge an item's bot asks for: `no` when GitHub does not agree. */
type MergeStand = 'ready' | 'checking' | 'unread' | 'no'

/** Where the merge stands that the item's bot asks for now; null when it asks for none, or the item is set aside. */
function mergeStandOf(item: BotItem, board: Pick<Board, 'quality' | 'loadedAt'>): MergeStand | null {
  if (isSnoozed(item, board.loadedAt)) return null
  if (readyOn(item, board).length) return 'ready'
  const waits = waitingPrs(item, board.quality[itemKey(item)] ?? [])
    .map(({ why }) => why)
    .filter((why) => why !== 'merged' && why !== 'closed' && why !== 'answered' && why !== 'unclear')
  if (!waits.length) return null
  if (waits.includes('checking')) return 'checking'
  // GitHub that did not work a merge out in time has not said that it can't be made
  return waits.some((why) => why === 'unread' || why === 'unsure' || why === 'unknown') ? 'unread' : 'no'
}

/** How many of the items have nothing to merge as far as is known, but a pull request that may be ready. */
export function unsettledOf(items: readonly BotItem[], board: Pick<Board, 'quality' | 'loadedAt'>): Unsettled {
  const stands = items.map((item) => mergeStandOf(item, board))
  const checking = stands.filter((stand) => stand === 'checking').length
  const unread = stands.filter((stand) => stand === 'unread').length
  return { ...(checking ? { checking } : {}), ...(unread ? { unread } : {}) }
}

/**
 * Of some items: how many have a bot that `said` in its question that a pull request can be merged, one merged or
 * closed already among them, how many of those still ask for a merge, have one to make now, and may yet.
 */
export type Merges = { said: number; asked: number; ready: number; unsettled: Unsettled }

export const mergesOf = (items: readonly BotItem[], board: Pick<Board, 'quality' | 'loadedAt'>): Merges => ({
  said: items.filter((item) => !isSnoozed(item, board.loadedAt) && asksForYou(item) && calledReadyPrs(item).length)
    .length,
  asked: items.filter((item) => mergeStandOf(item, board) !== null).length,
  ready: items.filter((item) => readyOn(item, board).length).length,
  unsettled: unsettledOf(items, board)
})

/**
 * Whether bots that were not read may ask for a merge the board does not show: of all bots, those of a computer that
 * never answered among them, or of those `among` picks.
 */
export function unreadOf(
  board: Pick<Board, 'reading' | 'failures' | 'unreached'>,
  among: ((bot: string) => boolean) | null = null
): Unsettled {
  const picked = (bot: string) => among === null || among(bot)
  const reading = (board.reading ?? []).some(picked)
  const away =
    board.failures.some(({ bot }) => picked(bot)) || (!among && board.unreached.some(({ bots }) => !bots.length))
  return { ...(reading ? { reading } : {}), ...(away ? { away } : {}) }
}

function turnOf(item: BotItem, board: Board): TurnState {
  if (isSnoozed(item, board.loadedAt)) return 'snoozed'
  if (asksForYou(item)) return 'you'
  if (isSilent(item)) return 'silent'
  if (item.stalled) return 'stalled'
  if (hasYourAnswer(item)) return 'sent'
  if (item.status === 'planned') return 'planned'
  // an answer its bot has read leaves the item waiting on nothing: the work is the bot's
  if (item.status === 'in_progress' || (item.yourAnswer && item.waitsOn === null)) return 'working'
  return 'waiting'
}

/**
 * What a thread's card shows. `answering` holds the items whose answer is leaving this panel: a card stays
 * on such an item, with its Undo, until it left.
 */
export function threadView(thread: Thread, board: Board, answering: readonly ItemKey[] = []): ThreadView {
  const open = new Map(board.items.map((item) => [itemKey(item), item] as const))
  const entries = thread.items.map((one): ThreadEntry => {
    const item = open.get(itemKey(one)) ?? null
    const state = item ? turnOf(item, board) : one.closed ? 'closed' : 'unread'
    const ready = item ? readyOn(item, board).length : 0
    return { bot: one.bot, number: one.number, title: item?.title ?? one.title, closed: one.closed, state, ready, item }
  })
  const held = [...answering]
    .reverse()
    .flatMap((key) => entries.filter((one) => one.state === 'you' && itemKey(one) === key))[0]
  const state = held?.state ?? STATES.find((each) => entries.some((one) => one.state === each)) ?? 'closed'
  // the question open the longest first, as a request does; else what moved last
  const [shown = null] = held?.item
    ? [held.item]
    : entries
        .flatMap((one) => (one.state === state && one.item ? [one.item] : []))
        .sort((a, b) => (state === 'you' ? a.createdAt - b.createdAt : b.activityAt - a.activityAt))
  const active = entries.flatMap((one) => one.item?.activityAt ?? [])
  const botTitle = entries[0]!.title
  const items = entries.flatMap((one) => one.item ?? [])
  return {
    id: thread.id,
    name: thread.name ?? botTitle,
    botTitle,
    entries,
    state,
    shown,
    needsYou: entries.filter(isYourTurn).length,
    questions: entries.reduce((sum, one) => sum + (one.state === 'you' ? 1 + one.item!.moreQuestions : 0), 0),
    ready: entries.reduce((sum, one) => sum + one.ready, 0),
    merges: mergesOf(items, board),
    unread: entries.filter((one) => one.state === 'unread').length,
    done: entries.every((one) => one.state === 'closed'),
    closedAt: Math.max(0, ...entries.map((one) => one.closed?.at ?? 0)),
    activityAt: active.length ? Math.max(...active) : null,
    strays: straysOf(thread, board)
  }
}

/** Items by what they need, as a card lists them: the question open the longest first, else what moved or closed last. */
export const inOrder = (entries: readonly ThreadEntry[]): ThreadEntry[] => {
  const last = (one: ThreadEntry) => one.item?.activityAt ?? one.closed?.at ?? 0
  return [...entries].sort(
    (a, b) =>
      STATES.indexOf(a.state) - STATES.indexOf(b.state) ||
      (a.state === 'you' ? a.item!.createdAt - b.item!.createdAt : last(b) - last(a))
  )
}

/** A question to answer, a pull request to merge among them, or a silent bot to nudge: the thread waits on the person. */
export const isYourTurn = ({ state }: { state: TurnState }) => state === 'you' || state === 'silent'

/**
 * The threads in one list: those that wait on the person first, then the rest, each in the order they were pinned.
 * `held` is the order they are drawn in, which stays while a hand is on them: what is new among them comes last.
 */
export function inTurn(views: readonly ThreadView[], held: readonly string[] | null = null): ThreadView[] {
  const place = (view: ThreadView) => {
    if (!held) return isYourTurn(view) ? 0 : 1
    const at = held.indexOf(view.id)
    return at < 0 ? held.length : at
  }
  return [...views].sort((a, b) => place(a) - place(b))
}

/**
 * The item a card shows: the one unfolded in it, else one whose answer can still be taken back, for its Undo, else
 * the one that matters most.
 */
export function itemOnCard(
  view: ThreadView,
  leaving: (item: BotItem) => boolean,
  expanded: ItemKey | null
): BotItem | null {
  const items = view.entries.flatMap((one) => one.item ?? [])
  return items.find((one) => itemKey(one) === expanded) ?? items.find(leaving) ?? view.shown
}

function straysOf(thread: Thread, board: Board): ThreadView['strays'] {
  const taken = threadKeys(board)
  // an item of a request is offered only where the thread holds another item of that request
  const requests = new Set(
    board.items.flatMap((item) => (item.partOf && holds(thread, itemKey(item)) ? item.partOf.uid : []))
  )
  return [...new Set(thread.items.map((one) => one.bot))].flatMap((bot) => {
    const since = Math.min(...thread.items.filter((one) => one.bot === bot).map((one) => one.addedAt))
    const items = board.items
      .filter(
        (item) =>
          item.bot === bot &&
          item.createdAt > since &&
          (!item.partOf || requests.has(item.partOf.uid)) &&
          !taken.has(itemKey(item)) &&
          !thread.out.includes(itemKey(item)) &&
          !isSnoozed(item, board.loadedAt)
      )
      .sort((a, b) => a.createdAt - b.createdAt)
    return items.length ? [{ bot, items }] : []
  })
}

const threadKeys = (board: Pick<Board, 'threads'>) =>
  new Set(board.threads.flatMap((thread) => thread.items.map(itemKey)))

/** The board with only the items in no thread: what the folded list holds. */
export function restOf(board: Board): Board {
  if (!board.threads.length) return board
  const taken = threadKeys(board)
  return { ...board, items: board.items.filter((item) => !taken.has(itemKey(item))) }
}

/** The item waits on the person: it asks for an answer, which a merge may be, or its bot is silent, and it is not set aside. */
export const needsYouNow = (item: BotItem, board: Pick<Board, 'loadedAt'>): boolean =>
  !isSnoozed(item, board.loadedAt) && waitsForYou(item)

/** The groups of the list, in its order: what waits on the person, which the filters name, then the rest. */
export const FILTERS = ['ready', 'silent', 'lastHour', 'earlier', 'quiet', 'questions'] as const
export const GROUPS = [...FILTERS, 'stalled', 'working', 'waiting', 'planned', 'snoozed'] as const
export type FilterKind = (typeof FILTERS)[number]
export type GroupKind = (typeof GROUPS)[number]

const HOUR = 3_600_000
const QUIET_AFTER = 5 * 24 * HOUR

/** The groups of questions. */
type AgeGroup = Exclude<FilterKind, 'ready' | 'silent'>

/** The group of a question by its age, from the times recorded alone: the last hour reaches into yesterday. */
function byAge(at: number, now: number): AgeGroup {
  if (now - at <= HOUR) return 'lastHour'
  if (at >= new Date(new Date(now).toDateString()).getTime()) return 'earlier'
  return now - at >= QUIET_AFTER ? 'quiet' : 'questions'
}

/** The one group an item is in at that time, whenever the board was read. */
export function groupOf(item: BotItem, board: Board, now: number): GroupKind {
  const live = { ...board, loadedAt: now }
  if (readyOn(item, live).length) return 'ready'
  const turn = turnOf(item, live)
  if (turn === 'you') return byAge(item.activityAt, now)
  return turn === 'silent' || turn === 'stalled' || turn === 'working' || turn === 'planned' || turn === 'snoozed'
    ? turn
    : 'waiting'
}

/** The order inside a group: the latest first, but the quiet the longest and the snoozed the soonest back. */
export function byGroup(kind: GroupKind, a: BotItem, b: BotItem): number {
  const latest = b.activityAt - a.activityAt || b.number - a.number
  if (kind === 'snoozed') return (a.snoozedUntil ?? 0) - (b.snoozedUntil ?? 0) || latest
  return kind === 'quiet' ? a.activityAt - b.activityAt || latest : latest
}
