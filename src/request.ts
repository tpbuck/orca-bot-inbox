// Requests: one feature the person asked for, which bots split into smaller items, on either computer,
// tied by the uid each item's "Part of request:" line names (see src/request-lines.ts).
import type { Board, BotItem, ChecklistSteps, ClosedItem, ItemStatus, PartOf } from './protocol'
import { asksForYou, isSnoozed, itemKey } from './items.ts'
import { stageStep } from './request-lines.ts'
import { factoryWords, type FactoryWords } from './factory.ts'

export { checklistSteps, partOfRequest, REQUEST_STAGES, requestStageOf, stageStep, taskLine } from './request-lines.ts'

/** How long a released request stays in the Released group. */
const RELEASED_FOR_MS = 7 * 86_400_000

/** An item of a request, open or closed, as its unfolded row lists it. */
export type RequestChild = {
  bot: string
  number: number
  title: string
  status: ItemStatus | ClosedItem['status']
  /** Still open, so its card can be opened in the list. */
  open: boolean
}

export type RequestRow = {
  uid: string
  bot: string
  number: number
  title: string
  /** The stage as its line gives it. */
  stage: string
  /** Its place among the five stages; null for a word that is none of them. */
  step: number | null
  /** Still open, so its own card can be opened in the list. */
  open: boolean
  /** The steps of its own description's checklist, counted apart from its items. */
  steps: ChecklistSteps
  children: RequestChild[]
  done: number
  /** The items the request counts on: every one but those canceled. */
  total: number
  /** What waits on you in it, the request itself or one of its items, the oldest first. */
  waiting: BotItem | null
  /** How many more wait on you in it. */
  moreWaiting: number
  /** The latest activity on the request or any of its items. */
  activityAt: number
  /** What its open items' pull requests failed or made worse, in words, then by item and pull request. */
  factory: FactoryWords
}

export type RequestsView = {
  /** Open requests, those with something waiting on you first, then by latest activity. */
  open: RequestRow[]
  /** Requests closed done in the last seven days, newest first. */
  released: RequestRow[]
}

type Requested = {
  uid: string
  bot: string
  number: number
  title: string
  stage: string
  steps: ChecklistSteps
  open: boolean
  activityAt: number
}

function requestRow(
  request: Requested,
  open: readonly BotItem[],
  closed: readonly ClosedItem[],
  quality: Board['quality'],
  now: number
): RequestRow {
  const ofIt = (entry: { partOf: PartOf | null }) => entry.partOf?.uid === request.uid
  const openChildren = open.filter(ofIt)
  const closedChildren = closed.filter(ofIt)
  const children: RequestChild[] = [
    ...openChildren.map((child) => ({ ...childOf(child), open: true })).sort(byNumber),
    ...closedChildren.map((child) => ({ ...childOf(child), open: false })).sort(byNumber)
  ]
  const self = open.filter((entry) => entry.uid === request.uid)
  const waiting = [...self, ...openChildren]
    .filter((entry) => asksForYou(entry) && !isSnoozed(entry, now))
    .sort((a, b) => a.createdAt - b.createdAt || a.number - b.number)
  return {
    uid: request.uid,
    bot: request.bot,
    number: request.number,
    title: request.title,
    stage: request.stage,
    step: stageStep(request.stage),
    open: request.open,
    steps: request.steps,
    children,
    done: children.filter((child) => child.status === 'done').length,
    total: children.filter((child) => child.status !== 'canceled').length,
    waiting: waiting[0] ?? null,
    moreWaiting: Math.max(0, waiting.length - 1),
    activityAt: Math.max(
      request.activityAt,
      ...openChildren.map((c) => c.activityAt),
      ...closedChildren.map((c) => c.activityAt)
    ),
    factory: factoryWords(
      [...self, ...openChildren].map((entry) => ({ item: entry, qualities: quality[itemKey(entry)] ?? [] }))
    )
  }
}

const childOf = ({ bot, number, title, status }: Pick<RequestChild, 'bot' | 'number' | 'title' | 'status'>) => ({
  bot,
  number,
  title,
  status
})
const byNumber = (a: { number: number }, b: { number: number }) => a.number - b.number

/** The board's requests: each open one with its items, and those released in the last seven days. */
export function buildRequests(board: Board, now: number): RequestsView {
  const open = board.items
    .flatMap((entry) =>
      entry.request && entry.uid
        ? [
            requestRow(
              { ...entry, ...entry.request, uid: entry.uid, open: true },
              board.items,
              board.closed,
              board.quality,
              now
            )
          ]
        : []
    )
    .sort(
      (a, b) =>
        Number(b.waiting !== null) - Number(a.waiting !== null) || b.activityAt - a.activityAt || b.number - a.number
    )
  const released = board.closed
    .filter((entry) => entry.request && entry.status === 'done' && now - entry.closedAt <= RELEASED_FOR_MS)
    .sort((a, b) => b.closedAt - a.closedAt || b.number - a.number)
    .map((entry) =>
      requestRow({ ...entry, ...entry.request!, open: false }, board.items, board.closed, board.quality, now)
    )
  return { open, released }
}

/** The request an item belongs to, by the request's own title; its own line's title when Bot Inbox cannot see it. */
export function partOfLine(entry: BotItem, board: Board): { title: string; found: boolean } | null {
  if (!entry.partOf) return null
  const uid = entry.partOf.uid
  const request = [...board.items, ...board.closed].find((other) => other.request && other.uid === uid)
  return request ? { title: request.title, found: true } : { title: entry.partOf.title, found: false }
}
