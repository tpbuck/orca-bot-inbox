// The notes on pictures as the whole panel holds them: kept in the drafts and the store (stored-notes.ts), locked from
// the press that sends them on, and what the worker said of each since. The views get them by item (notes-view.ts).
import { useEffect, useRef, useState } from '../vendor/preact.mjs'
import { t } from '../i18n'
import { asksForYou, itemKey, wasRead, type ItemKey } from '../items'
import { UNDO_MS, wordsOf } from '../notes'
import type { Board, NoteSending, NotesPressed, NotesWithAnswer } from '../protocol'
import type { DraftNote } from './draft-notes'
import type { Answer, Drafts } from './drafts'
import type { Large } from './marks-view'
import { asSent, goingWith, notesLeft, standOf, withPressed, type NotesLeft } from './notes-state'
import type { NotesHere } from './notes-view'
import type { PicturesOf } from './pictures-view'
import { useStoredNotes } from './stored-notes'
import { cut, type Undo } from './told-view'

/** The id here of notes that wait with an answer: the worker gives them another once it leaves. */
const withAnswerTo = (key: ItemKey) => `answer ${key}`
/** How often a press is made again, under its one id, while the worker does not answer, and after how long. */
const PRESS_TRIES = 3
const PRESS_AGAIN_MS = 1_000

const whyOf = (failure: unknown) => (failure instanceof Error ? failure.message : String(failure))

/** The title of an item, open or closed; empty when the board knows it no more. */
const titleOf = (board: Board | null, key: ItemKey): string =>
  [...(board?.items ?? []), ...(board?.closed ?? []), ...(board?.threads ?? []).flatMap(({ items }) => items)].find(
    (one) => itemKey(one) === key
  )?.title ?? ''

