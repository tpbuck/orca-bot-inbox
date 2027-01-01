// The notes a person put on the pictures of a question, as its card lists them: what goes with the answer, what can go
// by itself, what became of those that went. None ever counts as an answer.
import { html, useRef, useState } from '../vendor/preact.mjs'
import { plainText } from '../detail'
import { t } from '../i18n'
import { itemKey } from '../items'
import { MAX_NOTE, type Note, type Place } from '../notes'
import type { Picture } from '../pictures'
import type { NoteSending } from '../protocol'
import { clock } from '../stall'
import type { DraftNote } from './draft-notes'
import { keepKeysQuiet } from './keyboard'
import { elsewhere, groupsOf, isSameQuestion, standOf, type NoteGroup } from './notes-state'
import type { PicturesOf } from './pictures-view'
import type { NotesState } from './stored-notes'
import { cut } from './told-view'

/** The notes of one item, what became of them, and what can be done with them. */
export type NotesHere = {
  item: PicturesOf
  notes: readonly DraftNote[]
  /** All that was sent of them, those pressed just now too, before the board tells. */
  sendings: readonly NoteSending[]
  state: NotesState
  /** Why a note stayed, by its id, as the worker said it. */
  why: Readonly<Record<string, string>>
  /** What came of an Undo that could not simply take them back. */
  said: string | null
  /** The event of what the item asks now, as the board has it. */
  asks: string | null
  /** The item is closed: nothing can be sent on it. */
  closed: boolean
  /** The note being changed on the card. */
  editing: string | null
  onEdit: (id: string | null) => void
  onPut: (note: DraftNote) => void
  onRemove: (id: string) => void
  /** Sends them by themselves; `again` for those of which it is not known whether they arrived. */
  onSend: (notes: readonly DraftNote[], again?: boolean) => void
  onUndo: (sending: string) => void
  onArrived: (sending: string) => void
  /** Opens one of the pictures large, to mark it for that question. */
  onLarge: (pictures: readonly Picture[], id: string, question: Note['question'] | null) => void
}

/** The name of a note's field: drawn anew elsewhere it is the same one, and the keyboard goes on there. */
export const noteField = (id: string) => `note ${id}`

const px = Math.round
export const placeText = ({ x, y, w, h }: Place): string =>
  w && h ? t().notes.box(px(x), px(y), px(w), px(h)) : t().notes.at(px(x), px(y))
const where = ({ file, place }: DraftNote) => `${file.name}, ${placeText(place)}`
/** What all of the notes have in common, or null. */
const shared = <T>(notes: readonly DraftNote[], of: (note: DraftNote) => T): T | null =>
  new Set(notes.map(of)).size === 1 ? of(notes[0]!) : null
/** When the picture of the notes was attached, as their bot is told it too. */
const attached = (notes: readonly DraftNote[]): string | null => {
  const at = shared(notes, ({ file }) => file.at)
  return at ? clock(at, Date.now()) : null
}

/** What a press on a note's buttons is about: these very notes, in these words. */
const aboutNotes = ({ item }: NotesHere, { key, notes }: NoteGroup) =>
  JSON.stringify([itemKey(item), key, ...notes.map(({ id, text }) => [id, text])])

/** Why notes of the group stayed, each reason once with the numbers of its notes. */
function Reasons({ here, group }: { here: NotesHere; group: NoteGroup }) {
  const { stand, notes } = group
  const refused = stand.is === 'unsent' ? notes.map((note) => here.why[note.id] ?? reasonOf(here, note)) : []
  return html`${[...new Set(refused)].map((reason) =>
    reason === null
      ? null
      : html`<p class="error" role="alert" key=${reason}>
          ${t().marks.stays(notes.flatMap((_, at) => (refused[at] === reason ? [at + 1] : [])).join(', '), reason)}
        </p>`
  )}`
}
const reasonOf = ({ sendings }: NotesHere, note: DraftNote) => {
  const stand = standOf(note, sendings)
  return stand.is === 'unsent' ? stand.reason : null
}

