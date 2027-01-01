// The notes a person puts on places of a picture or a web page a bot attached: what one holds, and how many an item takes. The
// panel keeps them in its drafts (src/web/draft-notes.ts), the worker sends them (src/server/notes.ts).

/** A place in px of the picture itself, or of the page as it was shown, from its top left; with `w` and `h` a box, else a point. */
export type Place = { x: number; y: number; w?: number; h?: number }

/**
 * What a page says stands at a place: its words, which nobody has read. `under` is the heading or label above it,
 * `count` which of several it is, such as "4 / 15".
 * `spot` is for the panel alone: where in that element the place is, and a mark of the picture there.
 */
export type Claim = { tag: string; text: string; path: string; under?: string; count?: string; spot?: string }

export type Note = {
  id: string
  /** What it is called, on screen and to its bot: one more than any the item had as it was begun. */
  number: number
  /** The question whose picture was marked, by its event and its words: a note never goes to another one by itself. */
  question: { id: string; text: string }
  /** The picture as it was attached then: one attached anew under the same name has another id. */
  file: { id: string; name: string; at?: number; page?: true }
  place: Place
  /** The picture's own size, or what of the page was seen at once: its places are for that width. */
  size: { w: number; h: number }
  /** What the page calls the place, as the person was shown it; not of a picture, nor where the page said nothing. */
  claim?: Claim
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

const MAX_TAG = 30
const MAX_WORDS = 80
const MAX_PATH = 200
/** What would hide, reorder or break a line: every control, format, unassigned and variation character. */
const HIDDEN = /[\p{C}\p{Zl}\p{Zp}\p{Variation_Selector}]+/gu
/** All that is or looks like the end of the quotes around them; two single ones do too. */
const QUOTES = /[\p{Quotation_Mark}\p{Pi}\p{Pf}❛-❠〝-〟｢｣״ʺˮ˝〃″-‷⁗`´]+/gu
const plain = (value: unknown, most: number): string => {
  if (typeof value !== 'string') return ''
  const line = value.slice(0, 4_000).replace(HIDDEN, ' ').replace(/\s+/g, ' ').replace(QUOTES, "'").trim()
  const signs = [...line]
  return signs.length > most ? `${signs.slice(0, most - 1).join('')}…` : line
}
/** A path as the script before the page writes one (src/web/sealed-page.ts), which leaves no room for a sentence. */
const STEP = '[a-z][a-z0-9-]{0,30}(?::nth-of-type\\(\\d{1,4}\\))?'
const PATH = new RegExp(`^(?:#[\\w-]{1,40}|${STEP})(?: > ${STEP}){0,6}$`)

/** One of so many, with a word before it at most: no room for a sentence. */
const COUNT = /^(?:\p{L}{1,12} )?\d{1,4} ?(?:\/|of|sur) ?\d{1,4}$/u
/** How far the place is from the left and top of its element, and a mark of its picture. */
const SPOT = /^(-?\d{1,7}),(-?\d{1,7})(?:,([0-9a-z]{1,24}))?$/
/** They stand around all of a page: a place with nothing but one of them is an empty one. */
const ALL = ['html', 'body', 'main']

/** What a page answered of a place, as far as it has the shape of that; null for anything else. */
export function claimFrom(answer: unknown): Claim | null {
  const one = answer as Partial<Record<keyof Claim, unknown>> | null | undefined
  const tag = plain(one?.tag, MAX_TAG).toLowerCase()
  if (!/^[a-z][a-z0-9-]*$/.test(tag)) return null
  const isEmpty = ALL.includes(tag)
  const path = plain(one?.path, MAX_PATH)
  const under = plain(one?.under, MAX_WORDS)
  const count = plain(one?.count, MAX_WORDS)
  const spot = typeof one?.spot === 'string' && SPOT.test(one.spot) ? one.spot : ''
  return {
    tag,
    text: isEmpty ? '' : plain(one?.text, MAX_WORDS),
    path: !isEmpty && PATH.test(path) ? path : '',
    ...(under ? { under } : {}),
    ...(COUNT.test(count) ? { count } : {}),
    ...(spot ? { spot } : {})
  }
}
const PARTS = ['tag', 'text', 'path', 'under'] as const
const spotOf = ({ spot = '' }: Claim) => SPOT.exec(spot) ?? []
/** Whether the same thing stands there, as far as the page says, wherever in it the place is. */
export const isSameThing = (a: Claim, b: Claim): boolean =>
  PARTS.every((part) => a[part] === b[part]) && spotOf(a)[3] === spotOf(b)[3]
/** Whether it stands just as it did, too: a px or two are of its rounding. */
export function isSameClaim(a: Claim, b: Claim): boolean {
  const [[, x = 0, y = 0], [, otherX = 0, otherY = 0]] = [spotOf(a), spotOf(b)]
  const isNear = (one: string | number, other: string | number) => Math.abs(Number(one) - Number(other)) <= 2
  return isSameThing(a, b) && isNear(x, otherX) && isNear(y, otherY)
}
/** Whether the page's words for two places are the same, though it had another picture there. */
export const isToldAlike = (a: Claim, b: Claim): boolean =>
  [...PARTS, 'count' as const].every((part) => a[part] === b[part]) && !isSameThing(a, b)
/** It is as `claimFrom` gives it, whoever wrote it down. */
const isClaim = (value: unknown): boolean => {
  const [one, clean] = [value as Partial<Claim> | null, claimFrom(value)]
  return !!clean && ([...PARTS, 'count', 'spot'] as const).every((part) => one?.[part] === clean[part])
}
/** The element with its words, all for one pair of quotes: its name can be any word too. Null for an empty place. */
export const claimText = ({ tag, text }: Claim): string | null =>
  ALL.includes(tag) ? null : text ? `${tag}: ${text}` : tag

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
    (one.file.page === undefined || one.file.page === true) &&
    (one.claim === undefined || (one.file.page === true && isClaim(one.claim))) &&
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
