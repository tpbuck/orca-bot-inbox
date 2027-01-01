// The drafts of this panel and those in the store, which another open panel writes too, or an earlier page that was
// closed: joined draft by draft before every save, so that the newest words of each stay, what was sent or removed
// stays gone, and words both wrote unseen are all there. Pure, tested in Node.
import type { ItemKey } from '../items'
import { holding, joinedNotes, sameButNotes, unremoved } from './draft-notes'
import {
  begun,
  bytes,
  carried,
  draftsFrom,
  fitted,
  isSetAside,
  revOf,
  STORED_BYTES,
  within,
  type Draft,
  type Drafts
} from './drafts'

/** That what was begun on an item was sent or removed: every draft of it up to that change is gone. It holds no words. */
type Removal = { upTo: number; at: number }
export type KeptDrafts = {
  drafts: Drafts
  removed: Record<ItemKey, Removal>
  /** When the latest removal was that is no longer remembered. */
  forgot: number
}
export const NO_KEPT: KeptDrafts = { drafts: {}, removed: {}, forgot: 0 }
/** How many removals are remembered, the latest ones. */
export const MAX_REMOVED = 50

const upTo = ({ removed }: Pick<KeptDrafts, 'removed'>, key: ItemKey) => removed[key]?.upTo ?? -Infinity
const keysOf = (...all: Record<ItemKey, unknown>[]) => [...new Set(all.flatMap((one) => Object.keys(one)))]

/**
 * The drafts as they are now, each change with its place in time, and what was begun and is no longer as removed.
 * `now` is null for what the board says, which every panel hears: it makes no draft newer than it is. A removal goes as
 * far as what was seen here, so that it takes nothing another panel wrote since.
 */
export function stampDrafts(before: KeptDrafts, next: Drafts, now: number | null): KeptDrafts {
  const changed = keysOf(before.drafts, next).filter((key) => before.drafts[key] !== next[key])
  if (!changed.length) return before
  const drafts = { ...next }
  const removed = { ...before.removed }
  for (const key of changed) {
    const [was, draft] = [before.drafts[key], next[key]]
    if (begun(was) && !begun(draft)) {
      const last = Math.max(revOf(was), upTo(before, key))
      removed[key] = { upTo: last, at: Math.max(now ?? was.at, last) }
    }
    if (!draft) continue
    const isNewer = now !== null && !(was && sameButNotes(was, draft))
    const rev = isNewer ? Math.max(now, (was ? revOf(was) : 0) + 1, upTo(before, key) + 1) : revOf(was ?? draft)
    drafts[key] = { ...draft, rev }
  }
  return { ...before, drafts, removed }
}

/** The same whatever the order of the fields. */
const asText = (value: unknown) =>
  JSON.stringify(value, (_, one: unknown) =>
    one && typeof one === 'object' && !Array.isArray(one)
      ? Object.fromEntries(Object.entries(one).sort(([a], [b]) => (a < b ? -1 : 1)))
      : one
  )
export const isSameStored = (a: unknown, b: unknown) => asText(a) === asText(b)

/**
 * The words of both: one that holds the other, else one under the other. Where both began with the same and it is a
 * part of its own in one of them, such as once other words came in over it, what the other made of it takes its place.
 */
function textOfBoth(older: string, newer: string, common: string): string {
  const [first, last, start] = [older, newer, common].map((one) => one.trim()) as [string, string, string]
  if (!last || first.includes(last)) return older
  if (last.includes(first)) return newer
  return start && `\n${first}\n`.includes(`\n${start}\n`) && first !== start
    ? `\n${first}\n`.replace(`\n${start}\n`, () => `\n${last}\n`).slice(1, -1)
    : `${first}\n${newer}`
}

/**
 * The draft of an item that two panels changed unseen: the newer one, with the words of the other. Those for a question
 * it is not on wait in its field as no answer, as with a bot that asks something else.
 */
function ofBoth(one: Draft, two: Draft, common: Draft | undefined): Draft {
  const [older, newer] = revOf(one) < revOf(two) ? [one, two] : [two, one]
  // words left over from an answer join the question that is open, not the other way round
  const [base, other] = newer.question === null && older.question !== null ? [older, newer] : [newer, older]
  const from =
    other.question === base.question || !base.asks.length ? other : carried(other, base.question, base.asks, base.at)
  const typed = { ...base.typed }
  const aside = new Set(base.unused)
  for (const [name, words] of Object.entries(from.typed)) {
    if (!words.trim()) continue
    const own = base.typed[name] ?? ''
    typed[name] = base === newer ? textOfBoth(words, own, common?.typed[name] ?? '') : textOfBoth(own, words, '')
    if (isSetAside(from, name) && typed[name] !== own) aside.add(name)
  }
  const moved = base.moved ?? (from.moved && aside.has(from.moved) ? from.moved : undefined)
  const unused = [...aside].filter((name) => name !== moved)
  return {
    ...base,
    typed,
    ...(moved ? { moved } : {}),
    ...(unused.length ? { unused } : {}),
    rev: revOf(newer) + 1
  }
}

/**
 * The drafts of this panel, `mine`, and the stored ones, `theirs`, as both are to be from now on. `known` is what the
 * store held when it was last read or written here, at `syncedAt`; null before the first read. The items in `leaving`
 * have an answer on its way from here, until then: what is written of them elsewhere waits in the store.
 */
