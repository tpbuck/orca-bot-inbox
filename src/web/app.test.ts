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
}
type World = {
  width?: number
  /** The item of `BOT` whose card is pressed open first. */
  opened?: number
  /** What the plugin's store holds from before. */
  stored?: [string, unknown][]
  /** What `item.show` tells of an item beyond its one question. */
  details?: (number: number, bot: string) => Partial<ItemDetail>
  /** Until when the reads of an item take. */
  itemsRead?: Promise<void>
  /** Why an answer is refused; null when it is taken. */
  refuses?: () => string | null
  /** The bots still being read. */
  reading?: () => string[]
  /** The time it is when the panel opens. */
  at?: number
  /** When the board was read, if not just now. */
  readAt?: number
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
    itemsRead,
    refuses = () => null,
    reading = () => [],
    at,
    readAt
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
  const answerTo = (name: string, input: unknown): unknown => {
    asked.push({ name, input })
    if (name === 'thread.change') apply(input as ThreadChange)
    if (name === 'item.answer') {
      const reason = refuses()
      return reason === null ? { sent: true } : { sent: false, reason }
    }
    if (name === 'item.nudge') return { sent: true }
    if (name === 'chat.open') return { opened: true }
    if (name === 'pr.merge') return merged
    if (name === 'item.picture') return { state: 'waiting' }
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
        pictures: [{ id: 'p1', name: 'Bed map' }],
        files: { names: [], on: null },
        ...details(number, bot)
      }
    }
    return board()
  }
  const host = mockHost({
    results: {
      'plugin.request': async ({ name, input }: { name: string; input: unknown }) => {
        if (name === 'item.show') await itemsRead
        return { output: answerTo(name, input) }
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
      addEventListener: (type: string, listener: (event: never) => void) => listen(`document ${type}`, listener),
      removeEventListener: (type: string, listener: never) => void heard.get(`document ${type}`)?.delete(listener)
    },
    innerWidth: width,
    addEventListener: (type: string, listener: (event: never) => void) => listen(`window ${type}`, listener),
    removeEventListener: (type: string, listener: never) => void heard.get(`window ${type}`)?.delete(listener),
    setTimeout: (run: () => void, ms = 0) => {
      const timer = wait(run, ms / FASTER)
      timers.add(timer)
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
        carryPost(event, payload)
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
      }
    })
    assert.deepEqual(host.refusals, [], 'Orca takes all the panel sends')
  } finally {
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
  'with nothing pinned the list, the oldest ask and All work are there, with one line on pinning',
  inEnglish(() =>
    panel([ask(1), ask(2, { status: 'in_progress' })], [], async ({ root, button, press, cards }) => {
      assert.match(root.text, /Oldest: Item 1/)
      assert.match(root.text, /Pin the item you are working on/)
      assert.ok(button('All work') && !root.text.includes('Not pinned'))
      assert.equal(root.all('button.item').length, 1, 'other work stays behind the switch')
      await press('Pin Item 1 as a new thread')
      assert.equal(cards().length, 1)
      assert.ok(!button('All work') && !/Oldest:|Pin the item you/.test(root.text))
      assert.equal(root.all('button.item').length, 1, 'the rest folded away')
      assert.match(root.text, /Not pinned: nothing needs you\s*All 1 item/)
      root.all('.np-all')[0]!.press()
      await press('Refresh')
      assert.match(root.text, /Other work/, 'all the work is in it')
      assert.equal(root.all('button.item').length, 2)
    })
  )
)

test(
  'one thread takes an item in one press, several in two',
  inEnglish(() =>
    panel([ask(1), ask(2), ask(3), ask(4)], [pin(1)], async ({ root, asked, press, cards }) => {
      root.all('.np-all')[0]!.press()
      await press('Refresh')
      await press('Add Item 2 to a thread')
      assert.match(cards()[0]!.text, /2 questions/)
      await press('Pin Item 3 as a new thread')
      const before = changesOf(asked).length
      await press('Add Item 4 to a thread')
      assert.equal(changesOf(asked).length, before, 'it asks first')
      assert.match(root.all('.chooser')[0]!.text, /Add to which thread\?/)
      root.all('.chooser-thread')[1]!.press()
      await press('Refresh')
      assert.match(cards()[1]!.text, /2 questions/)
    })
  )
)

test(
  'a fourth pin asks which thread to replace, whose items go back to the list',
  inEnglish(() =>
    panel(
      [1, 2, 3, 4].map((n) => ask(n)),
      [pin(1), pin(2), pin(3)],
      async ({ root, press, key, cards }) => {
        root.all('.np-all')[0]!.press()
        await press('Refresh')
        await press('Pin Item 4 as a new thread')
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
      assert.deepEqual(acted(), [], 'the line does not say what it would answer')
      await pressLine(on, 0)
      for (const label of ['Add Item 9 to this thread', 'Leave Item 9 out of this thread'])
        for (const each of ['r', 'c', 'Enter', 'ArrowRight']) await key(each, button(label))
      await press('Edit thread Item 1')
      await key('r', button('Unpin Item 1'))
      assert.deepEqual(acted(), [])
      await key('j', button('Leave Item 9 out of this thread'))
      await key('c')
      await key('r')
      assert.deepEqual(acted(), ['chat.open', 'item.snooze'])
      assert.ok(root.all('.yours').length)
    })
  )
)

test(
  'an item another surface asks for is found by its bot, in its card or in the unfolded rest',
  inEnglish(() =>
    panel(
      [
        ask(1),
        ask(1, { bot: 'Lighthouse', server: 'NAS', uid: 'nas1', title: 'NAS item' }),
        ask(3),
        ask(4, { status: 'planned' })
      ],
      [pin(1), { do: 'add', thread: 't0-0', bot: 'Lighthouse', number: 1 }],
      async ({ root, fire, cards }) => {
        await fire('item.focus', { bot: 'Lighthouse', number: 1, unfold: false })
        assert.equal(cards()[0]!.all('li.expanded')[0]?.all('button.item')[0]?.attributes['data-key'], 'Lighthouse#1')
        await fire('item.focus', { bot: BOT, number: 4 })
        assert.equal(root.all('.np-list li.expanded .item')[0]?.attributes['data-key'], `${BOT}#4`)
        await fire('item.focus', { bot: BOT, number: 3 })
        assert.equal(root.all('.np-list li.expanded .item')[0]?.attributes['data-key'], `${BOT}#3`)
        assert.equal(root.all('.pile')[0]!.attributes['aria-expanded'], 'false', 'the open list already holds it')
      }
    )
  )
)

