// How the notes of an item are told on screen: what became of each, and which stand together under which question. What
// became of one goes by its id in all that was sent, never by the press it was sent with: an answer may take it along
// meanwhile. Pure, tested in Node.
import type { Note } from '../notes'
import type { NoteSending } from '../protocol'
import type { DraftNote } from './draft-notes'

/** `unsent` with why it was refused, if it was; else the sending it is in, null once that is forgotten. */
export type Stand =
  | { is: 'unsent'; reason: string | null }
  | { is: 'waiting' | 'sending' | 'unknown'; sending: NoteSending }
  | { is: 'sent'; sending: NoteSending | null }

/** What counts first where a note is in several: one sent anew may have been in doubt before. */
const ORDER = ['sent', 'sending', 'waiting', 'unknown'] as const

export function standOf({ id, sent }: DraftNote, sendings: readonly NoteSending[]): Stand {
  const own = sendings.filter(({ notes }) => notes.includes(id))
  for (const is of ORDER) {
    const sending = own.find(({ state }) => state === is)
    if (sending) return { is, sending }
  }
  if (sent !== undefined) return { is: 'sent', sending: null }
  return { is: 'unsent', reason: own.at(-1)?.reason ?? null }
}

/** Notes that share what became of them; each has its number by where it stands among them. */
export type NoteGroup = { key: string; stand: Stand; notes: DraftNote[] }

const GROUPS: Stand['is'][] = ['unsent', 'waiting', 'sending', 'unknown', 'sent']

/** The notes of one question by what became of them, those still to send first. */
export function groupsOf(notes: readonly DraftNote[], sendings: readonly NoteSending[]): NoteGroup[] {
  const groups = new Map<string, NoteGroup>()
  for (const note of notes) {
    const stand = standOf(note, sendings)
    const key =
      stand.is === 'unsent'
        ? 'unsent'
        : stand.is === 'sent'
          ? `sent ${stand.sending?.answer ? 'with' : 'alone'}`
          : `${stand.is} ${stand.sending.id}`
    const group = groups.get(key) ?? { key, stand, notes: [] }
    group.notes.push(note)
    groups.set(key, group)
  }
  return [...groups.values()].sort((a, b) => GROUPS.indexOf(a.stand.is) - GROUPS.indexOf(b.stand.is))
}

export const isSameQuestion = (a: Note['question'], b: Note['question']) => a.id === b.id && a.text === b.text

/** The number of the note on screen: under its question, among those that share what became of them. */
export function numberOf(note: DraftNote, notes: readonly DraftNote[], sendings: readonly NoteSending[]): number {
  const own = notes.filter(({ question }) => isSameQuestion(question, note.question))
  const group = groupsOf(own, sendings).find((one) => one.notes.some(({ id }) => id === note.id))
  return (group?.notes.findIndex(({ id }) => id === note.id) ?? -1) + 1
}

/** The notes on none of those questions, by the question they are on. */
export function elsewhere(
  notes: readonly DraftNote[],
  asked: readonly Note['question'][]
): { question: Note['question']; notes: DraftNote[] }[] {
  const left = notes.filter(({ question }) => !asked.some((one) => isSameQuestion(one, question)))
  const questions = left
    .map(({ question }) => question)
    .filter((one, at, all) => all.findIndex((other) => isSameQuestion(one, other)) === at)
  return questions.map((question) => ({
    question,
    notes: left.filter((note) => isSameQuestion(note.question, question))
  }))
}

/** The notes still to send that go with an answer to those questions: what was sent, or may have been, does not. */
export const goingWith = (
  notes: readonly DraftNote[],
  sendings: readonly NoteSending[],
  question: string | null,
  answered: readonly string[]
): DraftNote[] =>
  notes.filter(
    (note) =>
      note.question.id === question &&
      answered.includes(note.question.text) &&
      note.text.trim() &&
      standOf(note, sendings).is === 'unsent'
  )

/** How many notes of an item wait on the person: to be sent, or said whether they arrived. */
export type NotesLeft = { unsent: number; unknown: number }
export function notesLeft(notes: readonly DraftNote[], sendings: readonly NoteSending[]): NotesLeft {
  const stands = notes.filter(({ text }) => text.trim()).map((note) => standOf(note, sendings).is)
  const count = (is: Stand['is']) => stands.filter((one) => one === is).length
  return { unsent: count('unsent'), unknown: count('unknown') }
}

/** The note as it is sent: without what only the panel keeps of it. */
export const asSent = ({ changed: _, sent: __, ...note }: DraftNote): Note => note

/** All that was sent, as the board tells it, and what was pressed here and is not told yet. */
export const withPressed = (told: readonly NoteSending[], pressed: readonly NoteSending[]): NoteSending[] => [
  ...told,
  ...pressed.filter((one) => !isTold(one, told))
]
/** The board knows of it: by its id, or for an answer, which has none here, by its notes once they left. */
const isTold = ({ id, notes, answer, state }: NoteSending, told: readonly NoteSending[]) =>
  told.some((one) => one.id === id) ||
  (!!answer &&
    state === 'sent' &&
    notes.every((note) => told.some((one) => one.state === 'sent' && one.notes.includes(note))))
