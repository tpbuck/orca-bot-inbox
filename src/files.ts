// The files a bot attached that are no pictures. Orca writes them into the text as a path on the computer that
// holds the item, which says nothing to a person: the text gets the file's name. Those of the question asked now
// that the panel can show open from its card.
import {
  attachmentOf,
  label,
  pictureType,
  lastQuestionComments,
  latestComment,
  questionComments,
  typeIn,
  type RawEvent,
  type RawPictures
} from './pictures.ts'

const FOLDER = 'agent-session-attachments'
/** From the folder on: an attachment's id, then its file name, up to its last extension or the next space. */
const IN_FOLDER =
  /^agent-session-attachments[\\/][0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}[\\/]([^\s\\/"'`<>|()]+(?: [^\s\\/"'`<>|()]+){0,11}?(?:\.[A-Za-z0-9]{1,8})+|[^\s\\/"'`<>|()]+)(?![A-Za-z0-9])/i
/** What stands before the folder: the path's start, in one word but for the space macOS has in its own folder. */
const BEFORE = /@?(?:[A-Za-z]:|~)?[\\/](?:[^\s"'`<>|()]|(?<=[\\/]Application) (?=Support[\\/])){0,1000}$/

/** The text with each attached file by its name, and `onFile` told of each. */
function named(text: string, onFile: (name: string) => void = () => undefined): string {
  let done = ''
  let rest = text
  for (let at = rest.indexOf(FOLDER); at >= 0; at = rest.indexOf(FOLDER)) {
    // no path is longer than this, so a text that repeats the folder's name costs no more
    const file = IN_FOLDER.exec(rest.slice(at, at + 1_000))
    const start = file && BEFORE.exec(rest.slice(Math.max(0, at - 1_000), at))
    if (file && start) {
      const name = label(file[1]!)
      onFile(name)
      const before = rest.slice(0, at - start[0].length)
      rest = rest.slice(at + file[0].length)
      // a path with a space in it is quoted after its `@`: both go with the path
      const quoted = before.endsWith('@"') && rest.startsWith('"')
      done += (quoted ? before.slice(0, -2) : before) + name
      if (quoted) rest = rest.slice(1)
    } else {
      done += rest.slice(0, at + FOLDER.length)
      rest = rest.slice(at + FOLDER.length)
    }
  }
  return done + rest
}

/** What Orca gives of an item, with every text naming its files; the paths of its pictures stay, to read them by. */
export function withFilesNamed<T>(value: T): T {
  if (typeof value === 'string') return named(value) as T
  if (Array.isArray(value)) return value.map(withFilesNamed) as T
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(
    Object.entries(value).map(([key, one]) => [key, key === 'path' ? one : withFilesNamed(one)])
  ) as T
}

/** The files the texts name, each once, less the pictures, which the card shows. */
export function filesIn(texts: readonly unknown[]): string[] {
  const found = new Set<string>()
  for (const text of texts) if (typeof text === 'string') named(text, (name) => found.add(name))
  return [...found].filter((name) => !pictureType(name))
}

const TYPES = new Map([
  ['md', 'text/markdown'],
  ['txt', 'text/plain'],
  ['html', 'text/html']
] as const)
export type FileType = 'text/markdown' | 'text/plain' | 'text/html'

/** The type of a file the panel opens, from its file name; null for any other file. */
export const fileType = (file: string): FileType | null => typeIn<FileType>(TYPES, file)

/** Past this size a text is not read: far more than a person reads, and still drawn at once. */
export const MAX_TEXT_BYTES = 1024 * 1024
/** Past this size a web page is not read: it holds its pictures, and the panel stands still for most of a second as one this large opens. */
export const MAX_PAGE_BYTES = 25 * 1024 * 1024
export const maxFileBytes = (type: FileType) => (type === 'text/html' ? MAX_PAGE_BYTES : MAX_TEXT_BYTES)

/** One file of the question, as its card names it, and when it was attached: two of one name are told apart by that. */
export type QuestionFile = { id: string; name: string; type: FileType; at?: number }
/** A file with where it is; the panel never gets the path. Orca records no size for it. */
export type AttachedFile = QuestionFile & { path: string }

/** An attached file as Orca writes it into a comment: `@` and its path, quoted when that holds a space. */
const ATTACHED = /@"((?:\\"|[^"]){1,4000})"|@([^\s"]{1,4000})/g
const IN_STORE = /^(?:[/\\]|[A-Za-z]:[/\\]).*[/\\]agent-session-attachments[/\\][^/\\]+[/\\][^/\\]+$/

export function filesOf(event: RawEvent): AttachedFile[] {
  const text = event.data?.text
  if (typeof text !== 'string') return []
  const paths = [...text.matchAll(ATTACHED)].map(([, quoted, bare]) => quoted?.replaceAll('\\"', '"') ?? bare!)
  const at = typeof event.at === 'number' ? { at: event.at } : {}
  return [...new Set(paths)].flatMap((path, index) => {
    const attachment = IN_STORE.test(path) ? attachmentOf(path, path.startsWith('/') ? '/' : '\\') : null
    const type = attachment && fileType(attachment.file)
    return type ? [{ id: `${String(event.id)}-f${index}`, name: label(attachment.file), type, path, ...at }] : []
  })
}

/**
 * The files the panel can open, from what Orca gives, its paths untouched: those of the question the item asks now, or
 * once it asks nothing, of its last question and of the bot's latest comment, which its card shows.
 */
export function questionFiles(raw: RawPictures): AttachedFile[] {
  if (raw.item?.status === 'needs_you') return questionComments(raw).flatMap(filesOf)
  return [...new Set([...lastQuestionComments(raw), ...latestComment(raw)])].flatMap(filesOf)
}
