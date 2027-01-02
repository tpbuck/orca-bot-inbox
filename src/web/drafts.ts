// What the person has begun to answer: replies held, words typed, the question being changed. Orca closes
// the panel's page without notice when its sidebar is collapsed, so this is kept in the plugin's store as it
// is typed, by item, and nothing in it is ever sent by itself. Pure but for `lastWins`, tested in Node.
import type { Board, BotItem, ItemDetail } from '../protocol'
import { clean, plainText } from '../detail'
import { hasYourAnswer, isItemKey, itemKey, wasRead, type ItemKey } from '../items'
import type { QuestionPart } from '../question-parts'
import type { DraftNote } from './draft-notes'

type Asks = ItemDetail['decisions']
export type Answer = { question: string; reply: string }

/** An answer begun on one item. Replies and words are kept by the question's own text, as it is sent. */
export type Draft = {
  /** The event of the question it answers; null for words left over from one answered, kept for whatever is asked next. */
  question: string | null
  /** What was asked then: shown on while an answer is under way, whatever the bot asks since. */
  asks: Asks
  held: Record<string, string>
  typed: Record<string, string>
  /** The choices ticked so far of the questions that take several. */
  picked?: Record<string, string[]>
  /** The answered question open again to change it. */
  reopened: string | null
  /** The questions whose reply was changed. */
  changed: string[]
  /** The question whose field holds words written for another one, until they are cleared. */
  moved?: string | null
  /** The questions whose words are no answer: a choice picked over them was sent. They stay until they are used or cleared. */
  unused?: string[]
  /** Its questions stay on the card even with nothing said to them: the person was in their field as the bot asked others. */
  stays?: true
  /** The notes put on its pictures, to any of its questions: kept whatever becomes of the rest (draft-notes.ts). */
  notes?: DraftNote[]
  /** When its item was first missed in the list of its bot; unset while it is there. */
  gone?: number
  /** Until when an answer in it is taken to be on its way from the panel that gave it, for the others. */
  leaving?: number
  at: number
  /** Which changes are in it, so that two panels know whether one goes on from the other (kept-drafts.ts). */
  by?: Version
}
/** By panel, when it made the last of its changes that is in there. */
export type Version = Record<string, number>
export type Drafts = Record<ItemKey, Draft>

/** What a panel's message to the store may weigh, less some room for the rest of the message. */
export const STORED_BYTES = 56 * 1024
/** How long a draft waits for an item that is gone: a bot may open it again, and one read of it can miss an item. */
const GONE_FOR_MS = 7 * 86_400_000

export const startDraft = (question: string | null, asks: Asks, now: number): Draft => ({
  question,
  asks,
  held: {},
  typed: {},
  reopened: null,
  changed: [],
  at: now
})

/** The question as it is told to its bot, and as a draft keeps it. */
export const asked = (ask: Asks[number]) => plainText(ask.question)

/** Something was picked or written: only then is the draft kept, and its questions with it. */
export const begun = (draft: Draft | undefined): draft is Draft => !!draft && (hasTicks(draft) || said(draft))

/** The words typed there are no answer: written for another question, or left over beside a choice that was sent. */
export const isSetAside = (draft: Draft, question: string) =>
  draft.moved === question || !!draft.unused?.includes(question)

/** Something in it may still be sent: more than words of an earlier question, or left over beside a choice that was sent. */
export const isAnswering = (draft: Draft | undefined): draft is Draft =>
  begun(draft) &&
  (hasTicks(draft) ||
    Object.keys(draft.held).length > 0 ||
    Object.entries(draft.typed).some(([question, words]) => words.trim() && !isSetAside(draft, question)))

const hasTicks = (draft: Draft) => Object.values(draft.picked ?? {}).some((labels) => labels.length > 0)

