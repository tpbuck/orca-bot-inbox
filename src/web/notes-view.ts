// The notes a person put on the pictures of a question, as its card lists them: what goes with the answer, what can go
// by itself, what became of those that went. None ever counts as an answer.
import { html, useRef, useState } from '../vendor/preact.mjs'
import { plainText } from '../detail'
import { t } from '../i18n'
import { itemKey } from '../items'
import { claimText, MAX_NOTE, type Note, type Place } from '../notes'
import type { Picture } from '../pictures'
import type { NoteSending } from '../protocol'
import { clock } from '../stall'
import { isAgain, keepsKeyboard } from './at-hand'
import type { DraftNote } from './draft-notes'
import { keepKeysQuiet } from './keyboard'
import { changes, onlyOnce, removes, restores } from './notes-keyboard'
import { elsewhere, groupsOf, isSameQuestion, standOf, type NoteGroup } from './notes-state'
import type { PicturesOf } from './pictures-view'
import type { NotesState } from './stored-notes'
import { cut } from './told-view'

/** The notes of one item, what became of them, and what can be done with them. */
export type NotesHere = {
  item: PicturesOf
  notes: readonly DraftNote[]
  /** These and the ones removed just now, which can be taken back, each in its place. */
  all: readonly DraftNote[]
  /** All that was sent of them, those pressed just now too, before the board tells. */
  sendings: readonly NoteSending[]
  state: NotesState
  /** Why a note stayed, by its id, as the worker said it. */
  why: Readonly<Record<string, string>>
  /** What came of an Undo that could not simply take them back. */
  said: string | null
  /** The event of what the item asks now, as the board has it. */
  asks: string | null
  /** The event of what it asked last, answered or not; null when that is not known. */
  last: string | null
  /** The item is closed: nothing can be sent on it. */
  closed: boolean
  /** The note being changed on the card. */
  editing: string | null
  onEdit: (id: string | null) => void
  onPut: (note: DraftNote) => void
  /** Takes notes away, which `onRestore` takes back for a few seconds. */
  onRemove: (ids: readonly string[]) => void
  onRestore: (ids: readonly string[]) => void
  /** Sends them by themselves; `again` for those of which it is not known whether they arrived. */
  onSend: (notes: readonly DraftNote[], again?: boolean) => void
  onUndo: (sending: string) => void
  onArrived: (sending: string) => void
  /** Opens one of the pictures large, to mark it for that question. */
  onLarge: (pictures: readonly Picture[], id: string, question: Note['question'] | null) => void
}

/** Its bot has asked something else since, which may be answered already. */
export const isPast = ({ last }: NotesHere, { id }: Note['question']): boolean => last !== null && last !== id

/** The name of a note's field: drawn anew elsewhere it is the same one, and the keyboard goes on there. */
export const noteField = (id: string) => `note ${id}`

const px = Math.round
export const placeText = ({ x, y, w, h }: Place): string =>
  w && h ? t().notes.box(px(x), px(y), px(w), px(h)) : t().notes.at(px(x), px(y))
/** The file and the place: what the page calls it, in its words, or where it is. */
const where = ({ file, place, claim }: DraftNote) => {
  const what = claim && claimText(claim)
  const called = what ? [`${t().marks.calls(what)}${claim!.path ? ` ["${claim!.path}"]` : ''}`] : []
  const above = [
    ...(claim?.under ? [t().marks.under(claim.under)] : []),
    ...(claim?.count ? [t().marks.numbered(claim.count)] : [])
  ]
  return [file.name, ...(called.length || above.length ? [...above, ...called] : [placeText(place)])].join(', ')
}
/** What all of the notes have in common, or null. */
const shared = <T>(notes: readonly DraftNote[], of: (note: DraftNote) => T): T | null =>
  new Set(notes.map(of)).size === 1 ? of(notes[0]!) : null
/** When the picture of the notes was attached, as their bot is told it too. */
const attached = (notes: readonly DraftNote[]): string | null => {
  const at = shared(notes, ({ file }) => file.at)
  return at ? clock(at, Date.now()) : null
}