export function useNotes({
  board,
  setBoard,
  drafts,
  setDrafts,
  tell,
  untell,
  onLarge
}: {
  board: Board | null
  setBoard: (board: Board) => void
  drafts: Drafts
  setDrafts: (change: (all: Drafts) => Drafts) => void
  /** Says it over the panel. That notes leave, with their Undo, is left to their card while that is in sight. */
  tell: (key: ItemKey, text: string, undo?: Undo) => void
  untell: (key: ItemKey) => void
  onLarge: (large: Large) => void
}) {
  /** Those pressed here, alone or with an answer, until the board tells of them. The ref knows of a press at once. */
  const [pressed, setPressed] = useState<NoteSending[]>([])
  const pressedNow = useRef(pressed)
  const change = (next: (all: NoteSending[]) => NoteSending[]) =>
    setPressed((pressedNow.current = next(pressedNow.current)))
  const unpress = (id: string) => change((all) => all.filter((one) => one.id !== id))
  const sendings = withPressed(board?.sendings ?? [], pressed)
  const sendingsNow = () => withPressed(board?.sendings ?? [], pressedNow.current)
  const stored = useStoredNotes(drafts, setDrafts, sendings)

  /** What is said of notes of the item over the panel, by its number and title. */
  const sayOf = (key: ItemKey, number: number, words: string) => `${number}, ${cut(titleOf(board, key))}: ${words}`
  // a card shows notes that were sent until its bot asks something else: when it does so first, this says they went
  const followed = useRef(new Set<string>())
  useEffect(() => {
    for (const { id, state, number, bot, question, notes } of board?.sendings ?? []) {
      if (!followed.current.has(id) || state === 'waiting' || state === 'sending') continue
      followed.current.delete(id)
      const key = itemKey({ bot, number })
      const asked = board!.items.find((one) => itemKey(one) === key)?.questionId
      if (state === 'sent' && asked !== question.id) tell(key, sayOf(key, number, t().marks.left(notes.length, bot)))
    }
  }, [board?.sendings])

  const [editing, setEditing] = useState<string | null>(null)
  /** Why notes stayed, by their id, and by item what came of an Undo that did not just take them back. */
  const [why, setWhy] = useState<Record<string, string>>({})
  const [said, setSaid] = useState<Record<ItemKey, string>>({})
  const say = (key: ItemKey, words: string | null) =>
    setSaid(({ [key]: _, ...others }) => (words === null ? others : { ...others, [key]: words }))
  const setStayed = (ids: readonly string[], stayed: readonly { id: string; reason: string }[] = []) =>
    setWhy((all) => ({
      ...Object.fromEntries(Object.entries(all).filter(([id]) => !ids.includes(id))),
      ...Object.fromEntries(stayed.map(({ id, reason }) => [id, reason]))
    }))

  /** Those removed here while that can be taken back, each with its press: they are kept till then, and count for nothing. */
  const [removed, setRemoved] = useState<ReadonlyMap<string, object>>(new Map())
  const removedNow = useRef(removed)
  const nowRemoved = (next: Iterable<readonly [string, object]>) => setRemoved((removedNow.current = new Map(next)))
  const allOf = (key: ItemKey): DraftNote[] => drafts[key]?.notes ?? []
  const of = (key: ItemKey): DraftNote[] => allOf(key).filter(({ id }) => !removed.has(id))
  const latest = useRef(stored)
  latest.current = stored
  const restore = (ids: readonly string[]) => nowRemoved([...removedNow.current].filter(([id]) => !ids.includes(id)))
  function remove(key: ItemKey, number: number, ids: readonly string[]): void {
    const now = sendingsNow()
    const own = allOf(key).filter(
      (note) => ids.includes(note.id) && !removedNow.current.has(note.id) && standOf(note, now).is === 'unsent'
    )
    setStayed(own.map(({ id }) => id))
    // one without words has nothing to take back
    own.filter(({ text }) => !text.trim()).forEach(({ id }) => stored.remove(key, id))
    const written = own.filter(({ text }) => text.trim())
    if (!written.length) return
    const press = {}
    nowRemoved([...removedNow.current, ...written.map(({ id }) => [id, press] as const)])
    const { marks } = t()
    tell(key, sayOf(key, number, marks.removed(written.length)), {
      label: written.length === 1 ? marks.undoRemove(written[0]!.number) : marks.undoRemoveAll(written.length),
      act: () => {
        untell(key)
        restore(written.map(({ id }) => id))
      }
    })
    setTimeout(() => {
      const gone = written.map(({ id }) => id).filter((id) => removedNow.current.get(id) === press)
      gone.forEach((id) => latest.current.remove(key, id))
      restore(gone)
    }, UNDO_MS)
  }
  const left = (key: ItemKey): NotesLeft => notesLeft(of(key), sendingsNow())
  const isClosed = (item: Pick<PicturesOf, 'bot' | 'number'>) =>
    !!board && !board.items.some((one) => itemKey(one) === itemKey(item)) && wasRead(board, item.bot)

  /** From now on the board tells of that press. */
  async function askBoard(id: string): Promise<void> {
    try {
      setBoard(await orca.plugin.request('board.latest'))
      unpress(id)
    } catch {
      // the next board tells it
    }
  }

  /** Sends the notes, all on one question, by themselves; those the worker does not take stay, with its reason. */
  async function send(item: PicturesOf, notes: readonly DraftNote[], again = false): Promise<void> {
    const key = itemKey(item)
    const ids = notes.map(({ id }) => id)
    const { number, bot, server } = item
    const now = sendingsNow()
    // pressed twice before the card was drawn again
    if (!notes.length || notes.some((note) => standOf(note, now).is !== (again ? 'unknown' : 'unsent'))) return
    const id = crypto.randomUUID()
    const { question } = notes[0]!
    say(key, null)
    setStayed(ids)
    const at = Date.now() + UNDO_MS
    change((all) => [
      ...all,
      { id, number, bot, server, question, notes: ids, words: wordsOf(notes), state: 'waiting', at }
    ])
    const input = { id, number, bot, server, question, notes: notes.map(asSent), ...(again ? { again } : {}) }
    // the worker may have taken it before its answer was lost: the same press again is still one
    const press = async (tries: number): Promise<NotesPressed> => {
      try {
        return await orca.plugin.request('item.notes', input)
      } catch (failure) {
        if (tries <= 1) throw failure
        await new Promise((done) => setTimeout(done, PRESS_AGAIN_MS))
        return press(tries - 1)
      }
    }
    const allStay = (reason: string) =>
      setStayed(
        ids,
        ids.map((one) => ({ id: one, reason }))
      )
    try {
      const answer = await press(PRESS_TRIES)
      if (!answer.taken) {
        allStay(answer.reason)
        // they may have gone with a press whose answer was lost
        await askBoard(id)
        return unpress(id)
      }
      setStayed(ids, answer.stayed)
      const went = ids.length - answer.stayed.length
      followed.current.add(id)
      tell(key, sayOf(key, number, t().marks.leaves(went)), {
        label: t().marks.undoLabel(went),
        act: () => void undo(key, id)
      })
      await askBoard(id)
    } catch (failure) {
      allStay(whyOf(failure))
      await askBoard(id)
      unpress(id)
    }
  }
  async function undo(key: ItemKey, id: string): Promise<void> {
    untell(key)
    try {
      const { undone, reason } = await orca.plugin.request('item.notes.undo', { id })
      // with a reason they are held back, which is not stored yet; without one they have left
      say(key, undone ? null : (reason ?? t().marks.tooLate))
    } catch (failure) {
      say(key, whyOf(failure))
    }
    await askBoard(id)
  }
  async function arrived(key: ItemKey, id: string): Promise<void> {
    try {
      await orca.plugin.request('item.notes.arrived', { id })
      say(key, null)
    } catch (failure) {
      say(key, whyOf(failure))
    }
    await askBoard(id)
  }

  /** The notes of the item for the views, or `all` that count of them. */
  function here(item: PicturesOf, all: readonly DraftNote[] = allOf(itemKey(item))): NotesHere {
    const key = itemKey(item)
    const notes = all.filter(({ id }) => !removed.has(id))
    const { number, bot, server } = item
    const now = board?.items.find((one) => itemKey(one) === key)
    return {
      item: { number, bot, server },
      notes,
      all,
      sendings,
      state: stored.stateOf(key),
      why,
      said: said[key] ?? null,
      asks: now && asksForYou(now) ? now.questionId : null,
      last: now ? (now.questionId ?? now.yourAnswer?.asked ?? null) : null,
      closed: isClosed(item),
      editing,
      onEdit: setEditing,
      onPut: (note) => {
        if (pressedNow.current.some((one) => one.notes.includes(note.id))) return
        setStayed([note.id])
        stored.put(key, note)
      },
      onRemove: (ids) => remove(key, number, ids),
      onRestore: restore,
      onSend: (some, again) => void send(item, some, again),
      onUndo: (id) => void undo(key, id),
      onArrived: (id) => void arrived(key, id),
      onLarge: (pictures, id, question) => onLarge({ item: { number, bot, server }, pictures, id, question })
    }
  }

  return {
    reads: stored.reads,
    of,
    left,
    here,
    isClosed,
    /** The notes of closed items that are not known to have arrived: these items have no card. */
    ofClosed: () =>
      Object.keys(drafts).flatMap((key) => {
        const at = key.lastIndexOf('#')
        const item = { bot: key.slice(0, at), number: Number(key.slice(at + 1)), server: null }
        if (!allOf(key).length || !isClosed(item)) return []
        const notes = allOf(key).filter((note) => note.text.trim() && standOf(note, sendings).is !== 'sent')
        return notes.length ? [{ here: here(item, notes), title: titleOf(board, key) }] : []
      }),
    /** The notes that go with an answer, which locks them: for as long as it waits they share its Undo. */
    withAnswer: {
      begin(item: PicturesOf, answers: readonly Answer[], question: string | null): DraftNote[] {
        const key = itemKey(item)
        const names = answers.map((one) => one.question)
        const notes = goingWith(of(key), sendingsNow(), question, names)
        const ids = notes.map(({ id }) => id)
        say(key, null)
        setStayed(ids)
        unpress(withAnswerTo(key))
        if (!notes.length) return notes
        const { number, bot, server } = item
        const about = { number, bot, server, question: notes[0]!.question, notes: ids, words: wordsOf(notes) }
        const at = Date.now() + UNDO_MS
        change((all) => [...all, { ...about, id: withAnswerTo(key), state: 'waiting', at, answer: true }])
        return notes
      },
      leaves: (key: ItemKey) =>
        change((all) => all.map((one) => (one.id === withAnswerTo(key) ? { ...one, state: 'sending' } : one))),
      /** They stay as they were: the answer was taken back or refused. */
      stays: (key: ItemKey) => unpress(withAnswerTo(key)),
      /** What the worker says became of them, and no more than that. */
      left(key: ItemKey, { went, stayed }: NotesWithAnswer): void {
        change((all) =>
          all.flatMap((one) =>
            one.id !== withAnswerTo(key)
              ? [one]
              : went.length
                ? [{ ...one, state: 'sent' as const, notes: went, at: Date.now() }]
                : []
          )
        )
        setStayed([], stayed)
      }
    }
  }
}
