// What the panel's width gives room for, and which cards are open in it. Orca closes the panel's page
// when its sidebar is collapsed, so the place the person was at is kept in the plugin's store. Pure, tested in Node.
import { itemKey, type ItemKey } from '../items'
import { PILES, isYourTurn, type PileKind, type ThreadView } from '../focus'

/** Narrow: a glance, one part. Two: the question and one thing beside it. Three: its evidence and the bots' threads. */
export type Room = 'narrow' | 'two' | 'three'
export const roomOf = (width: number): Room => (width < 1_000 ? 'narrow' : width < 2_300 ? 'two' : 'three')

/** A list of what is not pinned: the items of one button, or all of them. */
export type ListKind = PileKind | 'all'

export type Place = {
  /** The card the person opened: none opens but by a press. */
  chosen: ItemKey | null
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
  chosen: null,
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
  room: Room
): { main: ItemKey | null; aside: ItemKey | null } {
  const here = (key: ItemKey | null) => (key && listed.has(key) ? key : null)
  const chosen = here(place.chosen)
  const aside = here(place.aside)
  if (room === 'narrow') return { main: chosen ?? aside, aside: null }
  const ofBots = (key: ItemKey | null) =>
    !!key && threads.some((thread) => !isYourTurn(thread) && thread.keys.includes(key))
  return {
    main: [chosen, aside].find((key) => key && !ofBots(key)) ?? null,
    aside: [aside, chosen].find(ofBots) ?? null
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
  const entries = (value: unknown) => (value && typeof value === 'object' ? Object.entries(value) : [])
  return {
    chosen: textOr(one.chosen, null),
    aside: textOr(one.aside, null),
    evidence: Object.fromEntries(entries(one.evidence).filter(([, open]) => typeof open === 'boolean')),
    list: ([...PILES, 'all'] as const).find((kind) => kind === one.list) ?? null,
    item: textOr(one.item, null),
    editing:
      typeof editing?.thread === 'string' && typeof editing.name === 'string'
        ? { thread: editing.thread, name: editing.name }
        : null
  }
}
