// For tests of the whole panel on made-up boards: `App` with its effects, over the thread rules the worker applies,
// on the few document calls it makes (mounted.ts). What it asks the worker is kept in `asked`.
import { assert, mockHost } from 'orca/testing'
import { html, render } from '../vendor/preact.mjs'
import type {
  Board,
  BotItem,
  ItemDetail,
  NoteRequest,
  NotesPressed,
  NoteSending,
  NotesWithAnswer,
  PrQuality,
  ThreadChange
} from '../protocol'
import { DAY, inLanguage, item } from '../test-fixtures'
import { changeThreads, withItems } from '../focus'
import { itemKey } from '../items'
import { wordsOf } from '../notes'
import { carryPost, panelSide } from '../orca-bridge'
import { parseBrief } from '../brief'
import type { PicturePart } from '../pictures'
import type { QuestionPart } from '../question-parts'
import { App } from './app'
import { elementAt, MountedNode } from './mounted'

export const NOW = Date.now()
/** The panel's timers run this much faster, so no test waits out the seconds an answer can be undone. */
export const FASTER = 10
export const wait = globalThis.setTimeout
const stop = globalThis.clearTimeout
export const BOT = 'Garden Builder'
export const ask = (number: number, fields: Partial<BotItem> = {}) =>
  item({
    number,
    bot: BOT,
    uid: `u${number}`,
    title: `Item ${number}`,
    question: `Ask ${number}?`,
    questionId: `q${number}`,
    quickReply: { question: `Ask ${number}?`, label: 'Yes' },
    createdAt: NOW - DAY + number,
    activityAt: NOW - number * 1000,
    ...fields
  })

export const REPLIES = [
  { label: 'Yes', recommended: true },
  { label: 'No', recommended: false }
]

