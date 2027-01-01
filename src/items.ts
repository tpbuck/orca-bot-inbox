// Pure logic shared by the worker (reading the CLI's JSON) and the panel (grouping and sorting).
import type { Board, BotItem, ClosedItem, ItemStatus, LinkedPr } from './protocol'
import { prKey, type PrRef } from './quality.ts'
import { language, t } from './i18n.ts'
import { parseBrief } from './brief.ts'
import { progressOf } from './stage.ts'
import { checklistSteps, partOfRequest, requestStageOf } from './request-lines.ts'
import { plainText, questionNames } from './detail.ts'
import { questionsScope, questionTexts } from './question-parts.ts'
import { prAt, readyLines, withoutReadyLines } from './ready-lines.ts'

/** The statuses of an open item. */
const OPEN = new Set<string>(['needs_you', 'in_progress', 'waiting', 'planned'] satisfies ItemStatus[])

/** Set aside and not back yet: out of what waits on you until its day comes. */
export const isSnoozed = (item: BotItem, now: number) => item.snoozedUntil !== null && item.snoozedUntil > now

/** A word that reads as a name: capitalised (`Kinkslap`, `CRM`) or a slug (`youinv-web`, `v2`). */

type RawDecision = { question?: unknown; replies?: { label?: unknown; recommended?: unknown }[]; multi?: unknown }

/** One question with a recommended reply: the row can offer it; several questions, or answers, need the detail. */
function quickReplyOf(raw: RawItem['question']): BotItem['quickReply'] {
  const decisions = Array.isArray(raw?.decisions) ? (raw!.decisions as RawDecision[]) : []
  if (decisions.length !== 1 || decisions[0]!.multi === true) return null
  const question = text(decisions[0]!.question)
  const recommended = (decisions[0]!.replies ?? []).find((reply) => reply?.recommended === true)
  const label = text(recommended?.label)
  return question && label ? { question, label } : null
}
type RawItem = {
  number?: unknown
  uid?: unknown
  description?: unknown
  closedAt?: unknown
  status?: unknown
  title?: unknown
  createdAt?: unknown
  lastActivityAt?: unknown
  question?: { eventId?: unknown; text?: unknown; gist?: unknown; decisions?: unknown; images?: unknown } | null
  wait?: { text?: unknown } | null
  chat?: { id?: unknown } | null
  links?: unknown
  snoozedUntil?: unknown
}

type RawLink = {
  kind?: unknown
  ref?: unknown
  pr?: { url?: unknown; title?: unknown; state?: unknown; checks?: unknown } | null
}

const PR_REF = /^([\w.-]+\/[\w.-]+)#(\d+)$/
/** The pull request a `pr:` link names, `owner/repo#12`. */
function prOf(ref: string): PrRef | null {
  const [, repo, number] = PR_REF.exec(ref) ?? []
  return repo ? { repo, number: Number(number) } : null
}
const PR_STATES = new Set(['open', 'draft', 'merged', 'closed'])
const CHECKS = new Set(['success', 'failure', 'pending'])

/**
 * The item's pull request links, each with the state Orca cached for it, once per pull request: a
 * `pr:` link, or a link to its GitHub address, which takes the state of a `pr:` link to the same one.
 */
export function linkedPrs(links: unknown): LinkedPr[] {
  if (!Array.isArray(links)) return []
  const found = new Map<string, LinkedPr>()
  const byRef = new Set<string>()
  for (const link of links as RawLink[]) {
    const isPr = link?.kind === 'pr'
    if (typeof link?.ref !== 'string') continue
    const named = isPr ? prOf(link.ref) : link.kind === 'url' ? prAt(link.ref) : null
    if (!named) continue
    const { repo, number } = named
    const key = `${repo.toLowerCase()}#${number}`
    // the first `pr:` link speaks for the pull request; an address only stands in until one does
    if (byRef.has(key) || (found.has(key) && !isPr)) continue
    if (isPr) byRef.add(key)
    const pr = isPr ? (link.pr ?? null) : null
    const url =
      typeof pr?.url === 'string' && pr.url.startsWith('https://')
        ? pr.url
        : `https://github.com/${repo}/pull/${number}`
    found.set(key, {
      repo,
      number,
      url,
      title: text(pr?.title),
      state: typeof pr?.state === 'string' && PR_STATES.has(pr.state) ? (pr.state as LinkedPr['state']) : null,
      checks: typeof pr?.checks === 'string' && CHECKS.has(pr.checks) ? (pr.checks as LinkedPr['checks']) : null
    })
  }
  return [...found.values()]
}

const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null)

/** The pull requests the question says can be merged now, by its own lines. */
const saidReadyIn = (question: RawItem['question']) => readyLines(text(question?.text))
/** Which of the questions asked each of those is about: the one whose heading its line alone surely stands under. */
function readyForIn(question: RawItem['question'], asks: readonly string[]): Record<string, string> {
  const found = questionTexts(text(question?.text) ?? '', asks.length)
  if (!found) return {}
  const places = [found.rest, ...found.under].map((part) => readyLines(part).map(prKey))
  const alone = (key: string) => places.filter((keys) => keys.includes(key)).length === 1
  return Object.fromEntries(
    asks.flatMap((ask, at) => places[at + 1]!.filter(alone).map((key): [string, string] => [key, ask]))
  )
}

