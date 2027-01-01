// The notes in the drafts. They outlast everything else a draft holds: an answer that leaves, a question replaced, an
// item that closes. Only the person removes one that was not sent. Pure, tested in Node.
import { fits, isNote, MAX_NOTE, type Note } from '../notes'
import { itemKey, wasRead, type ItemKey } from '../items'
import type { Board, BotItem, NoteSending } from '../protocol'
import { begun, startDraft, stillWanted, type Draft, type Drafts } from './drafts'

/** A note as a draft keeps it: once sent it stays beside its question until the bot asks something else. */
export type DraftNote = Note & { sent?: number }

/** The notes of a draft still to send, in the order they were put. */
export const unsentNotes = (draft: Draft | undefined): DraftNote[] =>
  toSend(draft?.notes ?? []).filter(({ text }) => text.trim())
const toSend = (notes: readonly DraftNote[]) => notes.filter(({ sent }) => sent === undefined)

/** Room for one more note, however long it gets and whatever its letters take. */
export const hasRoom = (draft: Draft | undefined): boolean => {
  const notes = toSend(draft?.notes ?? [])
  const last = notes.at(-1)
  return !last || fits([...notes, { ...last, text: ROOM_FOR }])
}
const ROOM_FOR = '길'.repeat(MAX_NOTE)

/** The draft with these notes in place of its own; null when nothing is left in it. */
function holding(draft: Draft | null, notes: readonly DraftNote[] | undefined, now: number): Draft | null {
  if (!notes?.length) {
    if (!draft?.notes) return draft
    const { notes: _, ...rest } = draft
    return isBare(draft) ? null : rest
  }
  return draft?.notes === notes ? draft : { ...(draft ?? startDraft(null, [], now)), notes: [...notes] }
}
/** It holds nothing but notes. */
const isBare = (draft: Draft) => draft.question === null && !begun(draft)

const withDraft = (drafts: Drafts, key: ItemKey, draft: Draft | null): Drafts => {
  const { [key]: _, ...others } = drafts
  return draft ? { ...others, [key]: draft } : others
}

/** The drafts once the answer begun on an item is changed, or ended with null: its notes are not part of that. */
export const changedDrafts = (
  drafts: Drafts,
  key: ItemKey,
  change: (draft: Draft | undefined) => Draft | null,
  now: number
): Drafts => withDraft(drafts, key, holding(change(drafts[key]), drafts[key]?.notes, now))

/** The notes that were pressed to be sent: what the bot gets, or may have got, are the words they had then. */
export const lockedNotes = (sendings: readonly NoteSending[]): ReadonlySet<string> =>
  new Set(sendings.flatMap(({ state, notes }) => (state === 'refused' ? [] : notes)))
const NO_LOCKS: ReadonlySet<string> = new Set()

/** The drafts with the note, in the place it had; as they are when it is locked or sent, or its item takes no more. */
export function putNote(
  drafts: Drafts,
  key: ItemKey,
  note: Note,
  now: number,
  locked: ReadonlySet<string> = NO_LOCKS
): Drafts {
  const notes = drafts[key]?.notes ?? []
  if (locked.has(note.id) || notes.some(({ id, sent }) => id === note.id && sent !== undefined)) return drafts
  const next = notes.some(({ id }) => id === note.id)
    ? notes.map((one) => (one.id === note.id ? note : one))
    : [...notes, note]
  return fits(toSend(next)) ? withDraft(drafts, key, holding(drafts[key] ?? null, next, now)) : drafts
}

export const removeNote = (
  drafts: Drafts,
  key: ItemKey,
  id: string,
  locked: ReadonlySet<string> = NO_LOCKS
): Drafts => {
  const draft = drafts[key]
  return draft?.notes && !locked.has(id)
    ? withDraft(
        drafts,
        key,
        holding(
          draft,
          draft.notes.filter((note) => note.id !== id),
          draft.at
        )
      )
    : drafts
}

type Read = Pick<Board, 'items' | 'failures' | 'reading' | 'readAt' | 'sendings'>

/** The notes with what the board tells of them: those sent are marked so, and go once their question is over. */
function told(notes: DraftNote[], key: ItemKey, item: BotItem | undefined, board: Read): DraftNote[] {
  const sentAt = new Map(
    (board.sendings ?? []).flatMap(({ state, notes, at }) => (state === 'sent' ? notes.map((id) => [id, at]) : []))
  )
  const isRead = !!item || wasRead(board, key.slice(0, key.lastIndexOf('#')))
  const next = notes.flatMap((note) => {
    const sent = note.sent ?? sentAt.get(note.id)
    if (sent === undefined) return [note]
    if (isRead && item?.questionId !== note.question.id) return []
    return [note.sent === undefined ? { ...note, sent } : note]
  })
  return next.length === notes.length && next.every((note, at) => note === notes[at]) ? notes : next
}