export type Panel = {
  root: MountedNode
  /** `timeoutMs` where it gave the worker a time of its own. */
  asked: { name: string; input: unknown; timeoutMs?: number }[]
  stored: Map<string, unknown>
  /** The button with the label, or the words. */
  button: (label: string) => MountedNode | undefined
  press: (label: string) => Promise<void>
  /** A key pressed on the element, as the page hears it once nothing around the element stopped it; `repeat` while it is held. */
  key: (key: string, on?: MountedNode, repeat?: boolean) => Promise<void>
  cards: () => MountedNode[]
  /** Lets what was asked, drawn and timed so far happen, and `ms` more pass. */
  settle: (ms?: number) => Promise<void>
  /** Puts other items on the board and tells the panel, unless it is to find out by itself. */
  change: (items: BotItem[], told?: boolean) => Promise<void>
  /**
   * Tells that the list was scrolled, or that `box` was: a scroll of the page goes up to the window, one of an element
   * is heard only on the way down to it.
   */
  scrolls: (type?: 'scroll' | 'scrollend', box?: MountedNode) => Promise<void>
  fire: (event: string, payload: unknown) => Promise<void>
  hide: (hidden: boolean) => Promise<void>
  /** Orca's sidebar dragged to another width: the same page, resized. */
  widen: (width: number) => Promise<void>
  /** Orca's sidebar collapsed and opened again: the page is gone without notice, timers too, and a new one starts. */
  reopen: (width?: number) => Promise<void>
  /** A second panel opened on the same worker and store, and what makes it miss all that is told until it wakes. */
  beside: () => Promise<{ root: MountedNode; asleep: (is: boolean) => void }>
  type: (words: string, field?: MountedNode) => Promise<void>
  /** Time goes by with the panel open and the board not read again. */
  pass: (ms: number) => Promise<void>
  /** What was pressed of notes and not taken back goes on to that state, with why, and the panel is told. */
  notesBecome: (state: NoteSending['state'], reason?: string) => Promise<void>
  /** The pointer moved over a row of the list, on its nth button, `off` px from the middle of it. */
  point: (number: number, nth: number, off?: number) => Promise<void>
  /** The button pressed where the pointer is, whatever is under it by now; `count` as the browser counts a double press. */
  click: (count?: number) => Promise<void>
  /** The pointer moved there, and left to rest. */
  rest: (element: MountedNode) => Promise<void>
  /** The item's bot is done with it, and says so. */
  finish: (number: number) => Promise<void>
  /** A press of the pointer there, which moved there first by that many px unless what is there slid under it. */
  pressAt: (
    element: MountedNode,
    how?: { slid?: boolean; count?: number; by?: number; finger?: boolean }
  ) => Promise<void>
}
export type World = {
  width?: number
  /** The item of `BOT` whose card is pressed open first. */
  opened?: number
  /** What the plugin's store holds from before. */
  stored?: [string, unknown][]
  /** What `item.show` tells of an item beyond its one question. */
  details?: (number: number, bot: string) => Partial<ItemDetail>
  /** What a part of a file is answered with. */
  files?: (id: string) => PicturePart
  /** Why the read of an item fails; null when it does not. */
  itemUnread?: () => string | null
  /** Until when the reads of an item take. */
  itemsRead?: Promise<void>
  /** The same, asked at each of them. */
  itemReads?: () => Promise<void> | undefined
  /** Until when an answer takes to leave. */
  answersTake?: Promise<void>
  /** Until when a merge is under way. */
  mergeTakes?: Promise<void>
  /** Until when a read of the board takes. */
  boardRead?: () => Promise<void> | undefined
  /** Why an answer is refused; null when it is taken. */
  refuses?: () => string | null
  /** Why a nudge is refused; null when it leaves. */
  nudgeRefused?: () => string | null
  /** Until when a nudge takes to leave. */
  nudgesTake?: () => Promise<void> | undefined
  /** Until when a snooze takes. */
  snoozesTake?: () => Promise<void> | undefined
  /** Why a snooze fails, when it does. */
  snoozeFails?: string
  /** Whether the chat of an item, or its bot's Home Chat, is opened; the error when Orca gives one. */
  chatOpens?: () => boolean | string
  /** Until when Orca takes to look for a chat. */
  chatsTake?: () => Promise<void> | undefined
  /** The bots still being read. */
  reading?: () => string[]
  /** The time it is when the panel opens. */
  at?: number
  /** When the board was read, if not just now. */
  readAt?: number
  /** What a read of a picture gives. */
  picture?: unknown
  /** What the worker tells of the notes it sent. */
  sendings?: () => NoteSending[]
  /** What a press of notes is answered with, when it is not just taken. */
  notesPressed?: (request: NoteRequest) => NotesPressed | Promise<NotesPressed>
  /** What taking them back comes to, when they are not just taken back. */
  notesUndone?: () => { undone: boolean; reason?: string }
  /** What became of the notes of an answer, when all went. */
  notesWithAnswer?: (notes: string[]) => NotesWithAnswer
  /** What the plugin's store fails to read; of the key `*`, that it can't name its keys. */
  unreadable?: (key: string) => boolean
  /** What it fails to write. */
  unwritable?: (key: string) => boolean
  /** What it says it does not hold, though it does; of the key `*`, that it holds none. */
  blank?: (key: string) => boolean
  /** Until when it takes to answer, and to write. */
  storeTakes?: (what: 'get' | 'set', key: string) => Promise<void> | undefined
}