/** What can be done with notes that share what became of them, and what that does; null when there is nothing. */
export function GroupActs({
  here,
  group,
  withAnswer,
  resting = false
}: {
  here: NotesHere
  group: NoteGroup
  /** They would go with an answer: null when they are on a question that is over. */
  withAnswer: boolean | null
  /** A merge of the item runs: nothing leaves meanwhile. */
  resting?: boolean
}) {
  const strings = t().marks
  const { stand, notes } = group
  const { bot } = here.item
  const wrap = (content: unknown, more = '') =>
    html`<div class=${`notes-go${more}`} data-asked=${aboutNotes(here, group)}>${content}</div>`
  if (stand.is === 'unsent') {
    if (here.closed) return html`<${CopyNotes} here=${here} notes=${notes} />`
    return html`<${Reasons} here=${here} group=${group} />${wrap(
        html`<button
            class=${`small-button${withAnswer === null ? '' : ' notes-now'}`}
            data-aimed="notes"
            title=${strings.sendTip}
            disabled=${resting}
            onClick=${() => here.onSend(notes)}
          >
            ${(withAnswer === null ? strings.sendAnyway : strings.sendNow)(notes.length)}</button
          >${withAnswer ? html`<span class="muted">${strings.orWithAnswer}</span>` : null}`
      )}`
  }
  if (stand.is === 'unknown')
    return wrap(
      html`${
          here.closed
            ? null
            : html`<button
                class="small-button"
                data-aimed="notes again"
                disabled=${resting}
                onClick=${() => here.onSend(notes, true)}
              >
                ${strings.sendAgain}
              </button>`
        }<button class="small-button" data-aimed="notes arrived" onClick=${() => here.onArrived(stand.sending.id)}>
          ${strings.arrived}</button
        >${here.closed ? null : html`<span class="muted">${strings.twice(bot)}</span>`}`
    )
  // with an answer, the line of that has the Undo of both
  if (here.closed || stand.sending?.answer) return null
  const isWaiting = stand.is === 'waiting'
  const isOver = here.asks !== null && here.asks !== notes[0]!.question.id
  const name = shared(notes, ({ file }) => file.name)
  // the same words in the same room once their Undo is over: the answers under them stay where they are
  return wrap(
    html`<span class="notes-on" role="status"
        >${name === null ? null : `${strings.on(name, attached(notes))} `}${
          isOver ? html`<b>${strings.askedSince(bot)}</b>` : here.asks === null ? null : strings.staysOpen
        }</span
      ><button
        class=${`small-button${isWaiting ? '' : ' over'}`}
        data-aimed="undo notes"
        aria-label=${strings.undoLabel(notes.length)}
        aria-hidden=${isWaiting ? undefined : 'true'}
        disabled=${!isWaiting}
        onClick=${() => isWaiting && here.onUndo(stand.sending.id)}
      >
        ${strings.undo}
      </button>`,
    ' steady'
  )
}

/** For an item that is closed: its notes can still be taken elsewhere. */
function CopyNotes({ here, notes }: { here: NotesHere; notes: readonly DraftNote[] }) {
  const strings = t().marks
  const [copied, setCopied] = useState<boolean | null>(null)
  const field = useRef<HTMLTextAreaElement | null>(null)
  const text = notes.map((note, at) => `${at + 1}. ${where(note)}\n${note.text.trim()}`).join('\n\n')
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
    } catch {
      setCopied(false)
      setTimeout(() => field.current?.select())
    }
  }
  return html`<div class="notes-go">
    <button class="small-button" onClick=${() => void copy()}>${copied ? strings.copied : strings.copy}</button>
    ${
      // one has its own beside it
      notes.length > 1
        ? html`<button class="act" onClick=${() => notes.forEach(({ id }) => here.onRemove(id))}>
            ${strings.removeAll}
          </button>`
        : null
    }
    ${
      copied === false
        ? html`<span class="error" role="alert">${strings.notCopied}</span>
            <textarea class="own" rows="2" readonly ref=${field} aria-label=${strings.yours} value=${text}></textarea>`
        : null
    }
  </div>`
}

