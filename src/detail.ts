// One item's full content, from `orca bot item show --json`, shaped for the detail view: the
// decision first (questions and replies), the text that explains it, then the description and an
// activity log that does not repeat what is already above it.
import type { ItemDetail } from './protocol'
import { t } from './i18n.ts'
import { parseBrief } from './brief.ts'
import { filesIn, questionFiles, withFilesNamed } from './files.ts'
import { questionPictures } from './pictures.ts'
import { questionParts } from './question-parts.ts'
import { uncountedLines, withoutReadyLines } from './ready-lines.ts'

/** Lists in the detail view stop at five, as the owner's reading style asks. */
export const MAX_DECISIONS = 5
/** The longest answer taken, in characters: far more than one types, so words that moved together still leave whole. */
export const MAX_REPLY = 4000
const MAX_HISTORY = 20

type RawEvent = {
  id?: unknown
  kind?: unknown
  at?: unknown
  actor?: { kind?: unknown } | null
  data?: Record<string, unknown> | null
}
type RawDecision = { question?: unknown; replies?: { label?: unknown; recommended?: unknown }[]; multi?: unknown }
export type RawShow = {
  item?: {
    uid?: unknown
    status?: unknown
    title?: unknown
    lastEventId?: unknown
    owner?: { name?: unknown } | null
    description?: unknown
    links?: unknown
    question?: { eventId?: unknown; text?: unknown; gist?: unknown; decisions?: RawDecision[] } | null
  }
  events?: RawEvent[]
}

const str = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null)

/**
 * A Markdown link, its text and its target, which may hold brackets it closes, as `/Garden_(place)`, then one it does
 * not. A second one ends the search, so that a text of thousands of `[a](` is not read to its end for each.
 */
export const LINK = /\[([^\]]+)\]\((?!\))((?:[^()]|\([^()]*\))*(?:\([^()]*)?)\)/

/** Less the control characters that would break a bot's reading of a message, or pass for a new line of it. */
export const clean = (text: string) => text.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim()

/** Less the signs that are not seen and turn the text around them, or hide words in it. */
export const withoutHidden = (text: string) =>
  text.replace(/[\u061c\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff\u{e0000}-\u{e007f}]/gu, '')

const MAX_PHRASE = 300
/**
 * A name, a title or a question as it stands in quotes within a message: on one line, cut when long, and with nothing
 * that ends the quotes. A bot writes these itself, or takes them from elsewhere, and none is to pass for a line of its own.
 */