/** Mounts the panel on the items, with the threads those changes make, runs the check, and takes it down. */
export async function panel(
  start: BotItem[],
  changes: ThreadChange[],
  check: (panel: Panel) => Promise<void>,
  quality: Board['quality'] = {},
  merged: Record<string, unknown> = { merged: true, told: true, answered: false },
  {
    width = 380,
    opened,
    stored: before = [],
    details = () => ({}),
    files = () => ({ state: 'waiting' }),
    itemUnread = () => null,
    itemsRead,
    itemReads,
    answersTake,
    mergeTakes,
    boardRead,
    refuses = () => null,
    nudgeRefused = () => null,
    nudgesTake,
    snoozesTake,
    snoozeFails,
    chatOpens = () => true,
    chatsTake,
    reading = () => [],
    at,
    readAt,
    picture = { state: 'waiting' },
    sendings = () => [],
    notesPressed,
    notesUndone = () => ({ undone: true }),
    notesWithAnswer = (went) => ({ went, stayed: [] }),
    unreadable = () => false,
    unwritable = () => false,
    blank = () => false,
    storeTakes = () => undefined
  }: World = {}
): Promise<void> {
  let items = start
  let threads: Board['threads'] = []
  const apply = (change: ThreadChange) => {
    threads = withItems(changeThreads(threads, change, items, NOW, `t${asked.length}-${threads.length}`), items, NOW)
  }
  /** The notes this panel sent, as the worker tells of them. */
  let onTheirWay: NoteSending[] = []
  const board = (): Board => ({
    loadedAt: readAt ?? Date.now(),
    failures: [],
    unreached: [],
    reading: reading(),
    readAt: Object.fromEntries([BOT, ...items.map((one) => one.bot)].map((bot) => [bot, readAt ?? Date.now()])),
    items,
    groups: [],
    avatars: {},
    snoozedHere: [],
    areas: {},
    colors: {},
    watchdogs: [],
    codeHealth: [],
    quality,
    threads,
    closed: [],
    sendings: [...sendings(), ...onTheirWay]
  })
  const asked: Panel['asked'] = []
  const stored = new Map<string, unknown>(before)
  const heard = new Map<string, Set<(payload: unknown) => void>>()
  /** What the page that is being opened listens with, by page: one asleep hears nothing. */
  let opening: MountedNode | null = null
  const pageOf = new Map<unknown, MountedNode>()
  const asleep = new Set<MountedNode>()
  const hearing = (event: string) =>
    [...(heard.get(event) ?? [])].filter((hear) => !asleep.has(pageOf.get(hear) as MountedNode))
  /** A key or a press is heard by the page it is in alone. */
  const hearingIn = (event: string, on: MountedNode | null) => {
    const body = on?.closest?.('body')
    return [...(heard.get(event) ?? [])].filter((hear) => !body || (pageOf.get(hear) ?? body) === body)
  }
  /** Those that hear an event on its way down to what it is of. */
  const onTheWayDown = new WeakSet<object>()
  const listen = (event: string, listener: (payload: never) => void, how?: boolean | { capture?: boolean }) => {
    if (typeof how === 'object' ? how.capture : how) onTheWayDown.add(listener)
    if (opening) pageOf.set(listener, opening)
    const all = heard.get(event) ?? new Set()
    heard.set(event, all.add(listener as never))
    return { dispose: () => void all.delete(listener as never) }
  }
  /** Every panel hears of a change in the store, the one that made it too. */
  const storeChanged = (key: string) => void wait(() => hearing('storage').forEach((hear) => hear({ key })))
  changes.forEach(apply)
  const realNow = Date.now
  let ahead = at === undefined ? 0 : at - realNow()
  const ticks = new Set<() => void>()
  const root = new MountedNode('root')
  const timers = new Set<ReturnType<typeof setTimeout>>()
  const drawing = new Set<ReturnType<typeof setTimeout>>()
  const answerTo = (name: string, input: unknown, timeoutMs?: number): unknown => {
    asked.push({ name, input, ...(timeoutMs === undefined ? {} : { timeoutMs }) })
    if (name === 'thread.change') apply(input as ThreadChange)
    if (name === 'item.answer') {
      const reason = refuses()
      const { notes, ...at } = input as { number: number; bot: string; notes?: NoteRequest['notes'] }
      if (reason !== null || !notes) return reason === null ? { sent: true } : { sent: false, reason }
      const told = notesWithAnswer(notes.map(({ id }) => id))
      const { number, bot } = at
      const { question } = notes[0]!
      const id = `answer-${asked.length}`
      onTheirWay.push({
        id,
        number,
        bot,
        question,
        notes: told.went,
        words: wordsOf(notes),
        state: 'sent',
        at: Date.now(),
        answer: true
      })
      return { sent: true, notes: told }
    }
    if (name === 'item.notes') {
      const { id, number, bot, question, notes } = input as NoteRequest
      const take = (answer: NotesPressed) => {
        if (!answer.taken) return answer
        const went = notes.map((one) => one.id).filter((one) => !answer.stayed.some((other) => other.id === one))
        onTheirWay = onTheirWay.filter((one) => !one.notes.some((other) => went.includes(other)))
        onTheirWay.push({
          id,
          number,
          bot,
          question,
          notes: went,
          words: wordsOf(notes),
          state: 'waiting',
          at: answer.leavesAt
        })
        return answer
      }
      const answer = notesPressed?.(input as NoteRequest) ?? { taken: true, leavesAt: Date.now() + 4_000, stayed: [] }
      return answer instanceof Promise ? answer.then(take) : take(answer)
    }
    if (name === 'item.notes.undo') {
      const answer = notesUndone()
      if (answer.undone) onTheirWay = onTheirWay.filter(({ id }) => id !== (input as { id: string }).id)
      return answer
    }
    if (name === 'item.notes.arrived') {
      onTheirWay = onTheirWay.map((one) => (one.id === (input as { id: string }).id ? { ...one, state: 'sent' } : one))
      return { settled: true }
    }
    if (name === 'item.snooze') {
      const { number, bot, until } = input as { number: number; bot: string; until: number | null }
      items = items.map((one) => (one.number === number && one.bot === bot ? { ...one, snoozedUntil: until } : one))
    }
    if (name === 'item.nudge') {
      const reason = nudgeRefused()
      return reason === null ? { sent: true } : { sent: false, reason }
    }
    if (name === 'chat.open') {
      const opened = chatOpens()
      if (typeof opened === 'string') throw new Error(opened)
      return { opened }
    }
    if (name === 'pr.merge') return merged
    if (name === 'item.picture') return picture
    if (name === 'item.file') return files((input as { id: string }).id)
    if (name === 'item.show') {
      const { number, bot } = input as { number: number; bot: string }
      const one = items.find((each) => each.number === number && each.bot === bot)
      return {
        questionId: one?.questionId ?? null,
        decisions: one?.question ? [{ question: one.question, replies: REPLIES }] : [],
        moreDecisions: 0,
        explanation: null,
        description: null,
        history: [],
        brief: null,
        parts: null,
        pictures: [{ id: 'p1', name: 'Bed map' }],
        files: { attached: [], names: [], on: null },
        uncounted: [],
        ...details(number, bot)
      }
    }
    return board()
  }
  const host = mockHost({
    results: {
      'plugin.request': async ({ name, input, timeoutMs }: { name: string; input: unknown; timeoutMs?: number }) => {
        if (name === 'item.show') await itemsRead
        if (name === 'item.show') await itemReads?.()
        const unread = name === 'item.show' ? itemUnread() : null
        if (unread !== null) throw new Error(unread)
        if (name === 'board.load') await boardRead?.()
        if (name === 'item.snooze' && snoozeFails) throw new Error(snoozeFails)
        const output = await answerTo(name, input, timeoutMs)
        if (name === 'item.answer') await answersTake
        if (name === 'pr.merge') await mergeTakes
        if (name === 'item.nudge') await nudgesTake?.()
        if (name === 'item.snooze') await snoozesTake?.()
        if (name === 'chat.open') await chatsTake?.()
        return { output }
      },
      'storage.get': async ({ key }: { key: string }) => {
        if (unreadable(key)) throw new Error('not read')
        const value = blank(key) ? null : (stored.get(key) ?? null)
        await storeTakes('get', key)
        return { value }
      },
      'storage.set': async ({ key, value }: { key: string; value: unknown }) => {
        await storeTakes('set', key)
        if (unwritable(key)) throw new Error('not written')
        stored.set(key, value)
        storeChanged(key)
        return { ok: true }
      },
      'storage.delete': ({ key }: { key: string }) => {
        stored.delete(key)
        storeChanged(key)
        return { ok: true }
      },
      'storage.keys': () => {
        if (unreadable('*')) throw new Error('not read')
        return { keys: blank('*') ? [] : [...stored.keys()] }
      }
    }
  })
  const orca = panelSide(host)
  const fakes: Record<string, unknown> = {
    document: {
      visibilityState: 'visible',
      activeElement: null,
      hasFocus: () => true,
      createElement: (name: string) => new MountedNode(name),
      createElementNS: (_: string, name: string) => new MountedNode(name),
      createTextNode: (data: string) => new MountedNode('#text', data),
      querySelector: (selector: string) => root.querySelector(selector),
      querySelectorAll: (selector: string) => root.querySelectorAll(selector),
      getElementById: () => null,
      elementFromPoint: elementAt,
      documentElement: { scrollTop: 0, scrollHeight: 100_000, clientHeight: 1_000 },
      addEventListener: (type: string, listener: (event: never) => void, how?: boolean | { capture?: boolean }) =>
        listen(`document ${type}`, listener, how),
      removeEventListener: (type: string, listener: never) => void heard.get(`document ${type}`)?.delete(listener)
    },
    innerWidth: width,
    // every element has a line of its own, far down for the last of them
    innerHeight: 1_000_000,
    getComputedStyle: () => ({ paddingTop: '0px', paddingBottom: '0px' }),
    addEventListener: (type: string, listener: (event: never) => void, how?: boolean | { capture?: boolean }) =>
      listen(`window ${type}`, listener, how),
    removeEventListener: (type: string, listener: never) => void heard.get(`window ${type}`)?.delete(listener),
    setTimeout: (run: () => void, ms = 0) => {
      const timer = wait(() => (drawing.delete(timer), run()), ms / FASTER)
      timers.add(timer)
      if (ms <= 100) drawing.add(timer)
      return timer
    },
    clearTimeout: (timer: ReturnType<typeof setTimeout>) => (drawing.delete(timer), stop(timer)),
    // the panel reads the board again every few minutes, which no test waits for; its clock runs by `pass`
    setInterval: (run: () => void, ms: number) => (ms <= 60_000 && ticks.add(run), run),
    clearInterval: (run: () => void) => void ticks.delete(run),
    /** Told of an element once it is drawn, and of each resize of the panel after. */
    ResizeObserver: class {
      private resized: { dispose: () => void } | null = null
      constructor(private tell: () => void) {}
      observe() {
        setTimeout(this.tell)
        this.resized ??= listen('window resize', this.tell)
      }
      disconnect() {
        this.resized?.dispose()
      }
    },
    CSS: { escape: (text: string) => text },
    orca: {
      plugin: { on: listen, request: orca.request },
      host: { call: orca.call },
      storage: { onDidChange: (hear: (payload: never) => void) => listen('storage', hear) }
    }
  }
  const own = Object.keys(fakes).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const)
  for (const [name, value] of Object.entries(fakes))
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
  Date.now = () => realNow() + ahead
  const settle = (ms = 0) => new Promise<void>((done) => wait(done, 45 + ms / FASTER))
  const tell = async (event: string, payload: unknown) => {
    hearing(event).forEach((listener) => listener(payload))
    await settle()
  }
  const button = (label: string) =>
    root
      .all('button')
      .find((one) => [one.attributes['aria-label'], one.text.trim(), one.all('.label')[0]?.text].includes(label))
  // the rows of the list one under the other, each 30 px high, with a button every 30 px
  const pointer = { clientX: 0, clientY: 0 }
  const listRows = () => root.all('.pile-rows li')
  const under = (x: number, y: number) => {
    const row = listRows()[Math.floor(y / 30)]
    return row?.all('.line-acts button, .row-undo')[Math.floor(x / 30)] ?? row ?? null
  }
  let page = root
  /** The other pages to end with the test: a second panel, and those that were closed before. */
  const others: MountedNode[] = []
  const mount = async () => {
    const body = root.appendChild(new MountedNode('body'))
    opening = body
    render(html`<${App} />`, body as unknown as HTMLElement)
    await settle()
    // what opens by itself is read, then drawn
    await settle()
    opening = null
    return body
  }
  const open = async () => void (page = await mount())
  try {
    await open()
    if (opened !== undefined) {
      root.querySelector(`button.item[data-key="${BOT}#${opened}"]`)!.press()
      await settle()
      await settle()
    }
    await check({
      root,
      asked,
      stored,
      button,
      settle,
      press: async (label) => {
        const found = button(label)
        assert.ok(found, `no button "${label}"`)
        found.press()
        await settle()
      },
      key: async (key, on = document.activeElement as unknown as MountedNode, repeat = false) => {
        const fields = { key, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, repeat }
        const event = { ...fields, type: 'keydown', target: on, defaultPrevented: false, preventDefault: () => {} }
        event.preventDefault = () => void (event.defaultPrevented = true)
        // what listens on the window hears it first, and can keep it from all others
        let kept = false
        hearingIn('window keydown', on).forEach((hear) =>
          hear({ ...event, stopPropagation: () => (kept = true) } as never)
        )
        if (kept) return settle()
        if (on.send('keydown', fields)) await tell('document keydown', event)
        else await settle()
      },
      cards: () => root.all('li.thread'),
      change: async (next, told = true) => {
        items = next
        threads = withItems(threads, items, NOW)
        if (told) await tell('board.changed', null)
      },
      scrolls: async (type = 'scroll', box) => {
        const own = innerWidth < 1_000 ? undefined : root.all('.left-side')[0]
        const target = box ?? own ?? document
        for (const on of ['window', 'document'])
          hearingIn(`${on} ${type}`, target as MountedNode).forEach(
            (hear) => (target === document || onTheWayDown.has(hear)) && hear({ target } as never)
          )
        await settle()
      },
      fire: (event, payload) => {
        assert.ok(!/ scroll(end)?$/.test(event), 'a scroll is told by `scrolls`, as a browser does')
        // what the browser tells the page is not sent through Orca
        if (!/^(document|window) /.test(event)) carryPost(event, payload)
        return tell(event, payload)
      },
      hide: async (hidden) => {
        Object.assign(document, { visibilityState: hidden ? 'hidden' : 'visible' })
        await tell('document visibilitychange', {})
      },
      widen: async (to) => {
        Object.assign(globalThis, { innerWidth: to })
        await tell('window resize', {})
      },
      reopen: async (to = globalThis.innerWidth) => {
        // the pages of a test share one Preact, which draws no more once the end of a drawing is taken from it
        while (drawing.size) await settle()
        timers.forEach((timer) => clearTimeout(timer))
        ticks.clear()
        heard.clear()
        root.removeChild(page)
        others.push(page)
        Object.assign(document, { activeElement: null })
        Object.assign(globalThis, { innerWidth: to })
        await open()
      },
      beside: async () => {
        const body = await mount()
        others.push(body)
        return { root: body, asleep: (is) => void (is ? asleep.add(body) : asleep.delete(body)) }
      },
      type: async (words, field = root.all('.own')[0]!) => {
        field.send('input', { target: { value: words } })
        await settle()
      },
      pass: async (ms) => {
        ahead += ms
        ticks.forEach((tick) => tick())
        await settle()
      },
      notesBecome: async (state, reason) => {
        onTheirWay = onTheirWay.map((one) =>
          one.state === 'waiting' || one.state === 'sending'
            ? { ...one, state, at: Date.now(), ...(reason === undefined ? {} : { reason }) }
            : one
        )
        await tell('board.changed', null)
      },
      point: async (number, nth, off = 0) => {
        Object.assign(document, { elementFromPoint: under })
        const at = listRows().findIndex((row) => row.attributes.id === `item-${BOT}#${number}`)
        Object.assign(pointer, { clientX: nth * 30 + 15 + off, clientY: at * 30 + 15 })
        await tell('document pointermove', { ...pointer, target: under(pointer.clientX, pointer.clientY) })
      },
      click: async (count = 1) => {
        under(pointer.clientX, pointer.clientY)?.send('click', { detail: count })
        await settle()
      },
      rest: async (element) => {
        Object.assign(document, { elementFromPoint: () => element })
        pointer.clientX += 50
        await tell('document pointermove', { ...pointer, target: element })
      },
      finish: async (number) => {
        items = items.filter((one) => one.number !== number)
        const closed = { at: NOW, status: 'done' as const }
        threads = threads.map((thread) => ({
          ...thread,
          items: thread.items.map((one) => (one.number === number ? { ...one, closed } : one))
        }))
        await tell('board.changed', null)
      },
      pressAt: async (element, { slid = false, count = 1, by = 50, finger = false } = {}) => {
        Object.assign(document, { elementFromPoint: () => element })
        if (!slid) pointer.clientX += by
        const at = { ...pointer, target: element, ...(finger ? { pointerType: 'touch' } : {}) }
        // a finger comes down without having moved there
        if (!slid && !finger) await tell('document pointermove', at)
        heard.get('document pointerdown')?.forEach((hear) => hear(at as never))
        // what listens to the document hears the press before the element, and can keep it from it
        let kept = false
        const press = { ...at, detail: count, defaultPrevented: false, stopPropagation: () => (kept = true) }
        const event = { ...press, preventDefault: () => void (event.defaultPrevented = true) }
        hearingIn('document click', element).forEach((hear) => hear(event as never))
        if (!kept) element.send('click', { detail: count })
        await settle()
      }
    })
    assert.deepEqual(host.refusals, [], 'Orca takes all the panel sends')
  } finally {
    for (const one of [page, ...others]) render(null as never, one as unknown as HTMLElement)
    // an answer still on its way must not reach the next panel; what draws ends while its page is there
    const stopAnswers = () => timers.forEach((timer) => drawing.has(timer) || stop(timer))
    do {
      stopAnswers()
      await new Promise((done) => wait(done))
    } while (drawing.size)
    stopAnswers()
    Date.now = realNow
    for (const [name, was] of own)
      if (was) Object.defineProperty(globalThis, name, was)
      else delete (globalThis as Record<string, unknown>)[name]
  }
}
/** What the threads and the list scroll in at that width: the page, or their own side from 1,000 px. */
export const scrollerAt = (root: MountedNode, width: number): { scrollTop: number } =>
  width < 1_000 ? document.documentElement : root.all('.left-side')[0]!