test(
  'an item of the list is part of a request held by a thread',
  inEnglish(() =>
    panel(
      [
        ask(1, { title: 'Garden planner', request: { stage: 'built', steps: { done: 0, total: 0 } } }),
        ask(2, { bot: 'Seed Keeper', partOf: { uid: 'u1', title: 'Old name' } })
      ],
      [pin(1), { do: 'take_out', thread: 't0-0', bot: 'Seed Keeper', number: 2 }],
      async ({ root, press }) => {
        root.all('.np-all')[0]!.press()
        await press('Refresh')
        assert.equal(root.all('.part-of')[0]?.text.trim(), 'Part of Garden planner')
      }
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
      async ({ root, settle }) => {
        const head = () => words(root, '.np-head')[0]!
        assert.match(head(), /^Not pinned: 3 need you, 2 of them new/)
        root.all('.pile')[0]!.press()
        await settle(200)
        // seeing its row is not reading it
        assert.match(words(root, '.ev-head')[0]!, /^Recent\s*3, 2 new/)
        assert.equal(root.all('.pile-rows .unread').filter((one) => one.attributes.class!.includes('on')).length, 2)
        root
          .all('.pile-rows .item')
          .find((one) => one.attributes['data-key'] === `${BOT}#3`)!
          .press()
        await settle()
        assert.match(head(), /3 need you, 1 of them new/)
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
    panel(
      [ask(1), ask(2)],
      [pin(1), { do: 'add', thread: 't0-0', bot: BOT, number: 2 }],
      async ({ root, change, press, cards, settle }) => {
        await change([ask(1), ask(3)])
        cards()[0]!.all('.item')[0]!.press()
        await settle()
        await press('Edit thread Item 1')
        await press('Take Item 2 out of this thread')
        assert.ok(!root.text.includes('back in the list'))
        root.all('.np-all')[0]!.press()
        await press('Refresh')
        await press('Pin Item 3 as a new thread')
        assert.match(root.all('.announce')[0]!.text, /Item 3 pinned/)
        cards()[1]!.all('.item')[0]!.press()
        await settle()
        await press('Edit thread Item 3')
        await press('Unpin Item 3')
        assert.match(root.all('.announce')[0]!.text, /Item 3 is back in the list/)
        await change([ask(1)], false)
        await press('Pin Item 3 as a new thread')
        assert.ok(!root.text.includes('Item 3 pinned'))
      }
    )
  )
)

test(
  'Orca takes every change to a thread',
  inEnglish(() =>
    panel([ask(1), ask(2), ask(3), ask(4), ask(5)], [], async (on) => {
      const { root, asked, button, press, settle, change, type } = on
      await press('Pin Item 1 as a new thread')
      root.all('.np-all')[0]!.press()
      await settle()
      await press('Add Item 2 to a thread')
      await pressLine(on, 0)
      await press('Edit thread Item 1')
      await press('Take Item 2 out of this thread')
      await type('Bed map', root.all('.edit-name input')[0])
      await press('Save')
      await press('Edit thread Bed map')
      await press("Use the bot's title")
      await change([ask(1), ask(2), ask(3), ask(4), ask(5), ask(6, { createdAt: Date.now() + 1000 })])
      await press('Leave Item 6 out of this thread')
      for (const number of [2, 3]) await press(`Pin Item ${number} as a new thread`)
      await press('Pin Item 4 as a new thread')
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
      [ask(1, { chatId: 'c1', prs: [{ ...linked, state: 'open' }], stalled: STALLED }), ask(2)],
      [],
      async ({ root, asked, press, key, settle }) => {
        const row = root.all('button.item').find((one) => one.attributes['data-key'] === `${BOT}#1`)!
        row.press()
        await settle()
        await press('Merge example/garden#5')
        await press('Merge')
        await press('Nudge')
        await key('c', row)
        await key('r', row)
        await press('Refresh')
        await press('Reply Yes to Garden Builder')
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

for (const pinned of [false, true])
  test(
    `a merge that answers ${pinned ? 'a pinned thread' : 'a listed item'} takes it out of what needs you, with no second press`,
    inEnglish(async () => {
      const { item: one, quality } = toMerge(1)
      await panel(
        [one, ask(2)],
        pinned ? [pin(1)] : [],
        async ({ root, asked, press, change, settle }) => {
          root.all('button.item')[0]!.press()
          await settle()
          await press('Merge example/garden-app#42')
          const merging = press('Merge')
          await change([mergedNow(1), ask(2)])
          await merging
          assert.match(root.text, /Merged example\/garden-app#42\. Garden Builder has your answer\./)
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
          { number: 1, bot: BOT, server: null, repo: 'example/garden-app', pr: 42, head: 'ffff999', base: 'release' }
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

/** Two questions of one item, as its bot asks them. */
const TWO = ['Snap to the grid?', 'Wide paths?'].map((question) => ({ question, replies: REPLIES }))
const two = (fields: Partial<BotItem> = {}) =>
  ask(1, { question: TWO[0]!.question, moreQuestions: 1, quickReply: null, ...fields })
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
            assert.deepEqual(words(root, '.answered .aq'), ['Snap to the grid?'])
            assert.deepEqual(words(root, '.answered .ar'), ['Yes'])
            assert.match(words(root, '.q')[0]!, /Wide paths\?/)
            assert.equal(root.all('.own')[0]!.attributes.value, 'Only by the pond')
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
          await press('Use this answer')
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
  'the one-press reply of a listed row is kept the same way',
  inEnglish(() =>
    panel([ask(1)], [], async ({ root, asked, press, reopen, settle }) => {
      await press('Reply Yes to Garden Builder')
      await reopen()
      await settle(6_000)
      assert.deepEqual(sent(asked), [])
      root.all('button.item')[0]!.press()
      await settle()
      await settle()
      assert.match(root.text, /Your answer has not been sent\./)
      await press('Send this answer')
      await press('Undo sending Yes')
      await press('Refresh')
      assert.deepEqual(sent(asked), [])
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
        const { root, asked, press, change, settle, type } = on
        await pressLine(on, 0)
        await press('Yes')
        await type('Only by', root.all('.own')[0])
        decisions = [TWO[0]!, { question: 'Which colour?', replies: REPLIES }]
        await change([two({ questionId: 'q1b' })])
        await settle()
        assert.match(words(root, '.q')[0]!, /Wide paths\?/, 'the open question stays')
        assert.equal(root.all('.own')[0]!.attributes.value, 'Only by')
        assert.match(
          root.text,
          /Garden Builder asks something else now\. Nothing was sent\. 1 of your 1 answers still fits\./
        )
        // answering what was replaced sends nothing: it brings the new questions
        await press('No')
        assert.match(words(root, '.q')[0]!, /Which colour\?/)
        assert.deepEqual(words(root, '.answered .ar'), ['Yes'], 'what still fits is kept')
        await settle(6_000)
        assert.deepEqual(sent(asked), [])
        await press('No')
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
    `at ${width} px an answer can be changed before it leaves and after, and the others are kept`,
    inEnglish(() =>
      panel(
        [two()],
        [pin(1)],
        async (on) => {
          const { root, asked, press, settle, change } = on
          if (!root.all('li.expanded').length) await pressLine(on, 0)
          await press('Yes')
          await press('Yes')
          await press('Change the answer to: Snap to the grid?')
          await settle(6_000)
          assert.deepEqual(sent(asked), [], 'nothing leaves while one is open')
          await press('No')
          assert.match(root.text, /No ?\(changed\)/)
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
          root.all('.reply.dim')[1]!.press()
          await settle()
          await settle(4_000)
          assert.deepEqual((sent(asked)[1] as { answers: unknown }).answers, answers('No', 'No'))
        },
        {},
        {},
        { width, details: () => ({ decisions: TWO }) }
      )
    )
  )

const BRIEF = parseBrief(`## Your decision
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
- The test log.`)!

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
            assert.equal(root.text.includes('The test log.'), width >= 1000, 'the rest waits on a narrow panel')
          },
          {},
          {},
          { width, details: () => ({ brief: BRIEF }) }
        )
      )
    )

test(
  'evidence closed stays closed for its question, over a reload, and opens for the next one',
  inEnglish(() =>
    panel(
      [ask(1)],
      [pin(1)],
      async ({ root, press, reopen, change, settle }) => {
        assert.equal(root.all('.evidence').length, 1)
        await press('Close')
        assert.equal(root.all('.evidence').length, 0)
        assert.equal(root.all('.bots').length, 0)
        await reopen()
        assert.equal(root.all('.evidence').length, 0)
        await change([ask(1, { questionId: 'q1b' })])
        await settle()
        assert.equal(root.all('.evidence').length, 1)
        await press('Close')
        link(root, /^\s*1 picture/)!.press()
        await settle()
        assert.equal(root.all('.evidence').length, 1)
      },
      {},
      {},
      { width: 1390, opened: 1, details: () => ({ brief: BRIEF }) }
    )
  )
)

test(
  'in two parts a thread of the bots takes the place of the evidence, and gives it back; in three it stands beside',
  inEnglish(() =>
    panel(
      [ask(1), ask(2, { status: 'in_progress', question: null, questionId: null, stalled: STALLED })],
      [pin(1), pin(2)],
      async (on) => {
        const { root, asked, press, widen, settle } = on
        assert.match(words(root, '.bots-line')[0]!, /Bots' turn: 1 thread ?1 stalled/)
        await press('Show')
        assert.match(lines(root, '.bots')[0]!, /Item 2 ?Stalled/)
        await pressLine(on, 1)
        assert.equal(root.all('li.expanded').length, 2, 'yours stays open')
        assert.match(root.all('.yours')[0]!.text, /Two testers dragged/)
        await press('Nudge')
        assert.ok(asked.some((one) => one.name === 'item.nudge'))
        await widen(2880)
        assert.equal(root.all('.evidence').length, 0, 'closed by Show for this question')
        link(root.all('.yours')[0]!, /1 picture/)!.press()
        await settle()
        assert.equal(root.all('.evidence').length, 1)
        assert.equal(root.all('.bots li.expanded').length, 1)
        await widen(1390)
        assert.equal(root.all('.evidence').length, 0)
        root
          .all('.bots .act')
          .find((one) => one.text === 'Close')!
          .press()
        await settle()
        assert.equal(root.all('.evidence').length, 1)
      },
      {},
      {},
      { width: 1390, opened: 1, details: (number) => (number === 1 ? { brief: BRIEF } : {}) }
    )
  )
)

for (const width of [380, 560, 1390, 2880])
  test(
    `at ${width} px every open item is in Focus or in the full list, whatever it waits on`,
    inEnglish(() => {
      const { item: ready, quality } = toMerge(5, { question: null, questionId: null, status: 'waiting' })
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
        async ({ root, press, settle }) => {
          // in two parts the bots' threads are one line beside the evidence, which gives them back their place
          if (width === 1390) await press('Show')
          const inFocus = new Set(root.all('.thread .item').map((one) => one.attributes['data-key']))
          const counted = Number(/All (\d+) items?/.exec(words(root, '.np-head')[0]!)![1])
          assert.equal(inFocus.size, 3)
          assert.equal(inFocus.size + counted, items.length)
          root.all('.np-all')[0]!.press()
          await settle()
          root.all('.snoozed-head')[0]!.press()
          await settle()
          assert.match(words(root, '.snoozed-head')[0]!, /1 snoozed/)
          const rows = new Set([...inFocus, ...root.all('.np-list .item').map((one) => one.attributes['data-key'])])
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
  'a quiet question is two presses away, is there after a collapse, and leaves once answered',
  inEnglish(() => {
    return panel(
      [ask(1), ask(2, { activityAt: NOW - 6 * DAY }), ask(3)],
      [pin(1)],
      async ({ root, press, settle, reopen, asked }) => {
        await press('1 quiet for 5+ days')
        assert.deepEqual(rowsIn(root), [2])
        root.all('.np-list .item')[0]!.press()
        await settle()
        assert.match(root.all('.np-list li.expanded')[0]!.text, /Ask 2\?/)
        await reopen()
        assert.match(root.all('.np-list li.expanded')[0]!.text, /Ask 2\?/)
        await press('Yes')
        await settle(4_000)
        assert.equal(sent(asked).length, 1)
        assert.equal(root.all('.np-list li.expanded').length, 0)
      }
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
        assert.equal(root.all('.evidence').length, 0, 'no evidence is said to load')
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
        assert.match(words(root, '.replaced')[0]!, /asks something else now.*0 of your 1 answer.*What you wrote/)
        await press('Show the new questions')
        assert.match(words(root, '.q')[0]!, /Snap to the grid\?/)
        assert.equal(wrote(root), 'Only by the pond')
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
      [ask(1), ask(2, { quickReply: { question: 'Ask 2?', label: 'Yes' } })],
      [pin(1)],
      async (on) => {
        const { root, asked, press, type, settle, change, stored } = on
        const typed = (key: string) =>
          Object.values(
            (stored.get('drafts') as Record<string, { typed: Record<string, string> }>)[key]?.typed ?? {}
          ).filter(Boolean)
        await press('Yes')
        await type('Wide at the gate')
        await press('Send this answer now')
        await settle(5_000)
        assert.equal(sent(asked).length, 1)
        assert.deepEqual(typed(`${BOT}#1`), ['Wide at the gate'])
        decisions = [{ question: 'And the gate?', replies: REPLIES }]
        await change([ask(1, { questionId: 'q8' }), ask(2)])
        await pressLine(on, 0)
        assert.equal(root.all('.replaced').length, 0, 'nothing is said to be unsent')
        assert.equal(wrote(root), 'Wide at the gate')
      },
      {},
      {},
      { width: 1390, opened: 1, details: () => ({ decisions }) }
    )
  })
)

test(
  'the card open in the unfolded list is there after a collapse, past the first rows and among the snoozed',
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
            await type('Half a thought', root.all('.np-list .own')[0]!)
            await reopen()
            assert.equal(root.all('.np-list li.expanded').length, 1, `${number} at ${width}`)
            assert.equal(root.all('.np-list .own')[0]!.attributes.value, 'Half a thought')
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

test(
  'a row answered in one press keeps the words typed in its card, back with Undo',
  inEnglish(() =>
    panel([ask(1)], [], async (on) => {
      const { root, press, type, settle, button } = on
      const row = () => root.all('button.item')[0]!.press()
      row()
      await settle(500)
      await type('Only the east bed')
      row()
      await settle()
      const send = root.all('.send')[0]!
      send.press()
      await settle()
      row()
      await settle()
      await press(button('Undo sending Yes') ? 'Undo sending Yes' : 'Undo')
      assert.equal(wrote(root), 'Only the east bed')
    })
  )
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
    const now = { ...caughtUp(), prs: one.prs }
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
          root.all('.np-all')[0]!.press()
          await settle()
          if (!cards()[0]!.all('li.expanded').length) await pressLine(on, 0)
          const row = (number: number) =>
            root.all('button.item').find((one) => one.attributes['data-key'] === `${BOT}#${number}`)!
          for (const elsewhere of [row(3), row(4), button('Refresh')!, root.all('.np-all')[0]!]) {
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
  'with the keyboard on nothing, a digit answers the one open question in view',
  inEnglish(() => {
    const aside = ask(2, { snoozedUntil: Date.now() + DAY })
    return panel(
      [ask(1), aside],
      [pin(1), pin(2)],
      async (on) => {
        const { root, asked, key, settle, cards } = on
        const at = (title: RegExp) => cards().findIndex((one) => title.test(one.text))
        await pressLine(on, at(/Item 2/))
        cards()[at(/Item 1/)]!.all('.ask-block')[0]!.away = true
        await key('2', root)
        await settle(5_000)
        assert.deepEqual(answeredBy(asked), [2])
      },
      {},
      {},
      { width: 2880, opened: 1 }
    )
  })
)

test(
  'words typed while an answer is changed, or before a reply was picked over them, move to the new question',
  inEnglish(async () => {
    for (const changing of [true, false]) {
      let decisions = TWO
      await panel(
        [ask(1)],
        [pin(1)],
        async ({ root, press, type, change, reopen }) => {
          if (!changing) await type('Only by the pond')
          await press('Yes')
          if (changing) {
            await press(`Change the answer to: ${TWO[0]!.question}`)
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
          await type(long)
          await press('Send this answer now')
          await settle(5_000)
          decisions = [{ question: 'Delete the old map?', replies: REPLIES }]
          await change([ask(1, { questionId: 'q8' })])
          await opened()
          await settle()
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
              new RegExp(`plan\\.md: This file is on ${computer} and can't be opened here`)
            )
          },
          {},
          {},
          { width, details: () => ({ files: { names: ['plan.md'], on } }) }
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
  const merges = [4, 5].map((number) => toMerge(number, { ...none, status: 'waiting' }))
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
/** What the buttons say. */
const buttonsSay = (root: MountedNode) => words(root, '.pile').map((text) => text.replace(/\s+/g, ' ').trim())
/** The open list, its small headings among its rows. */
const listed = (root: MountedNode) =>
  root
    .all('.pile-rows')[0]!
    .childNodes.map((row) =>
      row.all('.item').length ? Number(row.all('.item')[0]!.attributes['data-key']!.split('#')[1]) : row.text.trim()
    )
const rowsIn = (root: MountedNode) =>
  root.all('.np-list .item').map((one) => Number(one.attributes['data-key']!.split('#')[1]))

test(
  'the buttons add up to what is said, each opens exactly its own items, and the Inbox counts the pinned ones too',
  inEnglish(async () => {
    const { items, quality } = pilesWorld()
    for (const width of [380, 1585, 2880])
      await panel(
        items,
        [pin(1)],
        async ({ root, settle }) => {
          assert.match(words(root, '.np-head')[0]!, /^Not pinned: 7 need you.*All 10 items$/)
          assert.deepEqual(buttonsSay(root), [
            '2 ready to merge',
            '1 in the last hour, 1 earlier today',
            '2 quiet for 5+ days',
            '1 other question'
          ])
          assert.match(words(root, '.view')[0]!, /Inbox\s*8/)
          const inbox = root.all('.view')[0]!.attributes
          assert.equal(inbox.title, '8 need you: 1 pinned, 7 not pinned')
          assert.equal(inbox['aria-label'], 'Inbox, 8 need you: 1 pinned, 7 not pinned')
          const yours = () => words(root, '.yours')[0]
          const before = yours()
          const opened: number[] = []
          for (const [at, numbers] of [[4, 5], [2, 3], [11, 10], [6]].entries()) {
            root.all('.pile')[at]!.press()
            await settle(200)
            assert.deepEqual(at ? rowsIn(root) : rowsIn(root).sort(), numbers)
            opened.push(...rowsIn(root))
            assert.deepEqual(
              root.all('.pile').map((one) => one.attributes['aria-expanded']),
              [0, 1, 2, 3].map((one) => String(one === at))
            )
            // beside the threads where there is room, else under the buttons
            assert.equal(root.all('.side .np-list').length, width < 1000 ? 0 : 1)
            assert.equal(root.all('.rest .np-list').length, width < 1000 ? 1 : 0)
            assert.equal(yours(), before, 'your turn stays as it is')
          }
          assert.equal(opened.length, 7)
          root.all('.pile')[3]!.press()
          await settle()
          assert.equal(root.all('.np-list').length, 0, 'a second press closes it')
        },
        quality,
        {},
        { width, at: MIDDAY }
      )
  })
)

test(
  'a pull request ready to merge can be set aside from its card or with R, as a question can',
  inEnglish(async () => {
    const { items, quality } = pilesWorld()
    await panel(
      items,
      [pin(1)],
      async ({ root, asked, press, key, settle }) => {
        await press('2 ready to merge')
        await settle(200)
        root.all('.np-list .item')[0]!.press()
        await settle()
        const card = root.all('.np-list li.expanded')[0]!
        assert.ok(card.all('button').some((one) => one.text.trim() === 'Snooze until…'))
        const row = root.all('.np-list .item')[0]!
        await key('r', row)
        const sent = asked.filter((one) => one.name === 'item.snooze').map((one) => one.input as { number: number })
        assert.deepEqual(
          sent.map((one) => `${BOT}#${one.number}`),
          [row.attributes['data-key']]
        )
      },
      quality,
      {},
      { width: 1585 }
    )
  })
)

test(
  'the ready list stays while GitHub works out its items, and closes once they are gone',
  inEnglish(async () => {
    const { items, quality } = pilesWorld()
    const ready = structuredClone(quality)
    const say = (change: (one: PrQuality) => Partial<PrQuality>) => {
      for (const key of Object.keys(ready))
        quality[key] = ready[key]!.map((one) => ({ ...one, ...change(one) }) as PrQuality)
    }
    const merge = (mergeable: 'UNKNOWN' | 'CONFLICTING') => (one: PrQuality) => ({
      merge: { ...one.merge!, mergeable }
    })
    await panel(
      items,
      [pin(1)],
      async ({ root, press, settle, change }) => {
        const title = () => root.all('.np-list .ev-head')[0]?.text.replace(/\s+/g, ' ').trim()
        await press('2 ready to merge')
        await settle(200)
        for (const undecided of [() => ({ checking: true as const }), merge('UNKNOWN')]) {
          say(undecided)
          await change(items)
          assert.deepEqual(rowsIn(root).sort(), [4, 5], 'its rows stay')
          assert.ok(!root.all('.pile').some((one) => one.attributes['data-list'] === 'ready'))
          assert.match(title()!, /^Ready to merge ?Close$/, 'with no number, as nothing is ready')
          say(() => ({}))
          await change(items)
          assert.match(title()!, /^Ready to merge ?2/)
          assert.equal(root.all('.pile')[0]!.attributes['aria-expanded'], 'true')
        }
        say(merge('CONFLICTING'))
        await change(items)
        await settle()
        assert.equal(root.all('.np-list').length, 0)
        // it does not open by itself with the next ones
        say(() => ({}))
        await change(items)
        assert.equal(root.all('.np-list').length, 0)
        // undecided from the start, they are in no list
        say(merge('UNKNOWN'))
        await change(items)
        await press('1 other question')
        assert.deepEqual(rowsIn(root), [6])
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
      async ({ root, press, settle, type, widen }) => {
        await press('1 in the last hour')
        await settle(200)
        root.all('.np-list .item')[0]!.press()
        await settle()
        await type('In the shed', root.all('.np-list .own')[0])
        const field = () =>
          root.all('.np-list .own')[0]! as MountedNode & { selectionStart?: number; selectionEnd?: number }
        field().focus()
        Object.assign(field(), { selectionStart: 3, selectionEnd: 6 })
        for (const width of [1585, 380, 2880, 380]) {
          await widen(width)
          assert.ok((document.activeElement as unknown as MountedNode) === field(), `at ${width} px`)
          assert.deepEqual([field().selectionStart, field().selectionEnd], [3, 6])
        }
        // the keyboard elsewhere is left where it is
        root.all('.pile')[0]!.focus()
        await widen(1585)
        assert.ok((document.activeElement as unknown as MountedNode) === root.all('.pile')[0])
      },
      {},
      {},
      { width: 380 }
    )
  )
)

test(
  "the open list's number is its button's, after an answer too",
  inEnglish(() =>
    panel(
      [ask(1), ask(2), ask(3), ask(4)],
      [pin(1)],
      async ({ root, press, settle, change }) => {
        await press('3 in the last hour')
        await settle(200)
        root.all('.np-list .item')[0]!.press()
        await settle()
        const [first] = rowsIn(root)
        await change([1, 2, 3, 4].map((number) => (number === first ? answered(number) : ask(number))))
        assert.equal(rowsIn(root).length, 3, 'the answered one stays until it folds')
        assert.match(words(root, '.pile')[0]!, /^\s*2/)
        assert.match(words(root, '.np-list .ev-head')[0]!, /Recent\s*2(?!\d)/)
      },
      {},
      {},
      { width: 1585 }
    )
  )
)

test(
  'a list opens with the keyboard on its first item, and Close puts it back on its button',
  inEnglish(async () => {
    const { items, quality } = pilesWorld()
    for (const width of [380, 1585])
      await panel(
        items,
        [pin(1)],
        async ({ root, settle, key }) => {
          const focused = () => (document.activeElement as unknown as MountedNode | null)?.attributes ?? {}
          for (const kind of ['ready', 'all']) {
            const button = () => root.all('button').find((one) => one.attributes['data-list'] === kind)!
            button().press()
            await settle(200)
            assert.equal(focused()['data-key'], root.all('.np-list .item')[0]!.attributes['data-key'])
            root.all('.np-list .ev-head .link')[0]!.press()
            await settle(200)
            assert.equal(focused()['data-list'], kind)
          }
          // the arrow opens the item the keyboard is on, and folds it
          root.all('.pile')[1]!.press()
          await settle(200)
          await key('ArrowRight')
          assert.equal(root.all('.np-list li.expanded').length, 1)
          await key('ArrowLeft')
          assert.equal(root.all('.np-list li.expanded').length, 0)
        },
        quality,
        {},
        { width, at: MIDDAY }
      )
  })
)

test(
  'an item opened in a list is answered there, with your turn as it was, and the keyboard goes on',
  inEnglish(async () => {
    for (const width of [380, 1585])
      await panel(
        [ask(1), ask(2), ask(3)],
        [pin(1)],
        async (on) => {
          const { root, asked, settle, key, cards } = on
          if (!cards()[0]!.all('li.expanded').length) await pressLine(on, 0)
          root.all('.pile')[0]!.press()
          await settle(200)
          root.all('.np-list .item')[0]!.press()
          await settle()
          assert.equal(cards()[0]!.all('li.expanded').length, 1, 'the question of your turn stays open')
          const first = rowsIn(root)[0]!
          root.all('.np-list .item')[0]!.focus()
          await key('1')
          await settle(5_000)
          assert.deepEqual(answeredBy(asked), [first])
        },
        {},
        {},
        { width }
      )
  })
)

test(
  'a ready item opened in its list offers the merge, and pins or joins a thread from there',
  inEnglish(() => {
    const { items, quality } = pilesWorld()
    return panel(
      items,
      [pin(1)],
      async ({ root, settle, press, cards, button, asked }) => {
        root.all('.pile')[0]!.press()
        await settle(200)
        const first = rowsIn(root)[0]!
        assert.ok(!button('Pin as a new thread'), 'a row holds its line alone')
        root.all('.np-list .item')[0]!.press()
        await settle()
        assert.match(words(root, '.np-list .merge-button')[0]!, /Merge/)
        await press('Pin as a new thread')
        await settle(200)
        assert.equal(cards().length, 2)
        assert.ok(!rowsIn(root).includes(first))
        root.all('.np-list .item')[0]!.press()
        await settle()
        await press('Add to a thread')
        assert.match(root.all('.np-list .chooser')[0]!.text, /Add to which thread\?/)
        root.all('.chooser-thread')[0]!.press()
        await settle(200)
        assert.equal(changesOf(asked).length, 2)
        assert.equal(root.all('.np-list').length, 0, 'a list with nothing left closes')
        assert.equal(root.all('.pile').length, 3)
      },
      quality,
      {},
      { at: MIDDAY }
    )
  })
)

test(
  'the open list, its open item and what was typed there are back when the panel is',
  inEnglish(() =>
    panel(
      [ask(1), ask(2), ask(3)],
      [pin(1)],
      async ({ root, settle, type, reopen }) => {
        root.all('.pile')[0]!.press()
        await settle(200)
        root.all('.np-list .item')[1]!.press()
        await settle()
        const open = () => root.all('.np-list li.expanded .item').map((one) => one.attributes['data-key'])
        const was = open()
        await type('In the shed', root.all('.np-list .own')[0])
        await settle(1_000)
        for (const width of [1585, 380]) {
          await reopen(width)
          await settle(200)
          assert.deepEqual(open(), was)
          assert.equal(root.all('.np-list .own')[0]!.attributes.value, 'In the shed')
        }
      },
      {},
      {},
      { width: 380 }
    )
  )
)

test(
  'with nothing that waits on you the line says so and has no button; with questions alone they are not "other"',
  inEnglish(async () => {
    const calm = ask(2, { status: 'in_progress', question: null, questionId: null })
    await panel([ask(1), calm], [pin(1)], async ({ root }) => {
      assert.match(words(root, '.np-head')[0]!, /^Not pinned: nothing needs you\s*All 1 item$/)
      assert.equal(root.all('.pile').length, 0)
    })
    const old = { activityAt: NOW - 2 * DAY }
    await panel([ask(1), calm, ask(3, old)], [pin(1)], async ({ root, change }) => {
      assert.deepEqual(buttonsSay(root), ['1 question'])
      await change([ask(1), calm, ask(3, old), ask(4)])
      assert.deepEqual(buttonsSay(root), ['1 in the last hour', '1 other question'])
    })
  })
)

test(
  'with the panel open the buttons follow the clock, and the open list keeps its rows in their places',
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
      async ({ root, press, pass }) => {
        const inbox = () => words(root, '.view')[0]!.replace(/\s+/g, ' ')
        assert.deepEqual(buttonsSay(root), ['1 in the last hour, 1 earlier today', '2 other questions'])
        await press('1 in the last hour, 1 earlier today')
        assert.deepEqual(listed(root), ['In the last hour', 2, 'Earlier today', 3])
        assert.match(words(root, '.pile-rows .when')[0]!, /50m/)
        await pass(11 * 60_000)
        assert.deepEqual(buttonsSay(root), ['2 earlier today', '2 other questions'])
        assert.deepEqual(listed(root), ['Earlier today', 2, 3])
        assert.match(words(root, '.pile-rows .when')[0]!, /1h/)
        // past midnight nothing is recent: the open list stays, and says no longer that it is of today
        await pass(13 * HOUR)
        assert.deepEqual(buttonsSay(root), ['1 quiet for 5+ days', '3 other questions'])
        assert.deepEqual(listed(root), ['Earlier', 2, 3])
        assert.match(words(root, '.np-list .ev-head')[0]!, /^\s*Recent\s*Close/)
        assert.match(inbox(), /Inbox\s*5/)
        await press('3 other questions')
        assert.deepEqual(listed(root), [2, 3, 5])
        await pass(DAY)
        assert.deepEqual(buttonsSay(root), ['2 quiet for 5+ days', '2 other questions'])
        assert.deepEqual(listed(root), [2, 3, 5], 'the one that went quiet stays until the list closes')
        await press('Close')
        await press('2 other questions')
        assert.deepEqual(listed(root), [2, 3])
      },
      {},
      {},
      { width: 1585, at: MIDDAY }
    )
  )
)

test(
  'a row whose item moves again stays in its place in the open list, and counts where it went',
  inEnglish(() => {
    const quiet = (number: number, days: number) => ask(number, { activityAt: MIDDAY - days * DAY })
    return panel(
      [ask(1), quiet(2, 9), quiet(3, 8), quiet(4, 7)],
      [pin(1)],
      async ({ root, press, change }) => {
        await press('3 quiet for 5+ days')
        for (const moved of [3, 2, 4]) {
          await change(
            [ask(1), quiet(2, 9), quiet(3, 8), quiet(4, 7)].map((one) =>
              one.number === moved ? { ...one, activityAt: MIDDAY } : one
            )
          )
          assert.deepEqual(buttonsSay(root), ['1 in the last hour', '2 quiet for 5+ days'])
          assert.deepEqual(listed(root), [2, 3, 4])
        }
      },
      {},
      {},
      { width: 1585, at: MIDDAY }
    )
  })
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
        assert.deepEqual(buttonsSay(root), ['2 quiet for 5+ days'])
        assert.equal(inbox(), '3 need you: 1 pinned, 2 not pinned')
        await pass(2 * HOUR)
        assert.deepEqual(buttonsSay(root), ['3 quiet for 5+ days'])
        assert.equal(inbox(), '4 need you: 1 pinned, 3 not pinned')
      },
      {},
      {},
      { width: 380, at: MIDDAY, readAt: MIDDAY - 6 * DAY + HOUR }
    )
  )
)

test(
  'the recent list left open and empty by the next day does not open by itself with the next question',
  inEnglish(() => {
    const was = ask(2, { activityAt: MIDDAY })
    return panel(
      [ask(1), was],
      [pin(1)],
      async ({ root, press, pass, reopen, change }) => {
        await press('1 in the last hour')
        await reopen()
        assert.deepEqual(listed(root), ['In the last hour', 2])
        await pass(DAY)
        await reopen()
        assert.equal(root.all('.np-list').length, 0)
        await change([ask(1), was, ask(3, { activityAt: MIDDAY + DAY })])
        assert.deepEqual(buttonsSay(root), ['1 in the last hour', '1 other question'])
        assert.equal(root.all('.np-list').length, 0)
      },
      {},
      {},
      { width: 1585, at: MIDDAY }
    )
  })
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
const boxes = (root: MountedNode) => root.all('[type="checkbox"]')
const ticked = (root: MountedNode) =>
  boxes(root).flatMap((box) => (box.attributes.checked ? [box.closest('label')!.all('.label')[0]!.text] : []))
const sendButton = (root: MountedNode) => root.all('.send-picks')[0]!
const isOff = (one: MountedNode) => one.attributes.disabled === 'true'
/** Ticks or clears the box of the choice, as a press on it, its label or the space bar does. */
const tick = async ({ root, settle }: Panel, label: string) => {
  const box = boxes(root).find((one) => one.closest('label')!.all('.label')[0]!.text === label)
  assert.ok(box, `no box "${label}"`)
  box.send('change')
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
  'a card with both kinds: one press answers the one, boxes and a button the other, and all leave together',
  inEnglish(() => {
    const bed = { question: 'Which bed?', replies: REPLIES }
    return panel(
      [seedsAsk()],
      [pin(1)],
      async (on) => {
        const { root, asked, settle, press } = on
        await openFirst(on)
        assert.equal(sendButton(root).text.trim(), 'Next question')
        await tick(on, 'Dill')
        await tick(on, 'Beans')
        await press('Next question')
        assert.equal(boxes(root).length, 0)
        assert.match(root.text, /Beans, Dill/)
        await settle(5_000)
        assert.deepEqual(sent(asked), [])
        // opened again, it shows what was picked
        await press('Change the answer to: Which seeds?')
        assert.deepEqual(ticked(root), ['Beans', 'Dill'])
        await tick(on, 'Dill')
        await press('Keep my answer')
        assert.match(root.text, /Beans, Dill/)
        await press('Change the answer to: Which seeds?')
        assert.deepEqual(ticked(root), ['Beans', 'Dill'], 'kept as it was')
        await press('Keep my answer')
        await press('Yes')
        await settle(4_500)
        assert.deepEqual((sent(asked)[0] as { answers: unknown }).answers, [
          { question: 'Which seeds?', reply: 'Beans, Dill' },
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
const stallsSent = () =>
  seedsAsk({
    question: 'Which stalls?',
    status: 'waiting',
    answeredAt: Date.now(),
    yourAnswer: {
      at: Date.now(),
      answers: [
        { question: 'Which stalls?', reply: 'Seed swap' },
        { question: 'Which day?', reply: 'Saturday' }
      ],
      noReply: false
    }
  })
const repliesSent = (asked: Panel['asked']) =>
  sent(asked).map((one) => (one as { answers: { reply: string }[] }).answers.map((answer) => answer.reply))

test(
  'what was changed on a question of several leaves with an answer pressed on another one, and Undo brings it back',
  inEnglish(() =>
    panel(
      [stallsSent()],
      [pin(1)],
      async (on) => {
        const { root, asked, settle, press, type } = on
        await openFirst(on)
        assert.ok(!/Not sent yet/.test(root.text))
        await tick(on, 'Honey')
        await type('and the choir')
        assert.match(root.text, /Not sent yet: it leaves with the next answer you give on this card/)
        await press('Sunday')
        assert.match(root.text, /Undo/)
        await press('Undo')
        assert.deepEqual(ticked(root), ['Seed swap', 'Honey'])
        assert.equal(root.all('.own')[0]!.attributes.value, 'and the choir')
        await press('Refresh')
        assert.deepEqual(ticked(root), ['Seed swap', 'Honey'], 'kept as the list is read again')
        assert.ok(!isOff(sendButton(root)))
        await settle(5_000)
        assert.deepEqual(sent(asked), [])
        await press('Sunday')
        await settle(4_500)
        assert.deepEqual(repliesSent(asked), [['Seed swap, Honey, and the choir', 'Sunday']])
      },
      {},
      {},
      { details: () => ({ decisions: [STALLS, DAY_ASK] }) }
    )
  )
)

test(
  'with nothing left ticked, the card says that the earlier answer stays',
  inEnglish(() =>
    panel(
      [stallsSent()],
      [pin(1)],
      async (on) => {
        const { root, asked, settle, press } = on
        await openFirst(on)
        await tick(on, 'Seed swap')
        assert.ok(isOff(sendButton(root)))
        assert.match(root.text, /Nothing is picked: your earlier answer stays/)
        await press('Sunday')
        await settle(4_500)
        assert.deepEqual(repliesSent(asked), [['Seed swap', 'Sunday']])
      },
      {},
      {},
      { details: () => ({ decisions: [STALLS, DAY_ASK] }) }
    )
  )
)

test(
  'two questions of several changed on a sent card leave together, by the Send of either',
  inEnglish(() => {
    const item = stallsSent()
    item.yourAnswer!.answers = [{ question: 'Which stalls?', reply: 'Seed swap' }]
    return panel(
      [item],
      [pin(1)],
      async (on) => {
        const { root, asked, settle } = on
        await openFirst(on)
        await tick(on, 'Honey')
        await tick(on, 'Peas')
        root.all('.send-picks')[0]!.press()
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
  'a changed answer refused goes again with all that is on the card by then',
  inEnglish(() => {
    let reason: string | null = 'The bot is away.'
    return panel(
      [stallsSent()],
      [pin(1)],
      async (on) => {
        const { root, asked, settle, press } = on
        await openFirst(on)
        await press('Sunday')
        await settle(4_500)
        assert.match(root.text, /The bot is away/)
        await tick(on, 'Honey')
        reason = null
        await press('Send these 2 answers')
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
  'a changed answer refused is still the one that leaves with the Send of another question',
  inEnglish(() => {
    let reason: string | null = 'The bot is away.'
    return panel(
      [stallsSent()],
      [pin(1)],
      async (on) => {
        const { root, asked, settle, press } = on
        await openFirst(on)
        await press('Sunday')
        await settle(4_500)
        await tick(on, 'Honey')
        reason = null
        sendButton(root).press()
        await settle(4_500)
        assert.deepEqual(repliesSent(asked).at(-1), ['Seed swap, Honey', 'Sunday'])
      },
      {},
      {},
      { details: () => ({ decisions: [STALLS, DAY_ASK] }), refuses: () => reason }
    )
  })
)

test(
  'an early part refused is not sent again without what is ticked on the open question',
  inEnglish(() => {
    let reason: string | null = 'The bot is away.'
    return panel(
      [seedsAsk({ question: 'Which day?' })],
      [pin(1)],
      async (on) => {
        const { root, asked, settle, press, button, type } = on
        await openFirst(on)
        await press('Sunday')
        await press('Send this answer now')
        await settle(4_500)
        assert.match(root.text, /The bot is away/)
        assert.ok(button('Send again'))
        await tick(on, 'Honey')
        assert.ok(!button('Send again'), 'what is ticked has its own Send')
        assert.match(root.text, /The bot is away/)
        await press('Change the answer to: Which day?')
        await type('Any day in May')
        assert.ok(!button('Send again'), 'nor while an answer is being changed')
        await press('Keep my answer')
        assert.deepEqual(ticked(root), ['Honey'])
        reason = null
        sendButton(root).press()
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
      [seedsAsk({ question: 'Which stalls?' })],
      [pin(1)],
      async (on) => {
        const { root, press, type } = on
        await openFirst(on)
        await tick(on, 'Honey')
        await type('and the choir')
        await press('Next question')
        await press('Change the answer to: Which stalls?')
        await tick(on, 'Seed swap')
        await type('and the brass band')
        await press('Keep my answer')
        await press('Change the answer to: Which stalls?')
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
const openList = async ({ root, settle }: Panel, selector: '.pile' | '.np-all') => {
  root.all(selector)[0]!.press()
  await settle()
}
/** What a person or a bot does that has nothing to do with item 1. */
const ELSEWHERE: [string, (on: Panel) => Promise<void>][] = [
  ["a row of the bots' turn opened", (on) => pressItem(on, 3)],
  ['and closed', (on) => pressItem(on, 3)],
  ['a button opened', (on) => openList(on, '.pile')],
  ['a row of its list opened', (on) => pressItem(on, 4)],
  ['the list read again', (on) => on.press('Refresh')],
  ['that row closed', (on) => pressItem(on, 4)],
  ['all items opened', (on) => openList(on, '.np-all')],
  ['a row of them opened', (on) => pressItem(on, 6)],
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
  ['set aside', (on: Panel) => on.key('r', on.root.all('.np-list button.item')[0]!)],
  ['added to a thread', (on: Panel) => on.press('Add Item 4 to a thread')]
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
          await openList(on, '.np-all')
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
  'a card that gave its place to another does not open again as that one closes',
  inEnglish(() =>
    panel(
      [ask(1), ask(2, working), ask(3, working)],
      [pin(1), pin(2), pin(3)],
      async (on) => {
        const { root, change } = on
        await pressItem(on, 2)
        await change([ask(1, working), ask(2, working), ask(3, working)])
        assert.deepEqual(openCards(root), [2], 'one of the bots at a time')
        await pressItem(on, 2)
        assert.deepEqual(openCards(root), [])
        await change([ask(1), ask(2, working), ask(3, working)])
        assert.deepEqual(openCards(root), [])
      },
      {},
      {},
      { width: 2880, opened: 1, details: none }
    )
  )
)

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
          // beside an open question of a panel in two parts, the bots' threads are one line without rows
          check('.bots', root.all('.bots').length)
          await openList(on, '.pile')
          check('.pile-rows', root.all('.pile-rows .item').length)
          await openList(on, '.np-all')
          check('.np-body', 5)
          await pressItem(on, 4)
          check('.np-body', 5)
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

  test(
    `a bot's card open beside takes no place when it asks, nor when the card being read is closed, at ${width} px`,
    inEnglish(() =>
      panel(
        [ask(1), ask(3, working)],
        [pin(1), pin(3)],
        async (on) => {
          const { root, change } = on
          await pressItem(on, 3)
          await change([ask(1), asksNew(3)])
          assert.deepEqual(openCards(root), [1])
          assert.match(lineWith(root, 3), /New question/)
          await pressItem(on, 1)
          assert.deepEqual(openCards(root), [])
          await change([ask(1), ask(3, working)])
          assert.deepEqual(openCards(root), [], 'nor once it is the turn of the bot again')
        },
        {},
        {},
        { width, opened: 1, details: none }
      )
    )
  )

  test(
    `closing a card on a panel made narrow opens none that was beside it, at ${width} px before`,
    inEnglish(() =>
      panel(
        [ask(1), ask(3, working)],
        [pin(1), pin(3)],
        async (on) => {
          const { root, widen } = on
          await pressItem(on, 3)
          assert.deepEqual(openCards(root), [1, 3])
          await widen(380)
          assert.deepEqual(openCards(root), [1])
          await pressItem(on, 1)
          assert.deepEqual(openCards(root), [])
          await widen(width)
          assert.deepEqual(openCards(root), [])
        },
        {},
        {},
        { width, opened: 1, details: none }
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
    `an open card stays as it is while a list, a row of it or a thread of the bots opens and closes, at ${width} px`,
    inEnglish(() =>
      panel(
        [ask(1), ask(3, working), ask(4), ask(5)],
        [pin(1), pin(3)],
        async (on) => {
          const { root, settle } = on
          if (!isUnfolded(root, 1)) await pressItem(on, 1)
          const card = () => {
            const [open] = root.all('.yours .thread.open')
            assert.ok(open)
            // the link to what stands beside says whether it is open, without changing its words
            return [
              open.text,
              open.all('*').map((one) => `${one.localName} ${one.attributes.class ?? ''}`.replace(' on', ''))
            ]
          }
          const before = card()
          assert.match(String(before[0]), /Two testers dragged beds over each other.*Medium/s)
          const steps: [string, () => Promise<void>][] = [
            ['a list opened', () => openList(on, '.np-all')],
            ['a row of it opened', () => pressItem(on, 4)],
            ['and closed', () => pressItem(on, 4)],
            ['the list closed', () => openList(on, '.np-all')]
          ]
          // on a narrow panel one card is open at a time
          if (width > 1000)
            steps.push(
              [
                "the bots' threads back",
                async () => {
                  if (root.all('.bots-line').length) await on.press('Show')
                }
              ],
              ['a thread of the bots opened', () => pressItem(on, 3)],
              ['and closed', () => pressItem(on, 3)]
            )
          for (const [what, step] of steps) {
            await step()
            await settle()
            assert.deepEqual(card(), before, what)
          }
        },
        {},
        {},
        { width, details: () => ({ brief: BRIEF, history: LONG_AGO }) }
      )
    )
  )

test(
  'nothing stands beside a question that has only its explanation, which its card holds',
  inEnglish(() =>
    panel(
      [ask(1)],
      [pin(1)],
      async ({ root }) => {
        assert.equal(root.all('.evidence').length, 0)
        assert.match(root.all('.yours')[0]!.text, /The gate squeaks/)
      },
      {},
      {},
      { width: 1585, opened: 1, details: () => ({ explanation: 'The gate squeaks.', pictures: [] }) }
    )
  )
)

test(
  'nothing stands beside a card while it is read, then its evidence does if it has any',
  inEnglish(async () => {
    for (const pictures of [[], [{ id: 'p1', name: 'Bed map' }]]) {
      let read = () => {}
      const itemsRead = new Promise<void>((done) => (read = done))
      await panel(
        [ask(1)],
        [pin(1)],
        async ({ root, settle }) => {
          assert.equal(root.all('.yours .detail .skeleton').length, 1, 'the card says it is being read')
          assert.equal(root.all('.evidence').length, 0)
          read()
          await settle()
          assert.equal(root.all('.evidence').length, pictures.length)
        },
        {},
        {},
        { width: 1585, opened: 1, itemsRead, details: () => ({ pictures }) }
      )
    }
  })
)

test(
  'a folded row says its question has pictures: in a thread, in a list, and beside the reply given in one press',
  inEnglish(async () => {
    const shown = (root: MountedNode, match: string) => root.all(`${match} .has-pictures`).map((one) => one.text.trim())
    // of a thread, whichever of its items asks with one
    await panel(
      [ask(1), ask(2, { pictures: 3 }), ask(4, { pictures: 1 }), ask(5)],
      [pin(1), { do: 'add', thread: 't0-0', bot: BOT, number: 2 }],
      async (on) => {
        const { root } = on
        assert.deepEqual(shown(root, '.thread .line-state'), ['3 pictures with the question'], 'beside what it asks')
        await openList(on, '.np-all')
        assert.deepEqual(shown(root, '.np-list button.item'), ['1 picture with the question'])
        await pressItem(on, 1)
        assert.deepEqual(shown(root, '.thread'), [], 'an open card shows them')
      }
    )
    await panel([ask(1, { pictures: 1 }), ask(2)], [], async ({ root, settle }) => {
      const bars = root.all('.quickbar')
      const marked = bars.map((bar) =>
        bar.childNodes.map((one) => one.attributes.class?.split(' ')[0] ?? one.localName)
      )
      const at = marked.findIndex((bar) => bar.includes('has-pictures'))
      assert.equal(marked.filter((bar) => bar.includes('has-pictures')).length, 1)
      assert.equal(
        marked[at]!.indexOf('has-pictures') + 1,
        bars[at]!.childNodes.findIndex((one) => one.attributes.class?.includes('send'))
      )
      const send = bars[at]!.all('.send')[0]!
      assert.equal(send.attributes['aria-label'], 'Reply Yes to Garden Builder, 1 picture with the question')
      send.press()
      await settle(5_000)
      assert.equal(root.all('.quickbar .has-pictures').length, 0, 'gone once answered')
    })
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
          assert.match(words(root, '.thread-head')[0]!, /^Item 1 ?Edit thread ?(Close)?0 of 2 items done ?Working/)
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

const focused = () => (document.activeElement as unknown as MountedNode | null)?.attributes['data-key']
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
          await openList(on, '.np-all')
          await on.press('Pin Item 4 as a new thread')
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
            assert.match(words(root, '.still-leaving')[0]!, /^item 1 ?"Yes" leaves in a few seconds ?Undo$/)
            assert.ok(button('Undo sending Yes'))
            if (undone) await press('Undo sending Yes')
            await settle(4_500)
            assert.deepEqual(openCards(root), [2], 'the card stays as it was')
            assert.equal(root.all('.still-leaving').length, 0)
            assert.deepEqual(
              sent(asked),
              undone
                ? []
                : [{ number: 1, bot: BOT, server: null, answers: [{ question: 'Ask 1?', reply: 'Yes' }], asked: 'q1' }]
            )
            if (!undone) return
            assert.equal(focused(), `${BOT}#2`)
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
          await press('Undo')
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
          assert.equal(focused(), `${BOT}#2`)
          const name = root.all('.thread-name')[0]!
          name.focus()
          name.press()
          await settle(200)
          assert.deepEqual(openCards(root), [])
          assert.equal(focused(), `${BOT}#1`, 'the row the line stands for')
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
    `a card left open beside one of the bots is open again once its bot was read last, at ${width} px`,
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
          assert.deepEqual(openCards(root), [3, 1])
          for (const left of [['Seed Keeper'], []]) {
            // still being read, then read and failed
            reading = left
            await change([ask(1, working)], false)
            await reopen()
            assert.deepEqual(openCards(root), [1])
            reading = []
            await change([ask(1, working), late])
            assert.deepEqual(openCards(root), [3, 1])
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