/** An answer held or words written, which outlast the question: choices only ticked go with it, unless it is one of several. */
const said = (draft: Draft | undefined): draft is Draft =>
  !!draft &&
  (Object.keys(draft.held).length > 0 ||
    Object.values(draft.typed).some((words) => words.trim()) ||
    (draft.asks.length > 1 && hasTicks(draft)))

/** Whether the question takes several of the replies it offers. */
export const isSeveral = (ask: Asks[number] | undefined): boolean => !!ask?.several && ask.replies.length > 0

const labelsOf = (ask: Asks[number]) => ask.replies.map((one) => plainText(one.label))

/** The answer of several picks, as Orca writes one: the labels in the bot's order, then the words added. */
export const picksText = (ask: Asks[number], picked: readonly string[], words: string): string =>
  [...labelsOf(ask).filter((label) => picked.includes(label)), words.trim()].filter(Boolean).join(', ')

/** The picks and the words an answer of several is made of: the longest label that fits, each after the last. */
export function picksOf(ask: Asks[number], reply: string): { picked: string[]; words: string } {
  const picked: string[] = []
  let words = reply
  let left = labelsOf(ask)
  while (words) {
    const label = left
      .filter((one) => words === one || words.startsWith(`${one}, `))
      .sort((a, b) => b.length - a.length)[0]
    if (label === undefined) break
    picked.push(label)
    words = words.slice(label.length + 2)
    left = left.slice(left.indexOf(label) + 1)
  }
  return { picked, words }
}

/** The choices ticked of a question that takes several, also when they are kept as one answer. */
export const ticksOf = (draft: Draft, ask: Asks[number]): string[] =>
  draft.picked?.[asked(ask)] ?? picksOf(ask, draft.held[asked(ask)] ?? '').picked

/**
 * What one of several questions is answered with so far; undefined for nothing. A choice counts over words of
 * one's own, and words set aside count only once they are used.
 */
export function replyIn(draft: Draft, ask: Asks[number]): string | undefined {
  const name = asked(ask)
  const words = isSetAside(draft, name) ? '' : (draft.typed[name] ?? '').trim()
  if (isSeveral(ask) && draft.picked?.[name]) return picksText(ask, draft.picked[name], words) || undefined
  return draft.held[name] ?? (words || undefined)
}

/** The answers begun on several questions, in the order they are asked. */
export const repliesIn = (draft: Draft, asks: Asks): Answer[] =>
  asks.flatMap((ask) => {
    const reply = replyIn(draft, ask)
    return reply === undefined ? [] : [{ question: asked(ask), reply }]
  })

/** Those of them still to send: all but the ones that say what was `sent` before. */
export const unsentIn = (draft: Draft, asks: Asks, sent: readonly Answer[]): Answer[] =>
  repliesIn(draft, asks).filter(
    ({ question, reply }) => !sent.some((one) => one.question === question && one.reply === reply)
  )

/** The replies held, in the order of the questions. */
export const answersOf = (draft: Draft, asks: Asks = draft.asks): Answer[] =>
  asks.flatMap((ask) => {
    const reply = draft.held[asked(ask)]
    return reply === undefined ? [] : [{ question: asked(ask), reply }]
  })

export const progressOf = (draft: Draft) => ({ answered: answersOf(draft).length, of: draft.asks.length })

/** The same question with the same choices, word for word. */
const isSame = (a: Asks[number], b: Asks[number]) =>
  asked(a) === asked(b) && isSeveral(a) === isSeveral(b) && labelsOf(a).join('\n') === labelsOf(b).join('\n')

/** One of several questions the draft was begun on is asked again, word for word: what was said to it stays. */
const isAskedAgain = (draft: Draft, asks: Asks, question: string) =>
  draft.asks.length > 1 && draft.asks.some((ask) => asked(ask) === question && asks.some((now) => isSame(ask, now)))

