// The notes in the drafts. They outlast everything else a draft holds: an answer that leaves, a question replaced, an
// item that closes. Only the person removes one that was not sent. Pure, tested in Node.
import { fits, isNote, MAX_NOTE, type Note } from '../notes'
import { itemKey, wasRead, type ItemKey } from '../items'
import type { Board, BotItem } from '../protocol'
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

/** The drafts with the note, in the place it had; as they are when its item takes no more. */
export function putNote(drafts: Drafts, key: ItemKey, note: Note, now: number): Drafts {
  const notes = drafts[key]?.notes ?? []
  const next = notes.some(({ id }) => id === note.id)
    ? notes.map((one) => (one.id === note.id ? note : one))
    : [...notes, note]
  return fits(toSend(next)) ? withDraft(drafts, key, holding(drafts[key] ?? null, next, now)) : drafts
}

export const removeNote = (drafts: Drafts, key: ItemKey, id: string): Drafts => {
  const draft = drafts[key]
  return draft?.notes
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
    const notes = since.notes ?? before.notes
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

/** The notes the store holds, less anything not in the shape they are written in. */
export const notesFrom = (stored: unknown): DraftNote[] =>
  Array.isArray(stored)
    ? stored.filter((one) => isNote(one) && ['undefined', 'number'].includes(typeof (one as DraftNote).sent))
    : []