export function joinDrafts({
  mine,
  theirs,
  known,
  syncedAt,
  leaving
}: {
  mine: KeptDrafts
  theirs: KeptDrafts
  known: Drafts | null
  syncedAt: number
  leaving: ReadonlyMap<ItemKey, number>
}): {
  here: KeptDrafts
  store: KeptDrafts
  known: Drafts
  /** The items with an answer on its way from another panel, told since the last read. */
  leavingThere: ItemKey[]
} {
  const removed = { ...mine.removed }
  for (const [key, one] of Object.entries(theirs.removed)) if (one.upTo >= upTo(mine, key)) removed[key] = one
  const forgot = Math.max(mine.forgot, theirs.forgot)
  /** The draft, unless it was removed. One that was not seen where it was removed is newer than that, whatever its time. */
  const leftOf = (key: ItemKey, draft: Draft | undefined, isUnseen: boolean): Draft | undefined => {
    if (!begun(draft)) return undefined
    if (revOf(draft) > upTo({ removed }, key)) return draft
    return isUnseen ? { ...draft, rev: upTo({ removed }, key) + 1 } : undefined
  }
  const here: Drafts = {}
  const store: Drafts = {}
  const nowKnown: Drafts = {}
  const leavingThere: ItemKey[] = []
  for (const key of keysOf(mine.drafts, theirs.drafts)) {
    const own = mine.drafts[key]
    const until = leaving.get(key)
    const toStore = (draft: Draft) => {
      const { notes: _, ...rest } = draft
      return fitted(until === undefined ? rest : { ...rest, leaving: until })
    }
    const was = known?.[key]
    const isNew = (draft: Draft | undefined) => !!draft && (!was || revOf(draft) > revOf(was))
    const there = leftOf(
      key,
      theirs.drafts[key],
      isNew(theirs.drafts[key]) && revOf(theirs.drafts[key]!) > upTo(theirs, key)
    )
    const isChanged = !!own && !(was && isSameStored(toStore(own), was))
    // so long asleep that its removal may be forgotten: unchanged here and no longer stored, it is gone
    const isForgotten = !there && !!was && !isChanged && syncedAt < forgot
    const ours = isForgotten ? undefined : leftOf(key, own, isNew(own))
    // notes were once stored in the drafts
    const old = theirs.drafts[key]?.notes
    const notes = old ? joinedNotes(unremoved(own?.notes), unremoved(old)).notes : own?.notes
    const keep = (draft: Draft | undefined) => {
      const shown = holding(draft ?? (own && !begun(own) ? own : null), notes, own?.at ?? 0)
      if (shown) here[key] = shown
      if (!draft) return
      store[key] = nowKnown[key] = toStore(draft)
    }
    if (ours && there && until !== undefined && isNew(there) && !isSameStored(there, was)) {
      here[key] = own!
      // newer than what leaves, so that it stays once that has
      store[key] = { ...there, rev: Math.max(revOf(there), revOf(own!) + 1) }
      if (was) nowKnown[key] = was
      continue
    }
    if (!ours || !there) keep(ours ?? there)
    else if (revOf(ours) === revOf(there)) keep(isChanged || isSameStored(there, was) ? ours : there)
    else if (isNew(ours) && isNew(there)) keep(ofBoth(ours, there, was))
    else keep(revOf(ours) > revOf(there) ? ours : there)
    if (known && until === undefined && there?.leaving !== undefined && there.leaving !== was?.leaving)
      leavingThere.push(key)
  }
  // a newer draft says itself that what was before it is over
  const all = Object.entries(removed)
    .filter(([key]) => !store[key])
    .sort(([, a], [, b]) => b.at - a.at)
  const since = Math.max(forgot, ...all.slice(MAX_REMOVED).map(([, { at }]) => at))
  const rest = { removed: Object.fromEntries(all.slice(0, MAX_REMOVED)), forgot: since }
  const same = keysOf(mine.drafts, here).every((key) => mine.drafts[key] === here[key])
  return {
    here: { ...rest, drafts: same ? mine.drafts : here },
    store: { ...rest, drafts: store },
    known: nowKnown,
    leavingThere
  }
}

/** Those drafts as the one value the store holds: the latest that fit beside what is remembered of the removed ones. */
export function storedForm({ drafts, removed, forgot }: KeptDrafts): Record<string, unknown> {
  const rest = { ...(Object.keys(removed).length ? { removed } : {}), ...(forgot ? { forgot } : {}) }
  return { ...within(drafts, STORED_BYTES - bytes(rest)), ...rest }
}

/** What the store holds, less anything not in the shape it is written in. */
export function keptFrom(stored: unknown): KeptDrafts {
  const { removed, forgot } = (stored ?? {}) as Partial<Record<'removed' | 'forgot', unknown>>
  const isRemoval = (one: unknown): one is Removal =>
    typeof (one as Removal | null)?.upTo === 'number' && typeof (one as Removal).at === 'number'
  return {
    drafts: draftsFrom(stored),
    removed:
      removed && typeof removed === 'object'
        ? Object.fromEntries(Object.entries(removed).filter((one): one is [string, Removal] => isRemoval(one[1])))
        : {},
    forgot: typeof forgot === 'number' ? forgot : 0
  }
}