/** Everything begun on several questions is asked again, but for words left beside a choice that was sent: there is nothing to tell before going on. */
const isAllAskedAgain = (draft: Draft, asks: Asks) => {
  const ticked = Object.entries(draft.picked ?? {}).filter(([, labels]) => labels.length)
  const written = Object.entries(draft.typed).filter(([name, words]) => words.trim() && !draft.unused?.includes(name))
  return [...Object.entries(draft.held), ...written, ...ticked].every(([question]) =>
    isAskedAgain(draft, asks, question)
  )
}

/**
 * What the card asks: the bot's questions as they are now, or those an answer was begun on when the bot
 * asks others since. An open question is never swapped under the person: they say when to go on.
 */
export function asksOn(
  draft: Draft | undefined,
  now: { questionId: string | null; decisions: Asks }
): { asks: Asks; question: string | null; replaced: boolean } {
  const replaced =
    now.decisions.length > 0 &&
    !!draft &&
    draft.question !== null &&
    draft.question !== now.questionId &&
    draft.asks.length > 0 &&
    (!!draft.stays || (said(draft) && !isAllAskedAgain(draft, now.decisions)))
  return replaced
    ? { asks: draft.asks, question: draft.question, replaced }
    : { asks: now.decisions, question: now.questionId, replaced }
}

/** The draft a card draws and changes: the one kept, moved to the bot's questions of now unless one of its own is under way. */
export function draftOn(
  draft: Draft | undefined,
  detail: Pick<ItemDetail, 'questionId' | 'decisions'>,
  now: number
): { draft: Draft; asks: Asks; replaced: boolean } {
  const { asks, question, replaced } = asksOn(draft, detail)
  if (!draft || (!replaced && draft.question !== question && !said(draft)))
    return { draft: startDraft(question, asks, now), asks, replaced }
  return {
    draft: replaced || draft.question === question ? draft : carried(draft, question, asks, now),
    asks,
    replaced
  }
}

/**
 * The draft of a card whose bot is found to ask something else, while the person is in the field of one of its questions
 * (`isIn`): what they write next is for that one, so it stays until they say when to go on. Null when it is asked again
 * as it was, or nothing is.
 */
export function stayingOn(
  draft: Draft | undefined,
  was: Pick<ItemDetail, 'questionId' | 'decisions'>,
  now: Pick<ItemDetail, 'questionId' | 'decisions'>,
  isIn: (question: string) => boolean,
  at: number
): Draft | null {
  const { draft: shown, asks } = draftOn(draft, was, at)
  const ask = asks.find((one) => isIn(asked(one)))
  if (!ask || !now.decisions.length || now.questionId === shown.question) return null
  return now.decisions.some((one) => isSame(one, ask)) ? null : { ...shown, stays: true }
}

/** What explains one of the questions begun on, when the bot asks that very one again among others; else null. */
function partOf(detail: ItemDetail, asks: Asks, ask: Asks[number]): QuestionPart | null {
  // two questions in the same words are told apart by their place, which says nothing among others
  const twice = `${asked(ask).replace(/ \(\d+\)$/, '')} (2)`
  if ([...asks, ...detail.decisions].some((one) => asked(one) === twice)) return null
  return detail.parts?.parts[detail.decisions.findIndex((one) => isSame(one, ask))] ?? null
}

/**
 * The item as it may be told beside the questions on its card. Once the bot asks others, those begun on keep what is
 * said of themselves alone: what explains the new ones would be read as theirs.
 */
export function detailFor(detail: ItemDetail, asks: Asks, replaced: boolean): ItemDetail {
  return replaced && (asks.length > 1 || detail.decisions.length > 1) ? onlyOf(detail, asks) : detail
}

/** The item with no more than what is said of those questions themselves. */
function onlyOf(detail: ItemDetail, asks: Asks): ItemDetail {
  const parts = asks.map((ask) => (asks.length > 1 ? partOf(detail, asks, ask) : null))
  const isTheirs = ({ id }: { id: string }) =>
    parts.some((part) => part && (part.pictures.includes(id) || part.files.includes(id)))
  return {
    ...detail,
    decisions: asks,
    moreDecisions: 0,
    explanation: null,
    brief: null,
    parts: asks.length > 1 ? { scope: null, shared: '', brief: null, parts } : null,
    pictures: detail.pictures.filter(isTheirs),
    files: { ...detail.files, attached: detail.files.attached.filter(isTheirs), names: [] }
  }
}

