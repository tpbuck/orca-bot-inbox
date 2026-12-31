// The whole panel on made-up boards: `App` with its effects, over the thread rules the worker applies,
// on the few document calls it makes (mounted.ts). What it asks the worker is kept in `asked`.
import { assert, mockHost, test } from 'orca/testing'
import { html, render } from '../vendor/preact.mjs'
import type { Board, BotItem, ItemDetail, PrQuality, ThreadChange } from '../protocol'
import { DAY, inLanguage, item } from '../test-fixtures'
import { changeThreads, withItems } from '../focus'
import { itemKey } from '../items'
import { carryPost, panelSide } from '../orca-bridge'
import { parseBrief } from '../brief'
import type { PicturePart } from '../pictures'
import type { QuestionPart } from '../question-parts'
import { App } from './app'
import { elementAt, MountedNode } from './mounted'

const NOW = Date.now()
/** The panel's timers run this much faster, so no test waits out the seconds an answer can be undone. */
const FASTER = 10
const wait = globalThis.setTimeout
const BOT = 'Garden Builder'
const ask = (number: number, fields: Partial<BotItem> = {}) =>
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

const REPLIES = [
  { label: 'Yes', recommended: true },
  { label: 'No', recommended: false }
]

type Panel = {
  root: MountedNode
  asked: { name: string; input: unknown }[]
  stored: Map<string, unknown>
  /** The button with the label, or the words. */
  button: (label: string) => MountedNode | undefined
  press: (label: string) => Promise<void>
  /** A key pressed on the element, as the page hears it once nothing around the element stopped it. */
  key: (key: string, on?: MountedNode) => Promise<void>
  cards: () => MountedNode[]
  /** Lets what was asked, drawn and timed so far happen, and `ms` more pass. */
  settle: (ms?: number) => Promise<void>
  /** Puts other items on the board and tells the panel, unless it is to find out by itself. */
  change: (items: BotItem[], told?: boolean) => Promise<void>
  fire: (event: string, payload: unknown) => Promise<void>
  hide: (hidden: boolean) => Promise<void>
  /** Orca's sidebar dragged to another width: the same page, resized. */
  widen: (width: number) => Promise<void>
  /** Orca's sidebar collapsed and opened again: the page is gone without notice, timers too, and a new one starts. */
  reopen: (width?: number) => Promise<void>
  type: (words: string, field?: MountedNode) => Promise<void>
  /** Time goes by with the panel open and the board not read again. */
  pass: (ms: number) => Promise<void>
  /** The pointer moved over a row of the list, on its nth button, `off` px from the middle of it. */
  point: (number: number, nth: number, off?: number) => Promise<void>
  /** The button pressed where the pointer is, whatever is under it by now; `count` as the browser counts a double press. */
  click: (count?: number) => Promise<void>
  /** A press of the pointer there, which moved there first unless what is there slid under it. */
  pressAt: (element: MountedNode, how?: { slid?: boolean; count?: number }) => Promise<void>
}
type World = {
  width?: number
  /** The item of `BOT` whose card is pressed open first. */
  opened?: number
  /** What the plugin's store holds from before. */
  stored?: [string, unknown][]
  /** What `item.show` tells of an item beyond its one question. */
  details?: (number: number, bot: string) => Partial<ItemDetail>
  /** What a part of a file is answered with. */
  files?: (id: string) => PicturePart
  /** Until when the reads of an item take. */
  itemsRead?: Promise<void>
  /** Until when an answer takes to leave. */
  answersTake?: Promise<void>
  /** Until when a merge is under way. */
  mergeTakes?: Promise<void>
  /** Until when a read of the board takes. */
  boardRead?: () => Promise<void> | undefined
  /** Why an answer is refused; null when it is taken. */
  refuses?: () => string | null
  /** Why a snooze fails, when it does. */
  snoozeFails?: string
  /** The bots still being read. */
  reading?: () => string[]
  /** The time it is when the panel opens. */
  at?: number
  /** When the board was read, if not just now. */
  readAt?: number
  /** What a read of a picture gives. */
  picture?: unknown
}

/** Mounts the panel on the items, with the threads those changes make, runs the check, and takes it down. */
async function panel(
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
    itemsRead,
    answersTake,
    mergeTakes,
    boardRead,
    refuses = () => null,
    snoozeFails,
    reading = () => [],
    at,
    readAt,
    picture = { state: 'waiting' }
  }: World = {}
): Promise<void> {
  let items = start
  let threads: Board['threads'] = []
  const apply = (change: ThreadChange) => {
    threads = withItems(changeThreads(threads, change, items, NOW, `t${asked.length}-${threads.length}`), items, NOW)
  }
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
    closed: []
  })
  const asked: Panel['asked'] = []
  const stored = new Map<string, unknown>(before)
  const heard = new Map<string, Set<(payload: unknown) => void>>()
  const listen = (event: string, listener: (payload: never) => void) => {
    const all = heard.get(event) ?? new Set()
    heard.set(event, all.add(listener as never))
    return { dispose: () => void all.delete(listener as never) }
  }
  changes.forEach(apply)
  const realNow = Date.now
  let ahead = at === undefined ? 0 : at - realNow()
  const ticks = new Set<() => void>()
  const root = new MountedNode('root')
  const timers = new Set<ReturnType<typeof setTimeout>>()
  const slow = new Set<ReturnType<typeof setTimeout>>()
  const drawing = new Set<ReturnType<typeof setTimeout>>()
  const answerTo = (name: string, input: unknown): unknown => {
    asked.push({ name, input })
    if (name === 'thread.change') apply(input as ThreadChange)
    if (name === 'item.answer') {
      const reason = refuses()
      return reason === null ? { sent: true } : { sent: false, reason }
    }
    if (name === 'item.snooze') {
      const { number, bot, until } = input as { number: number; bot: string; until: number | null }
      items = items.map((one) => (one.number === number && one.bot === bot ? { ...one, snoozedUntil: until } : one))
    }
    if (name === 'item.nudge') return { sent: true }
    if (name === 'chat.open') return { opened: true }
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
      'plugin.request': async ({ name, input }: { name: string; input: unknown }) => {
        if (name === 'item.show') await itemsRead
        if (name === 'board.load') await boardRead?.()
        if (name === 'item.snooze' && snoozeFails) throw new Error(snoozeFails)
        const output = answerTo(name, input)
        if (name === 'item.answer') await answersTake
        if (name === 'pr.merge') await mergeTakes
        return { output }
      },
      'storage.get': ({ key }: { key: string }) => ({ value: stored.get(key) ?? null }),
      'storage.set': ({ key, value }: { key: string; value: unknown }) => (stored.set(key, value), { ok: true })
    }
  })
  const orca = panelSide(host)
  const fakes: Record<string, unknown> = {
    document: {
      visibilityState: 'visible',
      activeElement: null,
      createElement: (name: string) => new MountedNode(name),
      createElementNS: (_: string, name: string) => new MountedNode(name),
      createTextNode: (data: string) => new MountedNode('#text', data),
      querySelector: (selector: string) => root.querySelector(selector),
      querySelectorAll: (selector: string) => root.querySelectorAll(selector),
      getElementById: () => null,
      elementFromPoint: elementAt,
      documentElement: { scrollTop: 0, scrollHeight: 100_000, clientHeight: 1_000 },
      addEventListener: (type: string, listener: (event: never) => void) => listen(`document ${type}`, listener),
      removeEventListener: (type: string, listener: never) => void heard.get(`document ${type}`)?.delete(listener)
    },
    innerWidth: width,
    getComputedStyle: () => ({ paddingTop: '0px', paddingBottom: '0px' }),
    addEventListener: (type: string, listener: (event: never) => void) => listen(`window ${type}`, listener),
    removeEventListener: (type: string, listener: never) => void heard.get(`window ${type}`)?.delete(listener),
    setTimeout: (run: () => void, ms = 0) => {
      const timer = wait(() => (drawing.delete(timer), run()), ms / FASTER)
      timers.add(timer)
      if (ms >= 1_000) slow.add(timer)
      if (ms <= 100) drawing.add(timer)
      return timer
    },
    // the panel reads the board again every few minutes, which no test waits for; its clock runs by `pass`
    setInterval: (run: () => void, ms: number) => (ms <= 60_000 && ticks.add(run), run),
    clearInterval: (run: () => void) => void ticks.delete(run),
    CSS: { escape: (text: string) => text },
    orca: { plugin: { on: listen, request: orca.request }, host: { call: orca.call } }
  }
  const own = Object.keys(fakes).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const)
  for (const [name, value] of Object.entries(fakes))
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })
  Date.now = () => realNow() + ahead
  const settle = (ms = 0) => new Promise<void>((done) => wait(done, 45 + ms / FASTER))
  const tell = async (event: string, payload: unknown) => {
    heard.get(event)?.forEach((listener) => listener(payload))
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
  const open = async () => {
    page = root.appendChild(new MountedNode('body'))
    render(html`<${App} />`, page as unknown as HTMLElement)
    await settle()
    // what opens by itself is read, then drawn
    await settle()
  }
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
      key: async (key, on = document.activeElement as unknown as MountedNode) => {
        const fields = { key, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, repeat: false }
        const event = { ...fields, target: on, defaultPrevented: false, preventDefault: () => {} }
        event.preventDefault = () => void (event.defaultPrevented = true)
        // what listens on the window hears it first, and can keep it from all others
        let kept = false
        heard
          .get('window keydown')
          ?.forEach((hear) => hear({ ...event, stopPropagation: () => (kept = true) } as never))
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
      fire: (event, payload) => {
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
        Object.assign(document, { activeElement: null })
        Object.assign(globalThis, { innerWidth: to })
        await open()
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
      pressAt: async (element, { slid = false, count = 1 } = {}) => {
        Object.assign(document, { elementFromPoint: () => element })
        if (!slid) pointer.clientX += 50
        if (!slid) await tell('document pointermove', { ...pointer, target: element })
        heard.get('document pointerdown')?.forEach((hear) => hear({ ...pointer, target: element } as never))
        // what listens to the document hears the press before the element, and can keep it from it
        let kept = false
        const stop = { preventDefault: () => {}, stopPropagation: () => (kept = true) }
        heard.get('document click')?.forEach((hear) => hear({ detail: count, target: element, ...stop } as never))
        if (!kept) element.send('click', { detail: count })
        await settle()
      }
    })
    assert.deepEqual(host.refusals, [], 'Orca takes all the panel sends')
  } finally {
    // an answer still on its way must not reach the next panel; what draws is left to end
    slow.forEach((timer) => clearTimeout(timer))
    render(null as never, page as unknown as HTMLElement)
    Date.now = realNow
    for (const [name, was] of own)
      if (was) Object.defineProperty(globalThis, name, was)
      else delete (globalThis as Record<string, unknown>)[name]
  }
}
const STALLED: BotItem['stalled'] = { kind: 'quiet', at: NOW - DAY, nudgedAt: null, autoNudged: false }
const pin = (number: number): ThreadChange => ({ do: 'pin', bot: BOT, number })
const inEnglish = (check: () => Promise<void>) => () => inLanguage('en', check)
const changesOf = (asked: Panel['asked']) => asked.filter((one) => one.name === 'thread.change').map((one) => one.input)

test(
  'with nothing pinned the list stands alone with everything in it, and one line on pinning',
  inEnglish(async () => {
    for (const width of [380, 1390, 2880])
      await panel(
        [ask(1), ask(2, { status: 'in_progress' })],
        [],
        async (on) => {
          const { root, press, cards } = on
          assert.match(root.text, /Pin the item you are working on/)
          assert.deepEqual(rowsIn(root), [1, 2])
          assert.equal(root.all('.pinned').length, 0, 'no empty turns beside it')
          assert.match(words(root, '.list-head')[0]!, /^All items ?2$/)
          await pressItem(on, 1)
          await press('Pin as a new thread')
          assert.equal(cards().length, 1)
          assert.ok(!root.text.includes('Pin the item you'))
          assert.deepEqual(rowsIn(root), [2])
          assert.match(words(root, '.list-head')[0]!, /^All items ?1 ?1 more pinned/)
        },
        {},
        {},
        { width }
      )
  })
)

test(
  'one thread takes an item in one press, several in two',
  inEnglish(() =>
    panel([ask(1), ask(2), ask(3), ask(4)], [pin(1)], async (on) => {
      const { root, asked, press, cards } = on
      await pressItem(on, 2)
      await press('Add to a thread')
      assert.match(cards()[0]!.text, /2 questions/)
      await pressItem(on, 3)
      await press('Pin as a new thread')
      const before = changesOf(asked).length
      await pressItem(on, 4)
      await press('Add to a thread')
      assert.equal(changesOf(asked).length, before, 'it asks first')
      assert.match(root.all('.chooser')[0]!.text, /Add to which thread\?/)
      root.all('.chooser-thread')[1]!.press()
      await press('Refresh')
      assert.match(cards()[1]!.text, /2 questions/)
      assert.match(words(root, '.items-list')[0]!, /Every open item is pinned\./)
    })
  )
)

test(
  'a fourth pin asks which thread to replace, whose items go back to the list',
  inEnglish(() =>
    panel(
      [1, 2, 3, 4].map((n) => ask(n)),
      [pin(1), pin(2), pin(3)],
      async (on) => {
        const { root, press, key, cards } = on
        await pressItem(on, 4)
        await press('Pin as a new thread')
        assert.match(root.all('.chooser')[0]!.text, /Focus holds three threads/)
        assert.equal(root.all('.chooser')[0]!.attributes.tabindex, '-1', 'a press on its words keeps the keys in it')
        await key('2', root.all('.chooser')[0]!)
        assert.deepEqual(
          cards().map((card) => card.all('.line-name')[0]!.text),
          ['Item 1', 'Item 4', 'Item 3']
        )
        assert.ok(root.all('button.item').some((row) => row.attributes['data-key'] === `${BOT}#2`))
      }
    )
  )
)

const sent = (asked: Panel['asked']) => asked.filter((one) => one.name === 'item.answer').map((one) => one.input)
const answered = (number: number, fields: Partial<BotItem> = {}) =>
  ask(number, {
    status: 'waiting',
    answeredAt: Date.now(),
    yourAnswer: { at: Date.now(), answers: [{ question: `Ask ${number}?`, reply: 'Yes' }], noReply: false },
    ...fields
  })
/** The threads' lines and cards of one side, by its words. */
const lines = (root: MountedNode, side: '.yours' | '.bots') =>
  root.all(`${side} .thread`).map((one) => one.text.replace(/\s+/g, ' ').trim())
const link = (root: MountedNode, words: RegExp) => root.all('button').find((one) => words.test(one.text))
const pressLine = async ({ cards, settle }: Panel, at: number) => {
  cards()[at]!.all('.item')[0]!.press()
  await settle()
  await settle()
}

test(
  'an answer keeps its Undo while it leaves, once its thread is folded too; then the thread goes to the bots',
  inEnglish(() =>
    panel([ask(1), ask(2)], [pin(1), pin(2)], async (on) => {
      const { root, asked, button, press, settle, change } = on
      await pressLine(on, 0)
      await press('Yes')
      assert.ok(button('Undo sending Yes'))
      await press('Fold')
      assert.match(lines(root, '.yours')[0]!, /Leaves in a few seconds ?Undo/)
      await press('Undo')
      await settle(5_000)
      assert.deepEqual(sent(asked), [])
      assert.match(lines(root, '.yours')[0]!, /Answered, not sent/, 'the pick is kept')
      await pressLine(on, 0)
      await press('Send this answer')
      await settle(4_000)
      assert.deepEqual(sent(asked), [
        { number: 1, bot: BOT, server: null, answers: [{ question: 'Ask 1?', reply: 'Yes' }], asked: 'q1' }
      ])
      await change([answered(1), ask(2)])
      assert.equal(lines(root, '.yours').length, 1)
      assert.match(lines(root, '.bots')[0]!, /Item 1 ?Answered at .*, not read yet/)
    })
  )
)

for (const width of [380, 1390, 2880])
  test(
    `once an answer has left no other card opens, and the keyboard goes on with the next thread of yours, at ${width} px`,
    inEnglish(() =>
      panel(
        [ask(1), ask(2)],
        [pin(1), pin(2)],
        async ({ root, press, settle, change }) => {
          await press('Yes')
          root.all('.yours .thread.open .item')[0]!.focus()
          await change([answered(1), ask(2)], false)
          await settle(6_000)
          assert.equal(root.all('li.expanded').length, 0)
          assert.equal((document.activeElement as unknown as MountedNode).attributes['data-key'], `${BOT}#2`)
          assert.match(lines(root, '.yours')[0]!, /Item 2 ?New question|Item 2 ?1 question/)
        },
        {},
        {},
        { width, opened: 1 }
      )
    )
  )

test(
  'R, C and Enter act on the item they are pressed on; Enter on a thread opens it and never answers blind',
  inEnglish(() =>
    panel([ask(1, { chatId: 'c1' }), ask(9, { createdAt: NOW + 1000 })], [pin(1)], async (on) => {
      const { root, asked, button, press, key } = on
      const acted = () =>
        asked.filter((one) => ['item.snooze', 'chat.open', 'item.answer'].includes(one.name)).map((one) => one.name)
      await key('j', root)
      await key('Enter')
      await key('Enter')
      await key('j')
      await key('Enter')
      assert.deepEqual(acted(), [], 'the line does not say what it would answer')
      await pressLine(on, 0)
      for (const label of ['Add Item 9 to this thread', 'Leave Item 9 out of this thread'])
        for (const each of ['r', 'c', 'Enter', 'ArrowRight']) await key(each, button(label))
      await press('Edit thread Item 1')
      await key('r', button('Unpin Item 1'))
      assert.deepEqual(acted(), [])
      await key('k', button('Leave Item 9 out of this thread'))
      await key('c')
      await key('r')
      assert.deepEqual(acted(), ['chat.open', 'item.snooze'])
      assert.ok(root.all('.yours').length)
    })
  )
)

test(
  'an item another surface asks for is found by its bot, in its card or in the list, whatever filter is on',
  inEnglish(() =>
    panel(
      [
        ask(1),
        ask(1, { bot: 'Lighthouse', server: 'NAS', uid: 'nas1', title: 'NAS item' }),
        ask(3),
        ask(4, { status: 'planned' }),
        ask(5, { snoozedUntil: Date.now() + DAY })
      ],
      [pin(1), { do: 'add', thread: 't0-0', bot: 'Lighthouse', number: 1 }],
      async (on) => {
        const { root, fire, cards, settle } = on
        const inList = () => root.all('.items-list li.expanded .item').map((one) => one.attributes['data-key'])
        await fire('item.focus', { bot: 'Lighthouse', number: 1, unfold: false })
        assert.equal(cards()[0]!.all('li.expanded')[0]?.all('button.item')[0]?.attributes['data-key'], 'Lighthouse#1')
        await fire('item.focus', { bot: BOT, number: 4 })
        assert.deepEqual([inList(), openCards(root)], [[`${BOT}#4`], []], 'in the place of the one open in a thread')
        await choose(on, /^\s*Last hour/)
        assert.deepEqual([rowsIn(root), inList()], [[3], []], 'the filter hides the open card, which folds')
        await fire('item.focus', { bot: BOT, number: 5 })
        assert.deepEqual(inList(), [`${BOT}#5`])
        assert.match(
          words(root, '.filter-bar')[0]!,
          /^1 of 3 ?Last hour/,
          'the filter stays on, and counts what it fits'
        )
        // asked for by its row alone, it is not opened when that is there
        await fire('item.focus', { bot: BOT, number: 3, unfold: false })
        await settle(200)
        assert.equal((document.activeElement as unknown as MountedNode).attributes['data-key'], `${BOT}#3`)
        assert.deepEqual(inList(), [`${BOT}#5`])
      },
      {},
      {},
      { width: 1390 }
    )
  )
)

test(
  'an item not pinned is new until it is opened, and only those that wait on you count as new',
  inEnglish(() => {
    const stored: [string, unknown][] = [['seen', { [`${BOT}#1`]: 'q1', [`${BOT}#2`]: 'q2' }]]
    const items = [ask(1), ask(2), ask(3), ask(4), ask(5, { status: 'in_progress', question: null, questionId: null })]
    return panel(
      items,
      [pin(1)],
      async (on) => {
        const { root } = on
        // seeing its row is not reading it
        assert.equal(root.all('.pile-rows .unread').filter((one) => one.attributes.class!.includes('on')).length, 2)
        await choose(on, /^\s*Ready to merge/)
        assert.match(words(root, '.filter-hides')[0]!, /hides 3 that need you, 2 of them new\./)
        await choose(on, /^\s*Show all 4/)
        await pressItem(on, 3)
        await choose(on, /^\s*Ready to merge/)
        assert.match(words(root, '.filter-hides')[0]!, /hides 3 that need you, 1 of them new\./)
      },
      {},
      {},
      { stored }
    )
  })
)
test(
  'the panel only says what happened: a closed item taken out is not back, one just closed was not pinned',
  inEnglish(() =>
    panel([ask(1), ask(2)], [pin(1), { do: 'add', thread: 't0-0', bot: BOT, number: 2 }], async (on) => {
      const { root, change, press, cards, settle } = on
      await change([ask(1), ask(3)])
      cards()[0]!.all('.item')[0]!.press()
      await settle()
      await press('Edit thread Item 1')
      await press('Take Item 2 out of this thread')
      assert.ok(!root.text.includes('back in the list'))
      await pressItem(on, 3)
      await press('Pin as a new thread')
      assert.match(root.all('.announce')[0]!.text, /Item 3 pinned/)
      cards()[1]!.all('.item')[0]!.press()
      await settle()
      await press('Edit thread Item 3')
      await press('Unpin Item 3')
      assert.match(root.all('.announce')[0]!.text, /Item 3 is back in the list/)
      await pressItem(on, 3)
      await change([ask(1)], false)
      await press('Pin as a new thread')
      assert.ok(!root.text.includes('Item 3 pinned'))
    })
  )
)

test(
  'Orca takes every change to a thread',
  inEnglish(() =>
    panel([ask(1), ask(2), ask(3), ask(4), ask(5)], [], async (on) => {
      const { root, asked, button, press, settle, change, type } = on
      const pinned = async (number: number) => {
        await pressItem(on, number)
        await press('Pin as a new thread')
        await settle(200)
      }
      await pinned(1)
      await pressItem(on, 2)
      await press('Add to a thread')
      await pressLine(on, 0)
      await press('Edit thread Item 1')
      await press('Take Item 2 out of this thread')
      await type('Bed map', root.all('.edit-name input')[0])
      await press('Save')
      await press('Edit thread Bed map')
      await press("Use the bot's title")
      await change([ask(1), ask(2), ask(3), ask(4), ask(5), ask(6, { createdAt: Date.now() + 1000 })])
      await press('Leave Item 6 out of this thread')
      for (const number of [2, 3, 4]) await pinned(number)
      root.all('.chooser-thread')[0]!.press()
      await settle()
      await pressLine(on, 0)
      await press('Edit thread Item 4')
      await press('Unpin Item 4')
      assert.ok(!button('Unpin Item 4') && !root.text.includes('Focus could not be changed'))
      const made = changesOf(asked) as ThreadChange[]
      assert.deepEqual(
        made.map((one) => (one.do === 'pin' && one.replace ? 'replace' : one.do)),
        ['pin', 'add', 'take_out', 'rename', 'rename', 'leave_out', 'pin', 'pin', 'replace', 'unpin']
      )
      assert.deepEqual(
        made.flatMap((one) => (one.do === 'rename' ? [one.name] : [])),
        ['Bed map', null]
      )
    })
  )
)

test(
  'Orca takes everything else the panel sends',
  inEnglish(() => {
    const pr = { repo: 'example/garden', number: 5 }
    const linked = { ...pr, url: 'https://github.com/example/garden/pull/5', title: null, checks: null }
    return panel(
      [
        ask(1, {
          chatId: 'c1',
          prs: [{ ...linked, state: 'open' }],
          saidReady: ['example/garden#5'],
          stalled: STALLED
        }),
        ask(2)
      ],
      [],
      async (on) => {
        const { root, asked, press, key, settle } = on
        const row = root.all('button.item').find((one) => one.attributes['data-key'] === `${BOT}#1`)!
        await pressItem(on, 1)
        await press('Merge example/garden#5')
        await press('Merge')
        await press('Nudge')
        await key('c', row)
        await key('r', row)
        await press('Refresh')
        await pressItem(on, 2)
        await press('Yes')
        await settle(4_000)
        const names = new Set(asked.map((one) => one.name))
        assert.deepEqual([...names].sort(), [
          'board.latest',
          'board.load',
          'chat.open',
          'item.answer',
          'item.nudge',
          'item.picture',
          'item.show',
          'item.snooze',
          'pr.merge'
        ])
      },
      {
        [`${BOT}#1`]: [
          {
            ...pr,
            state: 'none',
            checks: [],
            merge: { base: 'main', head: 'abc', mergeable: 'MERGEABLE', changesRequested: false }
          }
        ]
      },
      {},
      { width: 1390 }
    )
  })
)

