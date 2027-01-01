// Which pictures belong to the question an item asks now, and which may be read: from the events of
// `orca bot item show --json`. A picture's path is on the computer that holds the item, its name is
// whatever the bot called the file: both are untrusted.

/** One picture of the question, as its card names it, and when it was attached: two of one name are told apart by that. */
export type Picture = { id: string; name: string; at?: number }

/** A picture with where its file is; the panel never gets the path. */
export type AttachedPicture = Picture & {
  /** Its size as the item records it; null when it records none. */
  bytes: number | null
  path: string
}

/** One part of a picture or of another file, or why there is none. */
export type PicturePart =
  | { state: 'read'; type: string; data: string; parts: number }
  /** A NAS picture not copied yet, or only in part. */
  | { state: 'waiting' }
  | { state: 'unreachable' }
  /** The NAS did not send all of it in time. */
  | { state: 'slow' }
  | { state: 'unshown'; reason: 'size' | 'type' | 'missing' | 'server' }

/** Past this size a picture is not read. */
export const MAX_PICTURE_BYTES = 10 * 1024 * 1024

/** Bots often post the pictures in a comment of their own just before the question: this long before it at most. */
const BEFORE_QUESTION_MS = 2 * 60_000

export type RawEvent = {
  id?: unknown
  kind?: unknown
  at?: unknown
  actor?: { kind?: unknown } | null
  data?: Record<string, unknown> | null
}
export type RawPictures = {
  item?: { status?: unknown; question?: { eventId?: unknown } | null }
  events?: RawEvent[]
}

const byOwner = (event: RawEvent) => event.actor?.kind === 'owner'
const botComment = (event: RawEvent) => event.kind === 'commented' && !byOwner(event)

/** An event after which an earlier question is over: another question, the person's own act, or a move out of Needs you. */
const endsQuestion = (event: RawEvent) =>
  byOwner(event) ||
  Boolean(event.data?.ask) ||
  (event.kind === 'status' && event.data?.from === 'needs_you' && event.data.to !== 'needs_you')

const lastWhere = (events: RawEvent[], is: (event: RawEvent) => boolean) => events.map(is).lastIndexOf(true)

/** A file's name without the characters that would hide it or reorder the words around it. */
export const label = (name: string) => name.replace(/[\p{Cc}\p{Cf}]/gu, '').trim()

function picturesOf(event: RawEvent): AttachedPicture[] {
  const images = event.data?.images
  if (!Array.isArray(images)) return []
  return images.flatMap((image: { path?: unknown; name?: unknown; bytes?: unknown } | null, index) => {
    if (typeof image?.path !== 'string') return []
    const { path, name, bytes } = image
    const size = typeof bytes === 'number' && Number.isSafeInteger(bytes) && bytes > 0 ? bytes : null
    const shown = label(typeof name === 'string' ? name : '') || label(path.split(/[\\/]/).pop()!)
    return [
      {
        id: `${String(event.id)}-${index}`,
        name: shown,
        bytes: size,
        path,
        ...(typeof event.at === 'number' ? { at: event.at } : {})
      }
    ]
  })
}

/**
 * The comments of the question the item asks now, none once it no longer needs you: the one that asks it, then
 * those the bot posted since, or up to two minutes before it and after the earlier question ended. When Orca
 * records no question, the bot's latest comment stands for it, as on the card.
 */
export function questionComments(raw: RawPictures): RawEvent[] {
  if (raw.item?.status !== 'needs_you') return []
  const events = inTime(raw)
  const asked = raw.item.question?.eventId
  return commentsAt(events, asked ? events.findIndex((event) => event.id === asked) : lastWhere(events, botComment))
}

/** The comments of the last question of an item that asks nothing now, up to where that was over. */
export function lastQuestionComments(raw: RawPictures): RawEvent[] {
  const events = inTime(raw)
  const at = lastWhere(events, (event) => botComment(event) && Boolean(event.data?.ask))
  const over = events.findIndex((event, index) => index > at && endsQuestion(event))
  return commentsAt(over < 0 ? events : events.slice(0, over), at)
}

/** The latest comment of the bot, in a list of its own; none when it has written none. */
export const latestComment = (raw: RawPictures): RawEvent[] => inTime(raw).filter(botComment).slice(-1)

const inTime = (raw: RawPictures) =>
  (raw.events ?? []).filter((event) => typeof event.at === 'number').sort((a, b) => (a.at as number) - (b.at as number))

/** The bot's comments of the question that event asks, that one first; none without one. */
function commentsAt(events: RawEvent[], at: number): RawEvent[] {
  if (at < 0) return []
  const question = events[at]!
  const earlierEnd = lastWhere(events.slice(0, at), endsQuestion)
  const before = events
    .slice(earlierEnd + 1, at)
    .filter((event) => (question.at as number) - (event.at as number) <= BEFORE_QUESTION_MS)
  return [question, ...[...before, ...events.slice(at + 1)].filter(botComment)]
}

/** The pictures of the question the item asks now. */
export const questionPictures = (raw: RawPictures): AttachedPicture[] => questionComments(raw).flatMap(picturesOf)

/** When a picture, or what `attachedIn` gives, was attached, and when the last one of its name was since; null for what Orca does not say. */
export function attachedAt(
  events: RawEvent[] | undefined,
  { id, name }: Picture,
  attachedIn: (event: RawEvent) => readonly Picture[] = picturesOf
): { at: number | null; newer: number | null } {
  const all = inTime({ events })
  const from = all.findIndex((event) => String(event.id) === id.slice(0, id.lastIndexOf('-')))
  const since = from < 0 ? [] : all.slice(from + 1)
  const newer = since.filter((event) => botComment(event) && attachedIn(event).some((one) => one.name === name)).at(-1)
  return { at: (all[from]?.at as number | undefined) ?? null, newer: (newer?.at as number | undefined) ?? null }
}

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

/** The folder and file Orca keeps an attachment in, from the end of its path; null when either is not plain. */
export function attachmentOf(path: string, separator = '/'): { id: string; file: string } | null {
  const [id = '', file = ''] = path.split(separator).slice(-2)
  if (!UUID.test(id) || !file || file === '.' || file === '..') return null
  return /[/\\\p{Cc}]/u.test(file) ? null : { id, file }
}

// SVG is left out: it can hold scripts, and a bitmap cannot
const TYPES = new Map([
  ['png', 'image/png'],
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
  ['gif', 'image/gif'],
  ['webp', 'image/webp']
])

/** What `types` holds for the file name's extension, whatever its case; null when it holds nothing. */
export function typeIn<T>(types: ReadonlyMap<string, T>, file: string): T | null {
  const dot = file.lastIndexOf('.')
  return dot < 0 ? null : (types.get(file.slice(dot + 1).toLowerCase()) ?? null)
}

/** The type of a picture the card shows, from its file name; null for any other file. */
export const pictureType = (file: string): string | null => typeIn(TYPES, file)