/**
 * The item on a card that could not be read again, or not yet, when another open panel was: an answer begun there on
 * the question of now, `questionId`, brings that question here, without what the card knew of the one before. Not when
 * the list said so already as the item was read: then it is the list that is behind.
 */
export function detailWith(
  { detail, listed }: { detail: ItemDetail; listed?: string | null },
  draft: Draft | undefined,
  questionId: string | null
): ItemDetail {
  if (!draft?.asks.length || draft.question !== questionId || detail.questionId === questionId) return detail
  if (listed === questionId) return detail
  return { ...onlyOf(detail, draft.asks), questionId }
}

const offers = (asks: Asks, question: string, reply: string) =>
  !!asks.find((ask) => asked(ask) === question)?.replies.some((one) => plainText(one.label) === reply)

/** The answer held is one of several picks: its words are in `typed`, the rest is the bot's. */
const ofSeveral = (draft: Draft, question: string) =>
  !!draft.picked?.[question] || isSeveral(draft.asks.find((ask) => asked(ask) === question))

/** What was written to questions the bot no longer asks: a reply picked goes with its question, words of one's own do not. */
export function looseWords(draft: Draft, asks: Asks): string[] {
  const still = new Set(asks.map(asked))
  const own = Object.entries(draft.held).filter(
    ([text, reply]) => !ofSeveral(draft, text) && !offers(draft.asks, text, reply)
  )
  // also those a reply was picked over, or typed to change it: only the person drops what they wrote
  const loose = [...own, ...Object.entries(draft.typed)].filter(([text, words]) => !still.has(text) && words.trim())
  return [...new Set(loose.map(([, words]) => words.trim()))]
}

/**
 * The draft on the bot's new questions. Kept: what was said to those it still asks, word for word, unless it
 * was a reply no longer offered, or several picks of a question that is not asked again as it was. Words that lost
 * their question go to the field of one still open, unsent: one with nothing in it if there is, so that they take no
 * answer from another.
 */
export function carried(draft: Draft, question: string | null, asks: Asks, now: number): Draft {
  const still = new Set(asks.map(asked))
  const held = Object.fromEntries(
    Object.entries(draft.held).filter(
      ([text, reply]) =>
        isAskedAgain(draft, asks, text) ||
        (still.has(text) &&
          !ofSeveral(draft, text) &&
          // a choice among several questions stays only with the very choices it was made from
          ((draft.asks.length < 2 && offers(asks, text, reply)) || !offers(draft.asks, text, reply)))
    )
  )
  const picked = Object.fromEntries(
    Object.entries(draft.picked ?? {}).filter(([text]) => isAskedAgain(draft, asks, text))
  )
  const typed = Object.fromEntries(Object.entries(draft.typed).filter(([text]) => still.has(text)))
  const loose = looseWords(draft, asks)
  const names = asks.map(asked)
  const isFree = (text: string) => !typed[text]?.trim() && !picked[text]?.length
  const next =
    names.find((text) => !(text in held) && isFree(text)) ??
    names.find(isFree) ??
    names.find((text) => !(text in held)) ??
    names[0]
  if (loose.length && next !== undefined) typed[next] = [typed[next]?.trim(), ...loose].filter(Boolean).join('\n')
  const moved = loose.length ? next : draft.moved && typed[draft.moved]?.trim() ? draft.moved : undefined
  const unused = names.filter((text) => text !== moved && typed[text]?.trim() && isSetAside(draft, text))
  return {
    question,
    asks,
    held,
    typed,
    ...(Object.keys(picked).length ? { picked } : {}),
    reopened: null,
    changed: draft.changed.filter((text) => text in held),
    ...(moved === undefined ? {} : { moved }),
    ...(unused.length ? { unused } : {}),
    at: now
  }
}

