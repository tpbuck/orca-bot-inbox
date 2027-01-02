// Who has to act on an item or a thread, and what for: the same words wherever it is drawn. Made only from what Orca
// and the panel record; a bot's note on what it waits for is shown as written, and what is not known is said to be so.
import { isYourTurn, type Merges, type ThreadEntry, type ThreadView } from '../focus'
import { asksForYou, hasYourAnswer, isSnoozed } from '../items'
import { readyCount, readyMark } from '../merge'
import type { BotItem, Stalled } from '../protocol'
import { clock, dayClock, quietFor } from '../stall'
import { t } from '../i18n'
import { isAnswering, standingOf, type Draft } from './drafts'
import type { NudgeState } from './meta-view'
import type { NotesLeft } from './notes-state'
import { standingLabel } from './view'

/** How a time is said: in full for the tip, as short as it can be told on a row. */
type Clock = (at: number, now: number) => string

/** `you` alone has the filled look; every other one is quiet. */
export type Who = 'you' | 'bot' | 'else' | 'nobody' | 'unknown'
export type TurnLabel = {
  who: Who
  text: string
  /** The same in full, for a pointer held on it: each item of a thread of several by itself. */
  tip: string
  /** All it may come to say by itself, a line each: it keeps the room of the longest, so that nothing beside it moves. */
  room?: string
  /** The part of its text that is left out last where room is short. */
  stays?: string
  /** What its text begins with, which says enough where all of it has no room. */
  brief?: string
  /** What else there is to know of a thread, which asks nothing of anybody. */
  more?: string[]
}

/** What the panel holds for an item beside the board. */
export type Held = {
  /** Its answer leaves in a few seconds. */
  leaving: boolean
  /** That an answer to it was refused, and why. */
  unsent: string | null
  draft: Draft | undefined
  /** The notes on its pictures that wait on the person. */
  notes: NotesLeft
  /** It asks something not read here yet. */
  fresh: boolean
  merges: Merges
  /** When its bot was last read, while it can't be; null while it is read as usual. */
  readAt: number | null
  nudge: NudgeState | undefined
}

const say = (who: Who, words: string): TurnLabel => {
  const { leads, tips } = t().whose
  return { who, text: leads[who] + words, tip: `${tips[who]}: ${words}` }
}
const join = (...parts: (string | null)[]) => parts.filter(Boolean).join(', ')

/**
 * That those questions are asked, where the merges among them stand, and what there is to do `also`. The merge is named:
 * it alone is not ready, the questions are.
 */
function questions(
  count: number,
  fresh: number,
  { said, asked, ready, unsettled }: Merges,
  also: string | null = null
): TurnLabel {
  const strings = t().whose
  const asks = strings.questions(count, fresh)
  const toMerge = (mark: string) => join(...(count === 1 ? [strings.ready] : [asks, strings.toMerge(mark)]), also)
  const standing = (words: string | null) => join(asks, words, also)
  const { checking, unread, no } = strings.merge
  const stands = unsettled.checking ? checking : unsettled.unread ? unread : no
  const label = say('you', ready ? toMerge(readyMark(ready, unsettled)) : standing(asked ? stands : null))
  if (!said) return label
  const marks = Array.from({ length: said }, (_, at) => String(at + 1)).flatMap((one) => [one, `${one}…`, `${one}?`])
  const all = new Set([...marks.map(toMerge), ...[checking, unread, no].map(standing)])
  return { ...label, room: [...all].map((words) => strings.leads.you + words).join('\n') }
}

const questionsIn = (item: BotItem) => 1 + item.moreQuestions

const hasHeld = (draft: Draft) => Object.keys(draft.held).length > 0

/**
 * How far the person's answer to it is, in place of what it asks; null while there is none. Words begun on the question
 * before a new one don't hide that one.
 */
function answerLabel(item: BotItem, { unsent, draft, fresh }: Held): TurnLabel | null {
  const strings = t().whose
  if (unsent) return { ...say('you', strings.notSent), tip: unsent }
  // picked and let go, it did not leave: refused, or the panel was closed before it could
  if (item.asks.length < 2 && item.questionId !== null && draft?.question === item.questionId && hasHeld(draft))
    return say('you', strings.notSent)
  const standing = standingOf(item, draft)
  if (standing) return say('you', standingLabel(standing))
  return !fresh && isAnswering(draft) && draft.question !== null ? say('you', strings.begun) : null
}

function stalledLabel(
  { kind, at, nudgedAt, yours }: Stalled,
  nudge: NudgeState | undefined,
  now: number,
  said: Clock
): TurnLabel {
  const strings = t().whose
  const time = (when: number) => said(when, now)
  if (yours) {
    if (typeof nudge === 'object') {
      const label = say('you', strings.notNudged)
      return { ...label, tip: `${label.tip}: ${nudge.error}` }
    }
    return say(
      'you',
      kind === 'missed_wake' && nudgedAt === null
        ? strings.missedWake(time(at))
        : strings.silent(time(kind === 'no_reply' ? at : nudgedAt!))
    )
  }
  if (nudgedAt !== null) return say('bot', strings.nudged(time(nudgedAt)))
  return kind === 'no_reply' ? say('bot', strings.noReply(time(at))) : say('unknown', strings.quiet(quietFor(at, now)))
}