export const pin = (number: number): ThreadChange => ({ do: 'pin', bot: BOT, number })
export const inEnglish = (check: () => Promise<void>) => () => inLanguage('en', check)
export const sent = (asked: Panel['asked']) => asked.filter((one) => one.name === 'item.answer').map((one) => one.input)
/** A press of the mouse, which takes the keyboard to the button unless it is kept from that; `count` as the browser counts. */
export async function mouse(on: Panel, element: MountedNode, count = 1): Promise<void> {
  let isKept = false
  element.send('mousedown', { detail: count, preventDefault: () => (isKept = true) })
  if (!isKept) element.focus()
  await on.pressAt(element, { slid: count > 1, count })
}
export const words = (root: MountedNode, match: string) =>
  root.all(match).map((one) => one.text.replace(/\s+/g, ' ').trim())
/** The question boxes of the open card: where each stands, whether it is folded, and presses in the nth. */
export const states = (root: MountedNode) => words(root, '.qb-state')
export const shut = (root: MountedNode) => root.all('.qb').map((box) => box.matches('.shut'))
export async function openBox({ root, settle }: Pick<Panel, 'root' | 'settle'>, at: number): Promise<void> {
  root.all('.fold-q')[at]!.press()
  await settle()
}
export async function pickIn(
  { root, settle }: Pick<Panel, 'root' | 'settle'>,
  at: number,
  label: string
): Promise<void> {
  const found = root
    .all('.qb')
    [at]!.all('.reply')
    .find((one) => one.all('.label')[0]?.text === label)
  assert.ok(found, `no choice "${label}" in question ${at + 1}`)
  found.press()
  await settle()
}