/**
 * What is left of a draft once those answers are sent: the words typed that were no part of them, or null. Those beside
 * a choice that was sent are no answer, also when the same is asked again.
 */
export function unsentWords(draft: Draft | undefined, sent: readonly Answer[], now: number): Draft | null {
  if (!draft) return null
  const hasGone = (name: string, words: string) =>
    sent.some(
      ({ question, reply }) =>
        question === name &&
        (clean(reply) === clean(words) || (ofSeveral(draft, name) && clean(reply).endsWith(`, ${clean(words)}`)))
    )
  const typed = Object.entries(draft.typed).filter(([name, words]) => words.trim() && !hasGone(name, words))
  if (!typed.length) return null
  const unused = typed
    .map(([name]) => name)
    .filter((name) => isSetAside(draft, name) || sent.some(({ question }) => question === name))
  return { ...startDraft(null, [], now), typed: Object.fromEntries(typed), ...(unused.length ? { unused } : {}) }
}

const without = <T>(all: Record<string, T>, name: string): Record<string, T> =>
  Object.fromEntries(Object.entries(all).filter(([one]) => one !== name))

/** The words typed there are what was sent, or the part of it that is no choice. */
function hasLeft(draft: Draft, ask: Asks[number], sent: string): boolean {
  const name = asked(ask)
  const words = (draft.typed[name] ?? '').trim()
  if (words === sent) return true
  if (isSetAside(draft, name)) return false
  if (isSeveral(ask) && draft.picked?.[name]) return true
  return isSeveral(ask) && picksOf(ask, draft.held[name] ?? '').words === words
}

/**
 * The draft less what was sent, question by question; the same object when nothing goes. An answer that left goes
 * whole, and words that were no part of it stay in their field as words. One changed since is still to send.
 */
function withoutSent(draft: Draft, sent: readonly Answer[]): Draft {
  return draft.asks.reduce((left, ask) => {
    const name = asked(ask)
    const given = sent.find((one) => one.question === name)?.reply
    if (given === undefined) return left
    const reply = replyIn(left, ask)
    const words = left.typed[name]?.trim()
    const wordless = { ...left, typed: without(left.typed, name) }
    // changed since: words sent before the change go, unless they are part of what is to send now
    if (reply !== given) return words === given && replyIn(wordless, ask) === reply ? wordless : left
    const isKept = !!words && !hasLeft(left, ask, given)
    const unused = (left.unused ?? []).filter((one) => one !== name)
    return {
      ...(isKept ? left : wordless),
      held: without(left.held, name),
      picked: without(left.picked ?? {}, name),
      ...(left.moved === name ? { moved: null } : {}),
      unused: isKept ? [...unused, name] : unused
    }
  }, draft)
}

/** What is left of a draft on several questions once those answers are sent; null for nothing. */
export function leftAfter(draft: Draft, sent: Answer[], now: number): Draft | null {
  const left = { ...withoutSent(draft, sent), at: now }
  return begun(left) ? left : null
}

/** The answers that left to the questions the item asks now; none when the last ones were to earlier questions. */
export const sentOn = (item: Pick<BotItem, 'part' | 'answeredAt' | 'yourAnswer'>): Answer[] =>
  item.part !== null || item.answeredAt !== null ? (item.yourAnswer?.answers ?? []) : []

/** Where an item that asks several questions stands once some have an answer, sent or not. */
export type Standing = { answered: number; of: number; unsent: boolean; next: string | null }
export function standingOf(item: BotItem, draft: Draft | undefined): Standing | null {
  if (item.asks.length < 2 || item.questionId === null) return null
  const sent = sentOn(item)
  const picked = draft?.question === item.questionId ? unsentIn(draft, draft.asks, sent) : []
  const has = new Set([...sent, ...picked].map((answer) => answer.question))
  const next = item.asks.find((ask) => !has.has(ask)) ?? null
  return has.size ? { answered: has.size, of: item.asks.length, unsent: picked.length > 0, next } : null
}

