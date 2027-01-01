// The notes a person puts on places of a picture a bot attached: what one holds, and how many an item takes. The
// panel keeps them in its drafts (src/web/draft-notes.ts), the worker sends them (src/server/notes.ts).

/** A place in px of the picture itself, from its top left; with `w` and `h` a box, else a point. */
export type Place = { x: number; y: number; w?: number; h?: number }

export type Note = {
  id: string
  /** What it is called, on screen and to its bot: one more than any the item had as it was begun. */
  number: number
  /** The question whose picture was marked, by its event and its words: a note never goes to another one by itself. */
  question: { id: string; text: string }
  /** The picture as it was attached then: one attached anew under the same name has another id. */
  file: { id: string; name: string; at?: number }
  place: Place
  /** The picture's own size. */
  size: { w: number; h: number }
  text: string
}

/** How long an answer or notes wait to be taken back. */
export const UNDO_MS = 4_000

export const MAX_NOTE = 1_000
/** How many notes of one item may wait to be sent. */
export const MAX_NOTES = 20
/** What the notes of one item may weigh: a message from the panel carries 64 KiB, and a letter takes up to 3 bytes. */
const MAX_BYTES = 52 * 1024

const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length

/** Whether an item takes these notes: one too many is refused before it is begun, a letter too many as it is typed. */
export const fits = (notes: readonly Note[]): boolean => notes.length <= MAX_NOTES && bytes(notes) <= MAX_BYTES

/** A mark of a note's words: a note written on since it left has another, and is not the one that was sent. */
export function wordsMark(text: string): string {
  let mark = 0
  for (let at = 0; at < text.length; at++) mark = (Math.imul(mark, 31) + text.charCodeAt(at)) >>> 0
  return `${text.length.toString(36)}.${mark.toString(36)}`
}
/** The marks of the notes by their ids. */
export const wordsOf = (notes: readonly Note[]): Record<string, string> =>
  Object.fromEntries(notes.map(({ id, text }) => [id, wordsMark(text)]))

const isText = (value: unknown): value is string => typeof value === 'string'
const isSize = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0
const isOptional = (value: unknown) => value === undefined || isSize(value)

/** Whether it has the shape of a note: what the store or a panel gives may have been written by another version. */
export function isNote(value: unknown): value is Note {
  const one = value as Partial<Note> | null
  return (
    !!one &&
    isText(one.id) &&
    Number.isInteger(one.number) &&
    one.number! > 0 &&
    isText(one.question?.id) &&
    isText(one.question.text) &&
    isText(one.file?.id) &&
    isText(one.file.name) &&
    isOptional(one.file.at) &&
    isSize(one.place?.x) &&
    isSize(one.place.y) &&
    isOptional(one.place.w) &&
    isOptional(one.place.h) &&
    isSize(one.size?.w) &&
    isSize(one.size.h) &&
    isText(one.text) &&
    one.text.length <= MAX_NOTE
  )
}