/** An item with a pull request ready to merge, and the board's read of it. */
const toMerge = (number: number, fields: Partial<BotItem> = {}) => {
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
const YES = { question: 'Ask 1?', reply: 'I merged it' }
const mergedNow = (number: number) =>
  ask(number, {
    status: 'waiting',
    answeredAt: NOW,
    yourAnswer: { at: NOW, answers: [YES], noReply: false },
    merged: ['example/garden-app#42']
  })

test(
  'a merge made on a card is not said of what its bot asks next',
  inEnglish(async () => {
    const { item: one, quality } = toMerge(1)
    await panel(
      [one],
      [],
      async ({ root, press, change }) => {
        root.all('button.item')[0]!.press()
        await press('Refresh')
        await press('Merge example/garden-app#42')
        await press('Merge')
        assert.match(root.text, /Merged example/)
        await change([ask(1, { questionId: 'next', question: 'What now?' })])
        assert.ok(!/Merged example/.test(root.text))
      },
      quality
    )
  })
)

test(
  'a confirm closes when its bot takes its word back, and does not come back with it',
  inEnglish(() => {
    const { item: one, quality } = toMerge(1)
    return panel(
      [one],
      [],
      async ({ root, press, change, settle }) => {
        root.all('button.item')[0]!.press()
        await settle()
        await press('Merge example/garden-app#42')
        assert.equal(root.all('.merge-confirm').length, 1)
        await change([{ ...one, questionId: 'hold', question: 'Hold it?', saidReady: [] }])
        assert.equal(root.all('.merge').length, 0)
        await change([{ ...one, questionId: 'again' }])
        assert.equal(root.all('.merge-confirm').length, 0)
        assert.equal(root.all('.merge-button').length, 1)
      },
      quality
    )
  })
)

for (const pinned of [false, true])
  test(
    `a merge that answers ${pinned ? 'a pinned thread' : 'a listed item'} takes it out of what needs you, with no second press`,
    inEnglish(async () => {
      const { item: one, quality } = toMerge(1)
      await panel(
        [one, ask(2)],
        pinned ? [pin(1)] : [],
        async ({ root, asked, press, change, settle }) => {
          root
            .all('button.item')
            .find((one) => one.attributes['data-key'] === `${BOT}#1`)!
            .press()
          await settle()
          await press('Merge example/garden-app#42')
          const merging = press('Merge')
          await change([mergedNow(1), ask(2)])
          await merging
          assert.match(root.text, /Merged example\/garden-app#42 for 1, Item 1\. Garden Builder has your answer\./)
          assert.equal(root.all('li.expanded').length, 0, 'the card folds, as after an answer')
          const place = pinned
            ? root.all('.bots .thread')[0]!
            : root.all('li').find((row) => row.attributes.id === `item-${BOT}#1`)!
          assert.match(
            place.text,
            pinned ? /Merged example\/garden-app#42/ : /Merged example\/garden-app#42 · You answered/
          )
          assert.match(root.text, /Inbox\s*1/)
          await settle(6_000)
          assert.ok(!asked.some((each) => each.name === 'item.answer'), 'nothing more is sent')
        },
        quality,
        { merged: true, told: true, answered: true }
      )
    })
  )

test(
  'a merge that is not the answer, and one that fails, leave the card open on its question',
  inEnglish(async () => {
    const { item: one, quality } = toMerge(1)
    for (const result of [
      { merged: true, told: true, answered: false },
      { merged: false, reason: 'HTTP 502' }
    ])
      await panel(
        [one],
        [],
        async ({ root, press }) => {
          root.all('button.item')[0]!.press()
          await press('Refresh')
          await press('Merge example/garden-app#42')
          await press('Merge')
          assert.equal(root.all('li.expanded').length, 1)
          assert.match(root.text, result.merged ? /Merged example/ : /not merged: HTTP 502/)
        },
        quality,
        result
      )
  })
)

test(
  'a merge takes back an answer that has not left yet, and waits for none that is on its way',
  inEnglish(async () => {
    const { item: one, quality } = toMerge(1)
    for (const leaving of [false, true])
      await panel(
        [one],
        [],
        async ({ root, asked, press, settle }) => {
          root.all('button.item')[0]!.press()
          await settle()
          await press('No')
          if (leaving) await settle(5_500)
          await press('Merge example/garden-app#42')
          await press('Merge')
          if (leaving) assert.match(root.text, /not merged:.*your answer to Garden Builder was sent, or is on its way/)
          await settle(7_000)
          assert.deepEqual(
            asked.filter(({ name }) => name === 'item.answer' || name === 'pr.merge').map(({ name }) => name),
            [leaving ? 'item.answer' : 'pr.merge'],
            'the bot gets one of the two'
          )
        },
        quality,
        { merged: true, told: true, answered: true },
        { answersTake: new Promise((done) => setTimeout(done, 1_500)) }
      )
  })
)

test(
  'no reply can be given while a merge runs, from the card, its keys or its row; one that fails gives them back',
  inEnglish(async () => {
    const { item: one, quality } = toMerge(1)
    let end = () => {}
    await panel(
      [one],
      [],
      async (on) => {
        const { root, asked, button, press, type, key, settle } = on
        const answers = () => asked.filter(({ name }) => name === 'item.answer').map(({ input }) => input)
        root.all('button.item')[0]!.press()
        await settle()
        await type('Only by the pond', root.all('.own')[0])
        await press('Merge example/garden-app#42')
        await press('Merge')
        assert.match(root.text, /Merging example\/garden-app#42/)
        const replies = () => [...root.all('button.reply'), button('Use this answer')!]
        assert.ok(replies().length >= 3)
        assert.ok(replies().every((reply) => String(reply.attributes.disabled) === 'true'))
        // a press that was already on its way to the button, and Enter in the words, give nothing either
        for (const reply of replies()) reply.press()
        await key('Enter', root.all('.own')[0])
        await settle(6_000)
        assert.deepEqual(answers(), [])
        assert.equal(root.all('.pending').length, 0)
        assert.equal(root.all('.answered').length, 0)
        assert.equal(root.all('.own')[0]!.attributes.value, 'Only by the pond')
        root.all('button.item')[0]!.press()
        await settle()
        assert.equal(root.all('.line-acts .send').length, 0)
        root.all('button.item')[0]!.press()
        end()
        await settle(500)
        assert.match(root.text, /not merged: HTTP 502/)
        assert.ok(replies().every((reply) => !reply.attributes.disabled))
        await press('No')
        await settle(6_000)
        assert.equal(answers().length, 1)
      },
      quality,
      { merged: false, reason: 'HTTP 502' },
      { mergeTakes: new Promise((done) => (end = done)) }
    )
  })
)

test(
  'a reply pressed right after the confirm, before the card shows the merge, is not sent',
  inEnglish(async () => {
    const { item: one, quality } = toMerge(1)
    await panel(
      [one],
      [],
      async ({ root, asked, button, press, settle }) => {
        root.all('button.item')[0]!.press()
        await settle()
        await press('Merge example/garden-app#42')
        const [confirm, reply] = [button('Merge')!, button('No')!]
        confirm.press()
        reply.press()
        await settle(7_000)
        assert.deepEqual(
          asked.map(({ name }) => name).filter((name) => name === 'item.answer' || name === 'pr.merge'),
          ['pr.merge']
        )
      },
      quality,
      { merged: true, told: true, answered: true },
      { mergeTakes: new Promise((done) => setTimeout(done, 1_000)) }
    )
  })
)

test(
  'an open confirm closes when its bot asks something else, and a merge names the question it was pressed on',
  inEnglish(async () => {
    const { item: one, quality } = toMerge(1)
    let asks = 'q1'
    await panel(
      [one],
      [],
      async ({ root, asked, button, press, change, settle }) => {
        const sent = () =>
          asked.filter(({ name }) => name === 'pr.merge').map(({ input }) => (input as { asked: string }).asked)
        root.all('button.item')[0]!.press()
        await settle()
        await press('Merge example/garden-app#42')
        assert.ok(button('Merge'))
        asks = 'q2'
        await change([{ ...one, questionId: 'q2' }])
        await settle(500)
        assert.ok(!button('Merge'), 'the confirm is closed')
        assert.ok(button('Merge example/garden-app#42'), 'and the new question has its own button')
        assert.deepEqual(sent(), [])
        await press('Merge example/garden-app#42')
        await press('Merge')
        assert.deepEqual(sent(), ['q2'])
      },
      quality,
      { merged: false, reason: 'HTTP 502' },
      { details: () => ({ questionId: asks }) }
    )
  })
)

test(
  'a line that calls a pull request ready and does not count is told of on the card, while it asks you',
  inEnglish(async () => {
    const uncounted = [
      { number: 42, why: 'place' as const },
      { number: 43, why: 'form' as const }
    ]
    const detail = { questionId: 'q1', uncounted }
    for (const [item, told] of [
      [ask(1), true],
      [ask(1, { status: 'waiting', answeredAt: NOW }), false]
    ] as const)
      await panel(
        [item],
        [],
        async ({ root, settle }) => {
          root.all('button.item')[0]!.press()
          await settle()
          const lines = root.all('.not-ready li').map((line) => line.text.trim())
          assert.equal(lines.length, told ? 2 : 0)
          if (!told) return
          assert.match(
            lines[0]!,
            /^#42 · No Merge button: its "Ready to merge" line stands in code, a quote or a comment$/
          )
          assert.match(
            lines[1]!,
            /^#43 · No Merge button: its "Ready to merge" line must hold its full GitHub address and nothing else$/
          )
        },
        {},
        {},
        { details: () => detail }
      )
  })
)

/** The same pull request as GitHub says it stands after a change. */
const readAs = (quality: Board['quality'], merge: object): Board['quality'] =>
  Object.fromEntries(
    Object.entries(quality).map(([key, all]) => [
      key,
      all.map((one) => ({ ...one, merge: { ...one.merge!, ...merge } }))
    ])
  )

test(
  'a confirm sends the commit and base the card showed, and closes, saying why, when they change',
  inEnglish(async () => {
    const { item: one, quality } = toMerge(1)
    const now = { ...quality }
    await panel(
      [one],
      [],
      async ({ root, asked, button, press, change }) => {
        const becomes = async (merge: object) => {
          Object.assign(now, readAs(quality, merge))
          await change([one])
        }
        const sent = () => asked.filter((each) => each.name === 'pr.merge').map((each) => each.input)
        root.all('button.item')[0]!.press()
        await press('Refresh')
        await press('Merge example/garden-app#42')
        await becomes({ head: 'ffff999' })
        assert.equal(button('Merge'), undefined, 'the confirm is closed')
        assert.equal(button('Merge example/garden-app#42'), undefined)
        assert.match(root.text.replace(/\s+/g, ' '), /changed since you looked\. It has new commits\./)
        await press('Look again')
        await press('Merge example/garden-app#42')
        await becomes({ head: 'ffff999', base: 'release' })
        assert.match(root.text, /would now go into release, not main/)
        await press('Look again')
        await press('Merge example/garden-app#42')
        assert.match(root.text, /into release\?/)
        assert.deepEqual(sent(), [])
        await press('Merge')
        assert.deepEqual(sent(), [
          {
            number: 1,
            bot: BOT,
            server: null,
            asked: 'q1',
            repo: 'example/garden-app',
            pr: 42,
            head: 'ffff999',
            base: 'release'
          }
        ])
      },
      now
    )
  })
)

test(
  'a merge the worker refuses for a change says so, sends no second one by itself, and offers to look again',
  inEnglish(async () => {
    const { item: one, quality } = toMerge(1)
    await panel(
      [one],
      [],
      async ({ root, asked, button, press }) => {
        root.all('button.item')[0]!.press()
        await press('Refresh')
        await press('Merge example/garden-app#42')
        await press('Merge')
        assert.match(root.text.replace(/\s+/g, ' '), /changed since you looked\. It has new commits\./)
        assert.equal(button('Merge example/garden-app#42'), undefined)
        const shows = asked.filter((each) => each.name === 'item.show').length
        await press('Look again')
        assert.ok(button('Merge example/garden-app#42'))
        assert.equal(asked.filter((each) => each.name === 'item.show').length, shows + 1, 'read again')
        assert.equal(asked.filter((each) => each.name === 'pr.merge').length, 1)
      },
      quality,
      { merged: false, changed: true, reason: 'It has new commits.' }
    )
  })
)

/** The question boxes of the open card: where each stands, whether it is folded, and presses in the nth. */
const states = (root: MountedNode) => words(root, '.qb-state')
const shut = (root: MountedNode) => root.all('.qb').map((box) => box.matches('.shut'))
async function openBox({ root, settle }: Pick<Panel, 'root' | 'settle'>, at: number): Promise<void> {
  root.all('.fold-q')[at]!.press()
  await settle()
}
async function pickIn({ root, settle }: Pick<Panel, 'root' | 'settle'>, at: number, label: string): Promise<void> {
  const found = root
    .all('.qb')
    [at]!.all('.reply')
    .find((one) => one.all('.label')[0]?.text === label)
  assert.ok(found, `no choice "${label}" in question ${at + 1}`)
  found.press()
  await settle()
}

/** Two questions of one item, as its bot asks them. */
const TWO = ['Snap to the grid?', 'Wide paths?'].map((question) => ({ question, replies: REPLIES }))
const two = (fields: Partial<BotItem> = {}) =>
  ask(1, {
    question: TWO[0]!.question,
    moreQuestions: 1,
    asks: TWO.map((one) => one.question),
    quickReply: null,
    ...fields
  })
/** What the panel says of what was just done, line by line. */
const told = (root: MountedNode) => words(root, '.announce')
const words = (root: MountedNode, match: string) => root.all(match).map((one) => one.text.replace(/\s+/g, ' ').trim())

for (const width of [380, 560, 1390, 2880])
  test(
    `at ${width} px, answers, typed words and the open thread survive a collapse, a widening and a reload, and nothing is sent by it`,
    inEnglish(() =>
      panel(
        [two(), ask(2)],
        [pin(2), pin(1)],
        async (on) => {
          const { root, asked, press, type, widen, reopen, settle } = on
          await pressLine(on, 1)
          await press('Yes')
          await type('Only by the pond', root.all('.own')[0])
          const kept = () => {
            assert.match(words(root, '.q').join(' '), /Snap to the grid\?.*Wide paths\?/)
            assert.equal(words(root, '.qb-short .said')[0], 'Yes')
            assert.deepEqual(states(root), ['Picked, not sent', 'Picked, not sent'])
            assert.ok(root.text.includes('Only by the pond') || wrote(root) === 'Only by the pond')
          }
          kept()
          await reopen()
          kept()
          for (const to of [2880, 380, 1390, width]) {
            await widen(to)
            kept()
          }
          await reopen(width === 380 ? 2880 : 380)
          kept()
          await settle(6_000)
          assert.deepEqual(sent(asked), [])
          await press('Send all 2 answers')
          await settle(4_000)
          const answers = [
            { question: 'Snap to the grid?', reply: 'Yes' },
            { question: 'Wide paths?', reply: 'Only by the pond' }
          ]
          assert.deepEqual(sent(asked), [{ number: 1, bot: BOT, server: null, answers, asked: 'q1' }])
        },
        {},
        {},
        { width, details: (number) => (number === 1 ? { decisions: TWO } : {}) }
      )
    )
  )

test(
  'a panel closed while an answer counts down sends nothing; it says so when it opens again, with one press to send',
  inEnglish(() =>
    panel([ask(1), ask(2)], [pin(1)], async (on) => {
      const { root, asked, press, reopen, settle } = on
      await pressLine(on, 0)
      await press('No')
      await reopen()
      await settle(6_000)
      assert.deepEqual(sent(asked), [])
      assert.match(root.text, /Your answer has not been sent\./)
      await press('Fold')
      assert.match(lines(root, '.yours')[0]!, /Answered, not sent/)
      await pressLine(on, 0)
      await press('Send this answer')
      await settle(4_000)
      assert.deepEqual(sent(asked), [
        { number: 1, bot: BOT, server: null, answers: [{ question: 'Ask 1?', reply: 'No' }], asked: 'q1' }
      ])
      await reopen()
      assert.ok(!/has not been sent/.test(root.text), 'once sent, nothing is left of it')
    })
  )
)

test(
  'a bot that replaces its questions while they are half answered swaps nothing: the person goes on when ready',
  inEnglish(() => {
    let decisions = TWO
    return panel(
      [two()],
      [pin(1)],
      async (on) => {
        const { root, asked, press, change, settle, type, button } = on
        await pressLine(on, 0)
        await press('Yes')
        await type('Only by', root.all('.own')[0])
        decisions = [TWO[0]!, { question: 'Which colour?', replies: REPLIES }]
        await change([two({ questionId: 'q1b', asks: ['Snap to the grid?', 'Which colour?'] })])
        await settle()
        assert.match(words(root, '.q').join(' '), /Wide paths\?/, 'the open question stays')
        assert.equal(root.all('.own')[0]!.attributes.value, 'Only by')
        assert.match(
          root.text,
          /Garden Builder asks something else now\. Nothing was sent\. 1 of your 2 answers still fits\. What you wrote moves/
        )
        assert.ok(isOff(button('Send all 2 answers')!), 'nothing is sent to what was replaced')
        await press('Show the new questions')
        assert.match(words(root, '.q').join(' '), /Snap to the grid\?.*Which colour\?/)
        assert.deepEqual(
          states(root),
          ['Picked, not sent', 'Open'],
          'what still fits is kept, words moved are no answer'
        )
        assert.equal(wrote(root), 'Only by')
        await settle(6_000)
        assert.deepEqual(sent(asked), [])
        await press('No')
        await press('Send all 2 answers')
        await settle(4_000)
        const answers = [
          { question: 'Snap to the grid?', reply: 'Yes' },
          { question: 'Which colour?', reply: 'No' }
        ]
        assert.deepEqual(sent(asked), [{ number: 1, bot: BOT, server: null, answers, asked: 'q1b' }])
      },
      {},
      {},
      { details: () => ({ decisions }) }
    )
  })
)

test(
  'an answer refused keeps the card, what was picked and why, to send again',
  inEnglish(() => {
    let reason: string | null = 'mail is down'
    return panel(
      [ask(1)],
      [pin(1)],
      async (on) => {
        const { root, asked, press, settle } = on
        await pressLine(on, 0)
        await press('No')
        await settle(4_000)
        assert.match(root.text, /mail is down/)
        assert.deepEqual(words(root, '.answered .ar'), ['No'])
        reason = null
        await press('Send again')
        await settle(4_000)
        assert.equal(sent(asked).length, 2)
      },
      {},
      {},
      { refuses: () => reason }
    )
  })
)

for (const width of [380, 1390, 2880])
  test(
    `at ${width} px a pick can be changed before it is sent and after, and the others are kept`,
    inEnglish(() =>
      panel(
        [two()],
        [pin(1)],
        async (on) => {
          const { root, asked, press, settle, change } = on
          if (!root.all('li.expanded').length) await pressLine(on, 0)
          await press('Yes')
          await press('Yes')
          await openBox(on, 0)
          await settle(6_000)
          assert.deepEqual(sent(asked), [], 'a pick sends nothing')
          await press('No')
          assert.deepEqual(words(root, '.qb-short .said'), ['No', 'Yes'])
          await press('Send all 2 answers')
          await settle(4_000)
          const answers = (first: string, second: string) => [
            { question: 'Snap to the grid?', reply: first },
            { question: 'Wide paths?', reply: second }
          ]
          assert.deepEqual(sent(asked), [
            { number: 1, bot: BOT, server: null, answers: answers('No', 'Yes'), asked: 'q1' }
          ])
          const yourAnswer = { at: Date.now(), answers: answers('No', 'Yes'), noReply: false }
          await change([two({ status: 'waiting', answeredAt: Date.now(), yourAnswer })])
          await pressLine(on, 0)
          assert.deepEqual(states(root), ['Sent', 'Sent'])
          await openBox(on, 1)
          await press('No')
          assert.deepEqual(states(root), ['Sent', 'Changed, not sent'])
          await press('Send this answer')
          await settle(4_000)
          assert.deepEqual((sent(asked)[1] as { answers: unknown }).answers, [answers('No', 'No')[1]])
        },
        {},
        {},
        { width, details: () => ({ decisions: TWO }) }
      )
    )
  )

const BRIEF_TEXT = `## Your decision
Scope: Garden app

Snap the beds? The beta starts soon.

## Risk
**Medium**
- If you say yes: the beds line up.
- If you say no or wait: they stay as drawn.
- Undo: one press.

## The situation
Two testers dragged beds over each other.

## Evidence and links
- The test log.`
const BRIEF = parseBrief(BRIEF_TEXT)!

for (const width of [380, 560, 1390, 2880])
  for (const pinned of [true, false])
    test(
      `at ${width} px ${pinned ? 'an open thread' : 'a card opened in the list'} shows the risk, yes and no, and the situation with no other press`,
      inEnglish(() =>
        panel(
          [ask(1)],
          pinned ? [pin(1)] : [],
          async ({ root, settle }) => {
            if (!root.all('li.expanded').length) {
              root.all('button.item')[0]!.press()
              await settle()
              await settle()
            }
            const seen = (match: string) => root.all(match).length === 1 && words(root, match)[0]!
            assert.match(seen('.brief-risk') || '', /Medium.*yes ?the beds line up\..*wait ?they stay as drawn\./)
            assert.match(seen('.brief-situation') || '', /Two testers dragged beds over each other\./)
            assert.equal(root.all('.evidence .brief-situation').length, 0, 'said in the card, never beside it')
            const card = root.all('.ask-block')[0]!.childNodes.map((one) => one.attributes.class?.split(' ')[0])
            assert.ok(card.indexOf('why-first') < card.indexOf('replies') && card.includes('why-first'))
            const read = words(root, '.ask-block')[0]!
            const order = [
              'The beta starts soon.',
              'Garden app',
              'Two testers dragged beds',
              'Medium',
              'the beds line up.',
              'they stay as drawn.'
            ].map((part) => read.indexOf(part))
            assert.ok(!order.includes(-1), read)
            assert.deepEqual(
              order,
              [...order].sort((a, b) => a - b),
              'explained, how far it reaches, the situation, the risk'
            )
            if (width < 1000) {
              assert.ok(!root.text.includes('The test log.'), 'the rest waits for a press')
              link(root, /^\s*1 picture/)!.press()
              await settle()
            }
            const place = width < 1000 ? 'li.expanded .later' : '.side .evidence'
            assert.match(words(root, place)[0]!, /The test log\./)
          },
          {},
          {},
          { width, details: () => ({ brief: BRIEF }) }
        )
      )
    )

test(
  'the details are there with the card over a collapse and a new question, go with it, and leave the list as it was',
  inEnglish(() =>
    panel(
      [ask(1), ask(2), ask(3), ask(4, { activityAt: NOW - 6 * DAY })],
      [pin(1)],
      async (on) => {
        const { root, reopen, change, settle } = on
        const shown = () => words(root, '.side .evidence .ev-head b')
        assert.deepEqual(shown(), ['Item 1'])
        await choose(on, /^\s*Last hour/)
        const before = words(root, '.items-list')[0]
        await reopen()
        assert.deepEqual(shown(), ['Item 1'])
        await change([ask(1, { questionId: 'q1b' }), ask(2), ask(3), ask(4, { activityAt: NOW - 6 * DAY })])
        await settle()
        assert.deepEqual(shown(), ['Item 1'])
        assert.equal(words(root, '.items-list')[0], before, 'the same rows and filter')
        const list = root.all('.items-list')[0]!
        await pressItem(on, 1)
        assert.deepEqual(shown(), [])
        assert.ok(root.all('.items-list')[0] === list)
        assert.equal(words(root, '.items-list')[0], before)
      },
      {},
      {},
      { width: 1390, opened: 1, details: () => ({ brief: BRIEF }) }
    )
  )
)

test(
  'the details go into the card as the panel narrows and beside it again as it widens; the bots stay under your turn',
  inEnglish(() =>
    panel(
      [ask(1), ask(2, { status: 'in_progress', question: null, questionId: null, stalled: STALLED }), ask(3)],
      [pin(1), pin(2)],
      async (on) => {
        const { root, asked, press, widen, settle } = on
        for (const width of [1390, 2880, 1390]) {
          await widen(width)
          assert.equal(root.all('.side .evidence').length, 1)
          assert.equal(rowsIn(root).length, 1, 'the list stays')
          assert.match(lines(root, '.bots')[0]!, /Item 2 ?Stalled/)
        }
        await widen(380)
        assert.equal(root.all('.evidence').length, 0, 'in the card on a narrow panel')
        link(root, /^\s*1 picture/)!.press()
        await settle()
        assert.equal(root.all('.yours .later').length, 1)
        await widen(1390)
        await pressItem(on, 2)
        assert.deepEqual([openCards(root), words(root, '.side .ev-head b')], [[2], ['Item 2']])
        await press('Nudge')
        assert.ok(asked.some((one) => one.name === 'item.nudge'))
      },
      {},
      {},
      { width: 1390, opened: 1 }
    )
  )
)

test(
  'small pictures keep their place in the card from the start, are read once, and a press shows one large',
  inEnglish(async () => {
    const two = [
      { id: 'p1', name: 'Bed map' },
      { id: 'p2', name: 'Path map' }
    ]
    const picture = { state: 'read', type: 'image/png', data: 'AAAA', parts: 1 }
    for (const [width, pinned] of [
      [380, true],
      [1390, true],
      [2880, true],
      [1390, false]
    ] as const)
      await panel(
        [ask(31), ask(32)],
        [pinned ? pin(31) : pin(32)],
        async (on) => {
          const { root, asked, press, settle } = on
          const small = () => root.all('.small-pictures button')
          assert.deepEqual(
            small().map((one) => [one.attributes['aria-label'], one.attributes['aria-pressed'], one.all('img').length]),
            [
              // beside the card the first one shows from the start
              ['Show picture Bed map', String(width > 1000), 1],
              ['Show picture Path map', 'false', 1]
            ]
          )
          const block = root.all('.ask-block')[0]!.childNodes.map((one) => one.attributes.class?.split(' ')[0])
          assert.equal(block.indexOf('small-pictures') + 1, block.indexOf('replies'), 'right above the replies')
          await press('Show picture Path map')
          await settle(200)
          const place = width > 1000 ? '.evidence' : '.later'
          assert.match(words(root, `${place} .picture`)[0]!, /Path map ?2 of 2/)
          assert.deepEqual(
            small().map((one) => one.attributes['aria-pressed']),
            ['false', 'true']
          )
          await press('Show picture Bed map')
          assert.match(words(root, `${place} .picture`)[0]!, /Bed map ?1 of 2/, 'another press shows another')
          assert.equal(asked.filter((one) => one.name === 'item.picture').length, 2, 'each read once for both')
        },
        {},
        {},
        { width, opened: 31, details: () => ({ pictures: two }), picture }
      )
  })
)

test(
  'a small picture that can’t be read keeps its place, and the evidence says why',
  inEnglish(() =>
    panel(
      [ask(1)],
      [pin(1)],
      async (on) => {
        const { root, press, settle } = on
        assert.equal(root.all('.small-pictures button').length, 1)
        assert.equal(root.all('.small-pictures img').length, 0)
        await press('Show picture Bed map')
        await settle()
        assert.match(words(root, '.evidence .picture-why')[0]!, /Bed map: not copied from the NAS yet/)
      },
      {},
      {},
      { width: 1390, opened: 1 }
    )
  )
)

for (const width of [380, 560, 1390, 2880])
  test(
    `at ${width} px every open item is pinned or in the list, whatever it waits on`,
    inEnglish(() => {
      const { item: ready, quality } = toMerge(5)
      const items = [
        ask(1),
        ask(2, { status: 'in_progress', stalled: STALLED }),
        ask(3, { status: 'planned' }),
        ask(4, { snoozedUntil: Date.now() + 2 * DAY }),
        ready,
        ask(6, { bot: 'Lighthouse', uid: 'nas6' }),
        ask(6),
        ask(7, { createdAt: Date.now() + 1000 })
      ]
      return panel(
        items,
        [pin(1), pin(2), pin(5)],
        async ({ root, settle }) => {
          const inFocus = new Set(root.all('.thread .item').map((one) => one.attributes['data-key']))
          const counted = Number(/^All items ?(\d+) ?3 more/.exec(words(root, '.list-head')[0]!)![1])
          assert.equal(inFocus.size, 3)
          assert.equal(inFocus.size + counted, items.length)
          assert.match(words(root, '.list-head')[0]!, /3 more pinned, above/)
          assert.equal(rowsIn(root).length, counted - 1, 'the snoozed one behind its line')
          root.all('.snoozed-head')[0]!.press()
          await settle()
          assert.match(words(root, '.snoozed-head')[0]!, /1 snoozed/)
          const rows = new Set([...inFocus, ...root.all('.items-list .item').map((one) => one.attributes['data-key'])])
          assert.deepEqual([...rows].sort(), items.map(itemKey).sort())
        },
        quality,
        {},
        { width, opened: 1 }
      )
    })
  )

test(
  'items with the same number on two computers keep their own answers and their own cards',
  inEnglish(() =>
    panel(
      [
        ask(1),
        ask(1, {
          bot: 'Lighthouse',
          server: 'NAS',
          uid: 'nas1',
          title: 'NAS item',
          questionId: 'n1',
          question: 'NAS ask?'
        })
      ],
      [pin(1), { do: 'pin', bot: 'Lighthouse', number: 1 }],
      async (on) => {
        const { root, asked, press, type, reopen, settle } = on
        await pressLine(on, 0)
        await type('for the first', root.all('.own')[0])
        await pressLine(on, 1)
        assert.match(words(root, '.q')[0]!, /NAS ask\?/)
        assert.equal(root.all('.own')[0]!.attributes.value ?? '', '')
        await type('for the NAS', root.all('.own')[0])
        await reopen()
        assert.equal(root.all('.own')[0]!.attributes.value, 'for the NAS')
        await press('Use this answer')
        await settle(4_000)
        assert.deepEqual(sent(asked), [
          {
            number: 1,
            bot: 'Lighthouse',
            server: 'NAS',
            answers: [{ question: 'NAS ask?', reply: 'for the NAS' }],
            asked: 'n1'
          }
        ])
        await pressLine(on, 0)
        assert.equal(root.all('.own')[0]!.attributes.value, 'for the first')
      }
    )
  )
)

test(
  'the open question stays while the person writes, whatever comes in before it',
  inEnglish(() =>
    panel(
      [ask(2), ask(3)],
      [pin(3), pin(2)],
      async ({ root, change, type, settle }) => {
        await type('Not before spring', root.all('.own')[0])
        const { quality: _ } = toMerge(2)
        await change([ask(1), ask(2, { createdAt: NOW - 9 * DAY }), ask(3)])
        await settle(1_000)
        assert.match(words(root, '.q')[0]!, /Ask 3\?/)
        assert.equal(root.all('.own')[0]!.attributes.value, 'Not before spring')
      },
      {},
      {},
      { width: 1390, opened: 3 }
    )
  )
)

test(
  'a filter stays on over a collapse and with nothing left that matches, until it is cleared',
  inEnglish(async () => {
    for (const width of [380, 1390, 2880])
      await panel(
        [ask(1), ask(2, { activityAt: NOW - 6 * DAY }), ask(3)],
        [pin(1)],
        async (on) => {
          const { root, press, settle, reopen, asked, change } = on
          const bar = () => words(root, '.filter-bar')[0] ?? ''
          await choose(on, /^\s*Quiet 5\+ days/)
          assert.deepEqual(rowsIn(root), [2])
          assert.match(bar(), /^1 of 2 ?Quiet 5\+ days ?Show all 2$/)
          assert.match(words(root, '.filter-hides')[0]!, /^This filter hides 1 that needs you\.$/)
          await pressItem(on, 2)
          await reopen()
          assert.match(root.all('.items-list li.expanded')[0]!.text, /Ask 2\?/)
          await press('Yes')
          await settle(4_000)
          assert.equal(sent(asked).length, 1)
          assert.equal(root.all('.items-list li.expanded').length, 0)
          await change([ask(1), answered(2, { activityAt: NOW - 6 * DAY }), ask(3)])
          assert.deepEqual(rowsIn(root), [2], 'it keeps its place while the panel says it was sent')
          await settle(5_000)
          for (const again of [false, true]) {
            if (again) await reopen()
            assert.deepEqual(rowsIn(root), [])
            assert.match(bar(), /^0 of 2 ?Quiet 5\+ days/)
            assert.match(words(root, '.list-body')[0]!, /Nothing matches Quiet 5\+ days ?The filter stays on/)
            assert.match(words(root, '.view')[0]!, /Inbox ?2/, 'the Inbox counts everything')
          }
          // out of the way by its own button, with the keyboard still in the list
          await choose(on, /^\s*Show all 2/)
          await settle(200)
          assert.deepEqual([bar(), rowsIn(root)], ['', [3, 2]])
          assert.ok((document.activeElement as unknown as MountedNode).closest('.items-list'))
          await reopen()
          assert.equal(bar(), '')
        },
        {},
        {},
        { width }
      )
  })
)

test(
  'a thread name half typed is still there after a collapse',
  inEnglish(() =>
    panel([ask(1)], [pin(1)], async (on) => {
      const { root, asked, press, type, reopen } = on
      await pressLine(on, 0)
      await press('Edit thread Item 1')
      await type('Bed m', root.all('.edit-name input')[0])
      await reopen()
      assert.equal(root.all('.edit-name input')[0]!.attributes.value, 'Bed m')
      await press('Save')
      assert.deepEqual(changesOf(asked), [{ do: 'rename', thread: 't0-0', name: 'Bed m' }])
      assert.equal(root.all('.edit-thread').length, 0)
    })
  )
)

test(
  'what changes a thread opens right under its name, above the question, and its keys stay in it',
  inEnglish(() =>
    panel([ask(1), ask(2)], [pin(1)], async (on) => {
      const { root, asked, press, key, cards } = on
      await pressLine(on, 0)
      await press('Edit thread Item 1')
      const card = words(root, '.thread.open')[0]!
      assert.ok(card.indexOf('Unpin') < card.indexOf('Ask 1?'), card)
      await key('r', root.all('.edit-name input')[0]!)
      await key('Escape', root.all('.edit-name input')[0]!)
      assert.equal(root.all('.edit-thread').length, 0)
      assert.equal(cards()[0]!.all('.q').length, 1, 'the card stays open')
      assert.ok(!asked.some((one) => one.name === 'item.snooze'))
    })
  )
)

test(
  'snooze offers its three days, and what is set aside leaves your turn',
  inEnglish(() =>
    panel([ask(1)], [pin(1)], async (on) => {
      const { root, asked, press, settle, change } = on
      await pressLine(on, 0)
      await press('Snooze until…')
      assert.match(words(root, '.menu')[0]!, /Set this question aside until/)
      assert.equal(root.all('.menu button').length, 3)
      root.all('.menu button')[1]!.press()
      await settle()
      const until = (asked.find((one) => one.name === 'item.snooze')!.input as { until: number }).until
      await change([ask(1, { snoozedUntil: until })])
      assert.match(root.text, /Nothing pinned needs you\./)
      assert.match(lines(root, '.bots')[0]!, /Snoozed until/)
    })
  )
)

const twoOn = (width: number, fields: World = {}): World => ({
  width,
  details: () => ({ decisions: TWO }),
  ...fields
})
const field = (root: MountedNode) => root.all('.own')[0]!
const wrote = (root: MountedNode) => field(root).attributes.value

test(
  'a digit answers nothing while the question is not on screen',
  inEnglish(() => {
    let broken = false
    const details = () => {
      if (broken) throw new Error('locked')
      return { decisions: TWO }
    }
    return panel(
      [ask(1)],
      [pin(1)],
      async ({ root, asked, press, key, reopen, settle, stored }) => {
        await press('Yes')
        broken = true
        await reopen()
        const before = JSON.stringify(stored.get('drafts'))
        await key('2', root)
        await settle(5_000)
        assert.equal(JSON.stringify(stored.get('drafts')), before)
        assert.deepEqual(sent(asked), [])
        assert.equal(root.all('.side .skeleton').length, 0, 'no details are said to load')
      },
      {},
      {},
      twoOn(1390, { details, opened: 1 })
    )
  })
)

test(
  'a digit pressed outside both cards answers yours, not the one open among the bots',
  inEnglish(() => {
    const aside = ask(2, { snoozedUntil: Date.now() + DAY })
    return panel(
      [ask(1), aside, ask(3)],
      [pin(1), pin(2), pin(3)],
      async (on) => {
        const { root, asked, key, settle, cards } = on
        const at = (title: RegExp) => cards().findIndex((one) => title.test(one.text))
        await pressLine(on, at(/Item 2/))
        await pressLine(on, at(/Item 3/))
        await key('2', root)
        await settle(5_000)
        assert.deepEqual(
          sent(asked).map((one) => (one as { number: number }).number),
          [3]
        )
      },
      {},
      {},
      { width: 2880 }
    )
  })
)

test(
  'a bot that stops asking and asks again gets no old answer, and what was written goes along',
  inEnglish(() => {
    let decisions = TWO
    return panel(
      [ask(1)],
      [pin(1)],
      async ({ root, asked, press, type, change, settle }) => {
        await press('Yes')
        await type('Only by the pond')
        decisions = []
        await change([ask(1, { status: 'in_progress', questionId: null, question: null })])
        decisions = [
          { question: 'Snap to the grid?', replies: [{ label: 'Left grid', recommended: true }] },
          { question: 'Colour?', replies: REPLIES }
        ]
        await change([ask(1, { questionId: 'q9' })])
        await settle()
        assert.match(words(root, '.replaced')[0]!, /asks something else now.*0 of your 2 answer.*What you wrote/)
        await press('Show the new questions')
        assert.match(words(root, '.q')[0]!, /Snap to the grid\?/)
        assert.equal(wrote(root), 'Only by the pond')
        assert.deepEqual(states(root), ['Open', 'Open'])
        await settle(5_000)
        assert.deepEqual(sent(asked), [])
      },
      {},
      {},
      { width: 1390, opened: 1, details: () => ({ decisions }) }
    )
  })
)

test(
  'words typed come back with Undo, whether they were used or a reply was picked over them',
  inEnglish(() =>
    panel([ask(1)], [pin(1)], async (on) => {
      const { root, press, type } = on
      await pressLine(on, 0)
      await type('Only the east bed')
      await press('Use this answer')
      await press('Undo sending Only the east bed')
      assert.equal(wrote(root), 'Only the east bed')
      await press('Yes')
      await press('Undo sending Yes')
      assert.equal(wrote(root), 'Only the east bed')
    })
  )
)

test(
  'words typed and not sent outlive the answers sent before them',
  inEnglish(() => {
    let decisions = TWO
    return panel(
      [two(), ask(2)],
      [pin(1)],
      async (on) => {
        const { root, asked, press, type, settle, change, stored } = on
        const typed = (key: string) =>
          Object.values(
            (stored.get('drafts') as Record<string, { typed: Record<string, string> }>)[key]?.typed ?? {}
          ).filter(Boolean)
        await press('Yes')
        await press('Send 1 of 2 answers')
        // written while the other answer leaves
        await type('Wide at the gate')
        await settle(5_000)
        assert.deepEqual(repliesSent(asked), [['Yes']])
        assert.deepEqual(typed(`${BOT}#1`), ['Wide at the gate'])
        assert.equal(root.all('li.expanded').length, 1, 'the card stays for what is left')
        decisions = [{ question: 'And the gate?', replies: REPLIES }]
        await change([ask(1, { questionId: 'q8' }), ask(2)])
        await press('Show the new questions')
        assert.equal(wrote(root), 'Wide at the gate')
        assert.equal(sent(asked).length, 1)
      },
      {},
      {},
      { width: 1390, opened: 1, details: () => ({ decisions }) }
    )
  })
)

test(
  'the card open in the list is there after a collapse, far down it and among the snoozed',
  inEnglish(async () => {
    const many = Array.from({ length: 14 }, (_, at) => ask(at + 1, { createdAt: NOW - at * 1000 }))
    const aside = ask(20, { snoozedUntil: Date.now() + DAY })
    for (const width of [380, 1390])
      for (const number of [14, 20])
        await panel(
          [...many, aside],
          [pin(1)],
          async ({ root, fire, type, reopen }) => {
            await fire('item.focus', { bot: BOT, number, unfold: true })
            await type('Half a thought', root.all('.items-list .own')[0]!)
            await reopen()
            assert.equal(root.all('.items-list li.expanded').length, 1, `${number} at ${width}`)
            assert.equal(root.all('.items-list .own')[0]!.attributes.value, 'Half a thought')
          },
          {},
          {},
          { width }
        )
  })
)

test(
  'a card open among the bots stays open when the panel narrows',
  inEnglish(() =>
    panel(
      [ask(1), ask(2, { snoozedUntil: Date.now() + DAY })],
      [pin(1), pin(2)],
      async (on) => {
        const { root, cards, widen } = on
        await pressLine(
          on,
          cards().findIndex((one) => /Item 2/.test(one.text))
        )
        await widen(380)
        assert.match(words(root, '.thread.open')[0]!, /Item 2/)
      },
      {},
      {},
      { width: 1390 }
    )
  )
)

test(
  'the explanation is that of the question on the card: marked when the bot has new ones',
  inEnglish(() => {
    let of = 'the old map'
    return panel(
      [ask(1), ask(2)],
      [pin(1), { do: 'add', thread: 't0-0', bot: BOT, number: 2 }],
      async ({ root, type, change, settle }) => {
        await type('Half')
        of = 'the new map'
        await change([ask(1, { questionId: 'q7' }), ask(2)])
        await settle()
        assert.match(words(root, '.yours .detail')[0]!, /This is about the new questions\. ?.*the new map/)
      },
      {},
      {},
      { width: 1390, opened: 1, details: () => ({ explanation: `Why: ${of}` }) }
    )
  })
)

/** The bot replaced its question, and the card read the new one before the board did. */
const ahead: World = {
  details: () => ({ questionId: 'q2', decisions: [{ question: 'And now?', replies: REPLIES }] })
}
const caughtUp = () => ask(1, { questionId: 'q2', question: 'And now?' })

test(
  'an answer keeps its Undo when the board catches up with its question while it leaves',
  inEnglish(async () => {
    for (const width of [380, 1390, 2880])
      for (const takeBack of ['Undo sending No', 'Change the answer to: And now?'])
        await panel(
          [ask(1)],
          [pin(1)],
          async (on) => {
            const { root, asked, press, change, settle, cards } = on
            if (!cards()[0]!.all('li.expanded').length) await pressLine(on, 0)
            await press('No')
            await change([caughtUp()])
            assert.ok(!/has not been sent/.test(root.text), 'it is on its way')
            assert.match(root.all('.detail .pending')[0]?.text ?? '', /No/)
            await press(takeBack)
            await settle(5_000)
            assert.deepEqual(sent(asked), [], `${takeBack} at ${width}`)
          },
          {},
          {},
          { width, ...ahead }
        )
  })
)

test(
  'an answer refused is said on the card, also when the board catches up with its question meanwhile',
  inEnglish(() =>
    panel(
      [ask(1)],
      [pin(1)],
      async ({ root, press, change, settle }) => {
        await press('No')
        await change([caughtUp()])
        await settle(4_000)
        assert.match(root.all('.detail [role="alert"]')[0]?.text ?? '', /The bot asks something else/)
        await change([ask(1, { questionId: 'q3' })])
        assert.equal(root.all('.detail .sent').length, 0)
      },
      {},
      {},
      { width: 1390, opened: 1, ...ahead, refuses: () => 'The bot asks something else' }
    )
  )
)

test(
  'an answer the bot’s question changed under says why it was refused, until the person goes on',
  inEnglish(() =>
    panel(
      [ask(1)],
      [pin(1)],
      async ({ root, press, change, settle, button }) => {
        await press('No')
        await change([ask(1, { questionId: 'q3' })])
        await settle(4_000)
        assert.match(root.all('.detail [role="alert"]')[0]?.text ?? '', /The bot asks something else/)
        assert.ok(!button('Send again'), 'what the bot no longer asks is not sent again')
        await press('Show the new questions')
        assert.equal(root.all('.detail [role="alert"]').length, 0)
      },
      {},
      {},
      { width: 1390, opened: 1, refuses: () => 'The bot asks something else' }
    )
  )
)

test(
  'a merge made, and a question read, before the board caught up with it stay said once it does',
  inEnglish(() => {
    const { item: one, quality } = toMerge(1)
    const now = { ...caughtUp(), prs: one.prs, saidReady: one.saidReady }
    return panel(
      [one],
      [pin(1)],
      async ({ root, press, change }) => {
        await press('Merge example/garden-app#42')
        await press('Merge')
        assert.match(root.text, /Merged example/)
        await change([now])
        assert.match(root.text, /Merged example/)
        assert.equal(root.all('.yours .unread').filter((one) => one.attributes.class!.includes('on')).length, 0)
        await change([{ ...now, questionId: 'q3' }])
        assert.ok(!/Merged example/.test(root.text), 'a new question starts afresh')
      },
      quality,
      { merged: true, told: true, answered: false },
      { width: 1390, opened: 1, ...ahead }
    )
  })
)

/** The keys a digit reached: what was sent, by item. */
const answeredBy = (asked: Panel['asked']) => sent(asked).map((one) => (one as { number: number }).number)

test(
  'a digit answers only the question the keyboard is on: not from another row, nor from a button elsewhere',
  inEnglish(async () => {
    for (const width of [380, 1390, 2880])
      await panel(
        [ask(1), ask(3), ask(4)],
        [pin(1), pin(4)],
        async (on) => {
          const { root, asked, key, settle, cards, button } = on
          if (!cards()[0]!.all('li.expanded').length) await pressLine(on, 0)
          const row = (number: number) =>
            root.all('button.item').find((one) => one.attributes['data-key'] === `${BOT}#${number}`)!
          for (const elsewhere of [row(3), row(4), button('Refresh')!, root.all('.items-list .chip')[0]!]) {
            elsewhere.focus()
            await key('2')
          }
          await settle(5_000)
          assert.deepEqual(answeredBy(asked), [], `at ${width}`)
          row(1).focus()
          await key('2')
          await settle(5_000)
          assert.deepEqual(answeredBy(asked), [1], `at ${width}`)
        },
        {},
        {},
        { width }
      )
  })
)

test(
  'a digit never answers a question scrolled out of sight, with the keyboard on its card or on nothing',
  inEnglish(async () => {
    for (const width of [380, 1390, 2880])
      for (const part of ['.ask-block', '.ask-block .q', '.replies'])
        await panel(
          [ask(1)],
          [pin(1)],
          async (on) => {
            const { root, asked, key, settle, cards } = on
            if (!cards()[0]!.all('li.expanded').length) await pressLine(on, 0)
            const away = cards()[0]!.all(part)[0]!
            away.away = true
            await key('2', root)
            await key('2', cards()[0]!.all('.item')[0]!)
            await settle(5_000)
            assert.deepEqual(answeredBy(asked), [], `${part} at ${width}`)
            away.away = false
            await key('2', root)
            await settle(5_000)
            assert.deepEqual(answeredBy(asked), [1])
          },
          {},
          {},
          { width }
        )
  })
)

test(
  'with the keyboard on nothing, a digit answers the question of the one open card, in a thread or in the list',
  inEnglish(() =>
    panel(
      [ask(1), ask(2)],
      [pin(1)],
      async (on) => {
        const { root, asked, key, settle } = on
        await pressItem(on, 2)
        await key('2', root)
        await settle(5_000)
        assert.deepEqual(answeredBy(asked), [2])
      },
      {},
      {},
      { width: 2880, opened: 1 }
    )
  )
)

test(
  'words typed while an answer is changed, or before a reply was picked over them, move to the new question',
  inEnglish(async () => {
    for (const changing of [true, false]) {
      let decisions = TWO
      await panel(
        [ask(1)],
        [pin(1)],
        async (on) => {
          const { root, press, type, change, reopen } = on
          if (!changing) await type('Only by the pond')
          await press('Yes')
          if (changing) {
            await openBox(on, 0)
            await type('Only by the pond')
          }
          decisions = [{ question: 'And the gate?', replies: REPLIES }]
          await change([ask(1, { questionId: 'q9' })])
          assert.match(words(root, '.replaced')[0]!, /What you wrote moves/)
          await press('Show the new questions')
          assert.equal(wrote(root), 'Only by the pond')
          await reopen()
          assert.equal(wrote(root), 'Only by the pond')
        },
        {},
        {},
        { width: 1390, opened: 1, details: () => ({ decisions }) }
      )
    }
  })
)

const WHY = 'The old map fades in the sun.'
const EXPLAINED = parseBrief(`## Your decision
${WHY}

## Risk
**Low**
- If you say yes: it goes up today.
- If you say no: it waits.

## The situation
The board is dry.

## Evidence and links
- The bed list.`)!
const said = { at: NOW - 60_000, answers: [{ question: 'Ask 1?', reply: 'Yes, by the gate' }], noReply: false }

test(
  'an opened card shows the question, your answer to it and all its brief says, wherever the item stands',
  inEnglish(async () => {
    const decided = { status: 'waiting' as const, quickReply: null, yourAnswer: said }
    const cases: Record<string, { fields: Partial<BotItem>; detail?: Partial<ItemDetail>; shows: RegExp[] }> = {
      'asks you': { fields: {}, shows: [/Ask 1\?/] },
      'your answer not read yet': {
        fields: { ...decided, answeredAt: said.at },
        shows: [/Ask 1\?/, /Yes, by the gate/]
      },
      'its bot wrote since': { fields: decided, shows: [/Ask 1\?/, /You said at .*Yes, by the gate/] },
      'in progress, its question still on it': {
        fields: { status: 'in_progress', quickReply: null },
        shows: [/Ask 1\?/]
      },
      'asks something new': {
        fields: { question: 'Ask again?', questionId: 'q2', yourAnswer: said },
        shows: [/Ask again\?/, /You said at .*Ask 1\?.*Yes, by the gate/]
      },
      'asks nothing, and has your answer': {
        fields: { ...decided, question: null, questionId: null },
        shows: [/You said at .*Ask 1\?.*Yes, by the gate/]
      },
      'asks nothing, not read yet': {
        fields: { ...decided, answeredAt: said.at },
        detail: { decisions: [] },
        shows: [/You said at .*Ask 1\?.*Yes, by the gate/]
      }
    }
    for (const width of [380, 1390, 2880])
      for (const [name, { fields, detail = {}, shows }] of Object.entries(cases))
        await panel(
          [ask(1, fields)],
          [pin(1)],
          async (on) => {
            const { root, cards } = on
            if (!cards()[0]!.all('li.expanded').length) await pressLine(on, 0)
            const card = words(root, '.thread.open .detail')[0]!
            for (const shown of [...shows, WHY]) assert.match(card, new RegExp(shown), `${name} at ${width}: ${card}`)
            assert.equal(root.text.split(WHY).length, 2, `${name}: once`)
          },
          {},
          {},
          { width, details: () => ({ brief: EXPLAINED, ...detail }) }
        )
  })
)

test(
  'what the brief says of the decision stays on the card while the answer leaves, once sent, and beside new questions',
  inEnglish(async () => {
    for (const width of [380, 1390, 2880])
      await panel(
        [ask(1)],
        [pin(1)],
        async (on) => {
          const { root, press, settle, change, cards } = on
          if (!cards()[0]!.all('li.expanded').length) await pressLine(on, 0)
          await press('Yes')
          assert.match(words(root, '.thread.open .detail')[0]!, new RegExp(`Ask 1.*Yes.*${WHY}`))
          await press('Undo sending Yes')
          await change([ask(1, { questionId: 'q2' })])
          await settle()
          assert.equal(root.all('.replaced').length, 1)
          assert.equal(root.text.split(WHY).length, 2, `once at ${width}`)
          assert.match(root.text, new RegExp(`This is about the new questions\\..*${WHY}`), `at ${width}`)
        },
        {},
        {},
        { width, details: () => ({ brief: EXPLAINED }) }
      )
  })
)

test(
  'a card whose content can’t be read still shows what is asked and what you answered',
  inEnglish(() =>
    panel(
      [ask(1, { status: 'waiting', yourAnswer: said })],
      [pin(1)],
      async (on) => {
        if (!on.cards()[0]!.all('li.expanded').length) await pressLine(on, 0)
        assert.match(words(on.root, '.thread.open .detail')[0]!, /locked.*Ask 1\?.*Yes, by the gate/)
      },
      {},
      {},
      {
        details: () => {
          throw new Error('locked')
        }
      }
    )
  )
)

test(
  'words moved to another question say so beside it, are not cut, and stop saying so once taken up',
  inEnglish(async () => {
    const long = 'east bed '.repeat(100).trim()
    for (const width of [380, 1390]) {
      let decisions = TWO
      await panel(
        [ask(1)],
        [pin(1)],
        async (on) => {
          const { root, asked, press, type, settle, change, cards, reopen } = on
          const opened = async () => {
            if (!cards()[0]!.all('li.expanded').length) await pressLine(on, 0)
          }
          await opened()
          await press('Yes')
          await press('Send 1 of 2 answers')
          await type(long)
          await settle(5_000)
          decisions = [{ question: 'Delete the old map?', replies: REPLIES }]
          await change([ask(1, { questionId: 'q8' })])
          await opened()
          await press('Show the new questions')
          assert.equal(wrote(root), long)
          assert.match(words(root, '.moved')[0] ?? '', /You wrote this for an earlier question/)
          await type(`${long} and more`)
          assert.match(words(root, '.moved')[0] ?? '', /earlier question/)
          decisions = [{ question: 'And the pond?', replies: REPLIES }]
          await change([ask(1, { questionId: 'q9' })])
          await press('Show the new questions')
          await settle()
          await reopen(width)
          await opened()
          assert.match(words(root, '.moved')[0] ?? '', /earlier question/, 'also after a collapse')
          await type('')
          assert.equal(root.all('.moved').length, 0)
          await type('Leave it')
          assert.equal(root.all('.moved').length, 0, 'these are for this question')
          assert.equal(sent(asked).length, 1)
        },
        {},
        {},
        { width, details: () => ({ decisions }) }
      )
    }
  })
)

test(
  'words begun for a bot that is missing when the panel opens stay in the store; those of an item gone from a bot that was read do not',
  inEnglish(() => {
    const begunOn = (question: string) => ({
      question,
      asks: [{ question: 'Path?', replies: REPLIES }],
      held: {},
      typed: { 'Path?': 'Wait for May' },
      picked: { 'Path?': ['Yes'] },
      reopened: null,
      changed: [],
      at: NOW
    })
    const away = begunOn('far')
    return panel(
      [ask(1)],
      [pin(1)],
      async ({ stored, settle }) => {
        await settle(1_500)
        assert.deepEqual(stored.get('drafts'), { 'Far Keeper#9': away })
      },
      {},
      {},
      { stored: [['drafts', { 'Far Keeper#9': away, [`${BOT}#8`]: begunOn('q8') }]] }
    )
  })
)

test(
  'keeping the answer already sent keeps the words typed for something else',
  inEnglish(() => {
    const draft = {
      question: 'q1',
      asks: [{ question: 'Ask 1?', replies: REPLIES }],
      held: { 'Ask 1?': 'No' },
      typed: { 'And the gate?': 'Wide' },
      reopened: null,
      changed: [],
      at: NOW
    }
    return panel(
      [answered(1, { yourAnswer: { ...said, at: NOW - DAY } })],
      [pin(1)],
      async (on) => {
        if (!on.cards()[0]!.all('li.expanded').length) await pressLine(on, 0)
        await on.press('Keep my answer')
        const kept = on.stored.get('drafts') as Record<string, { held: object; typed: object }>
        assert.deepEqual([kept[`${BOT}#1`]?.held, kept[`${BOT}#1`]?.typed], [{}, { 'And the gate?': 'Wide' }])
      },
      {},
      {},
      { stored: [['drafts', { [`${BOT}#1`]: draft }]] }
    )
  })
)

test(
  'a file that can’t be opened here is named on the card, with the computer it is on',
  inEnglish(async () => {
    for (const [on, computer] of [
      ['NAS', 'NAS'],
      [null, 'this computer']
    ] as const)
      for (const width of [380, 1390])
        await panel(
          [ask(1)],
          [pin(1)],
          async (panelOn) => {
            if (!panelOn.cards()[0]!.all('li.expanded').length) await pressLine(panelOn, 0)
            assert.match(
              panelOn.root.text.replace(/\s+/g, ' '),
              new RegExp(`plan\\.pdf: This file is on ${computer} and can't be opened here`)
            )
          },
          {},
          {},
          { width, details: () => ({ files: { attached: [], names: ['plan.pdf'], on } }) }
        )
  })
)

const PLAN = { id: 'e1-f0', name: 'plan.md', type: 'text/markdown' } as const
const PAGES = { id: 'e1-f1', name: 'pages.html', type: 'text/html' } as const
const fileRead = (text: string): PicturePart => ({
  state: 'read',
  type: 'text/plain',
  data: Buffer.from(text).toString('base64'),
  parts: 1
})

/** What has the keyboard. */
const focused = () => document.activeElement as unknown as MountedNode

test(
  'an attached file is read when it is opened, shows over a narrow panel, and Escape, Close or a press beside it closes it',
  inEnglish(async () => {
    for (const width of [380, 990])
      await panel(
        [ask(1)],
        [pin(1)],
        async (on) => {
          const { root, asked, press, key, cards, settle } = on
          if (!cards()[0]!.all('li.expanded').length) await pressLine(on, 0)
          const reads = () => asked.filter((one) => one.name === 'item.file').map((one) => one.input)
          assert.deepEqual(reads(), [], 'not with the card')
          const card = cards()[0]!.text
          await press('Open plan.md')
          assert.deepEqual(reads(), [{ number: 1, bot: BOT, server: null, id: 'e1-f0', part: 0 }])
          const [dialog] = root.all('dialog.large')
          assert.ok(dialog!.open)
          assert.equal(dialog!.all('.md strong')[0]!.text, 'north')
          // the panel's keys do nothing behind it
          await key('1', dialog!.all('.large-button')[0]!)
          assert.ok(!asked.some((one) => one.name === 'item.answer'))
          dialog!.all('.large-text')[0]!.press()
          await settle()
          assert.equal(root.all('dialog.large').length, 1, 'a press on the text leaves it open')
          await key('Escape', dialog!.all('.large-button')[0]!)
          assert.equal(root.all('dialog.large').length, 0, 'Escape closes it')
          assert.equal(cards()[0]!.text, card, 'and does nothing to the card')
          await press('Open plan.md')
          root.all('dialog.large .large-button')[0]!.press()
          await settle()
          assert.equal(root.all('dialog.large').length, 0, 'Close closes it')
          assert.equal(cards()[0]!.text, card)
          await press('Open pages.html')
          const [frame] = root.all('dialog.large iframe')
          assert.equal(frame!.attributes.sandbox, 'allow-scripts')
          assert.ok(frame!.attributes.srcdoc!.endsWith('The **north** bed'))
          frame!.press()
          await settle()
          assert.equal(
            root.all('iframe').length,
            1,
            'a press on the border of the page, which is the panel’s, leaves it open'
          )
          root.all('dialog.large')[0]!.press()
          await settle()
          assert.equal(root.all('iframe').length, 0, 'a press beside it closes it')
        },
        {},
        {},
        {
          width,
          details: () => ({ files: { attached: [PLAN, PAGES], names: [], on: null } }),
          files: () => fileRead('The **north** bed')
        }
      )
  })
)

test(
  'no key typed for an open file, or right after it closed by one, answers, snoozes or moves anything in the panel',
  inEnglish(async () => {
    const stays = ['item.show', 'item.file', 'item.picture', 'board.load', 'board.latest']
    /** Types it where the keyboard is, a space or Enter pressing the button that has it, as in a browser. */
    const type = async ({ key }: Panel, text: readonly string[]) => {
      for (const one of text) {
        const on = focused()
        await key(one, on)
        if ((one === ' ' || one === 'Enter') && on.localName === 'button') on.press()
      }
    }
    const TYPED = [...'bed 1', ...'bed row', 'Enter', 'j', 'k', 'c', '2', 'ArrowLeft', 'ArrowDown', '?']
    for (const { opened, copied, before } of [
      { opened: 'as it opened', copied: true, before: async () => {} },
      { opened: 'after Try again', copied: false, before: ({ press }: Panel) => press('Try again') },
      // a press on an empty place can leave the keyboard to the page around the dialog
      { opened: 'with the keyboard nowhere', copied: true, before: async ({ root }: Panel) => root.focus() }
    ]) {
      let there = copied
      await panel(
        [ask(1)],
        [pin(1)],
        async (on) => {
          const { root, asked, cards, settle, key, pass } = on
          if (!cards()[0]!.all('li.expanded').length) await pressLine(on, 0)
          await on.press('Open pages.html')
          there = true
          await before(on)
          // what is open over the panel is drawn from inside the card
          const cardText = () => cards()[0]!.text.replace(root.all('dialog.large')[0]?.text ?? '', '')
          const card = cardText()
          const done = () => asked.map((one) => one.name).filter((name) => !stays.includes(name))
          const already = done()
          const nothingDone = async (when: string) => {
            // an answer leaves only once it can no longer be taken back
            await settle(5_000)
            assert.deepEqual(done(), already, `${opened}, ${when}`)
            assert.equal(cardText(), card, `${opened}, ${when}`)
          }
          const had = focused()
          await type(on, TYPED)
          assert.equal(root.all('dialog.large').length, 1, `${opened}: typing leaves it open`)
          assert.ok(focused() === had)
          await nothingDone('while it is open')
          await key('Escape', root.all('dialog.large')[0]!)
          assert.equal(root.all('dialog.large').length, 0)
          const [button] = cards()[0]!.all('.file-open button')
          button!.focus()
          await type(on, ['Escape', ...TYPED.filter((one) => one !== ' ' && one !== 'Enter')])
          await nothingDone('right after it closed')
          // the panel has its keys back once nothing was typed for a moment
          await pass(2_000)
          assert.ok(focused() === button)
          await key('1', button)
          await settle(5_000)
          assert.ok(done().includes('item.answer'), opened)
        },
        {},
        {},
        {
          details: () => ({ files: { attached: [PAGES], names: [], on: null } }),
          files: () => (there ? fileRead('<input autofocus>') : { state: 'waiting' })
        }
      )
    }
  })
)

test(
  'a file not copied from the NAS yet says so over the panel, and is read again on request',
  inEnglish(() => {
    let copied = false
    return panel(
      [ask(1, { server: 'NAS' })],
      [pin(1)],
      async (on) => {
        if (!on.cards()[0]!.all('li.expanded').length) await pressLine(on, 0)
        await on.press('Open plan.md')
        assert.match(on.root.all('dialog.large')[0]!.text, /plan\.md: this file is not copied from the NAS yet/)
        copied = true
        const again = on.root.all('dialog.large .file-why button')[0]!
        again.focus()
        await on.press('Try again')
        assert.match(on.root.all('dialog.large .md')[0]!.text, /The north bed/)
        // the button pressed is gone: the keyboard would fall to the panel behind
        assert.ok(focused() === on.root.all('dialog.large')[0])
      },
      {},
      {},
      {
        details: () => ({ files: { attached: [PLAN], names: [], on: 'NAS' } }),
        files: () => (copied ? fileRead('The **north** bed') : { state: 'waiting' })
      }
    )
  })
)

test(
  'on a first start, what waited already starts read once every bot is, however late one answers',
  inEnglish(() => {
    let late = ['Lighthouse']
    const nas = ask(1, { bot: 'Lighthouse', server: 'NAS', uid: 'nas1', title: 'NAS item' })
    return panel(
      [ask(1)],
      [],
      async ({ root, change }) => {
        const unread = () => root.all('.unread').filter((one) => one.attributes.class!.includes('on')).length
        assert.match(root.text, /Reading the items/)
        late = []
        await change([ask(1), nas])
        assert.match(root.text, /NAS item/)
        assert.ok(!/Reading the items/.test(root.text))
        assert.equal(unread(), 0)
        await change([ask(1), nas, ask(2)])
        assert.equal(unread(), 1, 'what comes after is unread')
      },
      {},
      undefined,
      { reading: () => late }
    )
  })
)

const HOUR = 3_600_000
/** Midday, so what is a few hours old is of today. */
const MIDDAY = new Date(new Date(NOW).toDateString()).getTime() + 12 * HOUR
/**
 * Pinned: 1. Not pinned: one in the last hour, one earlier today, two to merge, two quiet, one other question,
 * and three that do not wait on you.
 */
const pilesWorld = () => {
  const none = { question: null, questionId: null }
  const merges = [4, 5].map((number) => toMerge(number))
  const items = [
    ask(1),
    ask(2, { activityAt: MIDDAY - HOUR / 6 }),
    ask(3, { activityAt: MIDDAY - 3 * HOUR }),
    ...merges.map(({ item }) => item),
    ask(6, { activityAt: MIDDAY - 2 * DAY }),
    ask(7, { status: 'in_progress', ...none, activityAt: MIDDAY - 6 * DAY }),
    ask(8, { status: 'in_progress', ...none }),
    ask(9, { snoozedUntil: MIDDAY + 2 * DAY }),
    ask(10, { activityAt: MIDDAY - 6 * DAY }),
    ask(11, { activityAt: MIDDAY - 9 * DAY })
  ]
  return { items, quality: Object.assign({}, ...merges.map(({ quality }) => quality)) as Board['quality'] }
}
/** What the five filters say. */
const chipsSay = (root: MountedNode) => words(root, 'button.chip')
/** Presses a filter, or the way out of it, by its words. */
const choose = async ({ root, settle }: Panel, says: RegExp) => {
  const button = link(root, says)
  assert.ok(button, `no button ${says}`)
  button.press()
  await settle()
}
/** The list, its small headings among its rows. */
const listed = (root: MountedNode) =>
  root
    .all('.pile-rows')[0]!
    .childNodes.map((row) =>
      row.all('.item').length
        ? Number(row.all('.item')[0]!.attributes['data-key']!.split('#')[1])
        : row.text.replace(/\s+/g, ' ').trim()
    )
const rowsIn = (root: MountedNode) =>
  root.all('.items-list .item').map((one) => Number(one.attributes['data-key']!.split('#')[1]))

test(
  'the list holds what is not pinned in its groups, each filter shows exactly its own, and the Inbox counts all',
  inEnglish(async () => {
    const { items, quality } = pilesWorld()
    for (const width of [380, 1585, 2880])
      await panel(
        items,
        [pin(1)],
        async (on) => {
          const { root } = on
          assert.match(words(root, '.list-head')[0]!, /^All items ?10 ?1 more pinned/)
          assert.deepEqual(listed(root), [
            ...['Ready to merge 2', 4, 5],
            ...['Last hour 1', 2],
            ...['Earlier today 1', 3],
            ...['Quiet 5+ days 2', 11, 10],
            ...['Other questions 1', 6],
            ...['Working 2', 8, 7],
            '1 snoozed'
          ])
          assert.deepEqual(chipsSay(root), [
            'Ready to merge2',
            'Last hour1',
            'Earlier today1',
            'Quiet 5+ days2',
            'Other questions1'
          ])
          assert.match(words(root, '.view')[0]!, /Inbox\s*8/)
          const inbox = root.all('.view')[0]!.attributes
          assert.equal(inbox.title, '8 need you: 1 pinned, 7 not pinned')
          assert.equal(inbox['aria-label'], 'Inbox, 8 need you: 1 pinned, 7 not pinned')
          const yours = words(root, '.yours')[0]
          const seen: number[] = []
          for (const [at, numbers] of [[4, 5], [2], [3], [11, 10], [6]].entries()) {
            root.all('button.chip')[at]!.press()
            await on.settle()
            assert.deepEqual(listed(root), numbers, 'without a heading that says it again')
            assert.match(words(root, '.filter-bar')[0]!, new RegExp(`^${numbers.length} of 10`))
            seen.push(...rowsIn(root))
            assert.deepEqual(
              root.all('button.chip').map((one) => one.attributes['aria-pressed']),
              [0, 1, 2, 3, 4].map((one) => String(one === at))
            )
            assert.match(words(root, '.view')[0]!, /Inbox\s*8/)
            assert.equal(words(root, '.yours')[0], yours, 'your turn stays as it is')
          }
          assert.equal(seen.length, 7)
          root.all('button.chip')[4]!.press()
          await on.settle()
          assert.equal(root.all('.filter-bar').length, 0, 'a second press takes it off')
        },
        quality,
        {},
        { width, at: MIDDAY }
      )
  })
)

test(
  'a filter that hides the card open in the list folds it, and one that shows it leaves it open',
  inEnglish(() =>
    panel(
      [ask(1), ask(2), ask(3, { activityAt: NOW - 6 * DAY })],
      [pin(1)],
      async (on) => {
        const { root } = on
        const open = () => root.all('.items-list li.expanded').length
        await pressItem(on, 3)
        await choose(on, /^\s*Quiet/)
        assert.equal(open(), 1)
        await choose(on, /^\s*Show all/)
        assert.equal(open(), 1)
        await choose(on, /^\s*Last hour/)
        assert.deepEqual([open(), rowsIn(root)], [0, [2]])
        await pressItem(on, 1)
        await choose(on, /^\s*Quiet/)
        assert.deepEqual(openCards(root), [1], 'your turn is no part of the list')
      },
      {},
      {},
      { width: 1390, opened: 1 }
    )
  )
)

test(
  'a pull request ready to merge can be set aside from its card or with R, as a question can',
  inEnglish(async () => {
    const { items, quality } = pilesWorld()
    await panel(
      items,
      [pin(1)],
      async (on) => {
        const { root, asked, key } = on
        await choose(on, /^\s*Ready to merge/)
        await pressItem(on, 4)
        const card = root.all('.items-list li.expanded')[0]!
        assert.ok(card.all('button').some((one) => one.text.trim() === 'Snooze until…'))
        await key('r', card.all('.item')[0]!)
        assert.deepEqual(
          asked.filter((one) => one.name === 'item.snooze').map((one) => (one.input as { number: number }).number),
          [4]
        )
      },
      quality,
      {},
      { width: 1585 }
    )
  })
)

test(
  'an item GitHub works out again leaves what is ready and comes back, while the filter stays on and its open card stays put',
  inEnglish(async () => {
    const { items, quality } = pilesWorld()
    const ready = structuredClone(quality)
    const say = (change: (one: PrQuality) => Partial<PrQuality>) => {
      for (const key of Object.keys(ready))
        quality[key] = ready[key]!.map((one) => ({ ...one, ...change(one) }) as PrQuality)
    }
    const unknown = (one: PrQuality) => ({ merge: { ...one.merge!, mergeable: 'UNKNOWN' as const } })
    await panel(
      items,
      [pin(1)],
      async (on) => {
        const { root, change } = on
        await choose(on, /^\s*Ready to merge/)
        for (const undecided of [() => ({ checking: true as const }), unknown]) {
          say(undecided)
          await change(items)
          assert.deepEqual(rowsIn(root), [])
          assert.match(words(root, '.filter-bar')[0]!, /^0 of 10 ?Ready to merge/)
          say(() => ({}))
          await change(items)
          assert.deepEqual(rowsIn(root), [4, 5])
        }
        await pressItem(on, 4)
        say(unknown)
        await change(items)
        assert.deepEqual(rowsIn(root), [4])
        assert.match(words(root, '.filter-bar')[0]!, /^0 of 10/, 'what is open stays, and is not ready')
        // counted or not, its row is there: a press on the card's words leaves the keys to the card
        const around = root.all('li.expanded .q')[0]!.closest('[tabindex]') ?? root.all('body')[0]
        assert.ok(!around?.matches('.items-list'), 'the list does not take the keyboard')
      },
      quality,
      {},
      { width: 1585, at: MIDDAY }
    )
  })
)

test(
  'the field being typed in keeps the keyboard, the words and the caret when the panel gets wider or narrower',
  inEnglish(() =>
    panel(
      [ask(1), ask(2)],
      [pin(1)],
      async ({ root, settle, type, widen }) => {
        root.all('.items-list .item')[0]!.press()
        await settle()
        await type('In the shed', root.all('.items-list .own')[0])
        const field = () =>
          root.all('.items-list .own')[0]! as MountedNode & { selectionStart?: number; selectionEnd?: number }
        field().focus()
        Object.assign(field(), { selectionStart: 3, selectionEnd: 6 })
        for (const width of [1585, 380, 2880, 380]) {
          await widen(width)
          assert.ok((document.activeElement as unknown as MountedNode) === field(), `at ${width} px`)
          assert.deepEqual([field().selectionStart, field().selectionEnd], [3, 6])
        }
        // the keyboard elsewhere is left where it is
        root.all('.items-list .chip')[0]!.focus()
        await widen(1585)
        assert.ok((document.activeElement as unknown as MountedNode) === root.all('.items-list .chip')[0])
      },
      {},
      {},
      { width: 380 }
    )
  )
)

test(
  'an item answered in the list stays there until it folds, and is counted where it belongs',
  inEnglish(() =>
    panel(
      [ask(1), ask(2), ask(3), ask(4)],
      [pin(1)],
      async (on) => {
        const { root, change } = on
        await choose(on, /^\s*Last hour/)
        await pressItem(on, 3)
        await change([ask(1), ask(2), answered(3, { activityAt: NOW + 5 }), ask(4)])
        assert.deepEqual(rowsIn(root), [2, 3, 4], 'where it was, though it moved last')
        assert.match(words(root, '.filter-bar')[0]!, /^2 of 3/)
        await pressItem(on, 3)
        assert.deepEqual(rowsIn(root), [2, 4])
        assert.match(words(root, '.filter-bar')[0]!, /^2 of 3/)
      },
      {},
      {},
      { width: 1585 }
    )
  )
)

test(
  'the keys walk from your turn into the list, and open and fold its rows',
  inEnglish(() =>
    panel(
      [ask(1), ask(2), ask(3)],
      [pin(1)],
      async (on) => {
        const { root, key } = on
        const at = () => (document.activeElement as unknown as MountedNode).attributes['data-key']
        await key('j', root)
        await key('j')
        assert.equal(at(), `${BOT}#2`)
        await key('ArrowRight')
        assert.equal(root.all('.items-list li.expanded').length, 1)
        await key('ArrowLeft')
        assert.equal(root.all('.items-list li.expanded').length, 0)
        await key('k')
        assert.equal(at(), `${BOT}#1`)
      },
      {},
      {},
      { width: 1585 }
    )
  )
)

test(
  'an item opened in the list is answered there, and the keyboard goes on to the next',
  inEnglish(async () => {
    for (const width of [380, 1585])
      await panel(
        [ask(1), ask(2), ask(3)],
        [pin(1)],
        async (on) => {
          const { root, asked, settle, key } = on
          await pressItem(on, 2)
          assert.deepEqual(allOpen(root), [2], 'the card of your turn gives its place')
          root.all('.items-list .item')[0]!.focus()
          await key('1')
          await settle(5_000)
          assert.deepEqual(answeredBy(asked), [2])
          assert.equal((document.activeElement as unknown as MountedNode).attributes['data-key'], `${BOT}#3`)
        },
        {},
        {},
        { width, opened: 1 }
      )
  })
)

test(
  'a ready item opened in the list offers the merge, and pins or joins a thread from there',
  inEnglish(() => {
    const { items, quality } = pilesWorld()
    return panel(
      items,
      [pin(1)],
      async (on) => {
        const { root, settle, press, cards, button, asked } = on
        await choose(on, /^\s*Ready to merge/)
        assert.ok(!button('Pin as a new thread'), 'a row holds its line alone')
        await pressItem(on, 5)
        assert.match(words(root, '.items-list .merge-button')[0]!, /Merge/)
        await press('Pin as a new thread')
        await settle(200)
        assert.equal(cards().length, 2)
        assert.deepEqual(rowsIn(root), [4])
        await pressItem(on, 4)
        await press('Add to a thread')
        assert.match(root.all('.items-list .chooser')[0]!.text, /Add to which thread\?/)
        root.all('.chooser-thread')[0]!.press()
        await settle(200)
        assert.equal(changesOf(asked).length, 2)
        assert.match(
          words(root, '.items-list')[0]!,
          /Nothing matches Ready to merge.*2 more are in your pinned threads\./
        )
      },
      quality,
      {},
      { at: MIDDAY }
    )
  })
)

test(
  'the item open in the list and what was typed there are back when the panel is',
  inEnglish(() =>
    panel(
      [ask(1), ask(2), ask(3)],
      [pin(1)],
      async (on) => {
        const { root, settle, type, reopen } = on
        await pressItem(on, 3)
        await type('In the shed', root.all('.items-list .own')[0])
        await settle(1_000)
        for (const width of [1585, 380]) {
          await reopen(width)
          await settle(200)
          assert.deepEqual(
            root.all('.items-list li.expanded .item').map((one) => one.attributes['data-key']),
            [`${BOT}#3`]
          )
          assert.equal(root.all('.items-list .own')[0]!.attributes.value, 'In the shed')
        }
      },
      {},
      {},
      { width: 380 }
    )
  )
)

test(
  'an empty list says why: all is pinned, or there is nothing at all',
  inEnglish(async () => {
    await panel([ask(1)], [pin(1)], async ({ root }) => {
      assert.match(words(root, '.items-list')[0]!, /^All items ?0 ?1 more pinned.*Every open item is pinned\.$/)
      assert.equal(root.all('.chip.none').length, 5)
    })
    await panel([], [], async ({ root }) => assert.match(words(root, '.items-list')[0]!, /Nothing needs you/))
  })
)

test(
  'with the panel open the groups follow the clock',
  inEnglish(() =>
    panel(
      [
        ask(1),
        ask(2, { activityAt: MIDDAY - 50 * 60_000 }),
        ask(3, { activityAt: MIDDAY - 3 * HOUR }),
        ask(4, { activityAt: MIDDAY - 5 * DAY + 2 * HOUR }),
        ask(5, { activityAt: MIDDAY - 4 * DAY })
      ],
      [pin(1)],
      async (on) => {
        const { root, pass } = on
        const inbox = () => words(root, '.view')[0]!.replace(/\s+/g, ' ')
        assert.deepEqual(listed(root), ['Last hour 1', 2, 'Earlier today 1', 3, 'Other questions 2', 5, 4])
        assert.match(words(root, '.pile-rows .when')[0]!, /50m/)
        await pass(11 * 60_000)
        assert.deepEqual(listed(root), ['Earlier today 2', 2, 3, 'Other questions 2', 5, 4])
        assert.match(words(root, '.pile-rows .when')[0]!, /1h/)
        await choose(on, /^\s*Earlier today/)
        await pressItem(on, 3)
        // past midnight nothing is of today: the card being read stays, and its filter with it
        await pass(13 * HOUR)
        assert.deepEqual(listed(root), [3])
        assert.match(words(root, '.filter-bar')[0]!, /^0 of 4 ?Earlier today/)
        assert.match(inbox(), /Inbox\s*5/)
        await choose(on, /^\s*Show all/)
        await pressItem(on, 3)
        assert.deepEqual(listed(root), ['Quiet 5+ days 1', 4, 'Other questions 3', 2, 3, 5])
      },
      {},
      {},
      { width: 1585, at: MIDDAY }
    )
  )
)

test(
  'a board saved days ago is counted by the time it is now, and a snooze that ended since counts everywhere',
  inEnglish(() =>
    panel(
      [
        ask(1),
        ask(2, { activityAt: MIDDAY - 6 * DAY }),
        ask(3, { activityAt: MIDDAY - 6 * DAY, snoozedUntil: MIDDAY - HOUR }),
        ask(4, { activityAt: MIDDAY - 6 * DAY, snoozedUntil: MIDDAY + HOUR })
      ],
      [pin(1)],
      async ({ root, pass }) => {
        const inbox = () => root.all('.view')[0]!.attributes.title
        assert.deepEqual(listed(root), ['Quiet 5+ days 2', 3, 2, '1 snoozed'])
        assert.equal(inbox(), '3 need you: 1 pinned, 2 not pinned')
        await pass(2 * HOUR)
        assert.deepEqual(listed(root), ['Quiet 5+ days 3', 4, 3, 2])
        assert.equal(inbox(), '4 need you: 1 pinned, 3 not pinned')
      },
      {},
      {},
      { width: 380, at: MIDDAY, readAt: MIDDAY - 6 * DAY + HOUR }
    )
  )
)

const SEEDS = {
  question: 'Which seeds?',
  replies: ['Beans', 'Peas', 'Kale', 'Leeks', 'Chard', 'Dill'].map((label) => ({
    label,
    recommended: label === 'Kale'
  })),
  several: true as const
}
/** Item 1 asks which seeds, several of them; no reply can be given from its row. */
const seedsAsk = (fields: Partial<BotItem> = {}) => ask(1, { question: 'Which seeds?', quickReply: null, ...fields })
/** The boxes of the choices: on a card of one question each is a field, among several questions a button. */
const boxes = (root: MountedNode) => root.all('[type="checkbox"], [role="checkbox"]')
const labelOf = (box: MountedNode) => box.closest('.reply')!.all('.label')[0]!.text
const ticked = (root: MountedNode) =>
  boxes(root).flatMap((box) =>
    box.attributes.checked || box.attributes['aria-checked'] === 'true' ? [labelOf(box)] : []
  )
const sendButton = (root: MountedNode) => root.all('.send-picks')[0]!
const isOff = (one: MountedNode) => one.attributes.disabled === 'true'
/** Ticks or clears the box of the choice, as a press on it, its label or the space bar does. */
const tick = async ({ root, settle }: Panel, label: string) => {
  const box = boxes(root).find((one) => labelOf(one) === label)
  assert.ok(box, `no box "${label}"`)
  if (box.localName === 'button') box.press()
  else box.send('change')
  await settle()
}
const openFirst = async (on: Panel) => {
  if (!on.root.all('li.expanded').length) await pressLine(on, 0)
}

for (const width of [380, 1585, 2880])
  test(
    `a question that takes several answers sends nothing before Send, then every pick in order, at ${width} px`,
    inEnglish(() =>
      panel(
        [seedsAsk()],
        [pin(1)],
        async (on) => {
          const { root, asked, settle, type, change, press, key } = on
          await openFirst(on)
          assert.match(root.text, /You can pick several answers/)
          assert.equal(boxes(root).length, 6, 'none is left to the chat')
          assert.equal(root.all('button.reply').length, 0)
          assert.equal(root.all('.reply.recommended').length, 0, 'a suggestion does not look picked')
          assert.ok(isOff(sendButton(root)))
          await tick(on, 'Kale')
          await tick(on, 'Peas')
          await tick(on, 'Beans')
          await tick(on, 'Peas')
          assert.deepEqual(ticked(root), ['Beans', 'Kale'])
          assert.ok(!isOff(sendButton(root)))
          await type('and radish')
          await key('Enter', root.all('.own')[0]!)
          await change([seedsAsk({ activityAt: Date.now() })])
          await press('Refresh')
          assert.deepEqual(ticked(root), ['Beans', 'Kale'], 'kept as the list is read again')
          await settle(6_000)
          assert.deepEqual(sent(asked), [])
          sendButton(root).press()
          await settle()
          assert.match(root.text, /Beans, Kale, and radish/)
          await press('Undo')
          assert.deepEqual(ticked(root), ['Beans', 'Kale'], 'taken back, the picks are there to change')
          assert.equal(root.all('.own')[0]!.attributes.value, 'and radish')
          await settle(5_000)
          assert.deepEqual(sent(asked), [])
          sendButton(root).press()
          await settle(4_500)
          assert.deepEqual(sent(asked), [
            {
              number: 1,
              bot: BOT,
              server: null,
              answers: [{ question: 'Which seeds?', reply: 'Beans, Kale, and radish' }],
              asked: 'q1'
            }
          ])
        },
        {},
        {},
        { width, details: () => ({ decisions: [SEEDS] }) }
      )
    )
  )

test(
  'picks survive the panel closing, and are gone once the bot asks something else, with Send off again',
  inEnglish(() => {
    let decisions: ItemDetail['decisions'] = [SEEDS]
    return panel(
      [seedsAsk()],
      [pin(1)],
      async (on) => {
        const { root, asked, settle, reopen, change } = on
        await openFirst(on)
        await tick(on, 'Leeks')
        await settle(1_000)
        await reopen()
        await openFirst(on)
        assert.deepEqual(ticked(root), ['Leeks'])
        decisions = [{ ...SEEDS, replies: SEEDS.replies.slice(2) }]
        await change([seedsAsk({ questionId: 'q9' })])
        await settle()
        assert.equal(boxes(root).length, 4)
        assert.deepEqual(ticked(root), [])
        assert.ok(isOff(sendButton(root)))
        await settle(5_000)
        assert.deepEqual(sent(asked), [])
      },
      {},
      {},
      { details: () => ({ decisions }) }
    )
  })
)

test(
  'a card with both kinds: a choice folds its box, several ticks once they are done, and one press sends all',
  inEnglish(() => {
    const bed = { question: 'Which bed?', replies: REPLIES }
    return panel(
      [seedsAsk({ asks: ['Which seeds?', 'Which bed?'] })],
      [pin(1)],
      async (on) => {
        const { root, asked, settle, press } = on
        await openFirst(on)
        await tick(on, 'Dill')
        await tick(on, 'Beans')
        assert.deepEqual(shut(root), [false, false], 'more can be ticked')
        await press('Done')
        assert.deepEqual(shut(root), [true, false])
        assert.match(root.text, /Beans, Dill/)
        // opened again, it shows what was picked
        await openBox(on, 0)
        assert.deepEqual(ticked(root), ['Beans', 'Dill'])
        await tick(on, 'Dill')
        // a choice in another box: the person has gone on
        await pickIn(on, 1, 'Yes')
        assert.deepEqual(shut(root), [true, true])
        await settle(5_000)
        assert.deepEqual(sent(asked), [], 'the last pick sends nothing')
        await press('Send all 2 answers')
        await settle(4_500)
        assert.deepEqual((sent(asked)[0] as { answers: unknown }).answers, [
          { question: 'Which seeds?', reply: 'Beans' },
          { question: 'Which bed?', reply: 'Yes' }
        ])
      },
      {},
      {},
      { details: () => ({ decisions: [SEEDS, bed] }) }
    )
  })
)

test(
  'a number ticks or clears a choice, from the page or from a box, and never sends',
  inEnglish(() =>
    panel(
      [seedsAsk()],
      [pin(1)],
      async (on) => {
        const { root, asked, settle, key } = on
        await openFirst(on)
        const card = root.all('.ask-block.open')[0]!
        await key('1', card)
        await key('3', boxes(root)[0]!)
        assert.deepEqual(ticked(root), ['Beans', 'Kale'], 'in the order of the bot, not the suggestion first')
        await key('1', boxes(root)[2]!)
        assert.deepEqual(ticked(root), ['Kale'])
        await key('7', card)
        assert.ok((document.activeElement as unknown as MountedNode) === root.all('.own')[0])
        await settle(5_000)
        assert.deepEqual(sent(asked), [])
      },
      {},
      {},
      { details: () => ({ decisions: [SEEDS] }) }
    )
  )
)

test(
  'several answers already sent can be changed, and leave only once Send is pressed again',
  inEnglish(() =>
    panel(
      [
        seedsAsk({
          status: 'waiting',
          answeredAt: Date.now(),
          yourAnswer: {
            at: Date.now(),
            answers: [{ question: 'Which seeds?', reply: 'Beans, Kale, and radish' }],
            noReply: false
          }
        })
      ],
      [pin(1)],
      async (on) => {
        const { root, asked, settle } = on
        await openFirst(on)
        assert.deepEqual(ticked(root), ['Beans', 'Kale'])
        assert.equal(root.all('.own')[0]!.attributes.value, 'and radish')
        assert.ok(isOff(sendButton(root)), 'nothing was changed')
        await tick(on, 'Beans')
        await settle(5_000)
        assert.deepEqual(sent(asked), [])
        sendButton(root).press()
        await settle(4_500)
        assert.deepEqual((sent(asked)[0] as { answers: unknown }).answers, [
          { question: 'Which seeds?', reply: 'Kale, and radish' }
        ])
      },
      {},
      {},
      { details: () => ({ decisions: [SEEDS] }) }
    )
  )
)

const STALLS = {
  question: 'Which stalls?',
  replies: ['Seed swap', 'Honey', 'Tool repair'].map((label) => ({ label, recommended: false })),
  several: true as const
}
const DAY_ASK = {
  question: 'Which day?',
  replies: ['Saturday', 'Sunday'].map((label) => ({ label, recommended: false }))
}
/** Both questions of item 1 answered, and the bot has not read it. */
const stallsSent = ({ reply = 'Seed swap', ...fields }: Partial<BotItem> & { reply?: string } = {}) =>
  seedsAsk({
    question: 'Which stalls?',
    asks: ['Which stalls?', 'Which day?'],
    status: 'waiting',
    answeredAt: Date.now(),
    yourAnswer: {
      at: Date.now(),
      answers: [
        { question: 'Which stalls?', reply },
        { question: 'Which day?', reply: 'Saturday' }
      ],
      noReply: false
    },
    ...fields
  })
const repliesSent = (asked: Panel['asked']) =>
  sent(asked).map((one) => (one as { answers: { reply: string }[] }).answers.map((answer) => answer.reply))

test(
  'only what was changed on a sent card is sent again, and Undo brings it back',
  inEnglish(() =>
    panel(
      [stallsSent()],
      [pin(1)],
      async (on) => {
        const { root, asked, settle, press, type } = on
        await openFirst(on)
        await openBox(on, 0)
        await tick(on, 'Honey')
        await type('and the choir')
        await press('Send this answer')
        await press('Undo')
        assert.deepEqual(words(root, '.qb-short .said')[0], 'Seed swap, Honey, and the choir')
        await openBox(on, 0)
        assert.deepEqual(ticked(root), ['Seed swap', 'Honey'])
        await press('Refresh')
        assert.deepEqual(ticked(root), ['Seed swap', 'Honey'], 'kept as the list is read again')
        await settle(5_000)
        assert.deepEqual(sent(asked), [])
        await press('Send this answer')
        await settle(4_500)
        assert.deepEqual(repliesSent(asked), [['Seed swap, Honey, and the choir']])
      },
      {},
      {},
      { details: () => ({ decisions: [STALLS, DAY_ASK] }) }
    )
  )
)

test(
  'with nothing left ticked, the answer sent stands and there is nothing to send',
  inEnglish(() =>
    panel(
      [stallsSent()],
      [pin(1)],
      async (on) => {
        const { root, asked, settle } = on
        await openFirst(on)
        await openBox(on, 0)
        await tick(on, 'Seed swap')
        assert.deepEqual(states(root), ['Sent', 'Sent'])
        assert.equal(root.all('.send').length, 0)
        await settle(4_500)
        assert.deepEqual(sent(asked), [])
      },
      {},
      {},
      { details: () => ({ decisions: [STALLS, DAY_ASK] }) }
    )
  )
)

test(
  'one question of a sent card changed and another answered since leave together',
  inEnglish(() => {
    const item = stallsSent({ status: 'needs_you', answeredAt: null, part: { answered: 1, of: 2, open: ['B'] } })
    item.yourAnswer!.answers = [{ question: 'Which stalls?', reply: 'Seed swap' }]
    return panel(
      [item],
      [pin(1)],
      async (on) => {
        const { root, asked, settle, press } = on
        await openFirst(on)
        assert.deepEqual(states(root), ['Sent', 'Open'])
        await openBox(on, 0)
        await tick(on, 'Honey')
        await tick(on, 'Peas')
        await press('Send all 2 answers')
        await settle(4_500)
        assert.deepEqual(repliesSent(asked), [['Seed swap, Honey', 'Peas']])
      },
      {},
      {},
      { details: () => ({ decisions: [STALLS, SEEDS] }) }
    )
  })
)

test(
  'a changed answer refused goes again with what is changed on the card by then',
  inEnglish(() => {
    let reason: string | null = 'The bot is away.'
    return panel(
      [stallsSent()],
      [pin(1)],
      async (on) => {
        const { root, asked, settle, press } = on
        await openFirst(on)
        await openBox(on, 1)
        await press('Sunday')
        await press('Send this answer')
        await settle(4_500)
        assert.match(root.text, /The bot is away/)
        await openBox(on, 0)
        await tick(on, 'Honey')
        reason = null
        await press('Send all 2 answers')
        await settle(4_500)
        assert.deepEqual(repliesSent(asked).at(-1), ['Seed swap, Honey', 'Sunday'])
        await settle(1_000)
      },
      {},
      {},
      { details: () => ({ decisions: [STALLS, DAY_ASK] }), refuses: () => reason }
    )
  })
)

test(
  'a changed answer refused stays on its card as changed, folded with what it says',
  inEnglish(() =>
    panel(
      [stallsSent()],
      [pin(1)],
      async (on) => {
        const { root, settle, press, reopen } = on
        await openFirst(on)
        await openBox(on, 1)
        await press('Sunday')
        await press('Send this answer')
        await settle(4_500)
        assert.deepEqual(states(root), ['Sent', 'Changed, not sent'])
        await reopen()
        assert.deepEqual(states(root), ['Sent', 'Changed, not sent'])
        assert.deepEqual(words(root, '.qb-short .said')[1], 'Sunday')
      },
      {},
      {},
      { details: () => ({ decisions: [STALLS, DAY_ASK] }), refuses: () => 'The bot is away.' }
    )
  )
)

test(
  'a part refused is said, stays picked, and goes with what is ticked since',
  inEnglish(() => {
    let reason: string | null = 'The bot is away.'
    return panel(
      [seedsAsk({ question: 'Which day?', asks: ['Which day?', 'Which stalls?'] })],
      [pin(1)],
      async (on) => {
        const { root, asked, settle, press } = on
        await openFirst(on)
        await press('Sunday')
        await press('Send 1 of 2 answers')
        await settle(4_500)
        assert.match(root.text, /The bot is away/)
        assert.deepEqual(states(root), ['Picked, not sent', 'Open'])
        await tick(on, 'Honey')
        assert.match(root.text, /The bot is away/)
        reason = null
        await press('Send all 2 answers')
        await settle(4_500)
        assert.deepEqual(repliesSent(asked).at(-1), ['Sunday', 'Honey'])
      },
      {},
      {},
      { details: () => ({ decisions: [DAY_ASK, STALLS] }), refuses: () => reason }
    )
  })
)

test(
  'Keep my answer puts back the words of an answer of several, as it does the ticks',
  inEnglish(() =>
    panel(
      [stallsSent({ reply: 'Honey, and the choir' })],
      [pin(1)],
      async (on) => {
        const { root, press, type } = on
        await openFirst(on)
        await openBox(on, 0)
        await tick(on, 'Seed swap')
        await type('and the brass band')
        assert.deepEqual(states(root), ['Changed, not sent', 'Sent'])
        await press('Keep my answer')
        assert.deepEqual(states(root), ['Sent', 'Sent'])
        assert.deepEqual(ticked(root), ['Honey'])
        assert.equal(root.all('.own')[0]!.attributes.value, 'and the choir')
      },
      {},
      {},
      { details: () => ({ decisions: [STALLS, DAY_ASK] }) }
    )
  )
)

const isUnfolded = (root: MountedNode, number: number) =>
  root
    .all('button.item')
    .some((one) => one.attributes['data-key'] === `${BOT}#${number}` && one.attributes['aria-expanded'] === 'true')
const pressItem = async ({ root, settle }: Panel, number: number) => {
  const row = root.all('button.item').find((one) => one.attributes['data-key'] === `${BOT}#${number}`)
  assert.ok(row, `no row of item ${number}`)
  row.press()
  await settle()
  await settle()
}
const working: Partial<BotItem> = { status: 'in_progress', question: null, questionId: null, quickReply: null }
/** Items 1 and 2 are your turn, 3 is its bot's; 4 to 6 are not pinned. */
const garden = () => [ask(1), ask(2), ask(3, working), ask(4), ask(5), ask(6, working)]
/** What a person or a bot does that has nothing to do with item 1. */
const ELSEWHERE: [string, (on: Panel) => Promise<void>][] = [
  ["a row of the bots' turn opened", (on) => pressItem(on, 3)],
  ['and closed', (on) => pressItem(on, 3)],
  ['a filter put on', (on) => choose(on, /^\s*Last hour/)],
  ['a row of the list opened', (on) => pressItem(on, 4)],
  ['the list read again', (on) => on.press('Refresh')],
  ['that row closed', (on) => pressItem(on, 4)],
  ['the filter cleared', (on) => choose(on, /^\s*Show all/)],
  ['another row opened', (on) => pressItem(on, 6)],
  ['and closed', (on) => pressItem(on, 6)],
  ['news of the bots', (on) => on.change(garden())],
  ['the panel closed and opened', (on) => on.reopen()],
  ['the panel at another width', (on) => on.widen(globalThis.innerWidth === 1585 ? 2880 : 1585)],
  ['the panel narrow', (on) => on.widen(380)],
  ['the panel wide', (on) => on.widen(1585)]
]

for (const width of [380, 1585, 2880])
  for (const [before, open3] of [
    ['', false],
    [' while the panel was opened on a thread of the bots', true]
  ] as const)
    test(
      `a card closed by hand stays closed whatever is done elsewhere, at ${width} px${before}`,
      inEnglish(() =>
        panel(
          garden(),
          [pin(1), pin(2), pin(3)],
          async (on) => {
            const { root, widen } = on
            if (open3) {
              // opened where one card shows at a time, then given room
              await widen(380)
              await pressItem(on, 3)
              await widen(width)
            }
            if (!isUnfolded(root, 1)) await pressItem(on, 1)
            assert.ok(isUnfolded(root, 1))
            await pressItem(on, 1)
            assert.ok(!isUnfolded(root, 1), 'a press closes it')
            assert.ok(!isUnfolded(root, 2), 'and opens no other')
            for (const [what, run] of ELSEWHERE) {
              await run(on)
              assert.ok(!isUnfolded(root, 1), what)
              assert.ok(!isUnfolded(root, 2), what)
            }
            await pressItem(on, 1)
            assert.ok(isUnfolded(root, 1), 'a press opens it again')
          },
          {},
          {},
          { width }
        )
      )
    )

for (const [what, act] of [
  ['answered', (on: Panel) => on.press('Yes')],
  ['set aside', (on: Panel) => on.key('r', on.root.all('.items-list button.item')[0]!)],
  ['added to a thread', (on: Panel) => on.press('Add to a thread')]
] as const)
  test(
    `a card closed by hand stays closed once an item of the list below it is ${what}`,
    inEnglish(() =>
      panel(
        [ask(1), ask(4)],
        [pin(1)],
        async (on) => {
          const { root, asked, settle } = on
          await pressItem(on, 1)
          assert.ok(!isUnfolded(root, 1))
          await pressItem(on, 4)
          await act(on)
          await settle(6_000)
          const done = ['item.answer', 'item.snooze', 'thread.change']
          assert.equal(asked.filter((one) => done.includes(one.name)).length, 1)
          assert.ok(!isUnfolded(root, 1))
        },
        {},
        {},
        { width: 1585, opened: 1 }
      )
    )
  )

for (const width of [380, 1585, 2880])
  test(
    `no card opens without a press, whatever its bot does and wherever the panel is, at ${width} px`,
    inEnglish(() =>
      panel(
        garden(),
        [pin(1), pin(2), pin(3)],
        async (on) => {
          const { root, change, reopen, widen, press, settle, pass } = on
          const news: [string, () => Promise<void>][] = [
            ['the start', async () => {}],
            ['a new question', () => change([ask(1, { questionId: 'q1b' }), ask(2), ask(3, working)])],
            ['the turn of a thread of the bots', () => change([ask(1), ask(2), ask(3)])],
            ['a thread gone to the bots', () => change([ask(1, working), ask(2), ask(3)])],
            ['a thread not read', () => change([ask(2), ask(3)])],
            ['and read again', () => change([ask(1), ask(2), ask(3)])],
            ['a thread set aside', () => change([ask(1, { snoozedUntil: Date.now() + 60_000 }), ask(2), ask(3)])],
            ['the end of that', () => pass(120_000)],
            ['the panel closed and opened', () => reopen()],
            ['another width', () => widen(width === 380 ? 1585 : 380)],
            ['and back', () => widen(width)]
          ]
          for (const [what, happen] of news) {
            await happen()
            await settle()
            assert.equal(root.all('li.expanded').length, 0, what)
          }
          await pressItem(on, 1)
          await press('Edit thread Item 1')
          await press('Unpin Item 1')
          await settle(1_000)
          assert.equal(root.all('li.expanded').length, 0, 'the open thread unpinned')
        },
        {},
        {},
        { width }
      )
    )
  )

for (const width of [380, 1585, 2880])
  test(
    `a card left open is open again later, and a question asked in it meanwhile is new until it is used, at ${width} px`,
    inEnglish(() =>
      panel(
        [ask(1), ask(2)],
        [pin(1), pin(2)],
        async (on) => {
          const { root, change, reopen, type, stored } = on
          const seen = () => JSON.stringify(stored.get('seen'))
          await change([asksNew(1), ask(2)], false)
          await reopen()
          assert.deepEqual(openCards(root), [1])
          assert.match(root.all('.yours')[0]!.text, /And 1\?/)
          assert.ok(!seen()?.includes('q1b'), 'nobody has been there yet')
          await type('Not')
          assert.ok(seen().includes('q1b'))
          await type('')
          await change([ask(1, { questionId: 'q1c' }), ask(2)])
          await on.settle()
          assert.ok(!seen().includes('q1c'))
          await pressItem(on, 1)
          assert.ok(seen().includes('q1c'), 'closing it is having read it')
        },
        {},
        {},
        { width, opened: 1 }
      )
    )
  )

test(
  'one card is open in all, in a thread or in the list, and one that gave its place does not open again',
  inEnglish(async () => {
    for (const width of [380, 1390, 2880])
      await panel(
        [ask(1), ask(2, working), ask(3, working), ask(4), ask(5)],
        [pin(1), pin(2), pin(3)],
        async (on) => {
          const { root, change, widen } = on
          const open = () => root.all('li.expanded').map((one) => rowNumber(one.all('.item')[0]!))
          for (const next of [4, 2, 5]) {
            await pressItem(on, next)
            assert.deepEqual(open(), [next])
          }
          await widen(width === 380 ? 2880 : 380)
          assert.deepEqual(open(), [5])
          await pressItem(on, 5)
          assert.deepEqual(open(), [])
          await change([ask(1, { questionId: 'q1b' }), ask(2), ask(3, working), ask(4), ask(5)])
          assert.deepEqual(open(), [])
        },
        {},
        {},
        { width, opened: 1, details: none }
      )
  })
)

const rowNumber = (row: MountedNode) => Number(row.attributes['data-key']!.split('#')[1])
/** The number a row or line starts with, as a screen reader hears it. */
const heard = (on: MountedNode) => on.all('.number')[0]?.text
const rowsOf = (root: MountedNode, place: string) =>
  root.all(`${place} button.item`).map((row) => [heard(row), row.attributes['data-key']!.split('#')[1]])

for (const width of [380, 1585, 2880])
  test(
    `every row and card starts with its item's number, beside its bot, at ${width} px`,
    inEnglish(() =>
      panel(
        [...garden(), ask(17), ask(120, { bot: 'Seed Keeper' })],
        [pin(1), { do: 'add', thread: 't0-0', bot: BOT, number: 17 }, pin(3)],
        async (on) => {
          const { root } = on
          const check = (place: string, rows: number) => {
            const found = rowsOf(root, place)
            assert.equal(found.length, rows, place)
            for (const [said, number] of found) assert.equal(said, `item ${number}`)
            for (const row of root.all(`${place} button.item`)) {
              assert.equal(row.all('.number').length, 1)
              assert.ok(row.text.indexOf('item ') < row.text.indexOf(row.all('.title, .line-name')[0]!.text))
              assert.equal(row.closest('li')!.all('.name').length > 0, true, 'the bot is named')
            }
          }
          check('.yours', 1)
          check('.bots', 1)
          check('.items-list', 5)
          await pressItem(on, 4)
          check('.items-list', 5)
          assert.equal(root.all('main')[0]!.style.cssText, '--number: 3ch', 'room for the longest one')
          // a thread of several is about the item open in it
          await on.fire('item.focus', { bot: BOT, number: 17 })
          await on.settle(200)
          assert.equal(heard(root.all('.yours button.item')[0]!), 'item 17')
          assert.deepEqual(
            root.all('.yours .thread-items .number').map((one) => one.text),
            ['item 1', 'item 17']
          )
        },
        {},
        {},
        { width }
      )
    )
  )

/** Every thread's card open now, by the item it shows. */
const openCards = (root: MountedNode) =>
  root
    .all('.thread button.item')
    .filter((one) => one.attributes['aria-expanded'] === 'true')
    .map((one) => Number(one.attributes['data-key']!.split('#')[1]))
const lineWith = (root: MountedNode, number: number) =>
  root.all('.thread button.item').find((one) => one.attributes['data-key'] === `${BOT}#${number}`)?.text ?? ''
const none = () => ({ pictures: [] })
const asksNew = (number: number) => ask(number, { questionId: `q${number}b`, question: `And ${number}?` })

for (const width of [1390, 1585, 2880]) {
  test(
    `a closed card whose bot asks something new says so on its row, and opens neither over another nor as that closes, at ${width} px`,
    inEnglish(() =>
      panel(
        [ask(1), ask(2)],
        [pin(1), pin(2)],
        async (on) => {
          const { root, change } = on
          await pressItem(on, 2)
          await pressItem(on, 2)
          assert.deepEqual(openCards(root), [])
          await pressItem(on, 1)
          assert.match(lineWith(root, 2), /1 question/)
          await change([ask(1), asksNew(2)])
          assert.deepEqual(openCards(root), [1])
          assert.match(lineWith(root, 2), /New question/)
          for (const again of [1, 2]) {
            await pressItem(on, 1)
            assert.deepEqual(openCards(root), [], `closed, time ${again}`)
            await on.press('Refresh')
            await on.reopen()
            assert.deepEqual(openCards(root), [], 'nor later')
            assert.match(lineWith(root, 2), /New question/)
            await pressItem(on, 1)
          }
          await pressItem(on, 2)
          await pressItem(on, 2)
          assert.match(lineWith(root, 2), /1 question/, 'once read it is not new')
        },
        {},
        {},
        { width, details: none }
      )
    )
  )
}

test(
  'a bot asking in the only card open leaves it open',
  inEnglish(() =>
    panel(
      [ask(3, working)],
      [pin(3)],
      async (on) => {
        await pressItem(on, 3)
        await on.change([asksNew(3)])
        assert.deepEqual(openCards(on.root), [3])
      },
      {},
      {},
      { width: 1585, details: none }
    )
  )
)

test(
  'a row stays the same one as its card opens, so the keyboard stays on it',
  inEnglish(() =>
    panel([ask(1), ask(2), ask(3, working)], [pin(1), pin(2), pin(3)], async (on) => {
      const row = (number: number) =>
        on.root.all('button.item').find((one) => one.attributes['data-key'] === `${BOT}#${number}`)!
      for (const number of [1, 2, 3]) {
        const before = row(number)
        await pressItem(on, number)
        assert.ok(row(number) === before, `item ${number} opened`)
        await pressItem(on, number)
        assert.ok(row(number) === before, `item ${number} closed`)
      }
    })
  )
)

const LONG_AGO = Array.from({ length: 6 }, (_, at) => ({ at: NOW - at * DAY, who: 'bot' as const, text: `Step ${at}` }))
for (const width of [380, 1585, 2880])
  test(
    `an open card stays as it is while the list is filtered or a file opens beside it, at ${width} px`,
    inEnglish(() =>
      panel(
        [ask(1), ask(3, working), ask(4), ask(5)],
        [pin(1), pin(3)],
        async (on) => {
          const { root, settle } = on
          await pressItem(on, 1)
          const card = () => {
            const [open] = root.all('.yours .thread.open')
            assert.ok(open)
            // the small picture shown says so, without changing its words
            return [
              open.text,
              open.all('*').map((one) => `${one.localName} ${one.attributes.class ?? ''}`.replace(' on', ''))
            ]
          }
          const before = card()
          assert.match(String(before[0]), /Two testers dragged beds over each other.*Medium/s)
          const steps: [string, () => Promise<void>][] = [
            ['a filter put on', () => choose(on, /^\s*Last hour/)],
            ['the filter cleared', () => choose(on, /^\s*Show all/)]
          ]
          // on a narrow panel a file opens over the card, drawn from inside it
          if (width > 1000)
            steps.push(['a file opened', () => on.press('Open plan.md')], ['and closed', () => on.press('Close')])
          for (const [what, step] of steps) {
            await step()
            await settle()
            assert.deepEqual(card(), before, what)
          }
        },
        {},
        {},
        { width, details: () => ({ ...PLAN_DETAIL(), history: LONG_AGO }), files: () => PLAN_PART }
      )
    )
  )

test(
  'of a question that has only its explanation, which its card holds, nothing more is said beside it',
  inEnglish(() =>
    panel(
      [ask(1)],
      [pin(1)],
      async ({ root }) => {
        assert.match(detailsOf(root)!, /This item has no pictures, links or history\.$/)
        assert.ok(!root.all('.evidence-link').length && !root.all('.small-pictures').length)
        assert.match(root.all('.yours')[0]!.text, /The gate squeaks/)
      },
      {},
      {},
      { width: 1585, opened: 1, details: () => ({ explanation: 'The gate squeaks.', pictures: [] }) }
    )
  )
)

test(
  'the details say that they are being read, then show what there is as the item is read again',
  inEnglish(async () => {
    let pictures = [{ id: 'p1', name: 'Bed map' }]
    let read = () => {}
    const itemsRead = new Promise<void>((done) => (read = done))
    await panel(
      [ask(1)],
      [pin(1)],
      async ({ root, settle, reopen }) => {
        const beside = () => ['.skeleton', '.ev-pictures'].map((part) => root.all(`.side ${part}`).length)
        assert.equal(root.all('.yours .detail .skeleton').length, 1, 'the card says it is being read')
        assert.deepEqual(beside(), [1, 0])
        read()
        await settle()
        assert.deepEqual(beside(), [0, 1])
        pictures = []
        await reopen()
        assert.deepEqual(beside(), [0, 0])
        assert.match(detailsOf(root)!, /This item has no pictures, links or history\.$/)
      },
      {},
      {},
      { width: 1585, opened: 1, itemsRead, details: () => ({ pictures }) }
    )
  })
)

test(
  'a folded row says its question has pictures: in a thread and in the list',
  inEnglish(async () => {
    const shown = (root: MountedNode, match: string) => root.all(`${match} .has-pictures`).map((one) => one.text.trim())
    // of a thread, whichever of its items asks with one
    await panel(
      [ask(1), ask(2, { pictures: 3 }), ask(4, { pictures: 1 }), ask(5)],
      [pin(1), { do: 'add', thread: 't0-0', bot: BOT, number: 2 }],
      async (on) => {
        const { root } = on
        assert.deepEqual(shown(root, '.thread .line-state'), ['3 pictures with the question'], 'beside what it asks')
        assert.deepEqual(shown(root, '.items-list button.item'), ['1 picture with the question'])
        await pressItem(on, 1)
        assert.deepEqual(shown(root, '.thread'), [], 'an open card shows them')
      }
    )
  })
)

const two1 = (): ThreadChange[] => [pin(1), { do: 'add', thread: 't0-0', bot: BOT, number: 2 }]
for (const width of [380, 1087, 2880])
  test(
    `a card left open on one item stays on it while another of its thread asks, and says so, at ${width} px`,
    inEnglish(() =>
      panel(
        [ask(1, working), ask(2, working)],
        two1(),
        async (on) => {
          const { root, change, press } = on
          assert.match(words(root, '.thread-head')[0]!, /^Item 1 ?Edit thread ?0 of 2 items done ?Working/)
          await change([ask(1, working), ask(2)])
          assert.deepEqual(openCards(root), [1])
          assert.match(words(root, '.thread-head')[0]!, /New question/)
          assert.match(words(root, '.thread-items')[0]!, /^In this thread ?2 ?item 2 ?Item 2 ?New question/)
          assert.match(words(root, '.thread-items .here')[0]!, /Item 1 ?Open above/)
          link(root.all('.thread-items')[0]!, /Item 2/)!.press()
          await on.settle(200)
          assert.deepEqual(openCards(root), [2])
          assert.match(words(root, '.thread-items .here')[0]!, /Item 2 ?Open above/)
          assert.match(words(root, '.thread-head')[0]!, /1 question/)
          await press('Edit thread Item 1')
          assert.equal(root.all('.thread-items').length, 1, 'the form has the list')
          assert.equal(root.all('.thread-items .here').length, 0)
          await press('Take Item 1 out of this thread')
          assert.equal(root.all('.thread-items').length, 1)
        },
        {},
        {},
        { width, opened: 1, details: none }
      )
    )
  )

test(
  'a thread of one item has no head of its own until it has a name of its own',
  inEnglish(() =>
    panel(
      [ask(1)],
      [pin(1)],
      async (on) => {
        const { root, press, type } = on
        assert.equal(root.all('.thread-head').length, 0)
        assert.equal(root.all('.thread-items').length, 0)
        await press('Edit thread Item 1')
        await type('Spring', root.all('.edit-name input')[0])
        await press('Save')
        assert.match(words(root, '.thread-head')[0]!, /^Spring ?Edit thread$/)
        assert.match(words(root, '.thread .item')[0]!, /^item 1 ?Garden Builder ?Item 1/)
        assert.equal(root.all('.thread-items').length, 0)
        await press('Spring')
        assert.deepEqual(openCards(root), [], 'its name folds it')
        assert.match(lines(root, '.yours')[0]!, /^item 1 ?Garden Builder ?Spring/)
      },
      {},
      {},
      { width: 1087, opened: 1, details: none }
    )
  )
)

const focusedRow = () => (document.activeElement as unknown as MountedNode | null)?.attributes['data-key']
const seenIn = ({ stored }: Panel) => (stored.get('seen') as Record<string, string> | undefined)?.[`${BOT}#1`]
/** Item 1 with a question of its own and a pull request ready to merge. */
const asksAndMerges = toMerge(1)

for (const width of [380, 1087, 2880]) {
  test(
    `nothing is open once the open thread is unpinned, replaced or emptied, whether others are pinned or not, at ${width} px`,
    inEnglish(async () => {
      const expanded = (root: MountedNode) => root.all('li.expanded').length
      const world = { width, opened: 1, details: none }
      for (const last of ['Unpin Item 1', 'Take Item 1 out of this thread'])
        await panel(
          [ask(1), ask(2)],
          [pin(1)],
          async ({ root, press }) => {
            await press('Edit thread Item 1')
            await press(last)
            assert.equal(root.all('li.thread').length, 0)
            assert.equal(expanded(root), 0, last)
          },
          {},
          {},
          world
        )
      await panel(
        [ask(1), ask(2)],
        [pin(1), pin(2)],
        async (on) => {
          await on.press('Edit thread Item 1')
          await on.press('Unpin Item 1')
          await pressItem(on, 2)
          await on.press('Edit thread Item 2')
          await on.press('Unpin Item 2')
          assert.equal(expanded(on.root), 0, 'nor the one unpinned before')
        },
        {},
        {},
        world
      )
      await panel(
        [ask(1), ask(2), ask(3), ask(4)],
        [pin(1), pin(2), pin(3)],
        async (on) => {
          await pressItem(on, 4)
          await on.press('Pin as a new thread')
          on.root.all('.chooser-thread')[0]!.press()
          await on.settle()
          for (const number of [2, 3, 4]) {
            await on.press(`Edit thread Item ${number}`).catch(async () => {
              await pressItem(on, number)
              await on.press(`Edit thread Item ${number}`)
            })
            await on.press(`Unpin Item ${number}`)
          }
          assert.equal(expanded(on.root), 0, 'nor the one whose place another took')
        },
        {},
        {},
        world
      )
    })
  )

  test(
    `an item pressed while the answer of another of its thread leaves opens at once, with the Undo of that one in sight, at ${width} px`,
    inEnglish(async () => {
      for (const undone of [false, true])
        await panel(
          [ask(1), ask(2)],
          two1(),
          async (on) => {
            const { root, asked, press, button, settle } = on
            await press('Yes')
            link(root.all('.thread-items')[0]!, /Item 2/)!.press()
            await settle(200)
            assert.deepEqual(openCards(root), [2])
            assert.match(root.all('.thread-items .here')[0]!.text, /Item 2/)
            assert.match(told(root)[0]!, /^"Yes" to 1, Item 1, leaves in a few seconds ?Undo$/)
            assert.ok(button('Undo sending Yes'))
            if (undone) await press('Undo sending Yes')
            await settle(4_500)
            assert.deepEqual(openCards(root), [2], 'the card stays as it was')
            assert.equal(root.all('.told button').length, 0)
            assert.match(
              told(root)[0]!,
              undone ? /^"Yes" to 1, Item 1, was taken back$/ : /^"Yes" to 1, Item 1, was sent to Garden Builder/
            )
            assert.deepEqual(
              sent(asked),
              undone
                ? []
                : [{ number: 1, bot: BOT, server: null, answers: [{ question: 'Ask 1?', reply: 'Yes' }], asked: 'q1' }]
            )
            if (!undone) return
            assert.equal(focusedRow(), `${BOT}#2`)
            link(root.all('.thread-items')[0]!, /Item 1/)!.press()
            await settle(200)
            assert.ok(button('Send this answer'), 'what was picked is kept')
          },
          {},
          {},
          { width, opened: 1, details: none }
        )
    })
  )

  test(
    `the answers of two items of a thread leave one beside the other, each with its Undo, at ${width} px`,
    inEnglish(() =>
      panel(
        [ask(1), ask(2)],
        two1(),
        async (on) => {
          const { root, asked, press, settle } = on
          await press('Yes')
          link(root.all('.thread-items')[0]!, /Item 2/)!.press()
          await settle(200)
          root
            .all('.ask-block.open .reply')
            .find((one) => /No/.test(one.text))!
            .press()
          await settle()
          await pressItem(on, 2)
          assert.deepEqual(openCards(root), [], 'folded')
          assert.equal(root.all('button').filter((one) => /^Undo/.test(one.text.trim())).length, 2)
          await press('Undo sending Yes')
          await settle(4_500)
          assert.deepEqual(
            sent(asked).map((one) => (one as { number: number }).number),
            [2]
          )
        },
        {},
        {},
        { width, opened: 1, details: none }
      )
    )
  )

  test(
    `the keyboard goes to the item opened from the list of its thread, and to the line of the thread once folded, at ${width} px`,
    inEnglish(() =>
      panel(
        [ask(1), ask(2), ask(3)],
        [...two1(), pin(3)],
        async (on) => {
          const { root, settle } = on
          const other = link(root.all('.thread-items')[0]!, /Item 2/)!
          other.focus()
          other.press()
          await settle(200)
          assert.deepEqual(openCards(root), [2])
          assert.equal(focusedRow(), `${BOT}#2`)
          const name = root.all('.thread-name')[0]!
          name.focus()
          name.press()
          await settle(200)
          assert.deepEqual(openCards(root), [])
          assert.equal(focusedRow(), `${BOT}#1`, 'the row the line stands for')
        },
        {},
        {},
        { width, opened: 1, details: none }
      )
    )
  )

  test(
    `a question beside a pull request ready to merge is said on the row and in the head, at ${width} px`,
    inEnglish(() =>
      panel(
        [asksAndMerges.item, ask(2, working)],
        two1(),
        async (on) => {
          const { root, change, settle } = on
          await change([ask(1, { ...asksAndMerges.item, questionId: 'q1b' }), ask(2, working)])
          assert.match(lines(root, '.yours')[0]!, /New question ?Ready to merge/)
          await pressItem(on, 1)
          link(root.all('.thread-items')[0]!, /Item 2/)!.press()
          await settle(200)
          assert.match(words(root, '.thread-head')[0]!, /1 question ?Ready to merge/)
          await change([ask(1, { ...asksAndMerges.item, questionId: 'q1c' }), ask(2, working)])
          assert.match(words(root, '.thread-head')[0]!, /New question ?Ready to merge/)
        },
        asksAndMerges.quality,
        {},
        { width, details: none }
      )
    )
  )

  test(
    `a question a press showed before the board had it is not new once the board has it, at ${width} px`,
    inEnglish(() => {
      let ahead = false
      return panel(
        [ask(1), ask(2)],
        [pin(1), pin(2)],
        async (on) => {
          ahead = true
          await pressItem(on, 1)
          await on.settle()
          assert.match(on.root.all('.yours')[0]!.text, /And 1\?/)
          await pressItem(on, 2)
          if (width < 1000) assert.deepEqual(openCards(on.root), [2])
          await on.change([asksNew(1), ask(2)])
          assert.equal(seenIn(on), 'q1b')
          assert.match(lineWith(on.root, 1), /1 question/)
        },
        {},
        {},
        {
          width,
          details: (number) =>
            ahead && number === 1
              ? { questionId: 'q1b', decisions: [{ question: 'And 1?', replies: REPLIES }], pictures: [] }
              : { pictures: [] }
        }
      )
    })
  )

  test(
    `a question nobody had on screen stays new: read by itself after a failed read, or asked under words begun, at ${width} px`,
    inEnglish(async () => {
      let fails = false
      const details = () => {
        if (fails) throw new Error('not answering')
        return { pictures: [] }
      }
      await panel(
        [ask(1), ask(2)],
        [pin(1), pin(2)],
        async (on) => {
          fails = true
          await on.press('Refresh')
          assert.match(on.root.all('.yours')[0]!.text, /not answering/)
          fails = false
          await on.change([asksNew(1), ask(2)], false)
          await on.press('Refresh')
          await on.settle()
          assert.match(on.root.all('.yours')[0]!.text, /And 1\?/)
          assert.equal(seenIn(on), 'q1')
          await pressItem(on, 1)
          assert.equal(seenIn(on), 'q1b', 'closing it is having read it')
        },
        {},
        {},
        { width, opened: 1, details }
      )
      await panel(
        [ask(1), ask(2)],
        [pin(1), pin(2)],
        async (on) => {
          await on.type('Wide')
          await on.change([asksNew(1), ask(2)])
          await on.settle()
          await on.type('Wider')
          assert.equal(seenIn(on), 'q1', 'the card still shows the question before it')
          await pressItem(on, 1)
          assert.equal(seenIn(on), 'q1')
          assert.match(lineWith(on.root, 1), /New question/)
          await pressItem(on, 1)
          await on.press('Show the new questions')
          assert.equal(seenIn(on), 'q1b')
        },
        {},
        {},
        { width, opened: 1, details: none }
      )
    })
  )
}

for (const width of [1087, 2880])
  test(
    `a card left open is open again once its bot was read last, at ${width} px`,
    inEnglish(() => {
      let reading: string[] = []
      const late = ask(3, { bot: 'Seed Keeper' })
      return panel(
        [ask(1, working), late],
        [{ do: 'pin', bot: 'Seed Keeper', number: 3 }, pin(1)],
        async (on) => {
          const { root, change, reopen } = on
          root.all('.yours button.item')[0]!.press()
          await on.settle()
          assert.deepEqual(openCards(root), [3])
          for (const left of [['Seed Keeper'], []]) {
            // still being read, then read and failed
            reading = left
            await change([ask(1, working)], false)
            await reopen()
            assert.deepEqual(openCards(root), [])
            reading = []
            await change([ask(1, working), late])
            assert.deepEqual(openCards(root), [3])
          }
        },
        {},
        {},
        { width, opened: 1, details: none, reading: () => reading }
      )
    })
  )

test(
  'while a thread is edited its bots and counts stay under its name, over the form',
  inEnglish(() =>
    panel(
      [ask(1), ask(2)],
      two1(),
      async ({ root, press }) => {
        await press('Edit thread Item 1')
        const parts = root.all('.thread-head')[0]!.childNodes.map((one) => one.attributes?.class ?? '')
        assert.ok(parts.indexOf('thread-facts') < parts.indexOf('edit-thread'), parts.join())
        assert.ok(parts.includes('thread-facts'))
      },
      {},
      {},
      { width: 1087, opened: 1, details: none }
    )
  )
)

for (const width of [380, 1087, 2880])
  test(
    `an answer of the list keeps its Undo in sight while a filter hides its row, at ${width} px`,
    inEnglish(() =>
      panel(
        [ask(1), ask(2), ask(4, { activityAt: NOW - 6 * DAY })],
        [pin(1)],
        async (on) => {
          const { root, asked, press, settle } = on
          const bar = () => told(root).filter((line) => line.endsWith('Undo'))
          await pressItem(on, 2)
          await press('Yes')
          assert.deepEqual(bar(), [], 'its own card says it')
          await choose(on, /^\s*Quiet 5\+ days/)
          assert.deepEqual(rowsIn(root), [4])
          assert.match(bar()[0]!, /^"Yes" to 2, Item 2, leaves in a few seconds ?Undo$/)
          await press('Undo sending Yes')
          assert.deepEqual(bar(), [])
          await choose(on, /^\s*Show all/)
          await settle(4_500)
          assert.deepEqual(sent(asked), [], 'nothing left')
        },
        {},
        {},
        { width, details: () => ({ brief: BRIEF }) }
      )
    )
  )

/** Every card open now, in the threads and in the list, and the line of an item in either. */
const allOpen = (root: MountedNode) => root.all('li.expanded .item').map(rowNumber)
const lineOf = (root: MountedNode, number: number) =>
  root.all('button.item').find((one) => rowNumber(one) === number)?.text ?? ''

for (const width of [380, 1087, 2880]) {
  test(
    `the place of an Undo says the answer was sent for a while, and none moves up as another is over, at ${width} px`,
    inEnglish(() =>
      panel(
        [ask(1), ask(2), ask(3)],
        [...two1(), { do: 'add', thread: 't0-0', bot: BOT, number: 3 }],
        async (on) => {
          const { root, asked, press, settle } = on
          const go = async (number: number) => {
            link(root.all('.thread-items')[0]!, new RegExp(`Item ${number}`))!.press()
            await settle(100)
          }
          await press('Yes')
          await go(2)
          await settle(500)
          await press('Yes')
          await go(3)
          assert.deepEqual(
            told(root).map((line) => line.replace(/^"Yes" to |, leaves.*seconds ?/g, ' ').trim()),
            ['1, Item 1 Undo', '2, Item 2 Undo']
          )
          await settle(1_500)
          assert.equal(sent(asked).length, 1)
          assert.match(told(root)[0]!, /^"Yes" to 1, Item 1, was sent to Garden Builder/)
          assert.match(told(root)[1]!, /^"Yes" to 2, Item 2.*Undo$/, 'in the place it had')
          await settle(3_500)
          assert.equal(sent(asked).length, 2)
          assert.equal(root.all('.told button').length, 0)
          assert.equal(told(root).length, 2)
          assert.deepEqual(openCards(root), [3])
          await settle(9_000)
          assert.deepEqual(told(root), [])
        },
        {},
        {},
        { width, opened: 1, details: none }
      )
    )
  )

  test(
    `an answer refused or left behind is said on the item's row while another is open, at ${width} px`,
    inEnglish(async () => {
      for (const collapsed of [false, true])
        await panel(
          [ask(1), ask(2), ask(3), ask(4)],
          two1(),
          async (on) => {
            const { root, asked, settle, press, reopen } = on
            const inThread = () => words(root, '.thread-items li').find((line) => line.includes('Item 1'))!
            assert.ok(!`${inThread()} ${lineOf(root, 3)}`.includes('not sent'))
            await press('Yes')
            link(root.all('.thread-items')[0]!, /Item 2/)!.press()
            await settle(100)
            assert.ok(!inThread().includes('not sent'), 'it is still on its way')
            await pressItem(on, 3)
            root.all('.items-list .reply')[0]!.press()
            await settle()
            await pressItem(on, 4)
            if (collapsed) await reopen()
            else await settle(4_500)
            assert.equal(sent(asked).length, collapsed ? 0 : 2)
            assert.deepEqual(allOpen(root), [4])
            assert.match(lineOf(root, 3), /Answered, not sent/)
            if (!collapsed) assert.match(lineOf(root, 3), /the NAS is away/)
            assert.match(
              words(root, '.thread')[0]!,
              /Item 1 ?Answered, not sent/,
              'also on the row of its folded thread'
            )
          },
          {},
          {},
          { width, opened: 1, details: none, refuses: () => 'the NAS is away' }
        )
    })
  )

  test(
    `folding a card opens none that gave its place to it, also while a bot is being read, at ${width} px`,
    inEnglish(() => {
      let reading: string[] = []
      const late = (fields: Partial<BotItem>) => ask(3, { bot: 'Seed Keeper', ...fields })
      return panel(
        [ask(1), late(working)],
        [{ do: 'pin', bot: 'Seed Keeper', number: 3 }, pin(1)],
        async (on) => {
          const { root, change, stored } = on
          root.all('.bots button.item')[0]!.press()
          await on.settle()
          await pressItem(on, 1)
          assert.deepEqual(openCards(root), [1])
          reading = ['Seed Keeper']
          await change([ask(1), late({ questionId: 'q9', question: 'Which seeds?' })], false)
          await pressItem(on, 1)
          assert.deepEqual(openCards(root), [])
          reading = []
          await change([ask(1), late({ questionId: 'q9', question: 'Which seeds?' })])
          assert.deepEqual(openCards(root), [])
          assert.notEqual((stored.get('seen') as Record<string, string>)['Seed Keeper#3'], 'q9')
        },
        {},
        {},
        { width, details: none, reading: () => reading }
      )
    })
  )

  test(
    `a row of the list gives the recommended reply in one press, with four seconds to take it back, at ${width} px`,
    inEnglish(() =>
      panel(
        [ask(1), ask(2), ask(3), ask(4, working)],
        [pin(1)],
        async (on) => {
          const { root, asked, settle, press } = on
          const order = rowsIn(root)
          await press('Reply Yes to Garden Builder')
          await settle(200)
          const undo = document.activeElement as unknown as MountedNode
          assert.equal(undo.attributes['aria-label'], 'Undo sending Yes', 'the keyboard is on its Undo')
          assert.deepEqual(allOpen(root), [], 'nothing opened')
          undo.press()
          await settle(4_500)
          assert.deepEqual(sent(asked), [])
          assert.match(told(root)[0]!, /^"Yes" to \d, Item \d, was taken back$/)
          assert.ok(!lineOf(root, 2).includes('not sent'), 'nothing is left of it')
          await press('Reply Yes to Garden Builder')
          await settle(4_100)
          const first = order[0]!
          assert.deepEqual(sent(asked), [
            {
              number: first,
              bot: BOT,
              server: null,
              answers: [{ question: `Ask ${first}?`, reply: 'Yes' }],
              asked: `q${first}`
            }
          ])
          const place = root.all('.pile-rows .row-undo')
          assert.deepEqual(
            place.map((one) => [one.localName, one.text.trim()]),
            [['span', 'Sent']],
            'the place of Undo takes no press'
          )
          await on.change([ask(1), answered(first), ask(first === 2 ? 3 : 2), ask(4, working)])
          assert.deepEqual(rowsIn(root), order, 'the rows stay where they are')
          await settle(5_000)
          assert.notDeepEqual(rowsIn(root), order)
        },
        {},
        {},
        { width, details: none }
      )
    )
  )

  test(
    `words typed in a card come back with the Undo of the one press on its row, at ${width} px`,
    inEnglish(() =>
      panel(
        [ask(1), ask(2)],
        [pin(1)],
        async (on) => {
          const { root, type, press, settle } = on
          await pressItem(on, 2)
          await type('By the gate')
          await pressItem(on, 2)
          await press('Reply Yes to Garden Builder')
          await press('Undo sending Yes')
          await pressItem(on, 2)
          await settle()
          assert.equal(wrote(root), 'By the gate')
        },
        {},
        {},
        { width, details: none }
      )
    )
  )

  test(
    `a row of the list is snoozed or pinned in one press, and asks which to replace once three are pinned, at ${width} px`,
    inEnglish(() =>
      panel(
        [ask(1), ask(2), ask(3), ask(4), ask(5, working)],
        [pin(1)],
        async (on) => {
          const { root, asked, settle, press } = on
          const acts = (number: number) =>
            root
              .all('.pile-rows li')
              .find((one) => one.all('.item')[0] && rowNumber(one.all('.item')[0]!) === number)!
              .all('.line-acts button')
              .map((one) => one.attributes['aria-label'])
          assert.deepEqual(acts(2), [
            'Reply Yes to Garden Builder',
            'Snooze until tomorrow, 9 AM',
            'Pin Item 2 as a new thread'
          ])
          assert.deepEqual(acts(5), ['Pin Item 5 as a new thread'], 'it does not wait on the person')
          await press('Snooze until tomorrow, 9 AM')
          assert.equal(asked.filter((one) => one.name === 'item.snooze').length, 1)
          await press('Undo snoozing 2, Item 2')
          for (const number of [2, 3]) await press(`Pin Item ${number} as a new thread`)
          assert.equal(root.all('li.thread').length, 3)
          await press('Pin Item 4 as a new thread')
          await settle(200)
          assert.equal(root.all('.pile-rows .chooser').length, 1)
          assert.ok((document.activeElement as unknown as MountedNode).closest('.chooser'))
          root.all('.chooser-thread')[0]!.press()
          await settle(200)
          assert.equal(root.all('li.thread').length, 3)
          assert.deepEqual(allOpen(root), [])
          assert.ok(rowsIn(root).includes(1), 'the one it replaced is in the list')
        },
        {},
        {},
        { width, details: none }
      )
    )
  )
}

for (const width of [380, 1087, 2880])
  test(
    `the button of an attached file stands right under the open question, and where its name ends the evidence, at ${width} px`,
    inEnglish(async () => {
      const files = { attached: [PLAN], names: [], on: null }
      const text = `${BRIEF_TEXT}\nplan.md`
      const where = width < 1000 ? 'dialog.large' : '.side .open-file'
      const brief = parseBrief(text)
      const opens = (root: MountedNode) =>
        root
          .all('.file-open')
          .map((one) => [
            one.closest('.brief-evidence') ? 'evidence' : one.closest('.ask-block')?.all('.q')[0]?.text.trim(),
            one.all('button')[0]!.text.trim()
          ])
      for (const pinned of [true, false])
        await panel(
          [ask(1), ask(2)],
          pinned ? [pin(1)] : [pin(2)],
          async (on) => {
            const { root, settle } = on
            await pressItem(on, 1)
            const card = root.all('li.expanded .ask-block.open')[0]!
            const order = card.childNodes.map((one) => one.attributes?.class ?? '')
            assert.equal(order.indexOf('file-open'), order.indexOf('q') + 1, order.join())
            assert.ok(card.all('.file-open .icon').length)
            if (width < 1000) root.all('.evidence-link')[0]!.press()
            await settle()
            assert.deepEqual(opens(root), [
              ['Ask 1?', 'Open plan.md'],
              ['evidence', 'Open plan.md']
            ])
            for (const button of root.all('.file-open button')) {
              button.press()
              await settle()
              assert.equal(root.all(`${where} .large-name`)[0]!.text, 'plan.md')
              root.all(`${where} .large-button`)[0]!.press()
              await settle()
              assert.equal(root.all(where).length, 0)
              assert.deepEqual(allOpen(root), [1])
            }
          },
          {},
          {},
          { width, details: () => ({ brief, explanation: text, files }), files: () => fileRead('The **north** bed') }
        )
      // without a brief its button is close enough: the line with only its name is left out
      await panel(
        [ask(1), ask(2)],
        [pin(2)],
        async (on) => {
          await pressItem(on, 1)
          const { root, press } = on
          assert.deepEqual(opens(root), [['Ask 1?', 'Open plan.md']])
          assert.equal(words(root, '.explanation')[0], 'See plan.md first.Then the beds.')
          assert.ok(!root.all('.file-why').length)
          await press('Open plan.md')
          assert.equal(root.all(where).length, 1)
        },
        {},
        {},
        {
          width,
          details: () => ({ explanation: 'See plan.md first.\n\nThen the beds.\n\nplan.md', files }),
          files: () => fileRead('The **north** bed')
        }
      )
    })
  )

test(
  'with several questions a file no question names stands once over them, and stays once all are answered',
  inEnglish(async () => {
    const files = { attached: [PLAN], names: [], on: null }
    const under = (root: MountedNode) =>
      root.all('.file-open').map((one) => one.closest('.ask-block, .qb')?.all('.q')[0]?.text.trim() ?? null)
    await panel(
      [two()],
      [],
      async (on) => {
        await pressItem(on, 1)
        assert.deepEqual(under(on.root), [null])
        await on.press('Yes')
        assert.deepEqual(under(on.root), [null])
      },
      {},
      {},
      { details: () => ({ decisions: TWO, files }) }
    )
    await panel(
      [ask(1, working)],
      [],
      async (on) => {
        await pressItem(on, 1)
        assert.deepEqual(under(on.root), [null])
        assert.ok(on.button('Open plan.md'))
      },
      {},
      {},
      { details: () => ({ decisions: [], explanation: 'Planted.\n\nplan.md', files }) }
    )
  })
)

/** What a press on a row did, by item: its answer on its way, its snooze or its pin. */
const didTo = ({ root, asked }: Panel) => [
  ...[
    ...new Set([
      ...root.all('.pile-rows .row-undo').map((undo) => rowNumber(undo.closest('li')!.all('.item')[0]!)),
      ...sent(asked).map((one) => (one as { number: number }).number)
    ])
  ].map((number) => `reply ${number}`),
  ...asked.flatMap(({ name, input }) => {
    const { do: what, number, until } = (input ?? {}) as { do?: string; number: number; until?: number | null }
    if (name === 'item.snooze') return [`${until === null ? 'wake' : 'snooze'} ${number}`]
    return name === 'thread.change' && what === 'pin' ? [`pin ${number}`] : []
  })
]
const PRESSES = ['reply', 'snooze', 'pin']
const six = () => [1, 2, 3, 4, 5, 6].map((n) => ask(n))
/** What bots do to the rows above item 4, or to item 4 itself. */
const MOVED: [string, () => BotItem[]][] = [
  ['a new row above', () => [...six(), ask(9, { activityAt: Date.now() })]],
  ['a row gone above', () => six().filter(({ number }) => number !== 2)],
  ['a row above moved to another group', () => six().map((one) => (one.number === 2 ? ask(2, working) : one))],
  ['its own row moved to another group', () => six().map((one) => (one.number === 4 ? ask(4, working) : one))]
]

for (const [what, after] of MOVED)
  test(
    `a press on a row button does nothing once ${what} put another row under the pointer, until the pointer moves`,
    inEnglish(async () => {
      for (const [nth, act] of PRESSES.entries())
        await panel(six(), [], async (on) => {
          const { root, point, click, change, settle } = on
          await point(4, nth)
          await change(after())
          await click()
          assert.deepEqual(didTo(on), [], `${act}: nothing at once`)
          await settle(10_000)
          await click()
          assert.deepEqual(didTo(on), [], `${act}: nor ten seconds later`)
          assert.equal(root.all('li[data-at-hand]').length, 1, 'only the row the pointer moved on is ready')
          // a hand that trembles has not moved to the row
          const now = rowsIn(root)[six().findIndex(({ number }) => number === 4)]!
          await point(now, nth, 3)
          await click()
          assert.deepEqual(didTo(on), [], `${act}: nothing for 3 px`)
          await point(now, nth, 9)
          await click()
          assert.deepEqual(didTo(on), [`${act} ${now}`], 'the pointer moved: the first press works')
        })
    })
  )

test(
  'a press on a row button works at once on the row the pointer moved to, and when the rows come back under it',
  inEnglish(async () => {
    for (const [nth, act] of PRESSES.entries())
      await panel(six(), [], async (on) => {
        await on.point(2, nth)
        await on.point(4, nth)
        await on.change([...six(), ask(9, { activityAt: Date.now() })])
        await on.change(six())
        await on.click()
        assert.deepEqual(didTo(on), [`${act} 4`])
      })
  })
)

test(
  'a second press where the row was does nothing to the next one, for each button of a row',
  inEnglish(async () => {
    for (const [nth, act] of PRESSES.entries())
      await panel(six(), [], async (on) => {
        await on.point(4, nth)
        await on.click()
        await on.click()
        await on.settle(10_000)
        await on.click()
        const other = didTo(on).filter((one) => !one.endsWith(' 4'))
        assert.deepEqual(other, [], act)
      })
    await panel(six(), [], async (on) => {
      await on.point(4, 0)
      await on.click()
      await on.click(2)
      assert.deepEqual(didTo(on), ['reply 4'], 'a double press gives the reply, and does not take it back')
    })
  })
)

test(
  'the check answers no question that came in the place of the one the pointer was moved to',
  inEnglish(() =>
    panel(six(), [], async (on) => {
      await on.point(4, 0)
      await on.change(six().map((one) => (one.number === 4 ? asksNew(4) : one)))
      await on.click()
      assert.deepEqual(didTo(on), [])
      await on.point(4, 0, 9)
      await on.click()
      assert.deepEqual(didTo(on), ['reply 4'])
    })
  )
)

test(
  'the Undo of a row works without moving the pointer, and never takes back the answer of another row',
  inEnglish(() =>
    panel(six(), [], async (on) => {
      const { root, asked, point, click, change, settle } = on
      await point(4, 0)
      await click()
      await click()
      assert.deepEqual(didTo(on), [], 'taken back')
      await click()
      await point(3, 0)
      await click()
      await point(4, 0)
      await change([...six(), ask(9, { activityAt: Date.now() })])
      await click()
      await settle(4_500)
      assert.deepEqual(
        sent(asked)
          .map((one) => (one as { number: number }).number)
          .sort(),
        [3, 4]
      )
      assert.equal(root.all('.told button').length, 0)
    })
  )
)

test(
  'keys act on the row they are on, wherever the pointer rests and whatever moved',
  inEnglish(() =>
    panel(six(), [], async (on) => {
      const { root, point, change, key } = on
      await point(2, 0)
      const check = root.querySelector(`li[id="item-${BOT}#4"]`)!.all('.send')[0]!
      check.focus()
      await change([...six(), ask(9, { activityAt: Date.now() })])
      // Enter on a button is a click that no pointer made
      check.send('click', { detail: 0 })
      await on.settle()
      assert.deepEqual(didTo(on), ['reply 4'])
      root.querySelector(`button.item[data-key="${BOT}#5"]`)!.focus()
      await change(six())
      await key('r')
      assert.deepEqual(didTo(on), ['reply 4', 'snooze 5'])
    })
  )
)

test(
  'a snooze is said with the number and the title, and can be taken back for four seconds',
  inEnglish(() =>
    panel(six(), [], async (on) => {
      const { root, press, point, click, settle } = on
      await point(4, 1)
      await click()
      assert.match(told(root)[0]!, /^4, Item 4: snoozed until .* ?Undo$/)
      await press('Undo snoozing 4, Item 4')
      assert.deepEqual(didTo(on), ['snooze 4', 'wake 4'])
      assert.ok(rowsIn(root).includes(4))
      assert.deepEqual(told(root), ['4, Item 4: no longer snoozed'])
      await point(5, 1)
      await click()
      await settle(4_200)
      assert.match(told(root).at(-1)!, /^5, Item 5: snoozed until/)
      assert.equal(root.all('.told button').length, 0)
      await settle(3_000)
      assert.deepEqual(told(root), [])
    })
  )
)

test(
  'the bar names the item with its number and title, a long one cut short, whatever it says of it',
  inEnglish(() =>
    panel(
      [ask(1), ask(2), ask(3, { title: 'Fix the hose by the pond before the first frost comes' })],
      [],
      async (on) => {
        const { root, press, settle } = on
        const hose = '3, Fix the hose by the pond before the fir…'
        await on.point(3, 0)
        await on.click()
        assert.match(told(root)[0]!, /^"Yes" to 3, Fix the hose/)
        assert.ok(told(root)[0]!.startsWith(`"Yes" to ${hose}, leaves in a few seconds`), told(root)[0])
        await settle(4_500)
        assert.ok(told(root)[0]!.startsWith(`${hose}: Answered, not sent: the NAS is away`), told(root)[0])
        await press('Pin Item 1 as a new thread')
        await pressItem(on, 2)
        await press('Add to a thread')
        assert.ok(told(root).includes('2, Item 2 added to Item 1'), told(root).join())
      },
      {},
      {},
      { details: none, refuses: () => 'the NAS is away' }
    )
  )
)

test(
  'a one-press reply that is taken back leaves the question new; one that was sent does not',
  inEnglish(() =>
    panel(
      six(),
      [],
      async (on) => {
        const { root, press, point, click, settle } = on
        const isNew = () => root.querySelector(`li[id="item-${BOT}#4"]`)!.all('.unread.on').length === 1
        assert.ok(isNew())
        await point(4, 0)
        await click()
        await press('Undo sending Yes')
        assert.ok(isNew())
        await click()
        await settle(4_500)
        assert.equal(sent(on.asked).length, 1)
        assert.ok(!isNew())
      },
      {},
      {},
      { details: none, stored: [['seen', {}]] }
    )
  )
)

test(
  'a new question that was snoozed unopened is new when it comes back; one that was opened is not',
  inEnglish(() =>
    panel(
      six(),
      [],
      async (on) => {
        const { root, point, click, pass, press } = on
        const isNew = (number: number) =>
          root.querySelector(`li[id="item-${BOT}#${number}"]`)!.all('.unread.on').length === 1
        await point(4, 1)
        await click()
        await pressItem(on, 5)
        await press('Snooze until…')
        root
          .all('button')
          .find((one) => /^\s*Tomorrow/.test(one.text))!
          .press()
        await on.settle()
        assert.deepEqual(didTo(on), ['snooze 4', 'snooze 5'])
        await pass(2 * DAY)
        assert.ok(isNew(4))
        assert.ok(!isNew(5))
      },
      {},
      {},
      { details: none, stored: [['seen', {}]] }
    )
  )
)

for (const pins of [[], [pin(4)]])
  test(
    `an item that closed while its card was open does not open by itself once it is asked again, ${pins.length ? 'in a thread' : 'in the list'}`,
    inEnglish(async () => {
      for (const collapsed of [false, true])
        await panel(
          six(),
          pins,
          async (on) => {
            const { root, change, reopen } = on
            assert.deepEqual(allOpen(root), [4])
            await change(six().filter(({ number }) => number !== 4))
            if (collapsed) await reopen()
            await change(six().map((one) => (one.number === 4 ? asksNew(4) : one)))
            assert.deepEqual(allOpen(root), [])
            if (collapsed) await reopen()
            assert.deepEqual(allOpen(root), [])
          },
          {},
          {},
          { opened: 4, details: none }
        )
    })
  )

test(
  'a card stays open while its bot is still being read, whose items may be missing until then',
  inEnglish(() => {
    let reading: string[] = []
    return panel(
      six(),
      [],
      async (on) => {
        reading = [BOT]
        await on.change(six().filter(({ number }) => number !== 4))
        reading = []
        await on.change(six())
        assert.deepEqual(allOpen(on.root), [4])
      },
      {},
      {},
      { opened: 4, details: none, reading: () => reading }
    )
  })
)

const PLAN_DETAIL = () => ({
  brief: BRIEF,
  files: { attached: [{ id: 'f1', name: 'plan.md', type: 'text/markdown' as const, bytes: 9 }], names: [], on: null }
})
const PLAN_PART = fileRead('# Beds')
/** What stands in the column of the details: its head, or the one line while nothing is open. */
const detailsOf = (root: MountedNode) => words(root, '.side')[0]

for (const width of [1087, 1585, 2880])
  test(
    `all there is to open stands on the left, and on the right only the details of what is open, at ${width} px`,
    inEnglish(async () => {
      for (const pins of [[], [pin(1), pin(3)]])
        await panel(
          [ask(1), ask(2), ask(3, working)],
          pins,
          async (on) => {
            const { root } = on
            const left = root.all('.left')[0]!
            const parts = pins.length ? ['yours', 'bots', 'items-list'] : ['items-list']
            assert.deepEqual(
              left.all('section').map((one) => one.attributes.class),
              parts
            )
            assert.equal(root.all('.side .item, .side .chip, .side .filter-bar').length, 0, 'no list and no filters')
            assert.equal(detailsOf(root), 'The details of an opened item show here.')
            assert.deepEqual(allOpen(root), [], 'nothing opens by itself')
            await pressItem(on, 2)
            assert.match(words(root, '.side .ev-head')[0]!, /^item 2 ?Garden Builder ?Item 2$/)
            assert.equal(root.all('.side .ev-pictures').length, 1, 'no press needed for them')
            assert.equal(left.all('.evidence-link, .later').length, 0, 'the card itself does not repeat them')
            await pressItem(on, 1)
            assert.deepEqual(allOpen(root), [1], 'one card is open')
            assert.match(words(root, '.side .ev-head')[0]!, /^item 1 ?Garden Builder ?Item 1$/)
            await choose(on, /^\s*Last hour/)
            assert.equal(root.all('.side .filter-bar').length, 0)
            await choose(on, /^\s*Show all/)
            if (allOpen(root).length) await pressItem(on, 1)
            assert.equal(detailsOf(root), 'The details of an opened item show here.')
          },
          {},
          {},
          { width, details: () => ({ brief: BRIEF }) }
        )
    })
  )

test(
  'on a narrow panel the details open under the card, and go beside it as the panel is widened',
  inEnglish(() =>
    panel(
      [ask(1), ask(2)],
      [pin(1)],
      async (on) => {
        const { root, widen, settle } = on
        assert.equal(root.all('.side').length, 0)
        await pressItem(on, 2)
        assert.equal(root.all('.later').length, 0)
        root.all('.items-list .evidence-link')[0]!.press()
        await settle()
        assert.equal(root.all('.items-list li.expanded .later').length, 1)
        await widen(1585)
        assert.equal(root.all('.later').length, 0)
        assert.match(words(root, '.side .ev-head')[0]!, /Item 2$/)
        await widen(380)
        assert.equal(root.all('.items-list li.expanded .later').length, 1, 'as it was left')
        await pressItem(on, 1)
        assert.equal(root.all('.later').length, 0, 'another card starts without them')
      },
      {},
      {},
      { width: 380, details: () => ({ brief: BRIEF }) }
    )
  )
)

test(
  'an item with nothing more says so on the right',
  inEnglish(() =>
    panel(
      [ask(1), ask(2)],
      [],
      async (on) => {
        await pressItem(on, 2)
        assert.match(
          detailsOf(on.root)!,
          /^item 2 ?Garden Builder ?Item 2 ?This item has no pictures, links or history\.$/
        )
      },
      {},
      {},
      { width: 1585, details: none }
    )
  )
)

for (const pins of [[], [pin(1)]])
  test(
    `a file opens in the place of the details, and Escape or Close brings them back, ${pins.length ? 'in a thread' : 'in the list'}`,
    inEnglish(() =>
      panel(
        [ask(1), ask(2)],
        pins,
        async (on) => {
          const { root, key, settle, asked } = on
          const open = () => root.all('li.expanded .file-open button')[0]!
          const shows = () => [root.all('.side .open-file').length, root.all('.ev-body[hidden]').length]
          open().focus()
          open().press()
          await settle()
          await settle()
          assert.deepEqual(shows(), [1, 1])
          assert.equal(root.all('dialog.large').length, 0, 'nothing lies over the panel')
          assert.match(words(root, '.side .open-file')[0]!, /^plan\.md ?Close ?Beds$/)
          const file = root.all('.side .open-file')[0]!
          assert.ok(focused() === file, 'the keyboard is on it')
          for (const each of ['1', 'r', 'c']) await key(each, file)
          assert.ok(
            !asked.some(({ name }) => name === 'item.answer' || name === 'item.snooze'),
            'its keys answer nothing'
          )
          await key('Escape', file)
          await settle()
          assert.deepEqual(shows(), [0, 0])
          assert.ok(focused() === open(), 'the keyboard is back on its button')
          // the keys are kept from the panel for a moment, never from a file opened meanwhile
          open().press()
          await settle()
          await key('Escape', root.all('.side .open-file')[0]!)
          assert.deepEqual(shows(), [0, 0], 'a second file closes as soon')
          open().press()
          await settle()
          root.all('.side .open-file .large-button')[0]!.press()
          await settle()
          assert.deepEqual(shows(), [0, 0])
          open().press()
          await settle()
          await pressItem(on, 2)
          assert.equal(root.all('.open-file').length, 0, 'it goes with its card')
          await pressItem(on, 1)
          assert.equal(root.all('.open-file').length, 0, 'and does not come back by itself')
        },
        {},
        {},
        { width: 1585, opened: 1, details: PLAN_DETAIL, files: () => PLAN_PART }
      )
    )
  )

test(
  'words begun on one card are kept while another is open, in a thread and in the list',
  inEnglish(() =>
    panel(
      [ask(1), ask(2)],
      [pin(1)],
      async (on) => {
        const { root, type } = on
        await type('By the gate')
        await pressItem(on, 2)
        await type('In spring')
        await pressItem(on, 1)
        assert.deepEqual([allOpen(root), wrote(root)], [[1], 'By the gate'])
        await pressItem(on, 2)
        assert.deepEqual([allOpen(root), wrote(root)], [[2], 'In spring'])
      },
      {},
      {},
      { width: 1585, opened: 1, details: none }
    )
  )
)

test(
  'with the first of two snoozes taken back, the bar no longer says that it is snoozed',
  inEnglish(() =>
    panel(six(), [], async (on) => {
      const { root, point, click, press } = on
      await point(4, 1)
      await click()
      await point(6, 1)
      await click()
      await press('Undo snoozing 4, Item 4')
      assert.match(told(root)[0]!, /^4, Item 4: no longer snoozed$/)
      assert.match(told(root)[1]!, /^6, Item 6: snoozed until .* ?Undo$/)
    })
  )
)

/** Types the text where the keyboard is, as a browser does: a field that is gone leaves the keys to the page. */
const typeOn = async ({ root, key, type }: Panel, text: string) => {
  for (const letter of text) {
    const on = focused()?.isConnected ? focused() : root.all('body')[0]!
    await key(letter, on)
    if (['input', 'textarea'].includes(on.localName)) await type((on.attributes.value ?? '') + letter, on)
  }
}
const ownField = (root: MountedNode) => root.all('li.expanded .own')[0]!
/** What the keys of the panel did to an item. */
const acted = (asked: Panel['asked']) =>
  asked.filter(({ name }) => ['item.snooze', 'item.nudge', 'chat.open', 'thread.change'].includes(name))

for (const pins of [[], [pin(1)]])
  test(
    `a slow read after an answer never takes the keyboard from a field typed in since, ${pins.length ? 'in a thread' : 'in the list'}`,
    inEnglish(async () => {
      let read: Promise<void> | undefined
      let ends = () => {}
      await panel(
        six(),
        pins,
        async (on) => {
          const { root, asked, press, settle } = on
          read = new Promise((done) => (ends = done))
          await press('Yes')
          await settle(5_000)
          assert.equal(sent(asked).length, 1, 'the answer left')
          await pressItem(on, 4)
          ownField(root).focus()
          await typeOn(on, 'Please ')
          ends()
          await settle(200)
          await typeOn(on, 'read rjk')
          assert.deepEqual([allOpen(root), wrote(root)], [[4], 'Please read rjk'])
          assert.deepEqual(acted(asked), [], 'no letter was a shortcut')
        },
        {},
        {},
        { width: 1585, opened: 1, details: none, boardRead: () => read }
      )
    })
  )

test(
  'a press since the answer left keeps the keyboard where that press put it',
  inEnglish(async () => {
    let read: Promise<void> | undefined
    let ends = () => {}
    await panel(
      six(),
      [pin(1), pin(2)],
      async (on) => {
        const { root, press, settle, fire } = on
        read = new Promise((done) => (ends = done))
        await press('Yes')
        root.all('.pending button')[0]!.focus()
        await settle(5_000)
        await fire('window pointerdown', { target: root })
        root.all('body')[0]!.focus()
        ends()
        await settle(200)
        assert.equal(focused().localName, 'body')
      },
      {},
      {},
      { width: 1585, opened: 1, details: none, boardRead: () => read }
    )
  })
)

const FILE_ONE = PLAN_DETAIL().files.attached[0]!
for (const { what, attached, stays } of [
  { what: 'the same file', attached: [FILE_ONE], stays: true },
  { what: 'the file attached anew', attached: [{ ...FILE_ONE, id: 'f2' }], stays: true },
  { what: 'no file', attached: [], stays: false },
  { what: 'another file', attached: [{ ...FILE_ONE, id: 'f3', name: 'other.md' }], stays: false }
])
  test(
    `a new question with ${what} ${stays ? 'keeps the open one' : 'closes the open one'} and leaves the keyboard in the field`,
    inEnglish(async () => {
      for (const begun of ['', 'My own ans']) {
        let files = [FILE_ONE]
        await panel(
          [ask(1), ask(2)],
          [],
          async (on) => {
            const { root, change, settle, asked } = on
            root.all('li.expanded .file-open button')[0]!.press()
            await settle()
            const opened = root.all('.side .open-file')[0]!
            assert.ok(focused() === opened, 'only the press gives it the keyboard')
            ownField(root).focus()
            await typeOn(on, begun)
            files = attached
            await change([asksNew(1), ask(2)])
            await settle(200)
            await typeOn(on, 'wer')
            assert.equal(wrote(root), `${begun}wer`)
            const now = root.all('.side .open-file')
            assert.equal(now.length, stays ? 1 : 0)
            if (stays) assert.ok(now[0] === opened, 'the same one, where it was read')
            assert.deepEqual(acted(asked), [])
          },
          {},
          {},
          {
            width: 1585,
            opened: 1,
            details: () => ({ files: { attached: files, names: [], on: null } }),
            files: () => PLAN_PART
          }
        )
      }
    })
  )

test(
  'a bot that asks nothing any more leaves the rest of a sentence without effect',
  inEnglish(() =>
    panel(
      six(),
      [],
      async (on) => {
        const { root, change, asked, fire } = on
        ownField(root).focus()
        await typeOn(on, 'My own ans')
        await change(six().map((one) => (one.number === 1 ? ask(1, working) : one)))
        assert.equal(root.all('li.expanded .own').length, 0)
        await typeOn(on, 'wer jjr')
        assert.deepEqual([allOpen(root), acted(asked)], [[1], []])
        // the panel has its keys back with the next press
        await fire('window pointerdown', { target: root })
        await pressItem(on, 2)
        root.all('li.expanded .item')[0]!.focus()
        await typeOn(on, 'r')
        assert.deepEqual(
          acted(asked).map(({ name }) => name),
          ['item.snooze']
        )
      },
      {},
      {},
      { width: 1585, opened: 1, details: none }
    )
  )
)

test(
  'the room that kept a pressed row in its place stays after the row is folded, until it is scrolled out of sight',
  inEnglish(() =>
    panel(
      [ask(1), ask(2)],
      [pin(1), pin(2)],
      async (on) => {
        const { root, fire, change, pass, settle } = on
        const left = root.all('.left')[0]!
        const page = document.documentElement
        const room = () => parseFloat(left.style.paddingTop || '0')
        const at = (top: () => number) => () => ({ ...root.getBoundingClientRect(), top: top() - page.scrollTop })
        const pressed = root.all('button.item').find((row) => rowNumber(row) === 2)!
        // the card of the first item is 200 px high and stands over the second
        const second = at(() => room() + (allOpen(root).includes(1) ? 300 : 100))
        for (let node = pressed; node !== left; node = node.parentNode!)
          Object.assign(node, { getBoundingClientRect: second })
        const pressSecond = async () => {
          await fire('document click', { target: pressed })
          await pressItem(on, 2)
        }
        await pressSecond()
        assert.deepEqual([allOpen(root), room(), page.scrollTop], [[2], 200, 0])
        await pressSecond()
        await settle(1_000)
        await pass(DAY / 24)
        await change([ask(1), ask(2, { title: 'Another title' })])
        assert.deepEqual([allOpen(root), room()], [[], 200], 'nothing moves by itself')
        Object.assign(left, { getBoundingClientRect: at(() => 0) })
        page.scrollTop = 120
        await fire('document scrollend', {})
        assert.deepEqual([room(), page.scrollTop], [80, 0], 'what was out of sight went, and nothing in view moved')
        page.scrollTop = 90
        await fire('document scrollend', {})
        assert.deepEqual([room(), page.scrollTop], [0, 10])
      },
      {},
      {},
      { width: 1585, opened: 1, details: none }
    )
  )
)

test(
  'an open card that joins a thread by itself keeps its place on the screen, its words and the keyboard',
  inEnglish(() =>
    panel(
      six(),
      [pin(1)],
      async (on) => {
        const { root, change } = on
        const card = () => root.all('li.expanded')[0]!
        const top = () => card().getBoundingClientRect().top - document.documentElement.scrollTop
        ownField(root).focus()
        await typeOn(on, 'half ')
        const before = top()
        const linked = { uid: 'u1', title: 'Item 1' } as BotItem['partOf']
        await change(six().map((one) => (one.number === 4 ? { ...one, partOf: linked } : one)))
        assert.ok(card().closest('.thread'), 'it is in the thread')
        await typeOn(on, 'done')
        assert.deepEqual([allOpen(root), wrote(root)], [[4], 'half done'])
        assert.equal(top(), before)
      },
      {},
      {},
      { width: 1585, opened: 4, details: none }
    )
  )
)

test(
  'a small picture pressed while a file is open shows the pictures, also with the details scrolled down before',
  inEnglish(() =>
    panel(
      [ask(1)],
      [],
      async ({ root, settle }) => {
        const details = root.all('.ev-body')[0]!
        let scrolled = 84
        // hidden, an element can't be scrolled
        Object.defineProperty(details, 'scrollTop', {
          get: () => scrolled,
          set: (to: number) => void ('hidden' in details.attributes || (scrolled = to))
        })
        root.all('li.expanded .file-open button')[0]!.press()
        await settle()
        assert.ok('hidden' in details.attributes)
        root.all('li.expanded .small-pictures button')[0]!.press()
        await settle()
        assert.deepEqual([root.all('.open-file').length, scrolled], [0, 0])
      },
      {},
      {},
      { width: 1585, opened: 1, details: PLAN_DETAIL, files: () => PLAN_PART }
    )
  )
)

for (const pins of [[], [pin(1)]])
  test(
    `a digit answers after a press on the text of the card, ${pins.length ? 'in a thread' : 'in the list'}`,
    inEnglish(() =>
      panel(
        [ask(1), ask(2)],
        pins,
        async (on) => {
          const { root, key, settle, asked } = on
          // a press on text gives the keyboard to the nearest element around it that takes it, else to the page
          const around = root.all('li.expanded .q')[0]!.closest('[tabindex]') ?? root.all('body')[0]!
          around.focus()
          await key('2')
          await settle(5_000)
          assert.match(JSON.stringify(sent(asked)), /"reply":"No"/)
        },
        {},
        {},
        { width: 1585, opened: 1, details: none }
      )
    )
  )

test(
  'Enter sends the words typed right after a file was closed with Escape',
  inEnglish(() =>
    panel(
      [ask(1)],
      [],
      async (on) => {
        const { root, key, settle, asked } = on
        root.all('li.expanded .file-open button')[0]!.press()
        await settle()
        await key('Escape', root.all('.side .open-file')[0]!)
        ownField(root).focus()
        await typeOn(on, 'By May')
        await key('Enter')
        await settle(5_000)
        assert.match(JSON.stringify(sent(asked)), /"reply":"By May"/)
      },
      {},
      {},
      { width: 1585, opened: 1, details: PLAN_DETAIL, files: () => PLAN_PART }
    )
  )
)

for (const [from, to] of [
  [1585, 800],
  [800, 1585]
] as const)
  test(
    `a file open at ${from} px closes for good as the panel gets ${to} px wide`,
    inEnglish(() =>
      panel(
        [ask(1)],
        [],
        async ({ root, widen, settle }) => {
          const shown = () => root.all('.open-file, dialog.large').length
          root.all('li.expanded .file-open button')[0]!.press()
          await settle()
          assert.equal(shown(), 1)
          for (const width of [to, from, to]) {
            await widen(width)
            assert.equal(shown(), 0, `at ${width} px`)
          }
        },
        {},
        {},
        { width: from, opened: 1, details: PLAN_DETAIL, files: () => PLAN_PART }
      )
    )
  )

test(
  'a snooze that fails says so in the bar for a folded row, and on the card for an open one',
  inEnglish(() =>
    panel(
      six(),
      [],
      async (on) => {
        const { root, point, click, key } = on
        await point(4, 1)
        await click()
        assert.deepEqual(told(root), ['4, Item 4: not snoozed: The bot is locked'])
        root.all('li.expanded .item')[0]!.focus()
        await key('r')
        assert.match(root.all('li.expanded')[0]!.text, /The bot is locked/)
        assert.equal(told(root).length, 1)
      },
      {},
      {},
      { width: 1585, opened: 1, details: none, snoozeFails: 'The bot is locked' }
    )
  )
)

/** The text fields and menus the panel shows now, whatever they are for: a box to tick takes no text. */
const FIELDS = 'input, textarea, select'
const fieldsIn = (root: MountedNode) => root.all(FIELDS).filter((one) => one.attributes.type !== 'checkbox')
const askSeveral = [
  { question: 'Ask 1?', replies: REPLIES, multi: true },
  { question: 'Which bed?', replies: REPLIES }
]
/** Three threads and a list with its menus: the first thread has its answer field and its name's field open. */
const everyField = async (check: (on: Panel, at: number, name: string) => Promise<void>) => {
  const seen = new Set<string>()
  for (let [at, count] = [0, 1]; at < count; at++)
    await panel(
      [ask(1), ask(2), ...[3, 4, 5, 6].map((n) => ask(n, { bot: n > 4 ? 'Seed Keeper' : BOT }))],
      [pin(1), pin(2)],
      async (on) => {
        await on.press('Edit thread Item 1')
        await on.settle(200)
        const fields = fieldsIn(on.root)
        count = fields.length
        const { localName, attributes } = fields[at]!
        const name = attributes['data-field'] ?? `${localName} ${attributes['aria-label']}`
        seen.add(localName)
        fields[at]!.focus()
        await check(on, at, name)
      },
      {},
      {},
      { width: 1585, opened: 1, details: (number) => (number === 1 ? { pictures: [], decisions: askSeveral } : none()) }
    )
  assert.deepEqual([...seen].sort(), ['input', 'select', 'textarea'], 'every kind of field was tried')
}
/** Asks again on item 1, which was with its bot, so that its thread changes sides and is drawn anew. */
const drawnAnew = (items: BotItem[]) => items.map((one) => (one.number === 1 ? asksNew(1) : one))

test(
  'a field that goes while it has the keyboard gives it to no row, and the letters typed on do nothing, for every field',
  inEnglish(() =>
    everyField(async (on, _, name) => {
      const { root, asked, change, fire, settle, pass } = on
      await change([ask(7), ask(8)])
      // a menu of the list stays, and so does the name of a thread whose item closed: taken away by hand
      if (focused().isConnected) focused().parentNode!.removeChild(focused())
      await settle(200)
      assert.ok(!focused().isConnected, `${name}: the keyboard is on nothing`)
      const before = acted(asked).length
      await typeOn(on, 'wait jr')
      await pass(5_000)
      await typeOn(on, 'and just rjc read')
      assert.deepEqual([allOpen(root), acted(asked).slice(before)], [[], []], name)
      // a field taken away by hand comes back as the panel is drawn again, with the keyboard
      assert.notEqual(focused().localName, 'button', `${name}: no letter moved the keyboard`)
      await fire('window pointerdown', {})
      root.all('body')[0]!.focus()
      await typeOn(on, 'j')
      assert.equal(focused().localName, 'button', `${name}: a press gives the panel its keys back`)
    })
  )
)

test(
  'a bot that asks never moves the keyboard from any field to a row',
  inEnglish(() =>
    everyField(async (on, _, name) => {
      const { asked, change } = on
      const before = acted(asked).length
      await typeOn(on, 'ab')
      await change([ask(1, working), ask(2)])
      await typeOn(on, 'r')
      await change(drawnAnew([ask(1), ask(2)]))
      await typeOn(on, 'rjr')
      assert.notEqual(focused().localName, 'button', name)
      assert.deepEqual(acted(asked).slice(before), [], name)
    })
  )
)

test(
  'a field the panel does not know yet follows the same rule',
  inEnglish(() =>
    panel(
      six(),
      [pin(1)],
      async (on) => {
        const { root, change, asked } = on
        const field = new MountedNode('input')
        root.all('li.expanded')[0]!.appendChild(field)
        field.focus()
        await change(drawnAnew(six()))
        field.parentNode?.removeChild(field)
        await typeOn(on, 'rjr')
        assert.ok(!focused().isConnected)
        assert.deepEqual(acted(asked), [])
      },
      {},
      {},
      { width: 1585, opened: 1, details: none }
    )
  )
)

for (const width of [380, 800, 1585])
  test(
    `the name of a thread is typed on while its bot asks and the thread changes sides, at ${width} px`,
    inEnglish(() =>
      panel(
        [ask(1, working), ask(2)],
        [pin(1), pin(2)],
        async (on) => {
          const { root, press, change, asked, settle } = on
          const name = () => root.all('.edit-name input')[0]!
          await press('Edit thread Item 1')
          await settle(200)
          assert.ok(focused() === name())
          const before = acted(asked).length
          await typeOn(on, ' new')
          const was = name()
          await change(drawnAnew([ask(1), ask(2)]))
          assert.ok(name() !== was, 'the field is drawn anew')
          assert.ok(focused() === name(), 'and has the keyboard')
          await typeOn(on, ' for roses')
          assert.equal(name().attributes.value, 'Item 1 new for roses')
          assert.deepEqual([allOpen(root), acted(asked).slice(before)], [[1], []])
        },
        {},
        {},
        { width, opened: 1, details: none }
      )
    )
  )

for (const freed of ['Tab', 'Escape', 'ArrowDown'])
  test(
    `once a field is gone, letters do nothing after any pause until ${freed} is pressed`,
    inEnglish(() =>
      panel(
        six(),
        [pin(1), pin(2)],
        async (on) => {
          const { root, change, key, asked, pass } = on
          ownField(root).focus()
          await typeOn(on, 'Please ')
          await change(six().map((one) => (one.number === 1 ? ask(1, working) : one)))
          await typeOn(on, 'wait ')
          await pass(1_300)
          await typeOn(on, 'and just read it')
          assert.deepEqual([allOpen(root), acted(asked)], [[1], []])
          assert.ok(!focused().isConnected)
          await key(freed, root.all('body')[0]!)
          await typeOn(on, 'j')
          assert.equal(focused().localName, 'button')
        },
        {},
        {},
        { width: 1585, opened: 1, details: none }
      )
    )
  )

for (const width of [380, 800, 1585])
  test(
    `unpinning the open thread leaves the page where it is and gives the keyboard to the next thread, at ${width} px`,
    inEnglish(() =>
      panel(
        six(),
        [pin(1), pin(2)],
        async (on) => {
          const { root, press, settle } = on
          const page = document.documentElement
          page.scrollTop = 40
          await press('Edit thread Item 1')
          await settle(200)
          const unpin = root.all('.edit-actions .small-button').at(-1)!
          assert.match(unpin.text, /Unpin/)
          unpin.focus()
          unpin.press()
          await settle(400)
          assert.equal(page.scrollTop, 40)
          assert.deepEqual([allOpen(root), rowNumber(focused())], [[], 2])
          assert.ok(focused().closest('.thread'))
        },
        {},
        {},
        { width, opened: 1, details: none }
      )
    )
  )

test(
  'after a name is saved with Enter the keyboard goes on to the button of its thread, also when the field was drawn anew by then',
  inEnglish(() =>
    panel(
      [ask(1, working), ask(2)],
      [pin(1), pin(2)],
      async (on) => {
        const { root, press, key, settle } = on
        await press('Edit thread Item 1')
        await settle(200)
        const was = root.all('.edit-name input')[0]!
        let anew = false
        const { focus } = MountedNode.prototype
        MountedNode.prototype.focus = function () {
          anew ||= this !== was && this.localName === 'input'
          focus.call(this)
        }
        try {
          await typeOn(on, ' x')
          await key('Enter')
          await settle(400)
        } finally {
          MountedNode.prototype.focus = focus
        }
        assert.ok(anew, 'the field was drawn anew, as the name gives the card a head')
        assert.equal(focused().attributes['aria-label'], 'Edit thread Item 1 x')
      },
      {},
      {},
      { width: 1585, opened: 1, details: none }
    )
  )
)

const three = (fields: Partial<BotItem> = {}) =>
  ask(1, {
    question: 'Snap to the grid?',
    moreQuestions: 2,
    asks: ['Snap to the grid?', 'Wide paths?', 'Which seeds?'],
    quickReply: null,
    ...fields
  })
const THREE = [...TWO, SEEDS]
const choice = (root: MountedNode, at: number, label: string) =>
  root
    .all('.qb')
    [at]!.all('.reply')
    .find((one) => one.all('.label')[0]?.text === label)!
/** The first two of three questions answered, as the board shows it before the bot goes on. */
const partly = (replies: [string, string][]) => ({
  part: { answered: replies.length, of: 3, open: three().asks.filter((ask) => !replies.some(([one]) => one === ask)) },
  yourAnswer: { at: Date.now(), answers: replies.map(([question, reply]) => ({ question, reply })), noReply: false }
})

test(
  'every question stands in its own box, open, and a box folds by itself once its question is answered',
  inEnglish(() =>
    panel(
      [three()],
      [pin(1)],
      async (on) => {
        const { root, asked, settle, press, button, pressAt } = on
        await openFirst(on)
        assert.deepEqual(words(root, '.progress'), ['3 questions'])
        assert.deepEqual(states(root), ['Open', 'Open', 'Open'])
        assert.deepEqual(shut(root), [false, false, false])
        assert.ok(isOff(button('Send answers')!))
        // in any order
        await pressAt(choice(root, 1, 'No'))
        assert.deepEqual(shut(root), [false, true, false])
        assert.match(words(root, '.qb-short')[0]!, /Your pick: ?No/)
        assert.deepEqual(words(root, '.progress'), ['1 of 3 answered, not sent'])
        assert.match(words(root, '.send-bar')[0]!, /1 answer is picked, not sent ?Questions 1 and 3 stay open/)
        // opened again to change it, and changed it folds again
        await pressAt(root.all('.qb')[1]!.all('.fold-q')[0]!)
        assert.deepEqual(shut(root), [false, false, false])
        await pressAt(choice(root, 1, 'Yes'))
        assert.deepEqual(shut(root), [false, true, false])
        assert.match(words(root, '.qb-short')[0]!, /Your pick: ?Yes/)
        // an open question folded by hand says it is open, and stays folded
        await pressAt(root.all('.qb')[0]!.all('.fold-q')[0]!)
        assert.deepEqual([shut(root)[0], states(root)[0]], [true, 'Open'])
        assert.match(words(root, '.qb-short')[0]!, /Recommended: ?Yes/)
        await settle(6_000)
        assert.deepEqual(sent(asked), [])
        await press('Send 1 of 3 answers')
        await settle(4_500)
        assert.deepEqual(repliesSent(asked), [['Yes']])
      },
      {},
      {},
      { details: () => ({ decisions: THREE }) }
    )
  )
)

test(
  'a second press on the same spot, fast or slow, picks nothing in the question that slid there',
  inEnglish(() =>
    panel(
      [three()],
      [pin(1)],
      async (on) => {
        const { root, asked, settle, pressAt } = on
        await openFirst(on)
        await pressAt(choice(root, 0, 'Yes'))
        await pressAt(choice(root, 1, 'No'), { slid: true, count: 2 })
        assert.deepEqual(states(root), ['Picked, not sent', 'Open', 'Open'])
        await pressAt(choice(root, 1, 'No'), { slid: true })
        await pressAt(choice(root, 2, 'Beans'), { slid: true })
        await pressAt(root.all('.send')[0]!, { slid: true })
        assert.deepEqual(states(root), ['Picked, not sent', 'Open', 'Open'])
        await settle(5_000)
        assert.deepEqual(sent(asked), [])
        // moved there, the press counts
        await pressAt(choice(root, 1, 'No'))
        assert.deepEqual(states(root), ['Picked, not sent', 'Picked, not sent', 'Open'])
      },
      {},
      {},
      { details: () => ({ decisions: THREE }) }
    )
  )
)

test(
  'a press for Undo that comes too late sends nothing more',
  inEnglish(() =>
    panel(
      [three()],
      [pin(1)],
      async (on) => {
        const { root, asked, settle, pressAt } = on
        await openFirst(on)
        await pressAt(choice(root, 0, 'Yes'))
        await pressAt(root.all('.send')[0]!)
        // picked while the first leaves
        await pressAt(choice(root, 1, 'No'))
        await pressAt(root.all('.send-bar')[0]!)
        await settle(4_500)
        assert.deepEqual(repliesSent(asked), [['Yes']])
        await pressAt(root.all('.send')[0]!, { slid: true })
        await settle(4_500)
        assert.equal(sent(asked).length, 1)
        assert.deepEqual(states(root), ['Sent', 'Picked, not sent', 'Open'])
      },
      {},
      {},
      { details: () => ({ decisions: THREE }) }
    )
  )
)

test(
  'what is ticked or written folds when the person goes on to another question, never while they write',
  inEnglish(() =>
    panel(
      [three()],
      [pin(1)],
      async (on) => {
        const { root, type, pressAt, key, press } = on
        await openFirst(on)
        await type('Only by the pond', root.all('.qb')[0]!.all('.own')[0]!)
        await type('Only by the pond, east', root.all('.qb')[0]!.all('.own')[0]!)
        assert.deepEqual(shut(root), [false, false, false])
        await pressAt(choice(root, 2, 'Beans'))
        assert.deepEqual(shut(root), [true, false, false])
        assert.match(words(root, '.qb-short')[0]!, /Only by the pond, east/)
        await type('and chard', root.all('.qb')[2]!.all('.own')[0]!)
        await pressAt(root.all('.qb')[1]!.all('.own')[0]!)
        assert.deepEqual(shut(root), [true, false, true])
        // Enter is Done
        await type('No path', root.all('.qb')[1]!.all('.own')[0]!)
        await key('Enter', root.all('.qb')[1]!.all('.own')[0]!)
        assert.deepEqual(shut(root), [true, true, true])
        await press('Send all 3 answers')
        assert.match(root.text, /Undo/)
      },
      {},
      {},
      { details: () => ({ decisions: THREE }) }
    )
  )
)

test(
  'a choice picked over words says they are not sent, and an answer can be taken back to open',
  inEnglish(() =>
    panel(
      [three()],
      [pin(1)],
      async (on) => {
        const { root, type, press } = on
        await openFirst(on)
        await type('Only by the pond', root.all('.qb')[0]!.all('.own')[0]!)
        await pickIn(on, 0, 'No')
        assert.match(words(root, '.qb-short')[0]!, /Your pick: ?No.*What you wrote is not sent/)
        await openBox(on, 0)
        assert.equal(wrote(root), 'Only by the pond')
        await pickIn(on, 1, 'Yes')
        await openBox(on, 1)
        await press('Leave it open')
        assert.equal(states(root)[1], 'Open')
      },
      {},
      {},
      { details: () => ({ decisions: THREE }) }
    )
  )
)

test(
  'after a part is sent the card stays with what was sent, and asked again the open questions keep their picks',
  inEnglish(() => {
    let decisions: ItemDetail['decisions'] = THREE
    return panel(
      [three()],
      [pin(1)],
      async (on) => {
        const { root, asked, settle, press, change } = on
        await openFirst(on)
        await pickIn(on, 0, 'Yes')
        await press('Send 1 of 3 answers')
        await tick(on, 'Peas')
        await settle(4_500)
        assert.equal(root.all('li.expanded').length, 1)
        assert.deepEqual(states(root), ['Sent', 'Open', 'Picked, not sent'], 'before the board says so')
        await change([three(partly([['Snap to the grid?', 'Yes']]))])
        assert.deepEqual(states(root), ['Sent', 'Open', 'Picked, not sent'])
        assert.deepEqual(words(root, '.progress'), ['2 of 3 answered, not sent'])
        decisions = THREE.slice(1)
        await change([three({ questionId: 'q2', asks: ['Wide paths?', 'Which seeds?'], moreQuestions: 1 })])
        await settle()
        assert.equal(root.all('.replaced').length, 0, 'nothing is lost, so nothing is asked')
        assert.deepEqual(states(root), ['Open', 'Picked, not sent'])
        await press('Send 1 of 2 answers')
        await settle(4_500)
        const last = sent(asked).at(-1) as { asked: string; answers: unknown }
        assert.deepEqual([last.asked, last.answers], ['q2', [{ question: 'Which seeds?', reply: 'Peas' }]])
      },
      {},
      {},
      { details: () => ({ decisions }) }
    )
  })
)

test(
  'a digit is for the question the keyboard is in, else the first one open; a second one picks nothing',
  inEnglish(() =>
    panel(
      [three()],
      [pin(1)],
      async (on) => {
        const { root, key } = on
        await openFirst(on)
        await key('2', root)
        assert.deepEqual(states(root), ['Picked, not sent', 'Open', 'Open'])
        assert.equal((document.activeElement as unknown as MountedNode).attributes.class, 'fold-q')
        await key('2')
        assert.deepEqual(states(root), ['Picked, not sent', 'Open', 'Open'], 'the keyboard is on the folded one')
        await key('1', root.all('.qb')[2]!.all('.fold-q')[0]!)
        assert.deepEqual(ticked(root), ['Beans'])
        assert.deepEqual(states(root), ['Picked, not sent', 'Open', 'Picked, not sent'])
      },
      {},
      {},
      { details: () => ({ decisions: THREE }) }
    )
  )
)

const part = (fields: Partial<QuestionPart> = {}): QuestionPart => ({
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

test(
  'each box has its own explanation and says what its bot left out; the details stand under the same numbers',
  inEnglish(async () => {
    const detail: Partial<ItemDetail> = {
      decisions: THREE,
      explanation: 'all of it',
      parts: {
        scope: 'Garden: open day',
        shared: 'The day is March 20.',
        parts: [
          part({ pictures: ['p1'] }),
          part({ risk: { ...part().risk!, rating: 'high' }, situation: 'Four signs.' }),
          part({ risk: null, situation: '', evidence: '' })
        ]
      },
      pictures: [
        { id: 'p1', name: 'gate.png' },
        { id: 'p2', name: 'map.png' }
      ],
      history: [{ at: NOW, who: 'bot', text: 'Asked' }]
    }
    for (const width of [380, 1585])
      await panel(
        [three()],
        [pin(1)],
        async (on) => {
          const { root } = on
          await openFirst(on)
          assert.match(words(root, '.shared')[0]!, /Garden: open day ?The day is March 20\./)
          assert.equal((root.text.match(/The day is March 20/g) ?? []).length, 1)
          const box = (at: number) => root.all('.qb')[at]!
          assert.match(box(0).text, /Dark after five/)
          assert.deepEqual([words(box(0), '.badge'), words(box(1), '.badge')], [['Low'], ['High']])
          assert.ok(!/Press Lift/.test(box(0).text), 'what can wait is not in the way')
          assert.match(box(2).text, /did not explain the situation.*gave no risk/s)
          assert.deepEqual(
            root.all('.qb').map((one) => one.all('.small-pictures button').length),
            [1, 0, 0]
          )
          await openBox(on, 1)
          assert.match(words(root, '.qb-short')[0]!, /Risk ?High/)
          await on.press("How we'd notice, undo and evidence for question 1" + (width === 380 ? '' : ' →'))
          if (width === 380) assert.match(box(0).text, /Press Lift.*The lamp survey/s)
          else {
            const beside = root.all('.of-question')
            assert.equal(beside.length, 4)
            assert.match(beside[0]!.text, /1Snap to the grid\?.*Press Lift.*The lamp survey/s)
            assert.match(beside[3]!.text, /The whole item.*Asked/s)
            assert.ok((document.activeElement as unknown as MountedNode) === beside[0])
          }
        },
        {},
        {},
        { width, details: () => detail }
      )
  })
)

test(
  'one explanation for all questions stands once over the boxes and says so',
  inEnglish(() =>
    panel(
      [three()],
      [pin(1)],
      async (on) => {
        await openFirst(on)
        assert.match(words(on.root, '.shared')[0]!, /wrote one explanation for all 3 questions\. ?The beds are drawn\./)
        assert.equal((on.root.text.match(/The beds are drawn/g) ?? []).length, 1)
      },
      {},
      {},
      { details: () => ({ decisions: THREE, explanation: 'The beds are drawn.' }) }
    )
  )
)

test(
  'a row says how many of its questions are answered and what is next, or how many were left open',
  inEnglish(() =>
    panel(
      [
        three(),
        ask(2),
        ask(3, { leftOpen: 2, status: 'in_progress', question: null, questionId: null, quickReply: null })
      ],
      [],
      async (on) => {
        const { root, press, change } = on
        const under = (number: number) =>
          words(
            root.all('.pile-rows li').find((row) => row.attributes.id === `item-${BOT}#${number}`)!,
            '.under'
          )[0]
        assert.equal(under(3), '2 questions were left open')
        await pressItem(on, 1)
        await pickIn(on, 0, 'Yes')
        await pressItem(on, 1)
        assert.equal(under(1), '1 of 3 answered, not sent · Next: Wide paths?')
        await change([
          three({ ...partly([['Wide paths?', 'No']]), question: 'Snap to the grid?', moreQuestions: 1 }),
          ask(2)
        ])
        assert.equal(under(1), '2 of 3 answered, not sent · Next: Which seeds?')
        await pressItem(on, 1)
        await openBox(on, 0)
        await press('Leave it open')
        await pressItem(on, 1)
        assert.equal(under(1), '1 of 3 answered · Next: Snap to the grid?')
      },
      {},
      {},
      { details: () => ({ decisions: THREE }) }
    )
  )
)

test(
  'the line of a thread says an answer is not sent and keeps the question of its other item',
  inEnglish(() =>
    panel(
      [three(), ask(2)],
      [pin(1), { do: 'add', thread: 't0-0', bot: BOT, number: 2 }],
      async (on) => {
        await openFirst(on)
        await pickIn(on, 0, 'Yes')
        await pressLine(on, 0)
        assert.match(words(on.root, '.line-state')[0]!, /1 of 3 answered, not sent.*\+1 more question/)
      },
      {},
      {},
      { details: () => ({ decisions: THREE }) }
    )
  )
)

/** Three questions, of which the first is about a pull request that is ready to merge. */
const threeToMerge = (fields: Partial<BotItem> = {}) => {
  const { item: one, quality } = toMerge(1)
  const readyFor = { 'example/garden-app#42': 'Snap to the grid?' }
  return { item: three({ prs: one.prs, saidReady: one.saidReady, readyFor, ...fields }), quality }
}

test(
  'while a merge runs the answers of several questions can be picked and written, not sent; one that fails gives Send back',
  inEnglish(async () => {
    const { item: one, quality } = threeToMerge()
    let end = () => {}
    await panel(
      [one],
      [pin(1)],
      async (on) => {
        const { root, asked, press, settle, type, button } = on
        await openFirst(on)
        await pickIn(on, 1, 'No')
        await press('Merge example/garden-app#42')
        await press('Merge')
        assert.match(root.text, /Merging example\/garden-app#42/)
        assert.ok(isOff(button('Send 1 of 3 answers')!))
        root.all('.send')[0]!.press()
        await type('Only by the pond', root.all('.qb')[0]!.all('.own')[0]!)
        await settle(6_000)
        assert.deepEqual(sent(asked), [])
        end()
        await settle(200)
        assert.ok(!isOff(button('Send 2 of 3 answers')!))
        await press('Send 2 of 3 answers')
        await settle(5_000)
        assert.deepEqual(repliesSent(asked), [['Only by the pond', 'No']])
      },
      quality,
      { merged: false, reason: 'no' },
      { details: () => ({ decisions: THREE }), mergeTakes: new Promise<void>((done) => (end = done)) }
    )
  })
)

test(
  'a confirm closes as the questions are asked anew, and as the one about the merge is answered',
  inEnglish(async () => {
    const { item: one, quality } = threeToMerge()
    const { item: again } = threeToMerge({ questionId: 'q2' })
    const { item: no } = threeToMerge(partly([['Snap to the grid?', 'No']]))
    for (const next of [again, no])
      await panel(
        [one],
        [pin(1)],
        async (on) => {
          const { root, asked, press, change, button } = on
          await openFirst(on)
          await press('Merge example/garden-app#42')
          assert.ok(button('Merge'))
          await change([next])
          assert.equal(button('Merge'), undefined)
          assert.equal(asked.filter(({ name }) => name === 'pr.merge').length, 0)
          if (next === no) {
            assert.equal(button('Merge example/garden-app#42'), undefined)
            assert.match(words(root, '.not-ready')[0]!, /garden-app#42 · No Merge button: you answered its question/)
          } else assert.ok(button('Merge example/garden-app#42'))
        },
        quality,
        {},
        { details: () => ({ decisions: THREE }) }
      )
  })
)

test(
  'the keyboard stays in the field of its question as the bot asks again in another order, and with that question alone',
  inEnglish(async () => {
    const [grid, paths, seeds] = THREE as [
      ItemDetail['decisions'][0],
      ItemDetail['decisions'][0],
      ItemDetail['decisions'][0]
    ]
    for (const [what, next] of [
      ['another order', [paths, seeds, grid]],
      ['fewer', [seeds, paths]],
      ['alone', [paths]]
    ] as const) {
      let decisions: ItemDetail['decisions'] = THREE
      await panel(
        [three()],
        [pin(1)],
        async (on) => {
          const { root, asked, change, settle } = on
          await openFirst(on)
          root.all('.qb')[1]!.all('.own')[0]!.focus()
          await typeOn(on, 'Not wi')
          decisions = [...next]
          const names = next.map(({ question }) => question)
          const only = names.length === 1
          await change([
            three({ questionId: 'q2', question: names[0]!, asks: only ? [] : names, moreQuestions: names.length - 1 })
          ])
          await settle(200)
          await typeOn(on, 'der')
          const field = only
            ? root.all('li.expanded .own')[0]!
            : root
                .all('.qb')
                .find((box) => /Wide paths/.test(box.text))!
                .all('.own')[0]!
          assert.equal(field.attributes.value, 'Not wider', what)
          assert.ok(focused() === field, what)
          assert.deepEqual(acted(asked), [])
        },
        {},
        {},
        { details: () => ({ decisions }) }
      )
    }
  })
)

test(
  'words go on in their own field while the bot asks something else, until the person takes the new questions',
  inEnglish(async () => {
    let decisions: ItemDetail['decisions'] = THREE
    await panel(
      [three()],
      [pin(1)],
      async (on) => {
        const { root, asked, change, settle } = on
        await openFirst(on)
        root.all('.qb')[1]!.all('.own')[0]!.focus()
        await typeOn(on, 'Not wi')
        decisions = [THREE[0]!, THREE[2]!]
        await change([three({ questionId: 'q2', asks: ['Snap to the grid?', 'Which seeds?'], moreQuestions: 1 })])
        await settle(200)
        await typeOn(on, 'rjk')
        assert.deepEqual(
          root.all('.qb .own').map((field) => field.attributes.value ?? ''),
          ['', 'Not wirjk', '']
        )
        assert.deepEqual([acted(asked), allOpen(root)], [[], [1]])
      },
      {},
      {},
      { details: () => ({ decisions }) }
    )
  })
)
