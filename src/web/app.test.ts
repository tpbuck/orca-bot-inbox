// The whole panel on made-up boards: `App` with its effects, over the thread rules the worker applies,
// on the few document calls it makes (mounted.ts). What it asks the worker is kept in `asked`.
import { assert, test } from 'orca/testing'
import { html, render } from '../vendor/preact.mjs'
import type { Board, BotItem, ThreadChange } from '../protocol'
import { DAY, inLanguage, item } from '../test-fixtures'
import { changeThreads, withItems } from '../focus'
import { itemKey } from '../items'
import { App } from './app'
import { MountedNode } from './mounted'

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
}

/** Mounts the panel on the items, with the threads those changes make, runs the check, and takes it down. */
async function panel(start: BotItem[], changes: ThreadChange[], check: (panel: Panel) => Promise<void>): Promise<void> {
  let items = start
  let threads: Board['threads'] = []
  const apply = (change: ThreadChange) => {
    threads = withItems(changeThreads(threads, change, items, NOW, `t${asked.length}-${threads.length}`), items, NOW)
  }
  const board = (): Board => ({
    loadedAt: Date.now(),
    failures: [],
    unreached: [],
    items,
    groups: [],
    avatars: {},
    snoozedHere: [],
    areas: {},
    colors: {},
    watchdogs: [],
    codeHealth: [],
    quality: {},
    threads,
    closed: []
  })
  const asked: Panel['asked'] = []
  const stored = new Map<string, unknown>()
  const heard = new Map<string, Set<(payload: unknown) => void>>()
  const listen = (event: string, listener: (payload: never) => void) => {
    const all = heard.get(event) ?? new Set()
    heard.set(event, all.add(listener as never))
    return { dispose: () => void all.delete(listener as never) }
  }
  changes.forEach(apply)
  const root = new MountedNode('root')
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
      addEventListener: (type: string, listener: (event: never) => void) => listen(`document ${type}`, listener),
      removeEventListener: (type: string, listener: never) => void heard.get(`document ${type}`)?.delete(listener)
    },
    setTimeout: (run: () => void, ms = 0) => wait(run, ms / FASTER),
    CSS: { escape: (text: string) => text },
    orca: {
      plugin: {
        on: listen,
        request: async (name: string, input: never) => {
          asked.push({ name, input })
          if (name === 'thread.change') apply(input)
          if (name === 'item.answer') return { sent: true }
          if (name === 'item.show')
            return {
              decisions: [],
              moreDecisions: 0,
              explanation: null,
              description: null,
              history: [],
              brief: null,
              pictures: []
            }
          return board()
        }
      },
      host: {
        call: async (method: string, { key, value }: { key: string; value: unknown }) =>
          method === 'storage.get' ? { value: stored.get(key) ?? null } : (stored.set(key, value), { ok: true })
      }
    }
  }
  const before = Object.keys(fakes).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const)
  for (const [name, value] of Object.entries(fakes))
    Object.defineProperty(globalThis, name, { value, configurable: true })
  const settle = (ms = 0) => new Promise<void>((done) => wait(done, 45 + ms / FASTER))
  const tell = async (event: string, payload: unknown) => {
    heard.get(event)?.forEach((listener) => listener(payload))
    await settle()
  }
  const button = (label: string) =>
    root.all('button').find((one) => one.attributes['aria-label'] === label || one.text.trim() === label)
  try {
    render(html`<${App} />`, root as unknown as HTMLElement)
    await settle()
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
        if (on.send('keydown', fields))
          await tell('document keydown', { ...fields, target: on, preventDefault: () => undefined })
        else await settle()
      },
      cards: () => root.all('li.thread'),
      change: async (next, told = true) => {
        items = next
        threads = withItems(threads, items, NOW)
        if (told) await tell('board.changed', null)
      },
      fire: tell,
      hide: async (hidden) => {
        Object.assign(document, { visibilityState: hidden ? 'hidden' : 'visible' })
        await tell('document visibilitychange', {})
      }
    })
  } finally {
    render(null as never, root as unknown as HTMLElement)
    for (const [name, was] of before)
      if (was) Object.defineProperty(globalThis, name, was)
      else delete (globalThis as Record<string, unknown>)[name]
  }
}
const pin = (number: number): ThreadChange => ({ do: 'pin', bot: BOT, number })
const inEnglish = (check: () => Promise<void>) => () => inLanguage('en', check)
const changesOf = (asked: Panel['asked']) => asked.filter((one) => one.name === 'thread.change').map((one) => one.input)

