// The notes on pictures on their way to their bots. Each step is stored before it is taken, so that a restart knows
// what left: a note leaves once, and when it can't be told whether it did, only the person sends it again.
import { fits, isNote, type Note } from '../notes.ts'
import { clean, type RawShow } from '../detail.ts'
import { t, type NotesStand } from '../i18n.ts'
import { attachedAt } from '../pictures.ts'
import { clock } from '../stall.ts'
import type { ItemAt, NoteRequest, NoteSending, NotesPressed } from '../protocol.ts'

const px = Math.round

/** The notes as their bot reads them: by picture, in the order and with the numbers they have on screen. */
export function notesTold(notes: readonly Note[], events: RawShow['events'], now: number): string {
  const words = t().notes
  const files = [...new Set(notes.map(({ file }) => file.id))]
  return files
    .map((id) => {
      const own = notes.filter(({ file }) => file.id === id)
      const { file, size } = own[0]!
      const { at, newer } = attachedAt(events, file)
      const said = (time: number | null) => (time === null ? null : clock(time, now))
      return [
        words.on(clean(file.name), px(size.w), px(size.h), said(at), said(newer)),
        ...own.map((note) => {
          const { x, y, w, h } = note.place
          const where = w && h ? words.box(px(x), px(y), px(w), px(h)) : words.at(px(x), px(y))
          // indented, so that no line of a note reads as the next one
          return `${notes.indexOf(note) + 1}. ${where}\n   ${clean(note.text).replace(/\n/g, '\n   ')}`
        })
      ].join('\n')
    })
    .join('\n\n')
}

/**
 * The mail of notes that go by themselves, which says how their question stands by now, or why none is sent: the item
 * is closed or another bot's. `answer` is what this panel sent last on the item.
 */
export function noteMail(
  raw: RawShow,
  { number, bot, question }: Pick<NoteSending, 'number' | 'bot' | 'question'>,
  notes: readonly Note[],
  answer: { question: string; open?: string[] } | null,
  now: number
): { subject: string; body: string } | { refused: string } {
  const item = raw.item as (RawShow['item'] & { title?: unknown; owner?: { name?: unknown } | null }) | undefined
  const words = t().notes
  if (!item || item.owner?.name !== bot || item.status === 'done' || item.status === 'canceled')
    return { refused: words.gone(bot) }
  const asks = item.status === 'needs_you' ? item.question?.eventId : undefined
  const isAnswered = answer?.question === question.id && !answer.open?.includes(question.text)
  const stands: NotesStand = isAnswered
    ? 'answered'
    : asks === question.id
      ? 'open'
      : typeof asks === 'string'
        ? 'replaced'
        : 'over'
  const title = typeof item.title === 'string' ? clean(item.title) : ''
  return {
    subject: words.subject(number),
    body: words.body(number, title, clean(question.text), stands, notesTold(notes, raw.events, now))
  }
}

const KEY = 'notesSent'
/** Of the sendings that are over, this many are remembered: a panel drops a note once it read that it was sent. */
const MAX_OVER = 100

/** A sending as it is stored: with its notes for as long as they wait, since the panel may be gone by then. */
type Kept = NoteSending & { held?: Note[] }

const STATES: readonly unknown[] = ['waiting', 'sending', 'sent', 'unknown', 'refused'] satisfies NoteSending['state'][]
const isText = (value: unknown): value is string => typeof value === 'string'
const isKept = (value: unknown): value is Kept => {
  const one = value as Partial<Kept> | null
  return (
    !!one &&
    isText(one.id) &&
    isText(one.bot) &&
    typeof one.number === 'number' &&
    isText(one.question?.id) &&
    isText(one.question.text) &&
    Array.isArray(one.notes) &&
    one.notes.every(isText) &&
    STATES.includes(one.state) &&
    typeof one.at === 'number' &&
    (one.state !== 'waiting' || (Array.isArray(one.held) && one.held.every(isNote)))
  )
}