/** How notes that share it stand, in a few words: after their number. */
export function standText(here: NotesHere, { stand, notes }: NoteGroup): string {
  const strings = t().marks
  const { bot } = here.item
  if (stand.is === 'unsent') return strings.notSent
  if (stand.is === 'unknown') return strings.unknown
  if (stand.is === 'sent') return (stand.sending?.answer ? strings.sentWithAnswer : strings.sent)(bot, notes.length)
  if (stand.sending.answer) return strings.withAnswer
  return stand.is === 'waiting' ? strings.leaving : strings.sending
}

function NoteRow({ here, note, number, fixed }: { here: NotesHere; note: DraftNote; number: number; fixed: boolean }) {
  const strings = t().marks
  const row = useRef<HTMLLIElement | null>(null)
  const isOpen = here.editing === note.id && !fixed
  const end = () => {
    here.onEdit(null)
    if (!note.text.trim()) here.onRemove(note.id)
  }
  return html`<li ref=${row}>
    <b class=${`mark-n${fixed ? ' gone' : ''}`} aria-hidden="true">${number}</b>
    <span class="muted small note-where" title=${where(note)}>${where(note)}</span>
    ${
      isOpen
        ? html`<textarea
            class="own"
            rows="2"
            maxlength=${MAX_NOTE}
            aria-label=${strings.words(number)}
            data-field=${noteField(note.id)}
            value=${note.text}
            onInput=${(event: Event) => here.onPut({ ...note, text: (event.target as HTMLTextAreaElement).value })}
            onKeyDown=${(event: KeyboardEvent) => {
              event.stopPropagation()
              if (event.isComposing || !(event.key === 'Escape' || (event.key === 'Enter' && !event.shiftKey))) return
              event.preventDefault()
              end()
              // the next keys are for nothing: a digit would answer the question
              keepKeysQuiet()
              setTimeout(() => row.current?.querySelector('button')?.focus({ preventScroll: true }))
            }}
          ></textarea>`
        : html`<span class="note-text" title=${note.text}>${note.text}</span>`
    }
    ${
      fixed
        ? null
        : html`<span class="note-row-acts"
            >${
              here.closed
                ? null
                : html`<button
                    class="act"
                    aria-label=${strings.changeNote(number)}
                    onClick=${() => (isOpen ? end() : openField(here, note.id))}
                  >
                    ${isOpen ? strings.done : strings.change}
                  </button>`
            }<button class="act" aria-label=${strings.removeNote(number)} onClick=${() => here.onRemove(note.id)}>
              ${strings.remove}
            </button></span
          >`
    }
  </li>`
}
function openField({ onEdit }: NotesHere, id: string): void {
  onEdit(id)
  setTimeout(() =>
    document.querySelector<HTMLElement>(`[data-field="${CSS.escape(noteField(id))}"]`)?.focus({ preventScroll: true })
  )
}

/** The notes on one question, in a part for each thing that became of them. */
function NoteParts({
  here,
  notes,
  title,
  withAnswer,
  resting
}: {
  here: NotesHere
  notes: readonly DraftNote[]
  /** What is said of them in place of their number and how they stand, while they are not sent. */
  title?: { count: string; stands: string }
  withAnswer: boolean | null
  resting: boolean
}) {
  const shown = notes.filter(({ id, text }) => text.trim() || id === here.editing)
  return groupsOf(shown, here.sendings).map((group) => {
    const isUnsent = group.stand.is === 'unsent'
    const head =
      isUnsent && title ? title : { count: t().marks.count(group.notes.length), stands: standText(here, group) }
    return html`<section
      key=${group.key}
      class=${`notes${isUnsent && withAnswer !== null ? '' : ' old'}`}
      aria-label=${t().marks.yours}
    >
      <p class="notes-h"><b>${head.count}</b> <span class="muted">${head.stands}</span></p>
      <ol>
        ${group.notes.map(
          (note, at) =>
            html`<${NoteRow} key=${note.id} here=${here} note=${note} number=${at + 1} fixed=${!isUnsent} />`
        )}
      </ol>
      <${GroupActs} here=${here} group=${group} withAnswer=${withAnswer} resting=${resting} />
    </section>`
  })
}