/** Two questions of one item, as its bot asks them. */
export const TWO = ['Snap to the grid?', 'Wide paths?'].map((question) => ({ question, replies: REPLIES }))
export const SEEDS = {
  question: 'Which seeds?',
  replies: ['Beans', 'Peas', 'Kale', 'Leeks', 'Chard', 'Dill'].map((label) => ({
    label,
    recommended: label === 'Kale'
  })),
  several: true as const
}
export const isOff = (one: MountedNode) => one.attributes.disabled === 'true'
export const pressLine = async ({ cards, settle }: Panel, at: number) => {
  cards()[at]!.all('.item')[0]!.press()
  await settle()
  await settle()
}
export const openFirst = async (on: Panel) => {
  if (!isOpen(on)) await pressLine(on, 0)
}
export const repliesSent = (asked: Panel['asked']) =>
  sent(asked).map((one) => (one as { answers: { reply: string }[] }).answers.map((answer) => answer.reply))
export const three = (fields: Partial<BotItem> = {}) =>
  ask(1, {
    question: 'Snap to the grid?',
    moreQuestions: 2,
    asks: ['Snap to the grid?', 'Wide paths?', 'Which seeds?'],
    quickReply: null,
    ...fields
  })
export const THREE = [...TWO, SEEDS]
export const choice = (root: MountedNode, at: number, label: string) =>
  root
    .all('.qb')
    [at]!.all('.reply')
    .find((one) => one.all('.label')[0]?.text === label)!