/** The question of notes, by which the keyboard finds what comes in the place of a button of theirs. */
export const notesOf = ({ item }: NotesHere, { id, text }: Note['question']) =>
  JSON.stringify([itemKey(item), id, text])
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
          ${t().marks.stays(notes.flatMap(({ number }, at) => (refused[at] === reason ? [number] : [])).join(', '), reason)}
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
  resting = false,
  brief = false
}: {
  here: NotesHere
  group: NoteGroup
  /** They would go with an answer: null when they are on a question that is over. */
  withAnswer: boolean | null
  /** A merge of the item runs: nothing leaves meanwhile. */
  resting?: boolean
  /** Said around it already: which picture it is, and how its question stands. */
  brief?: boolean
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
            data-notes-do="send"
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
                data-notes-do="again"
                disabled=${resting}
                onClick=${() => here.onSend(notes, true)}
              >
                ${strings.sendAgain}
              </button>`
        }<button
          class="small-button"
          data-aimed="notes arrived"
          data-notes-do="arrived"
          onClick=${() => here.onArrived(stand.sending.id)}
        >
          ${strings.arrived}</button
        >${here.closed ? null : html`<span class="muted">${strings.twice(bot)}</span>`}`
    )
  // with an answer, the line of that has the Undo of both
  if (here.closed || stand.sending?.answer) return null
  const isWaiting = stand.is === 'waiting'
  if (brief && !isWaiting) return null
  const isOver = isPast(here, notes[0]!.question)
  const name = shared(notes, ({ file }) => file.name)
  // the same words in the same room once their Undo is over: the answers under them stay where they are
  return wrap(
    html`${
        brief
          ? null
          : html`<span class="notes-on" role="status"
              >${name === null ? null : `${strings.on(name, attached(notes))} `}${
                isOver ? html`<b>${strings.askedSince(bot)}</b>` : here.asks === null ? null : strings.staysOpen
              }</span
            >`
      }<button
        class=${`small-button take-back${isWaiting ? '' : ' over'}`}
        data-aimed="undo notes"
        data-notes-do="undo"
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
  const text = notes.map((note) => `${note.number}. ${where(note)}\n${note.text.trim()}`).join('\n\n')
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
        ? html`<button
            class="act"
            data-aimed="remove notes"
            data-notes-do="remove all"
            onClick=${() => here.onRemove(notes.map(({ id }) => id))}
          >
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

/** A note removed just now: in its place, so that nothing moves until it can't be taken back. */
function RemovedRow({ here, note }: { here: NotesHere; note: DraftNote }) {
  const strings = t().marks
  return html`<li class="removed">
    <b class="mark-n gone" aria-hidden="true">${note.number}</b>
    <span class="muted small note-where" role="status">${strings.removed(1)}</span>
    <span class="note-text">${note.text}</span>
    <span class="note-row-acts"
      ><button
        class="act"
        data-aimed=${restores(note.id)}
        data-notes-do=${restores(note.id)}
        aria-label=${strings.undoRemove(note.number)}
        onClick=${() => here.onRestore([note.id])}
      >
        ${strings.undo}
      </button></span
    >
  </li>`
}

function NoteRow({
  here,
  note,
  fixed,
  onSend
}: {
  here: NotesHere
  note: DraftNote
  fixed: boolean
  /** Sends it with those that are on its question. */
  onSend: () => void
}) {
  const { number } = note
  const strings = t().marks
  const row = useRef<HTMLLIElement | null>(null)
  const isOpen = here.editing === note.id && !fixed
  const end = () => {
    here.onEdit(null)
    if (!note.text.trim()) here.onRemove([note.id])
  }
  return html`<li ref=${row} onMouseDown=${isOpen ? keepsKeyboard : undefined}>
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
              const isSend = event.key === 'Enter' && (event.metaKey || event.ctrlKey)
              const isEnd = event.key === 'Escape' || (event.key === 'Enter' && !event.shiftKey)
              if (event.isComposing || !(isEnd || isSend)) return
              event.preventDefault()
              end()
              if (isSend) onSend()
              // the next keys are for nothing: a digit would answer the question
              keepKeysQuiet()
              setTimeout(() => {
                const next = row.current?.querySelector('button')
                // sent with its words, the row has none: the keyboard is for what takes them back
                const undo = row.current?.closest('.notes')?.querySelector<HTMLElement>('[data-notes-do="undo"]')
                ;(next ?? undo)?.focus({ preventScroll: true })
              })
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
                    data-notes-do=${changes(note.id)}
                    aria-label=${strings.changeNote(number)}
                    onClick=${(event: MouseEvent) => {
                      // the second press of a double one is on what the first put there
                      if (isAgain(event)) return
                      if (isOpen) end()
                      else openField(here, note.id)
                    }}
                  >
                    ${isOpen ? strings.done : strings.change}
                  </button>`
            }<button
              class="act"
              data-aimed=${removes(note.id)}
              data-notes-do=${removes(note.id)}
              aria-label=${strings.removeNote(number)}
              onClick=${() => here.onRemove([note.id])}
            >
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
  return groupsOf(shown, here.sendings).map((all) => {
    const isKept = (note: DraftNote) => here.notes.some(({ id }) => id === note.id)
    const group = { ...all, notes: all.notes.filter(isKept) }
    const isUnsent = group.stand.is === 'unsent'
    const count = group.notes.length
    const head = isUnsent && title ? title : { count: t().marks.count(count), stands: standText(here, group) }
    return html`<section
      key=${group.key}
      class=${`notes${isUnsent && withAnswer !== null ? '' : ' old'}`}
      aria-label=${t().marks.yours}
      tabindex="-1"
      data-notes-of=${notesOf(here, all.notes[0]!.question)}
      data-notes-do="part"
      onKeyDown=${onlyOnce}
    >
      ${count ? html`<p class="notes-h"><b>${head.count}</b> <span class="muted">${head.stands}</span></p>` : null}
      <ol>
        ${all.notes.map((note) =>
          isKept(note)
            ? html`<${NoteRow}
                key=${note.id}
                here=${here}
                note=${note}
                fixed=${!isUnsent}
                onSend=${() => here.closed || resting || here.onSend(group.notes.filter(({ text }) => text.trim()))}
              />`
            : html`<${RemovedRow} key=${`removed ${note.id}`} here=${here} note=${note} />`
        )}
      </ol>
      ${
        count
          ? html`<${GroupActs} here=${here} group=${group} withAnswer=${withAnswer} resting=${resting} />`
          : here.closed && all.notes.length > 1
            ? html`<${RestoreAll} here=${here} notes=${all.notes} />`
            : null
      }
    </section>`
  })
}

