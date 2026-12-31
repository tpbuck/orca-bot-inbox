// What the panel's width gives room for, and where the person is in it. Orca closes the panel's page when its
// sidebar is collapsed, so that place is kept in the plugin's store. Pure, tested in Node.
import { GROUPS, type GroupKind } from '../focus'
import type { ItemKey } from '../items'
import { NO_FILTER, filterFrom, type Filter } from './list'

/** Narrow: one column. Wide: the threads and the list in one, the details of the open item in another. */
export type Room = 'narrow' | 'wide'
export const roomOf = (width: number): Room => (width < 1_000 ? 'narrow' : 'wide')

/** The group of a row in the list, and the time that orders it there. */
export type Spot = { kind: GroupKind; at: number }

export type Place = {
  /** The item whose card is open, in a thread or in the list: none opens but by a press. */
  chosen: ItemKey | null
  /** Where it stood in the list as it was opened: its row stays there until it is folded, whatever moves it. */
  spot: Spot | null
  /** Its details are open in the card, as on a narrow panel; on a wide one they stand beside it. */
  details: boolean
  /** What narrows the list, until the person clears it. */
  filter: Filter
  /** The thread being edited, with the name typed so far. */
  editing: { thread: string; name: string } | null
}
export const NO_PLACE: Place = { chosen: null, spot: null, details: false, filter: NO_FILTER, editing: null }

/** Opens a card in the place of the one open. */
export const opened = (place: Place, key: ItemKey, spot: Spot | null): Place => ({
  ...place,
  chosen: key,
  spot,
  details: false
})

/** Folds the card if it is open. */
export const folded = (place: Place, key: ItemKey): Place =>
  place.chosen === key ? { ...place, chosen: null, spot: null, details: false } : place

/** What was stored, with what was changed here before it was read: a filter is not lost to an early press. */
export const mergedPlace = (stored: Place, now: Place): Place => ({
  ...stored,
  ...Object.fromEntries(Object.entries(now).filter(([key, value]) => value !== NO_PLACE[key as keyof Place]))
})

const textOr = <None>(value: unknown, none: None) => (typeof value === 'string' ? value : none)

/** The place the plugin's store holds, less anything not in the shape it is written in. */
export function placeFrom(stored: unknown): Place {
  const one = (stored && typeof stored === 'object' ? stored : {}) as Record<keyof Place, unknown>
  const spot = one.spot as Partial<Spot> | null | undefined
  const kind = GROUPS.find((each) => each === spot?.kind)
  const editing = one.editing as Partial<NonNullable<Place['editing']>> | null | undefined
  return {
    chosen: textOr(one.chosen, null),
    spot: kind && typeof spot?.at === 'number' ? { kind, at: spot.at } : null,
    details: one.details === true,
    filter: filterFrom(one.filter),
    editing:
      typeof editing?.thread === 'string' && typeof editing.name === 'string'
        ? { thread: editing.thread, name: editing.name }
        : null
  }
}