/**
 * The draft with the words sent in place of their first letters: what was typed on was not stored, as no save got
 * through before the panel closed.
 */
function caughtUp(draft: Draft, sent: readonly Answer[]): Draft {
  const typed = { ...draft.typed }
  for (const { question, reply } of sent) {
    const ask = draft.asks.find((one) => asked(one) === question)
    const begunOn = typed[question]?.trim()
    if (!ask || !begunOn || offers([ask], question, reply)) continue
    const words = isSeveral(ask) ? picksOf(ask, reply).words : reply
    if (words.startsWith(begunOn)) typed[question] = words
  }
  return { ...draft, typed }
}

/** The draft less what was sent to the very questions it answers: the panel may have closed before it heard so. */
function unsentOf(draft: Draft, given: BotItem['yourAnswer']): Draft | null {
  if (!given || given.asked !== draft.question) return draft
  const left = withoutSent(draft, given.answers)
  return left === draft || begun(left) ? left : null
}

/**
 * What is left of a draft once a merge has answered its question: words of the person's own, which no answer took. They
 * are of that question alone, and not for one asked later in the same words.
 */
export function afterMerge(draft: Draft, at: number): Draft | null {
  const name = Object.keys({ ...draft.typed, ...draft.held })[0]!
  const words = looseWords(draft, []).join('\n')
  // kept as if begun after the answer, so that it stays
  return words ? { ...startDraft(null, [], Math.max(draft.at, at + 1)), typed: { [name]: words }, moved: name } : null
}

/**
 * The drafts less what was sent, and less those of items closed for long as far as their bot was read; the same object
 * when nothing changes.
 */
export function stillWanted(
  drafts: Drafts,
  board: Pick<Board, 'items' | 'failures' | 'reading' | 'readAt'>,
  now = Date.now()
): Drafts {
  const items = new Map(board.items.map((item): [ItemKey, BotItem] => [itemKey(item), item]))
  const all = Object.entries(drafts)
  const next = all.flatMap(([key, kept]): [ItemKey, Draft][] => {
    const item = items.get(key)
    if (!item) {
      if (!wasRead(board, key.slice(0, key.lastIndexOf('#')))) return [[key, kept]]
      const { gone = now } = kept
      if (!begun(kept) || now - gone >= GONE_FOR_MS) return []
      return [[key, kept.gone === undefined ? { ...kept, gone } : kept]]
    }
    const { gone, ...back } = kept
    const draft = gone === undefined ? kept : back
    if (item.yourAnswer?.merged && item.yourAnswer.asked === draft.question) {
      const left = afterMerge(draft, item.yourAnswer.at)
      return left ? [[key, left]] : []
    }
    // begun since, it is to change the answer that stands
    const { at = 0, answers = [] } = item.yourAnswer ?? {}
    if (hasYourAnswer(item) && at < draft.at) return [[key, draft]]
    // what is left is kept as if begun after the answer, so that it stays
    const whole = at < draft.at ? draft : caughtUp(draft, answers)
    const left = hasYourAnswer(item) ? unsentWords(whole, answers, at + 1) : unsentOf(whole, item.yourAnswer)
    return left ? [[key, left === whole ? draft : left]] : []
  })
  return next.length === all.length && next.every(([key, draft]) => drafts[key] === draft)
    ? drafts
    : Object.fromEntries(next)
}

export const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length

/** The draft as it is stored: less what was asked, where that is too long. */
export const fitted = (draft: Draft): Draft => (bytes(draft) > STORED_BYTES / 2 ? { ...draft, asks: [] } : draft)

/**
 * The drafts as they are stored: the latest ones that fit, a question too long to store left out of its own. Those of
 * items that are gone take only the room the others leave, but for the very latest draft.
 */
