// What the panel draws, computed from the board and the person's choices, with no DOM: tested in Node.
import {
  ageLabel,
  applyFilters,
  asksForYou,
  choices,
  hasYourAnswer,
  isSnoozed,
  itemKey,
  needsYou,
  type ItemKey,
  shorten,
  whenLabel
} from '../items'
import { clock } from '../stall'
import { machineStallLabel, stalledCheck, unreadCheck, watchdogCheck } from '../watchdog'
import { projectStatus } from '../codehealth'
import { statusOf, type StatusView } from '../status'
import { byDay, newestFirst, type Day } from '../grouping'
import { readyOn, needsYouNow } from '../focus'
import { topicOf } from '../topic'
import { language, t } from '../i18n'

export { isSnoozed }
import type { Board, BotItem, LinkedPr, MachineStall } from '../protocol'

/** Rows a section shows before "Show N more". */
export const ROW_CAP = 10

/** What needs you, then what looks stuck, and with Show all work, everything else in one list under them. */
export type SectionKey = 'needs_you' | 'stalled' | 'other'

export type Choices = {
  /** The bot the list is narrowed to; never set with a group. */
  bot: string | null
  /** The group, by id, whose members' items the list is narrowed to; never set with a bot. */
  group: string | null
  /** The topic the list is narrowed to. */
  topic: string | null
  /** Everything open, not only what needs you. */
  showAll: boolean
  uncapped: SectionKey[]
  /** An unfolded card kept in Needs you once it moved on, so an answer does not take it out of sight. */
  keep: ItemKey | null
  /** The open card, listed past the cap too. */
  open: ItemKey | null
}

export type BotChip = { name: string; needsYou: number; open: number }

/** A group in the bot menu: its members, in the group's order, and what their items add up to. */
export type GroupChip = {
  id: string
  name: string
  members: string[]
  needsYou: number
  open: number
}

export type TopicChip = { name: string; count: number }

/** The rows of one day, or after them those with a pull request ready to merge. */
export type DayView = { day: Day | 'ready'; label: string; rows: BotItem[] }

export type SectionView = {
  key: SectionKey
  label: string
  count: number
  days: DayView[]
  hidden: number
  /** Unfolded past its cap, so "Show less" can fold it back. */
  canCollapse: boolean
  /** The stuck agents the machines' watchdogs report, in the Stalled group only, under its items. */
  machineStalls: MachineStallRow[]
}

/** A watchdog's stall as its row shows it: "Stopped mid-work · example-app/feature/login · 40m". */
export type MachineStallRow = { key: string; label: string; machine: string; detail: string }

/** The oldest ask still open, which the header names and opens: the title sits between `before` and `after`. */
export type Oldest = { number: number; bot: string; title: string; before: string; after: string }

/** How long an item title the header line keeps. */
const OLDEST_TITLE = 60

export type View = {
  /** The status line at the top: what is stalled, each machine's watchdog, then each project's code health. */
  status: StatusView
  /** What needs you on the whole board, whatever the filters: the Inbox switch's count. */
  needsYou: number
  oldest: Oldest | null
  /** How many carry your answer that their bot has not read yet, as a line under the oldest. */
  answered: string | null
  bots: BotChip[]
  bot: string | null
  teams: GroupChip[]
  /** The group the list is narrowed to, by id. */
  team: string | null
  topics: TopicChip[]
  topic: string | null
  /** What the "All" chip counts: every row the topic chips share out. */
  total: number
  sections: SectionView[]
  /** Set aside until a later day, whatever their status, soonest back first. */
  snoozed: BotItem[]
  empty: 'none' | 'filtered' | null
}

/** The bots in the menu: those with something waiting on you first, then by name. */
function botChips(board: Board): BotChip[] {
  return choices(board.items.map((item) => item.bot))
    .map((name) => {
      const own = board.items.filter((item) => item.bot === name)
      return {
        name,
        needsYou: waitsOnYou(own, board),
        open: own.length
      }
    })
    .sort((a, b) => b.needsYou - a.needsYou || a.name.localeCompare(b.name, language()))
}

export const waitsOnYou = (items: readonly BotItem[], board: Board) =>
  items.filter((item) => needsYouNow(item, board)).length

/** The groups in the menu, in the sidebar's order: those whose members hold an open item. */
function groupChips(board: Board): GroupChip[] {
  return board.groups.flatMap((group) => {
    const own = board.items.filter((item) => group.members.includes(item.bot))
    if (!own.length) return []
    return [
      {
        id: group.id,
        name: group.name,
        members: group.members,
        needsYou: waitsOnYou(own, board),
        open: own.length
      }
    ]
  })
}