/** The item's pull requests: those its bot linked, then any its question says can be merged and no link names. */
export function itemPrs({ links, question }: Pick<RawItem, 'links' | 'question'>): LinkedPr[] {
  const linked = linkedPrs(links)
  const isLinked = ({ repo, number }: PrRef) =>
    linked.some((pr) => pr.number === number && pr.repo.toLowerCase() === repo.toLowerCase())
  return [
    ...linked,
    ...saidReadyIn(question)
      .filter((pr) => !isLinked(pr))
      .map(({ repo, number }) => ({
        repo,
        number,
        url: `https://github.com/${repo}/pull/${number}`,
        title: null,
        state: null,
        checks: null
      }))
  ]
}

/** What the bot asks: its decisions' own questions, else the gist, else the first line of the text. */
function questionsOf(raw: RawItem['question']): string[] {
  if (!raw) return []
  const decisions = Array.isArray(raw.decisions)
    ? (raw.decisions as RawDecision[]).flatMap((decision) => text(decision.question) ?? [])
    : []
  if (decisions.length) return decisions
  const said = [raw.gist, raw.text].flatMap((one) => text(one) ?? []).map((one) => withoutReadyLines(one).trim())
  const alone = said[0]?.split('\n')[0] ?? null
  return alone === null ? [] : [alone]
}

/** How many pictures came with the question; only those with a path are on its card. */
const pictureCount = (images: unknown): number =>
  Array.isArray(images)
    ? images.filter((image: { path?: unknown } | null) => typeof image?.path === 'string').length
    : 0

/** The scope line of the decision brief the question is, or of the one that explains each of its questions by itself. */
const scopeIn = (prose: string, asked: number): string | null =>
  questionsScope(prose, asked) ?? parseBrief(prose)?.scope ?? null

/** One row of `orca bot item list --json`, or null when it is closed or not an item. */
export function toBotItem(bot: string, raw: RawItem, now = Date.now()): BotItem | null {
  const status = raw.status
  const title = text(raw.title)
  if (typeof status !== 'string' || !OPEN.has(status) || typeof raw.number !== 'number' || !title) return null
  const questions = questionsOf(raw.question)
  const waitsOn = status === 'waiting' ? text(raw.wait?.text) : null
  const createdAt = typeof raw.createdAt === 'number' ? raw.createdAt : now
  const prose = text(raw.question?.text)
  const asks = questions.length > 1 ? questionNames(questions) : []
  return {
    bot,
    // the worker sets it: the row does not say which computer it was read on
    server: null,
    number: raw.number,
    status: status as ItemStatus,
    title,
    question: questions[0] ?? null,
    moreQuestions: Math.max(0, questions.length - 1),
    asks,
    // the worker sets both once your answers are applied
    part: null,
    noLongerAsked: [],
    pictures: status === 'needs_you' ? pictureCount(raw.question?.images) : 0,
    questionId: typeof raw.question?.eventId === 'string' ? raw.question.eventId : null,
    // the worker sets it
    questionHash: null,
    answeredAt: null,
    yourAnswer: null,
    quickReply: status === 'needs_you' ? quickReplyOf(raw.question) : null,
    waitsOn,
    createdAt,
    activityAt: typeof raw.lastActivityAt === 'number' ? raw.lastActivityAt : createdAt,
    scope: prose === null ? null : scopeIn(prose, questions.length),
    progress: progressOf(raw.links),
    chatId: typeof raw.chat?.id === 'string' ? raw.chat.id : null,
    groupId: null,
    prs: itemPrs(raw),
    // the worker sets it once your merges are applied
    merged: [],
    saidReady: saidReadyIn(raw.question).map(({ repo, number }) => `${repo}#${number}`),
    readyFor: readyForIn(raw.question, asks),
    snoozedUntil: typeof raw.snoozedUntil === 'number' && raw.snoozedUntil > now ? raw.snoozedUntil : null,
    // the worker sets it once your answers and nudges are applied
    stalled: null,
    ...requestFields(raw)
  }
}

/** What the row's description says of the request it is or belongs to, and the uid that ties them. */
function requestFields(raw: RawItem): Pick<BotItem, 'uid' | 'request' | 'partOf'> {
  const description = text(raw.description)
  const stage = requestStageOf(description)
  return {
    uid: text(raw.uid),
    request: stage === null ? null : { stage, steps: checklistSteps(description) },
    partOf: partOfRequest(description)
  }
}

/** One closed row of `orca bot item list --json`, kept only when it is a request or part of one. */
export function toClosedItem(bot: string, raw: RawItem): ClosedItem | null {
  const { uid, request, partOf } = requestFields(raw)
  const title = text(raw.title)
  const status = raw.status
  if ((status !== 'done' && status !== 'canceled') || typeof raw.number !== 'number' || !title || !uid) return null
  if (!request && !partOf) return null
  const closedAt =
    typeof raw.closedAt === 'number' ? raw.closedAt : typeof raw.createdAt === 'number' ? raw.createdAt : 0
  return {
    bot,
    number: raw.number,
    uid,
    title,
    status,
    closedAt,
    activityAt: typeof raw.lastActivityAt === 'number' ? raw.lastActivityAt : closedAt,
    request,
    partOf
  }
}