export function within(drafts: Drafts, room = STORED_BYTES): Drafts {
  const [latest, ...others] = Object.entries(drafts)
    .filter(([, draft]) => begun(draft))
    .sort(([, a], [, b]) => b.at - a.at)
  const isGone = ([, { gone }]: [string, Draft]) => gone !== undefined
  return Object.fromEntries(
    [...(latest ? [latest] : []), ...others.filter((one) => !isGone(one)), ...others.filter(isGone)]
      .map(([key, draft]) => [key, fitted(draft)] as const)
      .filter(([key, draft]) => (room -= bytes([key, draft])) > 0)
  )
}

const isText = (value: unknown): value is string => typeof value === 'string'
const isTexts = (value: unknown) =>
  !!value && typeof value === 'object' && !Array.isArray(value) && Object.values(value).every(isText)
const isLists = (value: unknown) =>
  !!value &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  Object.values(value).every((one) => Array.isArray(one) && one.every(isText))
export const isVersion = (value: unknown): value is Version =>
  !!value &&
  typeof value === 'object' &&
  Object.keys(value).length > 0 &&
  Object.values(value).every((at) => typeof at === 'number')
const isDraft = (value: unknown): value is Draft => {
  const one = value as Partial<Draft> | null
  return (
    !!one &&
    (one.question === null || isText(one.question)) &&
    Array.isArray(one.asks) &&
    one.asks.every((ask) => isText(ask?.question) && Array.isArray(ask.replies)) &&
    isTexts(one.held) &&
    isTexts(one.typed) &&
    (one.picked === undefined || isLists(one.picked)) &&
    (one.reopened === null || isText(one.reopened)) &&
    Array.isArray(one.changed) &&
    one.changed.every(isText) &&
    (one.moved === undefined || one.moved === null || isText(one.moved)) &&
    (one.unused === undefined || (Array.isArray(one.unused) && one.unused.every(isText))) &&
    (one.stays === undefined || one.stays === true) &&
    [one.gone, one.leaving].every((at) => at === undefined || typeof at === 'number') &&
    (one.by === undefined || isVersion(one.by)) &&
    typeof one.at === 'number'
  )
}

/** The drafts the plugin's store holds, less anything not in the shape they are written in. */
export function draftsFrom(stored: unknown): Drafts {
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return {}
  return Object.fromEntries(Object.entries(stored).filter(([key, value]) => isItemKey(key) && isDraft(value)))
}

/** After how long a write that failed is made again, each time it fails: none after the last. */
const AGAIN_AFTER_MS = [1, 2, 4, 8, 15, 30, 60, 120].map((seconds) => seconds * 1_000)

/**
 * Writes one value at a time; of those that come in meanwhile only the last is written, once the first landed. One that
 * failed is written again after a pause, unless a newer one came: `write` is told so. `tell` hears when it fails again,
 * and when it is over.
 */
export function lastWins<T>(
  write: (value: T, isAgain: boolean) => Promise<unknown>,
  tell: (isFailing: boolean) => void = () => {},
  later: (run: () => void, ms: number) => void = (run, ms) => void setTimeout(run, ms)
): (value: T) => void {
  let waiting: { value: T } | null = null
  let writing = false
  let failures = 0
  let isTold = false
  const say = (isFailing: boolean) => {
    if (isTold !== isFailing) tell((isTold = isFailing))
  }
  const next = (isAgain = false): void => {
    if (writing || !waiting) return
    const one = waiting
    waiting = null
    writing = true
    write(one.value, isAgain).then(
      () => {
        writing = false
        say(false)
        next()
      },
      () => {
        writing = false
        if (waiting) return next()
        waiting = one
        const pause = AGAIN_AFTER_MS[failures++]
        if (failures > 1) say(true)
        if (pause !== undefined) later(() => waiting === one && next(true), pause)
      }
    )
  }
  return (value) => {
    waiting = { value }
    failures = 0
    next()
  }
}
