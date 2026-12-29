// What the person has begun to answer: replies held, words typed, the question being changed. Orca closes
// the panel's page without notice when its sidebar is collapsed, so this is kept in the plugin's store as it
// is typed, by item, and nothing in it is ever sent by itself. Pure but for `lastWins`, tested in Node.
import type { Board, BotItem, ItemDetail } from '../protocol'
import { plainText } from '../detail'
import { hasYourAnswer, isItemKey, itemKey, type ItemKey } from '../items'

type Asks = ItemDetail['decisions']
export type Answer = { question: string; reply: string }

/** An answer begun on one item. Replies and words are kept by the question's own text, as it is sent. */
export type Draft = {
  /** The event of the question it answers; null once the bot stopped asking it, so the next one shows at once. */
  question: string | null
  /** What was asked then: shown on while an answer is under way, whatever the bot asks since. */
  asks: Asks
  held: Record<string, string>
  typed: Record<string, string>
  /** The answered question open again to change it. */
  reopened: string | null
  /** The questions whose reply was changed. */
  changed: string[]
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
  !!draft && (Object.keys(draft.held).length > 0 || Object.values(draft.typed).some((words) => words.trim()))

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
  const replaced = begun(draft) && draft.question !== null && draft.question !== now.questionId && draft.asks.length > 0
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
  if (!draft || (!replaced && draft.question !== question && !begun(draft)))
    return { draft: startDraft(question, asks, now), asks, replaced }
  return {
    draft: replaced || draft.question === question ? draft : carried(draft, question, asks, now),
    asks,
    replaced
  }
}

/** The draft on the bot's new questions: what was said to those it still asks, word for word, is kept. */
export function carried(draft: Draft, question: string | null, asks: Asks, now: number): Draft {
  const still = new Set(asks.map(asked))
  const kept = (all: Record<string, string>) =>
    Object.fromEntries(Object.entries(all).filter(([text]) => still.has(text)))
  const held = kept(draft.held)
  return {
    question,
    asks,
    held,
    typed: kept(draft.typed),
    reopened: null,
    changed: draft.changed.filter((text) => text in held),
    at: now
  }
}

/** The drafts less those of items closed or answered since; the same object when none goes. */
export function stillWanted(drafts: Drafts, board: Pick<Board, 'items' | 'failures'>): Drafts {
  const items = new Map(board.items.map((item): [ItemKey, BotItem] => [itemKey(item), item]))
  const unread = board.failures.map((failure) => `${failure.bot}#`)
  let same = true
  const next = Object.entries(drafts).flatMap(([key, draft]): [ItemKey, Draft][] => {
    const item = items.get(key)
    const gone = !item
      ? !unread.some((bot) => key.startsWith(bot))
      : hasYourAnswer(item) && (item.yourAnswer?.at ?? 0) >= draft.at
    if (gone) {
      same = false
      return []
    }
    if (!item || item.status === 'needs_you' || hasYourAnswer(item) || draft.question === null) return [[key, draft]]
    same = false
    return [[key, { ...draft, question: null }]]
  })
  return same ? drafts : Object.fromEntries(next)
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
const isDraft = (value: unknown): value is Draft => {
  const one = value as Partial<Draft> | null
  return (
    !!one &&
    (one.question === null || isText(one.question)) &&
    Array.isArray(one.asks) &&
    one.asks.every((ask) => isText(ask?.question) && Array.isArray(ask.replies)) &&
    isTexts(one.held) &&
    isTexts(one.typed) &&
    (one.reopened === null || isText(one.reopened)) &&
    Array.isArray(one.changed) &&
    one.changed.every(isText) &&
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