test(
  'with nothing pinned the list, the oldest ask and All work are there, with one line on pinning',
  inEnglish(() =>
    panel([ask(1), ask(2, { status: 'in_progress' })], [], async ({ root, button, press, cards }) => {
      assert.match(root.text, /Oldest: Item 1/)
      assert.match(root.text, /Pin the item you are working on/)
      assert.ok(button('All work') && !root.text.includes('other item'))
      assert.equal(root.all('button.item').length, 1, 'other work stays behind the switch')
      await press('Pin Item 1 as a new thread')
      assert.equal(cards().length, 1)
      assert.ok(!button('All work') && !/Oldest:|Pin the item you/.test(root.text))
      assert.equal(root.all('button.item').length, 1, 'the rest folded away')
      await press(root.all('.rest-main')[0]!.text.trim())
      assert.match(root.text, /Other work/, 'all the work is in it')
      assert.equal(root.all('button.item').length, 2)
    })
  )
)

test(
  'one thread takes an item in one press, several in two',
  inEnglish(() =>
    panel([ask(1), ask(2), ask(3), ask(4)], [pin(1)], async ({ root, asked, press, cards }) => {
      root.all('.rest-main')[0]!.press()
      await press('Refresh')
      await press('Add Item 2 to a thread')
      assert.match(cards()[0]!.text, /2 items/)
      await press('Pin Item 3 as a new thread')
      const before = changesOf(asked).length
      await press('Add Item 4 to a thread')
      assert.equal(changesOf(asked).length, before, 'it asks first')
      assert.match(root.all('.chooser')[0]!.text, /Add to which thread\?/)
      root.all('.chooser-thread')[1]!.press()
      await press('Refresh')
      assert.match(cards()[1]!.text, /2 items/)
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
        root.all('.rest-main')[0]!.press()
        await press('Refresh')
        await press('Pin Item 4 as a new thread')
        assert.match(root.all('.chooser')[0]!.text, /Focus holds three threads/)
        assert.equal(root.all('.chooser')[0]!.attributes.tabindex, '-1', 'a press on its words keeps the keys in it')
        await key('2', root.all('.chooser')[0]!)
        assert.deepEqual(
          cards().map((card) => card.all('.f-title')[0]!.text),
          ['Item 1', 'Item 4', 'Item 3']
        )
        assert.ok(root.all('button.item').some((row) => row.attributes['data-key'] === `${BOT}#2`))
      }
    )
  )
)

test(
  'an answer keeps its card and its Undo while it leaves, whatever else is opened, then says it was sent',
  inEnglish(() =>
    panel(
      [ask(1), ask(2)],
      [pin(1), { do: 'add', thread: 't0-0', bot: BOT, number: 2 }],
      async ({ root, asked, button, press, cards, settle, change }) => {
        assert.match(cards()[0]!.text, /Needs your answer · 1 more after this/)
        await press('Reply Yes to Garden Builder')
        await press('2 items')
        await press('Item 2')
        assert.ok(button('Undo sending Yes'), 'opening another item leaves the Undo there')
        await settle(4_000)
        const sent = asked.filter((one) => one.name === 'item.answer').map((one) => one.input)
        assert.deepEqual(sent, [{ number: 1, bot: BOT, answers: [{ question: 'Ask 1?', reply: 'Yes' }] }])
        const answered = ask(1, {
          status: 'waiting',
          answeredAt: NOW,
          yourAnswer: { at: NOW, answers: [{ question: 'Ask 1?', reply: 'Yes' }], noReply: false }
        })
        await change([answered, ask(2)])
        root.all('button.item')[0]!.press()
        await settle()
        assert.match(cards()[0]!.text, /Answer sent at .*You said: Yes/, 'said before the next question')
        // asked again and answered again at once: the first answer's end does not take the second one's Undo
        await change([ask(1, { questionId: 'again' }), ask(2)])
        await settle(1_500)
        await press('Reply Yes to Garden Builder')
        await settle(2_800)
        assert.ok(button('Undo sending Yes'))
        await press('Undo sending Yes')
        assert.equal(asked.filter((one) => one.name === 'item.answer').length, 1)
      }
    )
  )
)

