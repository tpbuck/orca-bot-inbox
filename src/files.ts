// The files a bot attached that are no pictures. Orca writes them into the text as a path on the computer that
// holds the item, which says nothing to a person and can't be opened from here: the text gets the file's name.
import { pictureType } from './pictures.ts'

const FOLDER = 'agent-session-attachments'
/** From the folder on: an attachment's id, then its file name, up to its last extension or the next space. */
const IN_FOLDER =
  /^agent-session-attachments[\\/][0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}[\\/]([^\s\\/"'`<>|()]+(?: [^\s\\/"'`<>|()]+){0,11}?(?:\.[A-Za-z0-9]{1,8})+|[^\s\\/"'`<>|()]+)(?![A-Za-z0-9])/i
/** What stands before the folder: the path's start, in one word but for the space macOS has in its own folder. */
const BEFORE = /@?(?:[A-Za-z]:|~)?[\\/](?:[^\s"'`<>|()]|(?<=[\\/]Application) (?=Support[\\/])){0,1000}$/

/** The name without the characters that would hide it or reorder the words around it. */
const label = (name: string) => name.replace(/[\p{Cc}\p{Cf}]/gu, '')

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
      done += rest.slice(0, at - start[0].length) + name
      rest = rest.slice(at + file[0].length)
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