/** The notes on a question of the card, under what explains it; nothing where there are none. */
export function NotesUnder({
  here,
  question,
  withAnswer = true,
  resting = false
}: {
  here: NotesHere
  question: Note['question']
  /** The question can be answered here, which takes them along. */
  withAnswer?: boolean
  resting?: boolean
}) {
  const own = here.notes.filter((note) => isSameQuestion(note.question, question))
  return own.length
    ? html`<${NoteParts} here=${here} notes=${own} withAnswer=${withAnswer} resting=${resting} />`
    : null
}

/**
 * What else there is to say of the item's notes: those on questions the card does not ask, each with its version, and
 * that they could not be saved or read. `pictures`: it has some that could be marked.
 */
export function NotesBeside({
  here,
  asked,
  next = null,
  pictures = false,
  resting = false
}: {
  here: NotesHere
  asked: readonly Note['question'][]
  /** What the bot asks by now, while the card still shows what it asked before. */
  next?: string | null
  pictures?: boolean
  resting?: boolean
}) {
  const strings = t().marks
  const { bot } = here.item
  const line =
    here.state === 'unsaved' ? strings.unsaved : here.state === 'unreadable' && pictures ? strings.unreadable : null
  return html`${here.said ? html`<p class="note error" role="alert">${here.said}</p>` : null}${
    line ? html`<p class="note error" role="status">${line}</p>` : null
  }${elsewhere(here.notes, asked).map(({ question, notes }) => {
    const count = groupsOf(notes, here.sendings)[0]!.notes.length
    const isNew = question.id === next
    const isOver = !isNew && here.asks !== null && here.asks !== question.id
    const title = here.closed
      ? { count: strings.count(count), stands: cut(plainText(question.text)) }
      : isNew
        ? { count: strings.onNew(count), stands: strings.notSent }
        : isOver
          ? { count: strings.earlier(count, attached(notes)), stands: strings.askedAgain(bot) }
          : undefined
    return html`<div key=${`${question.id} ${question.text}`} title=${plainText(question.text)}>
      <${NoteParts} here=${here} notes=${notes} title=${title} withAnswer=${isOver ? null : false} resting=${resting} />
    </div>`
  })}`
}

/** The notes not sent of items that are closed since, which have no card any more: one line, unfolded by a press. */
export function ClosedNotes({ items }: { items: readonly { here: NotesHere; title: string | null }[] }) {
  const [open, setOpen] = useState(false)
  const strings = t().marks
  if (!items.length) return null
  const count = items.reduce((sum, { here }) => sum + here.notes.length, 0)
  return html`<section class="closed-notes">
    <button class="closed-notes-head" aria-expanded=${open} onClick=${() => setOpen(!open)}>
      <span class="chevron">›</span>${strings.closedItems(count, items.length)}
    </button>
    ${
      open
        ? items.map(
            ({ here, title }) =>
              html`<div key=${itemKey(here.item)}>
                <p class="closed-notes-item">
                  <span class="tabular muted">${here.item.number}</span> <span class="muted">${here.item.bot}</span>
                  <b>${title ?? ''}</b>
                </p>
                <${NotesBeside} here=${here} asked=${[]} />
              </div>`
          )
        : null
    }
  </section>`
}