/** The notes that are not sent, or may not have arrived, in words and how many they are; null when there are none. */
const notesText = (all: readonly NotesLeft[]): { words: string; count: string } | null => {
  const sum = (of: keyof NotesLeft) => all.reduce((count, one) => count + one[of], 0)
  const [unsent, unknown] = [sum('unsent'), sum('unknown')]
  if (!unsent && !unknown) return null
  return {
    words: join(unsent ? t().marks.onRow(unsent) : null, unknown ? t().marks.doubtOnRow(unknown) : null),
    count: t().marks.count(unsent || unknown)
  }
}
/**
 * The label with the notes that wait on the person. What they have to do beside comes first and is never left out. Where
 * somebody else has to act, the notes are theirs all the same, unless they set the item aside or its answer leaves now;
 * the tip, from the same label with its times in `full`, tells the two apart.
 */
function withNotes(label: TurnLabel, notes: ReturnType<typeof notesText>, staysAs: boolean, full = label): TurnLabel {
  if (notes === null) return { ...label, tip: full.tip }
  const { words, count } = notes
  const isYours = label.who === 'you'
  const added = {
    ...label,
    text: join(label.text, words),
    ...(label.room === undefined
      ? {}
      : {
          room: label.room
            .split('\n')
            .map((line) => join(line, words))
            .join('\n')
        })
  }
  if (isYours) return { ...added, tip: join(full.tip, words) }
  return {
    ...(staysAs ? added : { ...say('you', words), brief: t().whose.leads.you + count }),
    tip: `${t().marks.waitForYou(words)}\n${full.text}`
  }
}
/** It is set aside, or its answer leaves in a moment: the label goes on saying so. */
const isAside = (item: BotItem, held: Held, now: number) => held.leaving || isSnoozed(item, now)

/** The label of an item, with its times in full in the tip. */
export const itemLabel = (item: BotItem, held: Held, now: number): TurnLabel =>
  withNotes(
    labelLess(item, held, now, dayClock),
    notesText([held.notes]),
    isAside(item, held, now),
    labelLess(item, held, now, clock)
  )

/** All there is to say of an item of several, on a line of its own. */
function inFull(item: BotItem, held: Held, now: number): string {
  const label = labelLess(item, held, now, clock)
  const words = notesText([held.notes])?.words
  if (words === undefined) return label.text
  return label.who === 'you' ? join(label.text, words) : `${label.text}. ${t().marks.waitForYou(words)}`
}

/** The label of an item, less what is said of its notes. */
function labelLess(item: BotItem, held: Held, now: number, clock: Clock): TurnLabel {
  const strings = t().whose
  const { leaving, fresh, merges, readAt, nudge } = held
  if (leaving) return say('bot', strings.leaving)
  if (isSnoozed(item, now)) return say('nobody', strings.snoozed(t().dayLabel(item.snoozedUntil!)))
  const asRead = (label: TurnLabel): TurnLabel =>
    readAt === null
      ? label
      : {
          ...label,
          text: join(label.text, strings.asRead(clock(readAt, now))),
          tip: join(label.tip, strings.asRead(clock(readAt, now))),
          room: undefined
        }
  if (asksForYou(item)) {
    const count = questionsIn(item)
    return asRead(answerLabel(item, held) ?? questions(count, fresh ? count : 0, merges))
  }
  if (item.stalled?.yours) return asRead(stalledLabel(item.stalled, nudge, now, clock))
  if (readAt !== null) return say('unknown', strings.notReadSince(clock(readAt, now)))
  if (item.stalled) return stalledLabel(item.stalled, nudge, now, clock)
  // until its bot says what comes next, in its own words or by setting the item aside
  const goesOn = hasYourAnswer(item) || (item.status !== 'planned' && item.waitsOn === null)
  if (item.merged.length && goesOn)
    return say('bot', strings.goesOn(item.merged.map((pr) => pr.slice(pr.indexOf('#'))).join(', ')))
  if (hasYourAnswer(item)) return say('bot', strings.toRead(clock(item.yourAnswer?.at ?? item.answeredAt!, now)))
  if (item.status === 'planned') return say('nobody', strings.planned)
  // an answer its bot has read leaves the item waiting on nothing: the work is the bot's
  if (item.status === 'in_progress' || (item.yourAnswer && item.waitsOn === null)) return say('bot', strings.working)
  return item.waitsOn ? say('else', item.waitsOn) : say('unknown', strings.noReason)
}

