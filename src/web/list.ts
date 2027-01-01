// The list of what is not pinned: its groups, the filters over it and what each of them counts. A filter stays on
// until the person clears it, so one that matches nothing any more matches nothing. Pure, tested in Node.
import {
  FILTERS,
  GROUPS,
  byGroup,
  groupOf,
  needsYouNow,
  restOf,
  unreadOf,
  unsettledOf,
  type FilterKind,
  type GroupKind
} from '../focus'
import { choices, itemKey, type ItemKey } from '../items'
import { t } from '../i18n'
import type { Unsettled } from '../merge'
import type { Board, BotItem } from '../protocol'
import { topicOf } from '../topic'
import type { Spot } from './layout'

/** What narrows the list: an item has to fit all that is set. A bot and a group are never set together. */
export type Filter = {
  kind: FilterKind | null
  topic: string | null
  bot: string | null
  /** With its name, to say it once the group is gone. */
  group: { id: string; name: string } | null
}
export const NO_FILTER: Filter = { kind: null, topic: null, bot: null, group: null }

export const isOn = (filter: Filter): boolean => Object.values(filter).some((part) => part !== null)

/** What a choice would show, with what may yet join it when that is what is ready to merge. */
type Count = { name: string; count: number } & Unsettled

export type Listed = {
  /**
   * The rows, by group; a group with none is left out. `count`: how many shown belong to it now, which a row that
   * keeps its place while it is open does not change.
   */
  groups: ({ kind: GroupKind; items: BotItem[]; count: number } & Unsettled)[]
  /** How many the filter fits now, those behind the snoozed line included. */
  shown: number
  /** How many it may yet fit, while it is on what is ready to merge. */
  unsettled: Unsettled
  /** Every open item not pinned. */
  all: number
  /** What each choice would show, with the other filters as they are. */
  kinds: ({ kind: FilterKind; count: number } & Unsettled)[]
  topics: Count[]
  bots: Count[]
  teams: (Count & { id: string })[]
  /** How many of all wait on the person, and those of them that are not among the rows. */
  waiting: number
  hidden: BotItem[]
  /** The open items that are pinned, and how many of them the filter fits, or may yet. */
  pinned: number
  pinnedToo: number
  pinnedUnsettled: Unsettled
}

/**
 * `open`: the item open in the list, with where it stood as it was opened: its row stays there until it is folded.
 * `held`: where those stood that were answered a moment ago, whose rows stay there too. Each counts where it belongs now.
 */
