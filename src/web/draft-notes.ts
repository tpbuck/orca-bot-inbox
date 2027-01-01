// The notes in the drafts. They outlast everything else a draft holds: an answer that leaves, a question replaced, an
// item that closes. Only the person removes one that was not sent. Pure, tested in Node.
import { fits, isNote, MAX_NOTE, wordsMark, type Note } from '../notes'
import { itemKey, wasRead, type ItemKey } from '../items'
import type { Board, BotItem, NoteSending } from '../protocol'
import { begun, startDraft, stillWanted, type Draft, type Drafts } from './drafts'

/**
 * A note as a draft keeps it, with when it was last written: of two panels the later words count. Once sent it stays
 * beside its question until the bot asks something else. `removing` is when it was removed, while that can be taken back:
 * it is stored with the note, so that a panel that closes meanwhile brings none back.
 */
export type DraftNote = Note & { changed?: number; sent?: number; removing?: number }

/** The notes of a draft still to send, in the order they were put. */
export const unsentNotes = (draft: Draft | undefined): DraftNote[] =>
  toSend(draft?.notes ?? []).filter(({ text }) => text.trim())
const toSend = (notes: readonly DraftNote[]) => notes.filter(({ sent }) => sent === undefined)

/** Room for one more note, however long it gets and whatever its letters take. */
export const hasRoom = (draft: Pick<Draft, 'notes'> | undefined): boolean => {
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

/** The sending has the words the note has now: what was written since did not leave with it. */
export const hasWords = ({ words }: Pick<NoteSending, 'words'>, { id, text }: Note): boolean =>
  words[id] === wordsMark(text)

type Locks = (note: DraftNote) => boolean
/** Whether a note was pressed to be sent: what the bot gets, or may have got, are the words it had then. */
export const lockedNotes =
  (sendings: readonly NoteSending[]): Locks =>
  (note) =>
    sendings.some(
      (one) => one.state !== 'refused' && one.notes.includes(note.id) && (one.state !== 'sent' || hasWords(one, note))
    )
const changedAt = (note: DraftNote | undefined) => note?.changed ?? 0
const NO_LOCKS: Locks = () => false

/** The drafts with the note, in the place it had; as they are when it is locked or sent, or its item takes no more. */
export function putNote(drafts: Drafts, key: ItemKey, note: Note, now: number, isLocked: Locks = NO_LOCKS): Drafts {
  const notes = drafts[key]?.notes ?? []
  const before = notes.find(({ id }) => id === note.id)
  if (isLocked(before ?? note) || before?.sent !== undefined) return drafts
  // later than before, also once the clock was set back
  const written: DraftNote = { ...note, changed: Math.max(now, changedAt(before) + 1) }
  const next = before ? notes.map((one) => (one === before ? written : one)) : [...notes, written]
  return fits(toSend(next)) ? withDraft(drafts, key, holding(drafts[key] ?? null, next, now)) : drafts
}

/** The drafts with those notes being removed from now on, or no more; each where it was. */
export function notesRemoving(
  drafts: Drafts,
  key: ItemKey,
  ids: readonly string[],
  isOn: boolean,
  now: number,
  isLocked: Locks = NO_LOCKS
): Drafts {
  const notes = drafts[key]?.notes ?? []
  const next = notes.map((note) => {
    const { removing, ...rest } = note
    if (!ids.includes(note.id) || isLocked(note) || (removing !== undefined) === isOn) return note
    return { ...rest, changed: Math.max(now, changedAt(note) + 1), ...(isOn ? { removing: now } : {}) }
  })
  return next.some((note, at) => note !== notes[at]) ? withDraft(drafts, key, holding(drafts[key]!, next, now)) : drafts
}

export const removeNote = (drafts: Drafts, key: ItemKey, id: string, isLocked: Locks = NO_LOCKS): Drafts => {
  const draft = drafts[key]
  return draft?.notes && !draft.notes.some((note) => note.id === id && isLocked(note))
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
  const sendings = (board.sendings ?? []).filter(({ state }) => state === 'sent')
  const sentAt = (note: DraftNote) =>
    sendings.filter((one) => one.notes.includes(note.id) && hasWords(one, note)).at(-1)?.at
  const isRead = !!item || wasRead(board, key.slice(0, key.lastIndexOf('#')))
  const next = notes.flatMap((note) => {
    const sent = note.sent ?? sentAt(note)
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
    const notes = joinedNotes(unremoved(since.notes), unremoved(before.notes)).notes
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
 * The notes of this panel and those stored, of each the words written last, and whether these were sent.
 * One missing on either side was not removed: only what says so is, and not if it was written since.
 */
export function joinedNotes(mine: StoredNotes, theirs: StoredNotes): StoredNotes {
  const own = new Map(mine.notes.map((note) => [note.id, note]))
  const stored = new Set(theirs.notes.map(({ id }) => id))
  const isLater = (a: DraftNote, b: DraftNote) =>
    a.text !== b.text || (a.sent === undefined) === (b.sent === undefined)
      ? changedAt(a) > changedAt(b)
      : a.sent !== undefined
  const all = [
    ...theirs.notes.map((note) => {
      const here = own.get(note.id)
      return here && isLater(here, note) ? here : note
    }),
    ...mine.notes.filter(({ id }) => !stored.has(id))
  ]
  const removed = { ...mine.removed }
  for (const [id, at] of Object.entries(theirs.removed)) removed[id] = Math.max(at, removed[id] ?? 0)
  const notes = all.filter((note) => !isRemoved(note, removed))
  notes.forEach(({ id }) => delete removed[id])
  return { notes, removed }
}
/** When a note that is removed now was: not before it was written, whatever the clock says. */
export const removedAt = (note: DraftNote, now: number): number => Math.max(now, changedAt(note))
export const isRemoved = (note: DraftNote, removed: Readonly<Record<string, number>>): boolean =>
  Object.hasOwn(removed, note.id) && removed[note.id]! >= changedAt(note)

/** The drafts once the item's notes, `before` as they were saved, were joined with the stored ones. */
export function withStored(
  drafts: Drafts,
  key: ItemKey,
  before: readonly DraftNote[],
  joined: StoredNotes,
  now: number
): Drafts {
  const notes = drafts[key]?.notes ?? []
  // removed here while they were saved
  const gone = new Set(before.filter(({ id }) => !notes.some((note) => note.id === id)).map(({ id }) => id))
  const next = joinedNotes(unremoved(notes), {
    notes: joined.notes.filter(({ id }) => !gone.has(id)),
    removed: joined.removed
  }).notes
  return sameNotes(notes, next) ? drafts : withDraft(drafts, key, holding(drafts[key] ?? null, next, now))
}

/** How long it is remembered that a note was removed: a panel left open longer than this may bring it back. */
const REMOVED_FOR_MS = 7 * 86_400_000
export const ofLate = (removed: StoredNotes['removed'], now: number): StoredNotes['removed'] =>
  Object.fromEntries(Object.entries(removed).filter(([, at]) => now - at < REMOVED_FOR_MS))

/**
 * What an item's key of the store holds; null when any of it has another shape than it is written in, as by a later
 * version: it is not to be written over.
 */
export function storedFrom(stored: unknown, now: number): StoredNotes | null {
  const { notes, removed } = (stored ?? {}) as Partial<Record<keyof StoredNotes, unknown>>
  if (!Array.isArray(notes) || !notes.every(isStored) || !removed || typeof removed !== 'object') return null
  const all = Object.entries(removed)
  if (!all.every(([, at]) => typeof at === 'number')) return null
  return { notes, removed: ofLate(Object.fromEntries(all), now) }
}
const isStored = (one: unknown): one is DraftNote =>
  isNote(one) &&
  [(one as DraftNote).sent, (one as DraftNote).changed, (one as DraftNote).removing].every(
    (at) => at === undefined || typeof at === 'number'
  )