/** What a thread has that asks nothing of anybody, in words. */
function quietly(view: ThreadView): string[] {
  const gone = view.entries.reduce((sum, one) => sum + (one.item?.noLongerAsked.length ?? 0), 0)
  const added = view.strays.reduce((sum, one) => sum + one.items.length, 0)
  return [
    gone ? t().several.countNoLongerAsked(gone) : null,
    added ? t().turn.newItems(added) : null,
    view.unread && view.state !== 'unread' ? t().focus.moreUnread(view.unread) : null
  ].filter((words) => words !== null)
}

/** The label of an item that can't be read and is not known to be closed. */
export const unreadLabel = (): TurnLabel => say('unknown', t().whose.unread)

/** The items of the thread that are the person's to act on, less those whose answer is leaving. */
const mineIn = (view: ThreadView, heldOf: (item: BotItem) => Held): BotItem[] =>
  view.entries.flatMap((one) => (isYourTurn(one) && !heldOf(one.item!).leaving ? [one.item!] : []))

/** What the thread asks of the person: its questions in all, or how far the answer to the one it shows is, then what it has to nudge. */
function yourLabel(view: ThreadView, heldOf: (item: BotItem) => Held, now: number): TurnLabel {
  const strings = t().whose
  const mine = mineIn(view, heldOf)
  const [first] = mine
  const shown = mine.find((item) => item === view.shown) ?? first!
  const [less, full] = [dayClock, clock].map((said) => labelLess(shown, heldOf(shown), now, said)) as [
    TurnLabel,
    TurnLabel
  ]
  if (mine.length === 1) return { ...less, tip: full.tip }
  const asking = mine.filter(asksForYou)
  const nudges = mine.length - asking.length
  const toNudge = nudges ? strings.toNudge(nudges) : null
  if (!asking.length) return say('you', toNudge!)
  const sum = (items: BotItem[]) => items.reduce((all, item) => all + questionsIn(item), 0)
  const fresh = (items: BotItem[]) => sum(items.filter((item) => heldOf(item).fresh))
  // one whose answer did not leave is said before the one on show, which only asks
  const notSent = asking.find((item) => answerLabel(item, heldOf(item))?.text === strings.leads.you + strings.notSent)
  const said = notSent ?? shown
  const own = answerLabel(said, heldOf(said))
  const others = asking.filter((item) => item !== said)
  const ofOthers = fresh(others)
    ? strings.questions(fresh(others), fresh(others))
    : others.length
      ? strings.more(sum(others))
      : null
  const all = own
    ? { ...own, text: join(own.text, ofOthers, toNudge) }
    : questions(sum(asking), fresh(asking), view.merges, toNudge)
  return toNudge ? { ...all, stays: toNudge } : all
}

/**
 * The label of a thread: what it asks of the person, else that of the item that matters most. Its tip has every item.
 * `only`: its row is about that item alone.
 */
export function threadLabel(
  view: ThreadView,
  heldOf: (item: BotItem) => Held,
  now: number,
  only: BotItem | null = null
): TurnLabel {
  const strings = t().whose
  const more = quietly(view)
  const withMore = (label: TurnLabel, tip: string[]): TurnLabel => ({
    ...label,
    tip: [...tip, ...more].join('\n'),
    ...(more.length ? { more } : {})
  })
  if (view.done) {
    const canceled = view.entries.some((one) => one.closed?.status === 'canceled')
    const saidWith = (clock: Clock) =>
      say('nobody', (canceled ? strings.closed : strings.done)(view.entries.length, clock(view.closedAt, now)))
    return withMore(saidWith(dayClock), [saidWith(clock).tip])
  }
  const lessOf = ({ item }: ThreadEntry, said: Clock) =>
    item ? labelLess(item, heldOf(item), now, said) : unreadLabel()
  const open = view.entries.filter((one) => one.state !== 'closed')
  const leaving = open.find(({ item }) => item && (only ? item === only : heldOf(item).leaving))
  const shown = leaving ?? open.find(({ item }) => item === view.shown) ?? open[0]!
  const isMine = !only && mineIn(view, heldOf).length > 0
  // of all its items: those of one that is not on show wait too
  const label = withNotes(
    isMine ? yourLabel(view, heldOf, now) : lessOf(shown, dayClock),
    notesText(open.flatMap(({ item }) => (item ? [heldOf(item).notes] : []))),
    !!shown.item && isAside(shown.item, heldOf(shown.item), now),
    isMine ? undefined : lessOf(shown, clock)
  )
  const { ready, unsettled } = view.merges
  const notKnown = Object.keys(unsettled).length > 0 && ready > 0
  return withMore(label, [
    ...(open.length > 1
      ? open.map(({ number, item }) => `${number} ${item ? inFull(item, heldOf(item), now) : unreadLabel().text}`)
      : [label.tip]),
    ...(notKnown ? [readyCount(ready, unsettled)] : [])
  ])
}