/** The first two of three questions answered, as the board shows it before the bot goes on. */
export const partly = (replies: [string, string][]) => ({
  part: { answered: replies.length, of: 3, open: three().asks.filter((ask) => !replies.some(([one]) => one === ask)) },
  yourAnswer: {
    at: Date.now(),
    answers: replies.map(([question, reply]) => ({ question, reply })),
    asked: 'q1',
    noReply: false
  }
})
export const part = (fields: Partial<QuestionPart> = {}): QuestionPart => ({
  intro: '',
  situation: 'Dark after five.',
  risk: {
    rating: 'low',
    note: '',
    lines: [
      { label: 'If you say yes', text: 'It shuts.' },
      { label: 'If you say no', text: 'It stays.' },
      { label: 'Undo', text: 'Press Lift.' }
    ]
  },
  evidence: '- The lamp survey',
  pictures: [],
  files: [],
  ...fields
})

/** An item whose pull request can be merged from its card, and what GitHub says of that one. */
export const toMerge = (number: number, fields: Partial<BotItem> = {}) => {
  const pr = { repo: 'example/garden-app', number: 42 }
  return {
    item: ask(number, {
      prs: [{ ...pr, url: 'https://github.com/example/garden-app/pull/42', title: null, state: 'open', checks: null }],
      saidReady: ['example/garden-app#42'],
      ...fields
    }),
    quality: {
      [`${BOT}#${number}`]: [
        {
          ...pr,
          state: 'none' as const,
          checks: [],
          merge: { base: 'main', head: 'abc', mergeable: 'MERGEABLE' as const, changesRequested: false }
        }
      ]
    }
  }
}