export function buildView(board: Board, chosen: Choices): View {
  const bots = botChips(board)
  const teams = groupChips(board)
  // a stored choice whose bot or group left the board falls back to all, instead of hiding everything
  const bot = chosen.bot !== null && bots.some((chip) => chip.name === chosen.bot) ? chosen.bot : null
  const chosenTeam = bot === null ? teams.find((chip) => chip.id === chosen.group) : undefined
  const team = chosenTeam?.id ?? null
  const now = board.loadedAt
  const filtered = applyFilters(board.items, {
    bots: bot !== null ? [bot] : chosenTeam ? chosenTeam.members : null
  })
  const shown = filtered.filter((item) => !isSnoozed(item, now))
  const { oldest } = needsYou(shown)
  const answered = shown.filter(hasYourAnswer).length

  // an ask you answered keeps its place until its bot reads the answer, without counting as yours
  const isReady = (item: BotItem) => readyOn(item, board).length > 0
  const inNeedsYou = (item: BotItem) =>
    asksForYou(item) || hasYourAnswer(item) || isReady(item) || itemKey(item) === chosen.keep
  // an item sits in one group only: what needs you, else what is stalled, else other work
  const inStalled = (item: BotItem) => !inNeedsYou(item) && item.stalled !== null
  const listed = chosen.showAll ? shown : shown.filter((item) => inNeedsYou(item) || inStalled(item))
  const topicOfItem = new Map(listed.map((item) => [item, topicOf(item, board.areas)] as const))
  const topics = choices([...topicOfItem.values()]).map((name) => ({
    name,
    count: listed.filter((item) => topicOfItem.get(item) === name).length
  }))
  // a topic the list no longer holds falls back to all, as a bot does
  const topic = chosen.topic !== null && topics.some((chip) => chip.name === chosen.topic) ? chosen.topic : null
  const inTopic = (item: BotItem) => topic === null || topicOfItem.get(item) === topic

  const strings = t()
  const machineStalls = board.watchdogs.flatMap((watchdog) =>
    watchdog.state === 'reporting' ? watchdog.stalls.map((stall) => machineStallRow(watchdog.machine, stall, now)) : []
  )
  // a bot, group or topic narrows the list to bot items: the watchdogs' rows belong to none of them
  const narrowed = bot !== null || team !== null || topic !== null
  const sections: SectionView[] = [
    { key: 'needs_you' as const, label: strings.status.needs_you, items: listed.filter(inNeedsYou) },
    { key: 'stalled' as const, label: strings.stall.group, items: listed.filter(inStalled) },
    {
      key: 'other' as const,
      label: strings.otherWork,
      items: listed.filter((item) => !inNeedsYou(item) && !inStalled(item))
    }
  ].flatMap(({ key, label, items }) => {
    const all = items.filter(inTopic).sort(newestFirst)
    const machines = key === 'stalled' && !narrowed ? machineStalls : []
    if (!all.length && !machines.length) return []
    const uncapped = chosen.uncapped.includes(key)
    // what only waits to be merged stands under the questions, and is never held back
    const onlyReady = all.filter((item) => isReady(item) && !asksForYou(item))
    const others = all.filter((item) => !onlyReady.includes(item))
    const listed = others.filter((item, at) => uncapped || at < ROW_CAP || itemKey(item) === chosen.open)
    return [
      {
        key,
        label,
        count:
          key === 'needs_you'
            ? all.filter((item) => needsYouNow(item, board) || itemKey(item) === chosen.keep).length
            : all.length + machines.length,
        days: [
          ...byDay(listed, now).map(({ day, items }) => ({ day, label: strings.days[day], rows: items })),
          ...(onlyReady.length ? [{ day: 'ready' as const, label: strings.turn.ready, rows: onlyReady }] : [])
        ],
        hidden: others.length - listed.length,
        canCollapse: uncapped && others.length > ROW_CAP,
        machineStalls: machines
      }
    ]
  })
  const snoozed = filtered
    .filter((item) => isSnoozed(item, now) && inTopic(item))
    .sort((a, b) => (a.snoozedUntil ?? 0) - (b.snoozedUntil ?? 0) || a.number - b.number)

  // the status line and the Inbox count speak for the whole board, whatever the list is narrowed to
  const awake = board.items.filter((item) => !isSnoozed(item, now))
  const stalledCount = awake.filter((item) => item.stalled !== null).length + machineStalls.length
  // an answer left unread is the worst there is: its check comes first, ahead of the other red ones
  const unread = unreadCheck(awake, board.loadedAt, now)
  return {
    status: statusOf(
      [
        ...(unread ? [unread] : []),
        stalledCheck(stalledCount, board.loadedAt, now),
        ...board.watchdogs.map((one) => watchdogCheck(one, now))
      ],
      board.codeHealth.map((health) => projectStatus(health, now)),
      board.codeHealth.length ? null : strings.codeHealth.noRepos,
      now
    ),
    needsYou: waitsOnYou(board.items, board),
    // Orca's item list gives no time an item moved to Needs you, so its age counts from when it was opened
    oldest:
      oldest === null
        ? null
        : {
            number: oldest.number,
            bot: oldest.bot,
            title: shorten(oldest.title, OLDEST_TITLE),
            before: strings.oldest,
            after:
              now - oldest.createdAt < 7 * 86_400_000
                ? strings.oldestFor(ageLabel(oldest.createdAt, now))
                : strings.oldestSince(whenLabel(oldest.createdAt, now))
          },
    answered: answered ? strings.haveYourAnswer(answered) : null,
    bots,
    bot,
    teams,
    team,
    topics,
    topic,
    total: listed.length,
    sections,
    snoozed,
    empty: sections.length ? null : bot !== null || team !== null || topic !== null ? 'filtered' : 'none'
  }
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
  if (merged) return merged
  return item.question ?? (item.waitsOn ? t().waitsOn(item.waitsOn) : null)
}

/** The questions a row asks past the one it shows; none while it shows your answer instead. */
export const moreAsks = (item: BotItem): number => (hasYourAnswer(item) && item.yourAnswer ? 0 : item.moreQuestions)
export const moreAsksLabel = (count: number) => t().moreAsks(count)

export const moreLabel = (hidden: number) => t().more(hidden)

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