export function phrase(text: string): string {
  const line = withoutHidden(text)
    .replace(/[\s\p{Cc}]+/gu, ' ')
    .replace(/["“”„‟«»「」『』＂]/g, "'")
    .trim()
  const signs = [...line]
  return signs.length > MAX_PHRASE ? `${signs.slice(0, MAX_PHRASE - 1).join('')}…` : line
}

/** Markdown links keep their text only, in one-line places such as the history. */
export function plainText(markdown: string): string {
  return markdown
    .replace(new RegExp(LINK, 'g'), '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
}

/** A decision or reply line without its number, bullet or "(recommended)". */
const bareLine = (line: string) =>
  line
    .replace(/^\s*(?:\d+[.)]|[-*])\s+/, '')
    .replace(/\s*\(recommended\)\s*$/, '')
    .trim()

/**
 * The question's text without the decisions Orca appends at its end, even when the prose already
 * says them word for word, as a decision brief does.
 */
export function proseOf(text: string, decisions: string[], replies: string[]): string {
  const lines = text.split('\n')
  let end = lines.length
  while (end > 0) {
    const line = lines[end - 1]!
    const bare = bareLine(line)
    const appended = !bare || decisions.includes(bare) || (/^\s*[-*]\s/.test(line) && replies.includes(bare))
    if (!appended) break
    end--
  }
  return lines.slice(0, end).join('\n').trim()
}

function firstLine(text: string): string {
  return plainText(text.split('\n').find((line) => line.trim()) ?? text).trim()
}

function eventText(event: RawEvent): string | null {
  const data = event.data ?? {}
  switch (event.kind) {
    case 'commented':
      return str(data.text) && firstLine(str(data.text)!)
    case 'status': {
      if (data.from === data.to) return null
      const to = (t().status as Record<string, string>)[String(data.to)] ?? String(data.to)
      return data.cause === 'answer' ? t().movedAfterAnswer(to) : t().moved(to)
    }
    case 'made':
      return t().created
    case 'edited': {
      const fields = Array.isArray(data.fields)
        ? data.fields.map((field) => t().fields[String(field)] ?? String(field))
        : []
      return fields.length ? t().editedFields(fields.join(', ')) : t().edited
    }
    default:
      return null
  }
}

const sameText = (a: string, b: string) => a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim()

/** An answer names its question by its words: one asked again in the same words says which it is. */
const toldApart = <T extends { question: string }>(decisions: T[]): T[] =>
  decisions.map((decision, at) => {
    const same = decisions.slice(0, at).filter((one) => plainText(one.question) === plainText(decision.question)).length
    return same ? { ...decision, question: `${decision.question} (${same + 1})` } : decision
  })

/** The questions as an answer names them, all of them, in the order they are asked. */
export const questionNames = (questions: readonly string[]): string[] =>
  toldApart(questions.map((question) => ({ question }))).map(({ question }) => plainText(question))

/**
 * The item with its question, and the comment that asks it, less the lines that say what can be merged: the card
 * shows where those pull requests stand. In any other comment such a line counts for nothing, so it stays to be read.
 */
function withoutReady(raw: RawShow): RawShow {
  const asked = raw.item?.question
  const said = str(asked?.text)
  if (!asked || said === null) return raw
  const asks = (event: RawEvent) => {
    const text = str(event.data?.text)
    return event.kind === 'commented' && text !== null && (event.id === asked.eventId || sameText(text, said))
  }
  return {
    item: { ...raw.item, question: { ...asked, text: withoutReadyLines(said) } },
    events: raw.events?.map((event) =>
      asks(event) ? { ...event, data: { ...event.data, text: withoutReadyLines(str(event.data!.text)!) } } : event
    )
  }
}

/** What the card shows of an item, from `orca bot item show --json`; `on` is the paired server it is on. */
export function toItemDetail(given: RawShow, on: string | null = null): ItemDetail {
  const raw = withoutReady(withFilesNamed(given))
  const item = raw.item ?? {}
  const asked = item.question ?? null
  const decisions = (asked?.decisions ?? []).flatMap((decision) => {
    const question = str(decision.question)
    if (!question) return []
    const replies = (decision.replies ?? []).flatMap((reply) =>
      str(reply.label) ? [{ label: str(reply.label)!, recommended: reply.recommended === true }] : []
    )
    return [{ question, replies, ...(decision.multi === true ? { several: true as const } : {}) }]
  })
  const askedText = str(asked?.text)
  const questions = decisions.map((decision) => decision.question)
  const replies = decisions.flatMap((decision) => decision.replies.map((reply) => reply.label))
  // to its end, past a place in the middle that repeats the replies: what follows one explains the ask too
  const prose = askedText ? proseOf(askedText, questions, replies) : ''
  const fromQuestion = prose && !questions.includes(prose) ? prose : null
  // a question with no decision block is itself the ask
  const loneQuestion = askedText && !decisions.length ? (fromQuestion ?? askedText) : null

  const events = (raw.events ?? []).filter((event) => typeof event.at === 'number')
  const comments = events
    .filter((event) => event.kind === 'commented' && event.actor?.kind !== 'owner' && str(event.data?.text))
    .sort((a, b) => (b.at as number) - (a.at as number))
  const latestComment = comments[0] ? str(comments[0].data?.text)! : null
  const explanation = loneQuestion ? null : (fromQuestion ?? latestComment)
  // the comment shown, as the bot wrote it: its files are read off their paths
  const shown = explanation === latestComment && comments[0] ? given.events![raw.events!.indexOf(comments[0])] : null
  const briefSource = askedText ? prose : explanation

  const attached = questionFiles(given).map(({ path: _, ...file }) => file)
  const pictures = questionPictures(raw).map(({ id, name, at }) => ({ id, name, ...(at === undefined ? {} : { at }) }))
  const split = briefSource ? questionParts(briefSource, decisions.length, pictures, attached) : null
  const named = filesIn([given.item?.question?.text, given.item?.description, shown?.data?.text])

  const history = events
    .filter((event) => {
      const said = str(event.data?.text)
      // the comment shown above, or the one that only restates the question, is not listed twice
      if (
        event.kind === 'commented' &&
        said &&
        explanation &&
        (sameText(said, explanation) || said.includes(explanation))
      )
        return false
      if (event.kind === 'commented' && said && askedText && sameText(said, askedText)) return false
      return true
    })
    .flatMap((event) => {
      const said = eventText(event)
      return said
        ? [
            {
              at: event.at as number,
              who: event.actor?.kind === 'owner' ? ('owner' as const) : ('bot' as const),
              text: said
            }
          ]
        : []
    })
    .sort((a, b) => b.at - a.at)

  return {
    questionId: str(asked?.eventId),
    decisions: loneQuestion ? [{ question: loneQuestion, replies: [] }] : toldApart(decisions.slice(0, MAX_DECISIONS)),
    moreDecisions: Math.max(0, decisions.length - MAX_DECISIONS),
    explanation,
    description: str(item.description),
    history: history.slice(0, MAX_HISTORY),
    // a brief is read from the whole question, since its decision may restate the ask; one that explains each
    // question by itself is none, even when its parts cannot be told apart: it is shown as written
    brief:
      briefSource && !split
        ? parseBrief(
            briefSource,
            decisions[0] && {
              question: decisions[0].question,
              replies: decisions[0].replies.map((reply) => reply.label)
            }
          )
        : null,
    parts: split === 'misnumbered' ? null : split,
    pictures,
    files: { attached, names: named.filter((name) => !attached.some((file) => file.name === name)), on },
    uncounted: uncountedLines(str(given.item?.question?.text))
  }
}