/** An item as the panel tells it apart: by its bot and number. Each computer counts its items from 1, a bot lives on one. */
export type ItemKey = string

export const itemKey = (item: { bot: string; number: number }): ItemKey => `${item.bot}#${item.number}`

/** A stored key made by `itemKey`; a key of a number alone was stored before the computers' items were told apart. */
export const isItemKey = (key: string) => key.includes('#')

/**
 * The item a request names: by its bot and number; a number alone, as a command gives it, is this
 * computer's own item, else the only item with that number. `servers` names each other computer's bots.
 */
export function findItem<T extends { bot: string; number: number }>(
  items: readonly T[],
  ref: { number: number; bot?: string },
  servers: Readonly<Record<string, string>> = {}
): T | undefined {
  const numbered = items.filter((item) => item.number === ref.number)
  if (ref.bot !== undefined) return numbered.find((item) => item.bot === ref.bot)
  return numbered.find((item) => !servers[item.bot]) ?? (numbered.length === 1 ? numbered[0] : undefined)
}

/** It asks you a question. */
export const asksForYou = (item: Pick<BotItem, 'status'>) => item.status === 'needs_you'

/** Its bot is silent, and only you can wake it. */
export const isSilent = (item: Pick<BotItem, 'stalled'>) => item.stalled?.yours === true

/** What the panel lists and counts as yours to act on: a question for you, or a silent bot to nudge. */
export const waitsForYou = (item: Pick<BotItem, 'status' | 'stalled'>) => asksForYou(item) || isSilent(item)

/** What the item asks, as an answer names each question. */
export const asksOf = (item: Pick<BotItem, 'asks' | 'question'>): string[] =>
  item.asks.length ? item.asks : item.question === null ? [] : [plainText(item.question)]

/** Those of several questions the person has not answered yet; none of an item that asks only one. */
export const openAsksOf = (item: Pick<BotItem, 'asks' | 'part'>): string[] => item.part?.open ?? item.asks

/** Answered from this panel, and its bot has not read the answer yet: the bot's move, not yours. */
export const hasYourAnswer = (item: BotItem) => item.answeredAt !== null

/** The pictures to see before answering its question: none once it is answered. */
export const picturesToSee = (item: BotItem) => (hasYourAnswer(item) ? 0 : item.pictures)

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** A short age: "5m", "3h", "12d" in English, "5 min", "3 h", "12 j" in French. */
export function ageLabel(since: number, now: number): string {
  const elapsed = Math.max(0, now - since)
  if (elapsed < HOUR) return t().age(Math.max(1, Math.floor(elapsed / MINUTE)), 'minute')
  if (elapsed < DAY) return t().age(Math.floor(elapsed / HOUR), 'hour')
  return t().age(Math.floor(elapsed / DAY), 'day')
}

/** A row's age: short while recent, then the day it was raised, since "45 j" reads worse than a date. */
export function whenLabel(since: number, now: number): string {
  if (now - since < 7 * DAY) return ageLabel(since, now)
  return t().shortDate(since)
}

/** Distinct values for a filter, in the alphabetical order of the language in use. */
export function choices(values: readonly (string | null)[]): string[] {
  return [...new Set(values.filter((value): value is string => value !== null))].sort((a, b) =>
    a.localeCompare(b, language())
  )
}

type Reads = Pick<Board, 'failures' | 'reading'>
/** The bots that may hold more than the board shows: nothing is taken for closed on its word. */
export const unreadBots = (board: Reads): Set<string> =>
  new Set([...board.failures.map((failure) => failure.bot), ...(board.reading ?? [])])

/**
 * The board lists every open item of the bot: only then does one it lacks count as closed or gone. A bot can also be
 * missing altogether: Orca leaves out those of a server that does not answer.
 */
export const wasRead = (board: Reads & Pick<Board, 'readAt'>, bot: string): boolean =>
  board.readAt?.[bot] !== undefined && !unreadBots(board).has(bot)

/** A bot is read every 45 seconds: items read longer ago than this are from before a sleep, or from a computer that is away. */
export const OLD_AFTER_MS = 2 * 60_000

/** Until when what the board shows of a bot holds: the time its items were read, or `now` when the board does not say. */
export const asOf =
  (board: Pick<Board, 'readAt'>, now: number) =>
  (bot: string): number =>
    board.readAt?.[bot] ?? now

/** The board shows the bot's items as they were a while ago: nothing is sent on their word alone. */
export const isOld = (board: Pick<Board, 'unreached' | 'reading' | 'readAt'>, bot: string, now = Date.now()): boolean =>
  !!board.reading?.includes(bot) ||
  board.unreached.some(({ bots }) => bots.includes(bot)) ||
  now - asOf(board, now)(bot) > OLD_AFTER_MS
