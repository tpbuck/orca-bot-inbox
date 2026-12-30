// What the person has begun to answer: replies held, words typed, the question being changed. Orca closes
// the panel's page without notice when its sidebar is collapsed, so this is kept in the plugin's store as it
// is typed, by item, and nothing in it is ever sent by itself. Pure but for `lastWins`, tested in Node.
import type { Board, BotItem, ItemDetail } from '../protocol'
import { plainText } from '../detail'
import { hasYourAnswer, isItemKey, itemKey, unreadBots, type ItemKey } from '../items'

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
  at: number
}
export type Drafts = Record<ItemKey, Draft>

/** What a panel's message to the store may weigh, less some room for the rest of the message. */
const STORED_BYTES = 56 * 1024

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
export const begun = (draft: Draft | undefined): draft is Draft =>
  !!draft && (Object.values(draft.picked ?? {}).some((labels) => labels.length > 0) || said(draft))

/** An answer held or words written, which outlast the question: choices only ticked go with it. */
const said = (draft: Draft | undefined): draft is Draft =>
  !!draft && (Object.keys(draft.held).length > 0 || Object.values(draft.typed).some((words) => words.trim()))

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

/** The replies held, in the order of the questions. */
export const answersOf = (draft: Draft, asks: Asks = draft.asks): Answer[] =>
  asks.flatMap((ask) => {
    const reply = draft.held[asked(ask)]
    return reply === undefined ? [] : [{ question: asked(ask), reply }]
  })

export const progressOf = (draft: Draft) => ({ answered: answersOf(draft).length, of: draft.asks.length })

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
    said(draft) &&
    draft.question !== null &&
    draft.question !== now.questionId &&
    draft.asks.length > 0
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
 * was a reply no longer offered, or one of several picks. Words that lost their question go to the field of the next one open, unsent.
 */
export function carried(draft: Draft, question: string | null, asks: Asks, now: number): Draft {
  const still = new Set(asks.map(asked))
  const held = Object.fromEntries(
    Object.entries(draft.held).filter(
      ([text, reply]) =>
        still.has(text) && !ofSeveral(draft, text) && (offers(asks, text, reply) || !offers(draft.asks, text, reply))
    )
  )
  const typed = Object.fromEntries(Object.entries(draft.typed).filter(([text]) => still.has(text)))
  const loose = looseWords(draft, asks)
  const next = asks.map(asked).find((text) => !(text in held)) ?? asks.map(asked)[0]
  if (loose.length && next !== undefined) typed[next] = [typed[next]?.trim(), ...loose].filter(Boolean).join('\n')
  const moved = loose.length ? next : draft.moved && typed[draft.moved]?.trim() ? draft.moved : undefined
  return {
    question,
    asks,
    held,
    typed,
    reopened: null,
    changed: draft.changed.filter((text) => text in held),
    ...(moved === undefined ? {} : { moved }),
    at: now
  }
}

/** What is left of a draft once those answers are sent: the words typed to other questions, or null. */
export function unsentWords(draft: Draft | undefined, sent: Answer[], now: number): Draft | null {
  const answered = new Set(sent.map((answer) => answer.question))
  const typed = Object.entries(draft?.typed ?? {}).filter(([text, words]) => !answered.has(text) && words.trim())
  return typed.length ? { ...startDraft(null, [], now), typed: Object.fromEntries(typed) } : null
}

/** The drafts less those of items closed or answered since; the same object when none goes. */
export function stillWanted(drafts: Drafts, board: Pick<Board, 'items' | 'failures' | 'reading'>): Drafts {
  const items = new Map(board.items.map((item): [ItemKey, BotItem] => [itemKey(item), item]))
  const unread = [...unreadBots(board)].map((bot) => `${bot}#`)
  const all = Object.entries(drafts)
  const next = all.filter(([key, draft]) => {
    const item = items.get(key)
    return item
      ? !hasYourAnswer(item) || (item.yourAnswer?.at ?? 0) < draft.at
      : unread.some((bot) => key.startsWith(bot))
  })
  return next.length === all.length ? drafts : Object.fromEntries(next)
}

const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length

/** The drafts as they are stored: the latest ones that fit, a question too long to store left out of its own. */
export function within(drafts: Drafts): Drafts {
  let room = STORED_BYTES
  return Object.fromEntries(
    Object.entries(drafts)
      .filter(([, draft]) => begun(draft))
      .sort(([, a], [, b]) => b.at - a.at)
      .map(([key, draft]) => [key, bytes(draft) > STORED_BYTES / 2 ? { ...draft, asks: [] } : draft] as const)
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
    typeof one.at === 'number'
  )
}

/** The drafts the plugin's store holds, less anything not in the shape they are written in. */
export function draftsFrom(stored: unknown): Drafts {
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return {}
  return Object.fromEntries(Object.entries(stored).filter(([key, value]) => isItemKey(key) && isDraft(value)))
}

/** Writes one value at a time; of those that come in meanwhile only the last is written, once the first landed. */
export function lastWins<T>(write: (value: T) => Promise<unknown>): (value: T) => void {
  let waiting: { value: T } | null = null
  let writing = false
  const next = (): void => {
    if (writing || !waiting) return
    const { value } = waiting
    waiting = null
    writing = true
    const done = () => {
      writing = false
      next()
    }
    write(value).then(done, done)
  }
  return (value) => {
    waiting = { value }
    next()
  }
}
