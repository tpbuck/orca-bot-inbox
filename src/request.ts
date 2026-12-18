// Requests: one feature the person asked for, which bots split into smaller items, on either computer.
// Bots write two lines into item descriptions: a request has "Request stage: <stage>", and each item
// for it has "Part of request: <title> (<uid>)". The uid ties them; the title is for people.
import type { Board, BotItem, ClosedItem, ItemStatus, PartOf } from './protocol'
import { asksForYou, isSnoozed } from './items.ts'

/** A request's stages in order; it closes once released to the people it is for. */
export const REQUEST_STAGES = ['agreed', 'designed', 'built', 'merged', 'released'] as const

/** How long a released request stays in the Released group. */
const RELEASED_FOR_MS = 7 * 86_400_000

/** `Label: value` on a line of its own, the label maybe bold and the line maybe a list item. */
const labelled = (label: string, value: string) =>
  new RegExp(String.raw`^[ \t]*(?:[-*+][ \t]+)?[*_]{0,2}${label}[ \t]*(?::[*_]{0,2}|[*_]{0,2}:)[ \t]*${value}$`, 'im')
const STAGE_LINE = labelled('Request stage', '(.*)')
const PART_OF_LINE = labelled('Part of request', String.raw`(.+?)[ \t]*\(([^()\s]+)\)[ \t]*\.?[ \t\r]*`)

/** A value without the Markdown marks or the full stop a bot may put around it. */
const bare = (value: string) =>
  value
    .trim()
    .replace(/\.$/, '')
    .replace(/^[*_`]+|[*_`]+$/g, '')
    .trim()

/** The word of the description's "Request stage:" line, as written; null when it has none. */
export function requestStageOf(description: string | null): string | null {
  const found = description === null ? null : STAGE_LINE.exec(description)
  return (found && bare(found[1]!)) || null
}

/** The request the description's "Part of request:" line names; null when it has none or no uid. */
export function partOfRequest(description: string | null): PartOf | null {
  const found = description === null ? null : PART_OF_LINE.exec(description)
  if (!found) return null
  const title = bare(found[1]!)
  return title ? { uid: found[2]!, title } : null
}

/** Where a stage sits among the five, 0 to 4; null for a word that is not one of them. */
export function stageStep(stage: string): number | null {
  const at = (REQUEST_STAGES as readonly string[]).indexOf(stage.toLowerCase())
  return at < 0 ? null : at
}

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
}

export type RequestsView = {
  /** Open requests, those with something waiting on you first, then by latest activity. */
  open: RequestRow[]
  /** Requests closed done in the last seven days, newest first. */
  released: RequestRow[]
}

type Requested = { uid: string; bot: string; number: number; title: string; stage: string; activityAt: number }

function requestRow(request: Requested, open: readonly BotItem[], closed: readonly ClosedItem[], now: number) {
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
    children,
    done: children.filter((child) => child.status === 'done').length,
    total: children.filter((child) => child.status !== 'canceled').length,
    waiting: waiting[0] ?? null,
    moreWaiting: Math.max(0, waiting.length - 1),
    activityAt: Math.max(request.activityAt, ...openChildren.map((c) => c.activityAt), ...closedChildren.map((c) => c.activityAt))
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
      entry.request && entry.uid ? [requestRow({ ...entry, uid: entry.uid, stage: entry.request.stage }, board.items, board.closed, now)] : []
    )
    .sort(
      (a, b) =>
        Number(b.waiting !== null) - Number(a.waiting !== null) || b.activityAt - a.activityAt || b.number - a.number
    )
  const released = board.closed
    .filter((entry) => entry.request && entry.status === 'done' && now - entry.closedAt <= RELEASED_FOR_MS)
    .sort((a, b) => b.closedAt - a.closedAt || b.number - a.number)
    .map((entry) => requestRow({ ...entry, stage: entry.request!.stage }, board.items, board.closed, now))
  return { open, released }
}

/** The request an item belongs to, by the request's own title; its own line's title when Bot Inbox cannot see it. */
export function partOfLine(entry: BotItem, board: Board): { title: string; found: boolean } | null {
  if (!entry.partOf) return null
  const uid = entry.partOf.uid
  const request = [...board.items, ...board.closed].find((other) => other.request && other.uid === uid)
  return request ? { title: request.title, found: true } : { title: entry.partOf.title, found: false }
}