test(
  'after an answer sent, the card goes on to the next question',
  inEnglish(() =>
    panel(
      [ask(1), ask(2)],
      [pin(1), { do: 'add', thread: 't0-0', bot: BOT, number: 2 }],
      async ({ press, cards, settle, change }) => {
        await press('Reply Yes to Garden Builder')
        await settle(4_000)
        await change([
          ask(1, {
            status: 'waiting',
            answeredAt: NOW,
            yourAnswer: { at: NOW, answers: [{ question: 'Ask 1?', reply: 'Yes' }], noReply: false }
          }),
          ask(2)
        ])
        assert.match(cards()[0]!.text, /You said: Yes/)
        await settle(5_000)
        assert.match(cards()[0]!.text, /Ask 2\?/)
      }
    )
  )
)

test(
  'R, C and Enter act on the item they are pressed on, never on the one a card shows',
  inEnglish(() =>
    panel(
      [ask(1, { chatId: 'c1' }), ask(9, { createdAt: NOW + 1000 })],
      [pin(1)],
      async ({ root, asked, button, press, key }) => {
        const acted = () =>
          asked.filter((one) => ['item.snooze', 'chat.open', 'item.answer'].includes(one.name)).map((one) => one.name)
        for (const label of ['Add Item 9 to this thread', 'Leave Item 9 out of this thread'])
          for (const each of ['r', 'c', 'Enter', 'ArrowRight']) await key(each, button(label))
        await press('Rename Item 1')
        await key('r', button('Cancel'))
        assert.deepEqual(acted(), [])
        assert.equal(root.all('li.expanded').length, 0)
        await key('j', button('Leave Item 9 out of this thread'))
        await key('c')
        await key('r')
        assert.deepEqual(acted(), ['chat.open', 'item.snooze'])
      }
    )
  )
)

test(
  'an item another surface asks for is found by its bot, in its card or in the unfolded rest',
  inEnglish(() =>
    panel(
      [ask(1), ask(1, { bot: 'Lighthouse', uid: 'nas1', title: 'NAS item' }), ask(3), ask(4, { status: 'planned' })],
      [pin(1), { do: 'add', thread: 't0-0', bot: 'Lighthouse', number: 1 }],
      async ({ root, fire, cards }) => {
        await fire('item.focus', { bot: 'Lighthouse', number: 1, unfold: false })
        assert.equal(cards()[0]!.all('li.expanded')[0]?.all('button.item')[0]?.attributes['data-key'], 'Lighthouse#1')
        await fire('item.focus', { bot: BOT, number: 4 })
        assert.equal(root.all('li.expanded')[0]?.all('button.item')[0]?.attributes['data-key'], `${BOT}#4`)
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
        root.all('.rest-main')[0]!.press()
        await press('Refresh')
        assert.equal(root.all('.part-of')[0]?.text.trim(), 'Part of Garden planner')
      }
    )
  )
)

test(
  'what the open list showed is not new once folded, even when it came in while the panel was hidden',
  inEnglish(() =>
    panel([ask(1), ask(2)], [pin(1)], async ({ root, hide, change, settle }) => {
      const toggle = async () => {
        root.all('.rest-main')[0]!.press()
        await settle()
      }
      await toggle()
      await hide(true)
      await change([ask(1), ask(2), ask(3, { createdAt: NOW - 2 * DAY })])
      await hide(false)
      await toggle()
      assert.equal(root.all('.rest-new').length, 0)
      await change([ask(1), ask(2), ask(3), ask(4, { createdAt: NOW - 2 * DAY })])
      assert.equal(root.all('.rest-new')[0]?.text, '1 new')
    })
  )
)

test(
  'the panel only says what happened: a closed item taken out is not back, one just closed was not pinned',
  inEnglish(() =>
    panel(
      [ask(1), ask(2)],
      [pin(1), { do: 'add', thread: 't0-0', bot: BOT, number: 2 }],
      async ({ root, change, press }) => {
        await change([ask(1), ask(3)])
        await press('2 items')
        await press('Take Item 2 out of this thread')
        assert.ok(!root.text.includes('back in the list'))
        root.all('.rest-main')[0]!.press()
        await press('Refresh')
        await press('Pin Item 3 as a new thread')
        assert.match(root.all('.announce')[0]!.text, /Item 3 pinned/)
        await press('Unpin Item 3')
        assert.match(root.all('.announce')[0]!.text, /Item 3 is back in the list/)
        await change([ask(1)], false)
        await press('Pin Item 3 as a new thread')
        assert.ok(!root.text.includes('Item 3 pinned'))
      }
    )
  )
)
