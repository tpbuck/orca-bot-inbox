// What the panel's width gives room for, and where the person is in it. Orca closes the panel's page when its
// sidebar is collapsed, so that place is kept in the plugin's store. Pure, tested in Node.
import { GROUPS, type GroupKind } from '../focus'
import type { ItemKey } from '../items'
import { NO_FILTER, filterFrom, type Filter } from './list'

/** Narrow: one part under the other. Two: the threads beside the list. Three: the evidence beside both. */
export type Room = 'narrow' | 'two' | 'three'
export const roomOf = (width: number): Room => (width < 1_000 ? 'narrow' : width < 2_300 ? 'two' : 'three')

/** The group of a row in the list, and the time that orders it there. */
export type Spot = { kind: GroupKind; at: number }

export type Place = {
  /** The card open in the threads, and the one open in the list: none opens but by a press. */
  chosen: ItemKey | null
  item: ItemKey | null
  /** Where that item stood as it was opened: its row stays there until it is folded, whatever moves it. */
  itemIn: Spot | null
  /** The open cards whose evidence is open. */
  evidence: ItemKey[]
  /** What narrows the list, until the person clears it. */
  filter: Filter
  /** The thread being edited, with the name typed so far. */
  editing: { thread: string; name: string } | null
}
export const NO_PLACE: Place = {
  chosen: null,
  item: null,
  itemIn: null,
  evidence: [],
  filter: NO_FILTER,
  editing: null
}

/** Opens a card in the threads or in the list, in place of the one open there, whose evidence goes with it. */
export const opened = (place: Place, key: ItemKey, listed: Spot | null): Place => ({
  ...place,
  evidence: place.evidence.filter((one) => one !== (listed ? place.item : place.chosen)),
  ...(listed ? { item: key, itemIn: listed } : { chosen: key })
})

/** Folds the card if it is open, and its evidence with it. */
export const folded = (place: Place, key: ItemKey): Place => ({
  ...place,
  chosen: place.chosen === key ? null : place.chosen,
  ...(place.item === key ? { item: null, itemIn: null } : {}),
  evidence: place.evidence.filter((one) => one !== key)
})

/** Opens or closes the evidence of a card. */
export const withEvidence = (place: Place, key: ItemKey, open: boolean): Place => ({
  ...place,
  evidence: [...place.evidence.filter((one) => one !== key), ...(open ? [key] : [])]
})

/** What was stored, with what was changed here before it was read: a filter is not lost to an early press. */
export const mergedPlace = (stored: Place, now: Place): Place => ({
  ...stored,
  ...Object.fromEntries(Object.entries(now).filter(([key, value]) => value !== NO_PLACE[key as keyof Place]))
})

const textOr = <None>(value: unknown, none: None) => (typeof value === 'string' ? value : none)

/** The place the plugin's store holds, less anything not in the shape it is written in. */
export function placeFrom(stored: unknown): Place {
  const one = (stored && typeof stored === 'object' ? stored : {}) as Record<keyof Place, unknown>
  const itemIn = one.itemIn as Partial<Spot> | null | undefined
  const kind = GROUPS.find((each) => each === itemIn?.kind)
  const editing = one.editing as Partial<NonNullable<Place['editing']>> | null | undefined
  // 0.4.8 kept the item open in a list it had closed since, and showed none
  const hidden = (one as { list?: unknown }).list === null
  return {
    chosen: textOr(one.chosen, null),
    item: hidden ? null : textOr(one.item, null),
    itemIn: kind && typeof itemIn?.at === 'number' ? { kind, at: itemIn.at } : null,
    evidence: Array.isArray(one.evidence) ? one.evidence.filter((key) => typeof key === 'string') : [],
    filter: filterFrom(one.filter),
    editing:
      typeof editing?.thread === 'string' && typeof editing.name === 'string'
        ? { thread: editing.thread, name: editing.name }
        : null
  }
}
