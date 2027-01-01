// The notes on pictures and pages on their way to their bots. Each step is stored before it is taken, so that a restart knows
// what left: a note leaves once, and when it can't be told whether it did, only the person sends it again.
import { filesOf } from '../files.ts'
import { claimText, fits, isNote, isToldAlike, MAX_NOTE, wordsMark, wordsOf, type Note } from '../notes.ts'
import { clean, phrase, withoutHidden, type RawShow } from '../detail.ts'
import { t, type NotesStand } from '../i18n.ts'
import { attachedAt } from '../pictures.ts'
import { clock } from '../stall.ts'
import type { ItemAt, NoteRequest, NoteSending, NotesPressed, NoteStayed, NotesWithAnswer } from '../protocol.ts'

const px = Math.round

/** The words of a note: every sign that starts a line does so here, and none turns the text around. */
const linesOf = (text: string) => clean(withoutHidden(text.replace(/\r\n?|[\u0085\u2028\u2029]/g, '\n')))

/**
 * The notes as their bot reads them: under the question they are about, then by picture, in the order and with the
 * numbers they have on screen. `about` gives the line over those of a question.
 */
export function notesTold(
  notes: readonly Note[],
  events: RawShow['events'],
  now: number,
  about: (question: Note['question']) => string = ({ text }) => t().notes.about(phrase(text), null)
): string {
  const words = t().notes
  const groups = (own: readonly Note[], by: (note: Note) => string) =>
    [...new Set(own.map(by))].map((value) => own.filter((note) => by(note) === value))
  const onPicture = (own: readonly Note[]) => {
    const { file, size } = own[0]!
    const { at, newer } = attachedAt(events, file, file.page ? filesOf : undefined)
    const said = (time: number | null) => (time === null ? null : clock(time, now))
    return [
      file.page
        ? words.onPage(
            phrase(file.name),
            px(size.w),
            said(at),
            said(newer),
            own.some(({ claim }) => claim && (claimText(claim) ?? claim.under ?? claim.count))
          )
        : words.on(phrase(file.name), px(size.w), px(size.h), said(at), said(newer)),
      ...own.map((note) => {
        const { x, y, w, h } = note.place
        const where = w && h ? words.box(px(x), px(y), px(w), px(h)) : words.at(px(x), px(y))
        const { claim } = note
        const what = claim && claimText(claim)
        // what the page offers nothing to tell apart by, the bot would take for one and the same
        const others = notes.filter(
          (one) => one.file.id === file.id && claim && one.claim && isToldAlike(claim, one.claim)
        )
        const called = [
          what ? words.claimed(what, claim!.path) : '',
          claim?.under ? words.under(claim.under) : '',
          claim?.count ? words.count(claim.count) : '',
          others.length ? words.differs(others.map(({ number }) => number).join(', ')) : ''
        ].join('')
        // indented, so that no line of a note reads as the next one
        return `${note.number}. ${where}${called}\n   ${linesOf(note.text).replace(/\n/g, '\n   ')}`
      })
    ].join('\n')
  }
  return groups(notes, ({ question }) => question.text)
    .map(
      (own) =>
        `${about(own[0]!.question)}\n${groups(own, ({ file, size }) =>
          file.page ? `${file.id} ${px(size.w)}` : file.id
        )
          .map(onPicture)
          .join('\n\n')}`
    )
    .join('\n\n')
}

/**
 * The mail of notes that go by themselves, which says how their questions stand by now, or why none is sent: the item
 * is closed or another bot's. `answer` is what this panel sent last on the item.
 */
export function noteMail(
  raw: RawShow,
  { number, bot, question: { id } }: Pick<NoteSending, 'number' | 'bot' | 'question'>,
  notes: readonly Note[],
  answer: { question: string; open?: string[] } | null,
  now: number
): { subject: string; body: string } | { refused: string } {
  const item = raw.item as (RawShow['item'] & { title?: unknown; owner?: { name?: unknown } | null }) | undefined
  const words = t().notes
  if (!item || item.owner?.name !== bot || item.status === 'done' || item.status === 'canceled')
    return { refused: words.gone(bot) }
  const asks = item.status === 'needs_you' ? item.question?.eventId : undefined
  const standsOf = ({ text }: Note['question']): NotesStand =>
    answer?.question === id && !answer.open?.includes(text) ? 'answered' : asks === id ? 'open' : 'over'
  const isOpen = notes.some(({ question }) => standsOf(question) === 'open')
  /** Another question waits, asked since or beside those of the notes: the bot is not to take them for its answer. */
  const isOtherOpen = !isOpen && typeof asks === 'string' && (answer?.question !== asks || !!answer.open?.length)
  const told = notesTold(notes, raw.events, now, (question) => words.about(phrase(question.text), standsOf(question)))
  const title = typeof item.title === 'string' ? phrase(item.title) : ''
  return { subject: words.subject(number), body: words.body(number, title, { isOpen, isOtherOpen }, told) }
}

