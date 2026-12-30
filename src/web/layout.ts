// What the panel's width gives room for, and which cards are open in it. Orca closes the panel's page
// when its sidebar is collapsed, so the place the person was at is kept in the plugin's store. Pure, tested in Node.
import type { ItemKey } from '../items'
import { PILES, isYourTurn, type PileKind, type ThreadView } from '../focus'

/** Narrow: a glance, one part. Two: the question and one thing beside it. Three: its evidence and the bots' threads. */
export type Room = 'narrow' | 'two' | 'three'
export const roomOf = (width: number): Room => (width < 1_000 ? 'narrow' : width < 2_300 ? 'two' : 'three')

/** A list of what is not pinned: the items of one button, or all of them. */
export type ListKind = PileKind | 'all'

export type Place = {
  /** The card opened: null once folded, undefined while the person chose none. */
  chosen: ItemKey | null | undefined
  /** The card of a bots' thread open beside it. */
  aside: ItemKey | null
  /** By item and question, evidence closed or opened against what it does by itself. */
  evidence: Record<string, boolean>
  /** The list of what is not pinned that is open. */
  list: ListKind | null
  /** The item open in that list, whatever is open in the threads. */
  item: ItemKey | null
  /** The thread being edited, with the name typed so far. */
  editing: { thread: string; name: string } | null
}
export const NO_PLACE: Place = {
  chosen: undefined,
  aside: null,
  evidence: {},
  list: null,
  item: null,
  editing: null
}

/** How many questions' evidence is remembered. */
const EVIDENCE_KEPT = 60

/** The cards open now: `main`, whose evidence shows, and `aside`, a thread of the bots where there is room beside. */
export function cardsOpen(
  place: Pick<Place, 'chosen' | 'aside'>,
  threads: readonly (Pick<ThreadView, 'state'> & { keys: readonly ItemKey[] })[],
  listed: ReadonlySet<ItemKey>,
  room: Room,
  /** The one open by itself. */
  auto: ItemKey | null
): { main: ItemKey | null; aside: ItemKey | null } {
  const here = (key: ItemKey | null | undefined) => (key && !listed.has(key) ? undefined : key)
  const chosen = here(place.chosen)
  if (room === 'narrow') return { main: (chosen === undefined ? here(place.aside) : chosen) ?? null, aside: null }
  const ofBots = (key: ItemKey | null | undefined) =>
    !!key && threads.some((thread) => !isYourTurn(thread) && thread.keys.includes(key))
  const aside = here(place.aside) ?? null
  const main = ofBots(chosen) ? undefined : chosen
  return {
    main: main === undefined ? (aside && !ofBots(aside) ? aside : auto) : main,
    aside: ofBots(aside) ? aside : ofBots(chosen) ? chosen! : null
  }
}

/** The evidence remembered once one is opened or closed; nothing is kept of one that is as it is by itself. */
export function withEvidence(all: Place['evidence'], key: string, open: boolean, byItself: boolean): Place['evidence'] {
  const { [key]: _, ...others } = all
  return open === byItself
    ? others
    : Object.fromEntries([...Object.entries(others), [key, open] as const].slice(-EVIDENCE_KEPT))
}

const textOr = <None>(value: unknown, none: None) => (typeof value === 'string' ? value : none)

/** The place the plugin's store holds, less anything not in the shape it is written in. */
export function placeFrom(stored: unknown): Place {
  const one = (stored && typeof stored === 'object' ? stored : {}) as Record<keyof Place, unknown>
  const editing = one.editing as Partial<NonNullable<Place['editing']>> | null | undefined
  const evidence = one.evidence && typeof one.evidence === 'object' ? Object.entries(one.evidence) : []
  return {
    chosen: textOr(one.chosen, undefined),
    aside: textOr(one.aside, null),
    evidence: Object.fromEntries(evidence.filter(([, open]) => typeof open === 'boolean')),
    list: ([...PILES, 'all'] as const).find((kind) => kind === one.list) ?? null,
    item: textOr(one.item, null),
    editing:
      typeof editing?.thread === 'string' && typeof editing.name === 'string'
        ? { thread: editing.thread, name: editing.name }
        : null
  }
}