/** Takes back notes removed just now, which are no more in their place, or are many. */
export function RestoreAll({ here, notes }: { here: NotesHere; notes: readonly DraftNote[] }) {
  const strings = t().marks
  return html`<div class="notes-go" data-asked=${JSON.stringify(notes.map(({ id }) => id))}>
    <span class="muted" role="status"
      >${notes.length === 1 ? `${strings.note(notes[0]!.number)}: ` : null}${strings.removed(notes.length)}</span
    ><button
      class="small-button take-back"
      data-aimed="restore notes"
      data-notes-do="restore all"
      aria-label=${notes.length === 1 ? strings.undoRemove(notes[0]!.number) : strings.undoRemoveAll(notes.length)}
      onClick=${() => here.onRestore(notes.map(({ id }) => id))}
    >
      ${strings.undo}
    </button>
  </div>`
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
  const own = here.all.filter((note) => isSameQuestion(note.question, question))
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
  }${elsewhere(here.all, asked).map(({ question, notes }) => {
    const count =
      groupsOf(
        notes.filter((note) => here.notes.includes(note)),
        here.sendings
      )[0]?.notes.length ?? 0
    const isNew = question.id === next
    const isOver = !isNew && isPast(here, question)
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
  const count = items.reduce((sum, { here }) => sum + here.all.length, 0)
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