export function listOf(
  board: Board,
  filter: Filter,
  now: number,
  open: { key: ItemKey; spot: Spot | null } | null,
  held: ReadonlyMap<ItemKey, Spot> = new Map()
): Listed {
  const spotOf = (item: BotItem) => (open?.key === itemKey(item) ? open.spot : null) ?? held.get(itemKey(item))
  const rest = restOf(board).items
  const listed = new Set(rest)
  /** The group each belongs to now: what every count and filter goes by. */
  const kindOf = new Map(board.items.map((item) => [item, groupOf(item, board, now)] as const))
  /** The group each has its row in. */
  const placeOf = (item: BotItem) => spotOf(item)?.kind ?? kindOf.get(item)!
  /** The item as its place in its group is worked out. */
  const placed = (item: BotItem) => ({ ...item, activityAt: spotOf(item)?.at ?? item.activityAt })
  const members = (id: string) => board.groups.find((group) => group.id === id)?.members ?? []
  const fits = (item: BotItem, by: Filter, kind = kindOf.get(item)) =>
    (by.kind === null || kind === by.kind) &&
    (by.topic === null || topicOf(item, board.areas) === by.topic) &&
    (by.bot === null || item.bot === by.bot) &&
    (by.group === null || members(by.group.id).includes(item.bot))
  const live = { ...board, loadedAt: now }
  /** The bots whose items a filter takes in; null for all. */
  const takesIn = ({ bot, group }: Filter) =>
    bot === null && group === null
      ? null
      : (name: string) => (bot === null || name === bot) && (group === null || members(group.id).includes(name))
  /**
   * Of the items, how many may yet be ready to merge, for a filter on that: each stands in another group until then.
   * Of what is not pinned, bots not read may ask for more.
   */
  const unsettledIn = (items: readonly BotItem[], by: Filter): Unsettled =>
    by.kind === 'ready'
      ? {
          ...unsettledOf(
            items.filter((item) => fits(item, { ...by, kind: null })),
            live
          ),
          ...(items === rest ? unreadOf(board, takesIn(by)) : {})
        }
      : {}
  const count = (by: Partial<Filter>) => {
    const narrowed = { ...filter, ...by }
    return { count: rest.filter((item) => fits(item, narrowed)).length, ...unsettledIn(rest, narrowed) }
  }
  const shown = rest.filter(
    (item) => itemKey(item) === open?.key || fits(item, filter) || fits(item, filter, placeOf(item))
  )
  const inSight = new Set(shown)
  const waiting = rest.filter((item) => needsYouNow(item, live))
  // what is chosen stays in its menu when nothing has that name any more
  const names = (all: string[], chosen: string | null) => choices(chosen === null ? all : [...all, chosen])
  const teams = board.groups.filter((group) => rest.some((item) => group.members.includes(item.bot)))
  const chosen = filter.group
  return {
    groups: GROUPS.map((kind) => ({
      kind,
      items: shown.filter((item) => placeOf(item) === kind).sort((a, b) => byGroup(kind, placed(a), placed(b))),
      count: shown.filter((item) => kindOf.get(item) === kind).length,
      ...(filter.kind === null || filter.kind === kind
        ? unsettledIn(rest, { ...filter, kind: kind as FilterKind })
        : {})
    })).filter(({ items }) => items.length > 0),
    shown: count({}).count,
    unsettled: unsettledIn(rest, filter),
    all: rest.length,
    kinds: FILTERS.map((kind) => ({ kind, ...count({ kind }) })),
    topics: names(
      rest.map((item) => topicOf(item, board.areas)),
      filter.topic
    ).map((name) => ({ name, ...count({ topic: name }) })),
    bots: names(
      rest.map((item) => item.bot),
      filter.bot
    ).map((name) => ({ name, ...count({ bot: name, group: null }) })),
    teams: [...teams, ...(chosen && !teams.some(({ id }) => id === chosen.id) ? [chosen] : [])].map(({ id, name }) => ({
      id,
      name,
      ...count({ bot: null, group: { id, name } })
    })),
    waiting: waiting.length,
    hidden: waiting.filter((item) => !inSight.has(item)),
    pinned: board.items.length - rest.length,
    pinnedToo: board.items.filter((item) => !listed.has(item) && fits(item, filter)).length,
    pinnedUnsettled: unsettledIn(
      board.items.filter((item) => !listed.has(item)),
      filter
    )
  }
}

/** What is on, in words: "Other questions, Tool Shed". */
export function filterName({ kind, topic, bot, group }: Filter, board: Pick<Board, 'groups'>): string {
  const team = group && (board.groups.find(({ id }) => id === group.id)?.name ?? group.name)
  return [kind && t().list.kinds[kind], topic, bot, team].filter(Boolean).join(', ')
}

const textOrNull = (value: unknown) => (typeof value === 'string' ? value : null)

/** The filter the plugin's store holds, less anything not in the shape it is written in. */
export function filterFrom(stored: unknown): Filter {
  const one = (stored && typeof stored === 'object' ? stored : {}) as Record<keyof Filter, unknown>
  const group = one.group as Partial<NonNullable<Filter['group']>> | null | undefined
  return {
    kind: FILTERS.find((kind) => kind === one.kind) ?? null,
    topic: textOrNull(one.topic),
    bot: textOrNull(one.bot),
    group: typeof group?.id === 'string' && typeof group.name === 'string' ? { id: group.id, name: group.name } : null
  }
}