const KEY = 'notesSent'
/** Of the sendings that are over, this many are remembered: a panel drops a note once it read that it was sent. */
const MAX_OVER = 100

/** A sending as it is stored: with its notes for as long as they wait, since the panel may be gone by then. */
type Kept = NoteSending & {
  held?: Note[]
  /** The person sends them although they may have arrived. */
  again?: true
}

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
    !!one.words &&
    typeof one.words === 'object' &&
    STATES.includes(one.state) &&
    typeof one.at === 'number' &&
    (one.state !== 'waiting' || (Array.isArray(one.held) && one.held.every(isNote)))
  )
}

export type NoteDesk = {
  store: { get(key: string): Promise<unknown>; set(key: string, value: never): Promise<unknown> }
  /** How long they can be taken back. */
  undoMs: number
  /** After this long a save or a read that failed is tried again. */
  retryMs?: number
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

const RETRY_MS = 1_000
/** Notes pressed longer ago than this do not go, as after a restart or a sleep: what they say may be over. */
const MAX_LATE_MS = 10 * 60_000

export function noteSender({ store, undoMs, retryMs = RETRY_MS, inTurn, blocked, prepare, changed, log }: NoteDesk) {
  let all: Kept[] = []
  let reading: Promise<void> | null = null
  let saving: Promise<unknown> = Promise.resolve()
  /** How often the list changed, and up to which change it is stored. */
  let changes = 0
  let stored = 0
  let retry: ReturnType<typeof setTimeout> | undefined
  let isFailing = false

  /**
   * Replaces the list, here at once and then in the store, in the order of the changes. When the store does not take
   * it this fails, `revert` is made of the list, and what it is then is saved again until it lands: a restart goes by
   * the store, and is not to send what the person was told stays.
   */
  function save(next: Kept[], revert: (list: Kept[]) => Kept[] = (list) => list): Promise<void> {
    const over = next.filter(({ state }) => state === 'sent' || state === 'refused')
    const old = new Set(over.slice(0, Math.max(0, over.length - MAX_OVER)))
    all = next.filter((one) => !old.has(one))
    const change = ++changes
    const saved = saving.then(async () => {
      // it went with the change before it
      if (stored >= change) return
      const last = changes
      try {
        await store.set(KEY, all as never)
        stored = last
        isFailing = false
      } catch (error) {
        all = revert(all)
        changes++
        if (!isFailing) log(`notes on their way not stored: ${(error as Error).message}`)
        isFailing = true
        retry ??= setTimeout(() => {
          retry = undefined
          void saveOn(all)
        }, retryMs)
        throw error
      }
    })
    saving = saved.catch(() => undefined)
    return saved
  }
  /** For a change that holds whether or not it is stored yet. */
  const saveOn = (next: Kept[]) => save(next).catch(() => undefined)

  const put = (sending: Kept, list = all) => list.map((one) => (one.id === sending.id ? sending : one))
  const without = (id: string, list = all) => list.filter((one) => one.id !== id)
  const stateOf = (id: string) => all.find((one) => one.id === id)?.state
  /** The list as these notes leave anew: what was said of them before is over. */
  const lessThese = (sending: Kept, before: NoteSending['state']) =>
    all.flatMap((one) => {
      if (one.id === sending.id || one.state !== before) return [one]
      const notes = one.notes.filter((id) => !sending.notes.includes(id))
      return notes.length ? [{ ...one, notes }] : []
    })
  /** The waiting ones less the notes that left in another way since, or may have: with an answer, or as the person says. */
  const lessLeft = (list: Kept[]) => {
    // one written on since it left is another one
    const named = ({ notes, words }: Kept) => notes.map((id) => `${id} ${words[id]}`)
    const inState = (...states: NoteSending['state'][]) =>
      new Set(list.flatMap((one) => (states.includes(one.state) ? named(one) : [])))
    const surely = inState('sending', 'sent')
    const perhaps = inState('sending', 'sent', 'unknown')
    return list.flatMap((one) => {
      const left = one.again ? surely : perhaps
      if (one.state !== 'waiting' || !named(one).some((name) => left.has(name))) return [one]
      const held = one.held!.filter(({ id }) => !left.has(`${id} ${one.words[id]}`))
      return held.length ? [{ ...one, held, notes: held.map(({ id }) => id) }] : []
    })
  }

  const isLate = ({ at }: Kept) => Date.now() - (at - undoMs) > MAX_LATE_MS

  async function leave(id: string): Promise<void> {
    /** It as it waits now; null once it was taken back, or all of it left in another way. */
    const current = () => {
      const before = all.length
      all = lessLeft(all)
      if (all.length < before) {
        void saveOn(all)
        changed()
      }
      return all.find((one) => one.id === id && one.state === 'waiting') ?? null
    }
    let waiting = current()
    let read: Kept | null
    let mail: Awaited<ReturnType<NoteDesk['prepare']>>
    do {
      if (!waiting) return
      read = waiting
      const { held = [], ...sending } = waiting
      mail = await prepare(sending, held).catch((error: unknown) => ({ refused: (error as Error).message }))
      // it may have changed while the item was read
      waiting = current()
    } while (waiting !== read)
    const { held: _, again: __, ...sending } = waiting
    const overAs = (state: 'sent' | 'unknown' | 'refused', reason?: string): Kept => ({
      ...sending,
      state,
      at: Date.now(),
      ...(reason === undefined ? {} : { reason })
    })
    const over = async (one: Kept) => {
      await saveOn(put(one))
      changed()
    }
    if (isLate(waiting)) return over(overAs('refused', t().notes.tooLate))
    if ('refused' in mail) return over(overAs('refused', mail.refused))
    const doubted = all.filter(
      (one) => one.state === 'unknown' && one.notes.some((note) => sending.notes.includes(note))
    )
    try {
      await save(put({ ...sending, state: 'sending', at: Date.now() }, lessThese(waiting, 'unknown')), (list) =>
        // those sent before stay as much in doubt as they were
        put(overAs('refused', t().notes.notSaved), [
          ...doubted,
          ...list.filter(({ id }) => !doubted.some((one) => one.id === id))
        ])
      )
    } catch {
      return changed()
    }
    changed()
    await mail.send().then(
      () => over(overAs('sent')),
      (error: unknown) => {
        log(`notes on item ${sending.number} may not have left: ${(error as Error).message}`)
        return over(overAs('unknown'))
      }
    )
  }
  const schedule = ({ id, bot, number, server, at }: Kept) =>
    void setTimeout(
      () => void inTurn({ bot, number, server }, () => leave(id)).catch((error: unknown) => log(String(error))),
      Math.max(0, at - Date.now())
    )

  /**
   * Reads what an earlier run left, once: what waited goes on, and what was on its way may have arrived or not. What
   * was pressed long before does not go.
   */
  function ready(): Promise<void> {
    reading ??= store.get(KEY).then(
      (kept) => {
        const now = Date.now()
        all = (Array.isArray(kept) ? kept.filter(isKept) : []).map((one): Kept => {
          if (one.state === 'sending') return { ...one, state: 'unknown' }
          if (one.state !== 'waiting') return one
          const { held: _, again: __, ...sending } = one
          return isLate(one)
            ? { ...sending, state: 'refused', at: now, reason: t().notes.tooLate }
            : // the clock may have been set back since
              { ...one, at: Math.min(one.at, now + undoMs) }
        })
        if (all.length) void saveOn(all)
        all.filter(({ state }) => state === 'waiting').forEach(schedule)
      },
      (error: unknown) => {
        reading = null
        throw error
      }
    )
    return reading
  }

  /** Those of the notes that can leave now, and why each of the others stays. */
  function sorted({ bot, question, notes, again = false }: NoteRequest): { go: Note[]; stayed: NoteStayed[] } {
    const words = t().notes
    const given = new Set<string>()
    // those on their way keep a note whatever it says by now; those that arrived only in the words they had
    const isTaken = ({ id, text }: Note) =>
      given.has(id) ||
      all.some(
        ({ state, notes, words }) =>
          notes.includes(id) &&
          (state === 'sent' ? words[id] === wordsMark(text) : state !== 'refused' && !(again && state === 'unknown'))
      )
    const go: Note[] = []
    const stayed: NoteStayed[] = []
    for (const one of Array.isArray(notes) ? notes : []) {
      const { id, text } = (one ?? {}) as Partial<Note>
      const reason =
        typeof text === 'string' && text.length > MAX_NOTE
          ? words.tooLong(MAX_NOTE)
          : !isNote(one)
            ? words.unreadable
            : !one.text.trim()
              ? words.noWords
              : !bot || one.question.id !== question.id
                ? words.otherQuestion
                : isTaken(one)
                  ? words.alreadySent
                  : !fits([...go, one])
                    ? words.tooMany
                    : null
      if (reason !== null) stayed.push({ id: String(id), reason })
      else {
        go.push(one)
        given.add(one.id)
      }
    }
    return { go, stayed }
  }
  const sendingOf = ({ id, bot, number, server, question }: NoteRequest, notes: Note[]) => ({
    id,
    bot,
    number,
    ...(server === undefined ? {} : { server }),
    question,
    notes: notes.map((one) => one.id),
    words: wordsOf(notes)
  })

  /** Goes on with what an earlier run left; tried again until it is known what that was. */
  async function start(): Promise<void> {
    try {
      await ready()
    } catch (error) {
      log(`notes on their way not read: ${(error as Error).message}`)
      setTimeout(() => void start(), retryMs)
      return
    }
    if (all.length) changed()
  }

  return {
    start,
    /** Done once it is known what an earlier run left; fails when that can't be read. */
    ready,

    /** Lets the notes leave after the time to take them back, by themselves. */
    async press(request: NoteRequest): Promise<NotesPressed> {
      try {
        await ready()
      } catch {
        return { taken: false, reason: t().notes.notSaved }
      }
      const same = all.find(({ id }) => id === request.id)
      if (same?.state === 'refused') return { taken: false, reason: same.reason ?? t().notes.notSaved }
      const { go, stayed } = sorted(request)
      if (same) return { taken: true, leavesAt: same.at, stayed: stayed.filter(({ id }) => !same.notes.includes(id)) }
      if (!go.length) return { taken: false, reason: stayed[0]?.reason ?? t().notes.none }
      // in the same step as they are put on the list: a merge either sees them or keeps them out
      const reason = blocked(request)
      if (reason !== null) return { taken: false, reason }
      const sending: Kept = {
        ...sendingOf(request, go),
        state: 'waiting',
        at: Date.now() + undoMs,
        held: go,
        ...(request.again ? { again: true } : {})
      }
      try {
        await save([...lessThese(sending, 'refused'), sending], (list) => without(sending.id, list))
      } catch {
        return { taken: false, reason: t().notes.notSaved }
      }
      // the time to take them back is whole, however long the store took
      const at = Date.now() + undoMs
      // taken back before it was stored
      if (stateOf(sending.id) === 'waiting') {
        all = put({ ...sending, at })
        schedule({ ...sending, at })
      }
      changed()
      return { taken: true, leavesAt: at, stayed }
    },

    /** Takes back what has not left: done once that is stored, as a restart would send it else. */
    async undo(id: string): Promise<{ undone: boolean; reason?: string }> {
      try {
        await ready()
      } catch {
        return { undone: false, reason: t().notes.notRead }
      }
      if (stateOf(id) !== 'waiting') return { undone: false }
      const saved = save(without(id))
      changed()
      return saved.then(
        () => ({ undone: true }),
        () => ({ undone: false, reason: t().notes.undoNotSaved })
      )
    },

    /** The person says that notes arrived of which it was not known: nothing is sent, nor are they sent again. */
    async arrived(id: string): Promise<{ settled: boolean }> {
      await ready().catch(() => undefined)
      const one = all.find((each) => each.id === id)
      if (one?.state !== 'unknown') return { settled: false }
      await saveOn(lessLeft(put({ ...one, state: 'sent' })))
      changed()
      return { settled: true }
    },

    /**
     * Those of the notes that can go with an answer: `begin` right before its mail leaves, which says whether they go
     * in it, and `end` with what became of it. An answer that does not get so far leaves them as they were, and none
     * is held up by its notes.
     */
    async withAnswer(request: NoteRequest) {
      const isRead = await ready().then(
        () => true,
        () => false
      )
      const { go: notes, stayed } = isRead ? sorted(request) : { go: [], stayed: [] }
      const sending: Kept = { ...sendingOf(request, notes), state: 'sending', at: Date.now(), answer: true }
      const notSaved = (given: readonly Note[]) =>
        stayed.push(...given.map(({ id }) => ({ id, reason: t().notes.notSavedAnswer })))
      if (!isRead) notSaved(request.notes)
      let begun = false
      return {
        notes,
        async begin(): Promise<boolean> {
          if (!notes.length) return false
          try {
            await save([...lessThese(sending, 'refused'), { ...sending, at: Date.now() }], (list) =>
              without(sending.id, list)
            )
            begun = true
          } catch {
            notSaved(notes)
          }
          return begun
        },
        async end(state: 'sent' | 'unknown') {
          if (begun) await saveOn(put({ ...sending, state, at: Date.now() }))
        },
        /** What the person is told of them once the answer left. */
        told: (): NotesWithAnswer => ({ went: begun ? sending.notes : [], stayed })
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
    told: (): NoteSending[] => all.map(({ held: _, again: __, ...one }) => one)
  }
}
