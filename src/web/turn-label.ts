// Who has to act on an item or a thread, and what for: the same words wherever it is drawn. Made only from what Orca
// and the panel record; a bot's note on what it waits for is shown as written, and what is not known is said to be so.
import { isYourTurn, type Merges, type ThreadEntry, type ThreadView } from '../focus'
import { asksForYou, hasYourAnswer, isSnoozed } from '../items'
import { readyCount, readyMark } from '../merge'
import type { BotItem, Stalled } from '../protocol'
import { clock, quietFor } from '../stall'
import { t } from '../i18n'
import { isAnswering, standingOf, type Draft } from './drafts'
import type { NudgeState } from './meta-view'
import { standingLabel } from './view'

/** `you` alone has the filled look; every other one is quiet. */
export type Who = 'you' | 'bot' | 'else' | 'nobody' | 'unknown'
export type TurnLabel = {
  who: Who
  text: string
  /** The same in full, for a pointer held on it: each item of a thread of several by itself. */
  tip: string
  /** All it may come to say by itself, a line each: it keeps the room of the longest, so that nothing beside it moves. */
  room?: string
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

/**
 * How far the person's answer to it is, in place of what it asks; null while there is none. Words begun on the question
 * before a new one don't hide that one.
 */
function answerLabel(item: BotItem, { unsent, draft, fresh }: Held): TurnLabel | null {
  const strings = t().whose
  if (unsent) return { ...say('you', strings.notSent), tip: unsent }
  const standing = standingOf(item, draft)
  if (standing) return say('you', standingLabel(standing))
  return !fresh && isAnswering(draft) && draft.question !== null ? say('you', strings.begun) : null
}

function stalledLabel({ kind, at, nudgedAt, yours }: Stalled, nudge: NudgeState | undefined, now: number): TurnLabel {
  const strings = t().whose
  const time = (when: number) => clock(when, now)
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

export function itemLabel(item: BotItem, held: Held, now: number): TurnLabel {
  const strings = t().whose
  const { leaving, fresh, merges, readAt, nudge } = held
  if (leaving) return say('bot', strings.leaving)
  if (isSnoozed(item, now)) return say('nobody', strings.snoozed(t().dayLabel(item.snoozedUntil!)))
  const asRead = (label: TurnLabel): TurnLabel =>
    readAt === null ? label : { ...label, text: join(label.text, strings.asRead(clock(readAt, now))), room: undefined }
  if (asksForYou(item)) {
    const count = questionsIn(item)
    return asRead(answerLabel(item, held) ?? questions(count, fresh ? count : 0, merges))
  }
  if (item.stalled?.yours) return asRead(stalledLabel(item.stalled, nudge, now))
  if (readAt !== null) return say('unknown', strings.notReadSince(clock(readAt, now)))
  if (item.stalled) return stalledLabel(item.stalled, nudge, now)
  if (item.merged.length)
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

/** What the thread asks of the person: its questions in all, or how far the answer to the one it shows is, then what it has to nudge. */
function yourLabel(view: ThreadView, heldOf: (item: BotItem) => Held, now: number): TurnLabel {
  const strings = t().whose
  const shown = view.shown!
  const mine = view.entries.flatMap((one) => (isYourTurn(one) ? [one.item!] : []))
  if (mine.length === 1) return itemLabel(shown, heldOf(shown), now)
  const asking = mine.filter(asksForYou)
  const nudges = mine.length - asking.length
  const toNudge = nudges ? strings.toNudge(nudges) : null
  if (!asking.length) return say('you', toNudge!)
  const sum = (items: BotItem[]) => items.reduce((all, item) => all + questionsIn(item), 0)
  const fresh = (items: BotItem[]) => sum(items.filter((item) => heldOf(item).fresh))
  const own = answerLabel(shown, heldOf(shown))
  const others = asking.filter((item) => item !== shown)
  const ofOthers = fresh(others)
    ? strings.questions(fresh(others), fresh(others))
    : others.length
      ? strings.more(sum(others))
      : null
  return own
    ? { ...own, text: join(own.text, ofOthers, toNudge) }
    : questions(sum(asking), fresh(asking), view.merges, toNudge)
}

/** The label of a thread: what it asks of the person, else that of the item that matters most. Its tip has every item. */
export function threadLabel(view: ThreadView, heldOf: (item: BotItem) => Held, now: number): TurnLabel {
  const strings = t().whose
  const more = quietly(view)
  const withMore = (label: TurnLabel, tip: string[]): TurnLabel => ({
    ...label,
    tip: [...tip, ...more].join('\n'),
    ...(more.length ? { more } : {})
  })
  if (view.done) {
    const canceled = view.entries.some((one) => one.closed?.status === 'canceled')
    const said = (canceled ? strings.closed : strings.done)(view.entries.length, clock(view.closedAt, now))
    const label = say('nobody', said)
    return withMore(label, [label.tip])
  }
  const labelOf = ({ item }: ThreadEntry) => (item ? itemLabel(item, heldOf(item), now) : unreadLabel())
  const open = view.entries.filter((one) => one.state !== 'closed')
  const leaving = open.find(({ item }) => item && heldOf(item).leaving)
  const shown = leaving ?? open.find(({ item }) => item === view.shown) ?? open[0]!
  const label = !leaving && isYourTurn(view) ? yourLabel(view, heldOf, now) : labelOf(shown)
  const { ready, unsettled } = view.merges
  const notKnown = Object.keys(unsettled).length > 0 && ready > 0
  return withMore(label, [
    ...(open.length > 1 ? open.map((one) => `${one.number} ${labelOf(one).text}`) : [label.tip]),
    ...(notKnown ? [readyCount(ready, unsettled)] : [])
  ])
}
