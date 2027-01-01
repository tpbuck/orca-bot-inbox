// What the panel says of the whole board and of one item, with no DOM: tested in Node.
import { ageLabel, asksForYou, hasYourAnswer, isSnoozed } from '../items'
import { clock } from '../stall'
import { machineStallLabel, countCheck, stalledCheck, unreadCheck, watchdogCheck } from '../watchdog'
import { projectStatus } from '../codehealth'
import { statusOf, type StatusView } from '../status'
import { groupOf, needsYouNow, type GroupKind } from '../focus'
import type { Standing } from './drafts'
import { t } from '../i18n'
import type { Board, BotItem, LinkedPr, MachineStall } from '../protocol'

/** A watchdog's stall as its row shows it: "Stopped mid-work · example-app/feature/login · 40m". */
export type MachineStallRow = { key: string; label: string; machine: string; detail: string }

export const waitsOnYou = (items: readonly BotItem[], board: Board) =>
  items.filter((item) => needsYouNow(item, board)).length

/** The stuck agents the machines' watchdogs report, which are no items. */
export const machineStallsOf = (board: Board): MachineStallRow[] =>
  board.watchdogs.flatMap((watchdog) =>
    watchdog.state === 'reporting'
      ? watchdog.stalls.map((stall) => machineStallRow(watchdog.machine, stall, board.loadedAt))
      : []
  )

/** The status line of the whole board: what is stalled, each machine's watchdog, then each project's code health. */
export function statusView(board: Board): StatusView {
  const now = board.loadedAt
  const awake = board.items.filter((item) => !isSnoozed(item, now))
  // each by the group it stands in, so that one word has one number here and in the list
  const countOf = (kind: GroupKind) => awake.filter((item) => groupOf(item, board, now) === kind).length
  const silent = countOf('silent')
  const stuck = machineStallsOf(board).length
  // an answer left unread is the worst there is: its check comes first, ahead of the other red ones
  const unread = unreadCheck(awake, now, now)
  return statusOf(
    [
      ...(unread ? [unread] : []),
      ...(silent ? [countCheck('silent', silent, t().health.silentSome(silent), now, now)] : []),
      stalledCheck(countOf('stalled'), now, now),
      ...(stuck ? [countCheck('stuck', stuck, t().health.stuckSome(stuck), now, now)] : []),
      ...board.watchdogs.map((one) => watchdogCheck(one, now))
    ],
    board.codeHealth.map((health) => projectStatus(health, now)),
    board.codeHealth.length ? null : t().codeHealth.noRepos,
    now
  )
}

function machineStallRow(machine: 'laptop' | 'nas', stall: MachineStall, now: number): MachineStallRow {
  const where = stall.branch ? `${stall.repo}/${stall.branch}` : stall.repo
  const parts = [machineStallLabel(stall.kind), where, stall.since === null ? '' : ageLabel(stall.since, now)]
  return {
    key: `${machine}:${stall.session}:${where}`,
    label: parts.filter(Boolean).join(' · '),
    machine: t().health.machineName[machine],
    detail: stall.detail
  }
}

/** What was merged from this panel for the question the item asked, once that question needs nothing more of you. */
export const mergedLine = (item: BotItem): string | null =>
  item.merged.length && !asksForYou(item) ? t().merge.merged(item.merged.join(', ')) : null

/** What a row says it waits on: your answer while its bot has not read it, else the bot's question, else its waits-on note. */
export function askOf(item: BotItem, now: number): string | null {
  const merged = mergedLine(item)
  if (hasYourAnswer(item) && item.yourAnswer) {
    const replies = item.yourAnswer.answers.map((answer) => answer.reply).join(' · ')
    return [merged, t().youAnswered(clock(item.yourAnswer.at, now), replies)].filter(Boolean).join(' · ')
  }
  if (merged) return [merged, item.waitsOn && t().waitsOn(item.waitsOn)].filter(Boolean).join(' · ')
  return item.question ?? (item.waitsOn ? t().waitsOn(item.waitsOn) : null)
}

/** "1 of 3 answered, not sent" */
export const standingLabel = ({ answered, of, unsent }: Standing): string =>
  (unsent ? t().several.answeredNotSent : t().several.answered)(answered, of)
/** The same with the first question left open. */
export const standingText = (standing: Standing): string =>
  [standingLabel(standing), standing.next && t().several.next(standing.next)].filter(Boolean).join(' · ')

/** The questions a row asks past the one it shows; none while it shows your answer instead. */
export const moreAsks = (item: BotItem): number => (hasYourAnswer(item) && item.yourAnswer ? 0 : item.moreQuestions)
export const moreAsksLabel = (count: number) => t().moreAsks(count)

/** What a linked pull request needs, worst first: `rank` orders them, `tone` colours the chip. */
export function prSummary(pr: LinkedPr): { label: string; tone: '' | 'danger' | 'success' | 'muted'; rank: number } {
  const labels = t().pr
  if (pr.state === 'open' && pr.checks === 'failure') return { label: labels.failing, tone: 'danger', rank: 0 }
  if (pr.state === 'open' && pr.checks === 'pending') return { label: labels.running, tone: '', rank: 1 }
  if (pr.state === 'open')
    return { label: pr.checks === 'success' ? labels.passed : labels.open, tone: 'success', rank: 2 }
  if (pr.state === 'draft') return { label: labels.draft, tone: '', rank: 3 }
  if (pr.state === null) return { label: `#${pr.number}`, tone: '', rank: 4 }
  return { label: pr.state === 'merged' ? labels.merged : labels.closed, tone: 'muted', rank: 5 }
}

const MORNING_HOUR = 9

function morning(from: number, days: number): number {
  const date = new Date(from)
  date.setDate(date.getDate() + days)
  date.setHours(MORNING_HOUR, 0, 0, 0)
  return date.getTime()
}

/** Tomorrow, next Monday and a week from now, each at nine in the morning, local time. */
export function snoozeChoices(now: number): { label: string; until: number; name: string; when: string }[] {
  const weekday = new Date(now).getDay()
  const toMonday = (8 - weekday) % 7 || 7
  const strings = t().snooze
  const choices = [
    { label: strings.tomorrow, until: morning(now, 1) },
    { label: strings.monday, until: morning(now, toMonday) },
    { label: strings.week, until: morning(now, 7) }
  ]
  // on a Sunday Monday is tomorrow, on a Monday it is a week out: the first name of a day wins
  return choices
    .filter((choice, index) => choices.findIndex((other) => other.until === choice.until) === index)
    .map((choice) => ({ ...choice, name: strings.name(choice.until), when: strings.when(choice.until) }))
}