/** `stillWanted`, but that no note goes with its draft; the same object when nothing changes. */
export function stillKept(drafts: Drafts, board: Read): Drafts {
  const wanted = stillWanted(drafts, board)
  const items = new Map(board.items.map((item): [ItemKey, BotItem] => [itemKey(item), item]))
  const next = Object.entries(drafts).flatMap(([key, draft]): [ItemKey, Draft][] => {
    const notes = draft.notes && told(draft.notes, key, items.get(key), board)
    const left = wanted[key] ?? (isBare(draft) ? draft : null)
    const kept = notes ? holding(left, notes, draft.at) : (wanted[key] ?? null)
    return kept ? [[key, kept]] : []
  })
  return next.length === Object.keys(drafts).length && next.every(([key, draft]) => drafts[key] === draft)
    ? drafts
    : Object.fromEntries(next)
}

/** What was stored and what was begun before it was read: of two answers the newer, and the notes of both. */
export function mergedDrafts(stored: Drafts, now: Drafts): Drafts {
  const both = { ...stored, ...now }
  for (const [key, before] of Object.entries(stored)) {
    const since = now[key]
    if (!since) continue
    const notes = joinedNotes([], unremoved(since.notes), unremoved(before.notes)).notes
    both[key] = holding(isBare(since) ? before : since, notes, since.at)!
  }
  return both
}

/** The drafts less their notes, and less those that hold nothing else. */
export const withoutNotes = (drafts: Drafts): Drafts =>
  Object.fromEntries(
    Object.entries(drafts).flatMap(([key, draft]) => {
      const rest = holding(draft, [], draft.at)
      return rest ? [[key, rest]] : []
    })
  )

/** The notes of one item as they are stored: all still to send, and of those sent the latest that fit beside them. */
export function storedNotes(notes: readonly DraftNote[]): DraftNote[] {
  const kept = new Set(toSend(notes))
  const sent = notes.filter((note) => !kept.has(note)).sort((a, b) => b.sent! - a.sent!)
  for (const note of sent) {
    if (!fits([...kept, note])) break
    kept.add(note)
  }
  return notes.filter((note) => kept.has(note))
}

/** An item's notes as its key of the store holds them, with those removed of late: another panel may show them still. */
export type StoredNotes = { notes: DraftNote[]; removed: Record<string, number> }

const unremoved = (notes: readonly DraftNote[] = []): StoredNotes => ({ notes: [...notes], removed: {} })

export const sameNotes = (a: readonly DraftNote[], b: readonly DraftNote[]): boolean =>
  a === b || JSON.stringify(a) === JSON.stringify(b)

/**
 * The notes of this panel and those another one stored, `base` being what both began with. Of a note changed here this
 * panel's words count, else the stored ones. One missing was not removed: only what says so is, and not if words were
 * written into it here since.
 */
export function joinedNotes(base: readonly DraftNote[], mine: StoredNotes, theirs: StoredNotes): StoredNotes {
  const before = new Map(base.map((note) => [note.id, note]))
  const own = new Map(mine.notes.map((note) => [note.id, note]))
  const stored = new Set(theirs.notes.map(({ id }) => id))
  const written = new Set(mine.notes.filter(({ id, text }) => before.get(id)?.text !== text).map(({ id }) => id))
  const removed = Object.fromEntries(
    Object.entries({ ...mine.removed, ...theirs.removed }).filter(([id]) => !written.has(id))
  )
  const isUnchanged = (note: DraftNote) => JSON.stringify(note) === JSON.stringify(before.get(note.id))
  const all = [
    ...theirs.notes.map((note) => {
      const here = own.get(note.id)
      return here && !isUnchanged(here) ? here : note
    }),
    ...mine.notes.filter(({ id }) => !stored.has(id))
  ]
  return { notes: all.filter(({ id }) => !Object.hasOwn(removed, id)), removed }
}

/** The drafts once the item's notes, `before` as they were saved, were joined with the stored ones to `joined`. */
export function withStored(
  drafts: Drafts,
  key: ItemKey,
  before: readonly DraftNote[],
  joined: readonly DraftNote[],
  now: number
): Drafts {
  const notes = drafts[key]?.notes ?? []
  const missing = (from: readonly DraftNote[]) =>
    Object.fromEntries(before.filter(({ id }) => !from.some((note) => note.id === id)).map(({ id }) => [id, now]))
  const next = joinedNotes(
    before,
    { notes, removed: missing(notes) },
    { notes: [...joined], removed: missing(joined) }
  ).notes
  return sameNotes(notes, next) ? drafts : withDraft(drafts, key, holding(drafts[key] ?? null, next, now))
}

/** How long it is remembered that a note was removed: a panel left open longer than this may bring it back. */
const REMOVED_FOR_MS = 7 * 86_400_000

/** What an item's key of the store holds, less anything not in the shape it is written in. */
export function storedFrom(stored: unknown, now: number): StoredNotes {
  const { notes, removed } = (stored ?? {}) as Partial<Record<keyof StoredNotes, unknown>>
  return {
    notes: Array.isArray(notes)
      ? notes.filter((one) => isNote(one) && ['undefined', 'number'].includes(typeof (one as DraftNote).sent))
      : [],
    removed: Object.fromEntries(
      Object.entries(removed ?? {}).filter(([, at]) => typeof at === 'number' && now - at < REMOVED_FOR_MS)
    )
  }
}