/** Four items that ask, and one of them open: what stands in its card, and the rows around it. */
export const four = () => [1, 2, 3, 4].map((number) => ask(number))
/** The open card: in its row, or at the right from 1,000 px. */
export const cardOf = ({ root }: Pick<Panel, 'root'>) => root.all('li.expanded, .open-item')[0]
export const isOpen = (on: Pick<Panel, 'root'>) => cardOf(on) !== undefined
/** The item whose card is open, by key. */
export const openRow = (on: Pick<Panel, 'root'>) => {
  const card = cardOf(on)
  return (card?.matches('li') ? card.all('button.item')[0] : card)?.attributes['data-key'] ?? null
}
export const rowOf = ({ root }: Panel, number: number) =>
  root.querySelector(`button.item[data-key="${BOT}#${number}"]`)!
export const undos = ({ root }: Panel) => root.all('button.row-undo')
export const replyIn = (on: Panel, label: string) =>
  cardOf(on)!
    .all('button.reply')
    .find((one) => one.all('.label')[0]?.text === label)!
export const opened = (
  check: (here: Panel) => Promise<void>,
  world: World = {},
  items: BotItem[] = four(),
  pinned = false
) => inEnglish(() => panel(items, pinned ? [pin(1)] : [], check, {}, {}, { opened: 1, ...world }))