export type NoteDesk = {
  store: { get(key: string): Promise<unknown>; set(key: string, value: never): Promise<unknown> }
  /** How long they can be taken back. */
  undoMs: number
  /** Runs what is sent on an item after what was sent on it before. */
  inTurn: (item: ItemAt, run: () => Promise<void>) => Promise<void>
  /** Why nothing can be sent on the item right now, or null. */
  blocked: (item: ItemAt) => string | null
  /** Reads the item as it is now, and gives the mail to send, or why none is. */
  prepare: (
    sending: NoteSending,
    notes: readonly Note[]
  ) => Promise<{ refused: string } | { send: () => Promise<void> }>
  /** What `told` gives changed. */
  changed: () => void
  log: (line: string) => void
}

export function noteSender({ store, undoMs, inTurn, blocked, prepare, changed, log }: NoteDesk) {
  let all: Kept[] = []
  let reading: Promise<void> | null = null
  let saving: Promise<unknown> = Promise.resolve()

  /** Replaces the list, here at once and then in the store; fails when that does not take it. */
  function save(next: Kept[]): Promise<void> {
    const over = next.filter(({ state }) => state === 'sent' || state === 'refused')
    const old = new Set(over.slice(0, Math.max(0, over.length - MAX_OVER)))
    all = next.filter((one) => !old.has(one))
    const written = all
    const saved = saving.then(async () => void (await store.set(KEY, written as never)))
    saving = saved.catch(() => undefined)
    return saved
  }
  const saveOrLog = (next: Kept[]) =>
    save(next).catch((error: unknown) => log(`notes on their way not stored: ${(error as Error).message}`))

  const put = (sending: Kept) => all.map((one) => (one.id === sending.id ? sending : one))
  const without = (id: string) => all.filter((one) => one.id !== id)
  const stateOf = (id: string) => all.find((one) => one.id === id)?.state
  /** Those of the notes that did not leave and are not about to. */
  const free = (notes: readonly Note[], again: boolean) => {
    const taken = new Set(
      all.flatMap((one) => (one.state === 'refused' || (again && one.state === 'unknown') ? [] : one.notes))
    )
    return notes.filter(({ id }) => !taken.has(id))
  }
  /** The list as these notes leave anew: what was said of them before is over. */
  const lessThese = (sending: Kept, before: NoteSending['state']) =>
    all.flatMap((one) => {
      if (one.id === sending.id || one.state !== before) return [one]
      const notes = one.notes.filter((id) => !sending.notes.includes(id))
      return notes.length ? [{ ...one, notes }] : []
    })

  async function leave(id: string): Promise<void> {
    const waiting = all.find((one) => one.id === id)
    if (waiting?.state !== 'waiting') return
    const { held = [], ...sending } = waiting
    const over = async (state: 'sent' | 'unknown' | 'refused', reason?: string) => {
      await saveOrLog(put({ ...sending, state, at: Date.now(), ...(reason === undefined ? {} : { reason }) }))
      changed()
    }
    const mail = await prepare(sending, held).catch((error: unknown) => ({ refused: (error as Error).message }))
    // taken back while the item was read
    if (stateOf(id) !== 'waiting') return
    if ('refused' in mail) return over('refused', mail.refused)
    const doubted = all.filter(
      (one) => one.state === 'unknown' && one.notes.some((note) => sending.notes.includes(note))
    )
    try {
      all = lessThese(waiting, 'unknown')
      await save(put({ ...sending, state: 'sending', at: Date.now() }))
    } catch {
      // those sent before stay as much in doubt as they were
      all = [...doubted, ...all.filter(({ id }) => !doubted.some((one) => one.id === id))]
      return over('refused', t().notes.notSaved)
    }
    changed()
    await mail.send().then(
      () => over('sent'),
      (error: unknown) => {
        log(`notes on item ${sending.number} may not have left: ${(error as Error).message}`)
        return over('unknown')
      }
    )
  }
  const schedule = ({ id, bot, number, server, at }: Kept) =>
    void setTimeout(
      () => void inTurn({ bot, number, server }, () => leave(id)).catch((error: unknown) => log(String(error))),
      Math.max(0, at - Date.now())
    )

  /** Reads what an earlier run left, once: what waited goes on, and what was on its way may have arrived or not. */
  function ready(): Promise<void> {
    reading ??= store.get(KEY).then(
      (stored) => {
        all = (Array.isArray(stored) ? stored.filter(isKept) : []).map((one) =>
          one.state === 'sending' ? { ...one, state: 'unknown' as const } : one
        )
        all.filter(({ state }) => state === 'waiting').forEach(schedule)
      },
      (error: unknown) => {
        reading = null
        throw error
      }
    )
    return reading
  }

  /** The notes of a request that can be sent, or why none can. */
  function toSend({ question, notes, again = false }: NoteRequest): Note[] | string {
    const given = (Array.isArray(notes) ? notes : []).filter(
      (one) => isNote(one) && one.text.trim() && one.question.id === question.id
    )
    if (!given.length) return t().notes.none
    if (!fits(given)) return t().notes.tooMany
    const left = free(given, again)
    return left.length ? left : t().notes.alreadySent
  }
  const sendingOf = ({ id, bot, number, server, question }: NoteRequest, notes: Note[]) => ({
    id,
    bot,
    number,
    ...(server === undefined ? {} : { server }),
    question,
    notes: notes.map((one) => one.id)
  })

  return {
    /** Goes on with what an earlier run left. */
    start: async () => {
      await ready()
      if (all.length) changed()
    },

    /** Lets the notes leave after the time to take them back, by themselves. */
    async press(request: NoteRequest): Promise<NotesPressed> {
      try {
        await ready()
      } catch {
        return { taken: false, reason: t().notes.notSaved }
      }
      const same = all.find(({ id }) => id === request.id)
      if (same) return { taken: true, leavesAt: same.at }
      const notes = toSend(request)
      if (typeof notes === 'string') return { taken: false, reason: notes }
      // in the same step as they are put on the list: a merge either sees them or keeps them out
      const reason = blocked(request)
      if (reason !== null) return { taken: false, reason }
      const at = Date.now() + undoMs
      const sending: Kept = { ...sendingOf(request, notes), state: 'waiting', at, held: notes }
      try {
        await save([...lessThese(sending, 'refused'), sending])
      } catch {
        all = without(sending.id)
        return { taken: false, reason: t().notes.notSaved }
      }
      // taken back before it was stored
      if (stateOf(sending.id) === 'waiting') schedule(sending)
      changed()
      return { taken: true, leavesAt: at }
    },

    /** Takes back what has not left. */
    async undo(id: string): Promise<{ undone: boolean }> {
      if (stateOf(id) !== 'waiting') return { undone: false }
      await saveOrLog(without(id))
      changed()
      return { undone: true }
    },

    /** The person says that notes arrived of which it was not known: nothing is sent. */
    async arrived(id: string): Promise<{ settled: boolean }> {
      const one = all.find((each) => each.id === id)
      if (one?.state !== 'unknown') return { settled: false }
      await saveOrLog(put({ ...one, state: 'sent' }))
      changed()
      return { settled: true }
    },

    /**
     * Those of the notes that can go with an answer: `begin` right before its mail leaves, which it must not when that
     * fails, and `end` with what became of it. An answer that does not get so far leaves them as they were.
     */
    async withAnswer(request: NoteRequest) {
      await ready().catch(() => {
        throw new Error(t().notes.notSaved)
      })
      const found = toSend(request)
      const notes = typeof found === 'string' ? [] : found
      const sending: Kept = { ...sendingOf(request, notes), state: 'sending', at: Date.now(), answer: true }
      let begun = false
      return {
        notes,
        async begin() {
          try {
            await save([...lessThese(sending, 'refused'), { ...sending, at: Date.now() }])
          } catch {
            all = without(sending.id)
            throw new Error(t().notes.notSaved)
          }
          begun = true
        },
        async end(state: 'sent' | 'unknown') {
          if (!begun) return
          await saveOrLog(put({ ...sending, state, at: Date.now() }))
        }
      }
    },

    /** Notes on the item wait or are on their way, or went since then. */
    leftSince: ({ bot, number }: Pick<ItemAt, 'bot' | 'number'>, since: number): boolean =>
      all.some(
        (one) =>
          one.bot === bot &&
          one.number === number &&
          one.state !== 'refused' &&
          (one.state === 'waiting' || one.state === 'sending' || one.at >= since)
      ),

    /** What the board tells of them, less their words. */
    told: (): NoteSending[] => all.map(({ held: _, ...one }) => one)
  }
}
