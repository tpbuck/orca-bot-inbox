// The one list of pinned threads, and the nudge a silent bot gets from its row: the whole panel on made-up boards.
import { assert, test } from 'orca/testing'
import type { BotItem, ThreadChange } from '../protocol'
import { MountedNode } from './mounted'
import { ask, BOT, cardOf, inEnglish, NOW, panel, pin, words, scrollerAt, type Panel, type World } from './whole-panel'

const HOUR = 3_600_000
const working: Partial<BotItem> = { status: 'in_progress', question: null, questionId: null, quickReply: null }
/** Its bot missed its wake-up, or said nothing for 2 hours after a nudge: the person's to nudge. */
const silent = (number: number, fields: Partial<BotItem> = {}) =>
  ask(number, {
    ...working,
    status: 'waiting',
    stalled: { kind: 'missed_wake', at: NOW - HOUR, nudgedAt: null, autoNudged: false, yours: true },
    ...fields
  })
const nudged = (number: number, fields: Partial<BotItem> = {}) =>
  silent(number, {
    stalled: { kind: 'missed_wake', at: NOW - HOUR, nudgedAt: Date.now(), autoNudged: false },
    ...fields
  })
const two = (first: number, second: number): ThreadChange[] => [
  pin(first),
  { do: 'add', thread: 't0-0', bot: BOT, number: second }
]

const numberOf = (row: MountedNode) => Number(row.attributes['data-key']!.split('#')[1])
/** The item each pinned thread's row opens, from the top. */
const order = ({ root }: Panel) => root.all('.threads .thread').map((one) => numberOf(one.all('button.item')[0]!))
const says = ({ root }: Panel) => words(root, '.threads .whose')
const open = ({ root }: Panel) => root.all('li.expanded button.item').map(numberOf)
const threadsOf = ({ root }: Panel) => root.all('.threads')[0]!
const arrive = async (on: Panel) => void threadsOf(on).send('pointerenter')
const leave = async (on: Panel) => {
  threadsOf(on).send('pointerleave')
  await on.settle()
}
const nudges = ({ asked }: Panel) => asked.filter((one) => one.name === 'item.nudge').map((one) => one.input)
const needs = ({ root }: Panel) => words(root, '.view')[0]!.replace(/\D+/g, '')

for (const width of [380, 1087, 2880])
  test(
    `the pinned threads are one list: yours first, and every row says who has to act, at ${width} px`,
    inEnglish(() =>
      panel(
        [ask(1, working), silent(2), ask(3), ask(4, { ...working, status: 'waiting', waitsOn: 'the rain' })],
        [pin(4), pin(2), pin(3)],
        async (on) => {
          assert.equal(on.root.all('.pinned').length, 1)
          assert.equal(on.root.all('.pinned h2, .pinned h3').length, 0, 'no heading to read past')
          assert.deepEqual(order(on), [2, 3, 4])
          const [nudge, ...others] = says(on)
          assert.match(nudge!, /^You: nudge it, missed /)
          assert.deepEqual(others, ['You: question', 'Waits for: the rain'])
          assert.equal(needs(on), '2', 'a silent bot counts in the Inbox')
        },
        {},
        {},
        { width }
      )
    )
  )

test(
  'no row moves while the pointer rests on the threads, whatever a row comes to say; they take their places as it leaves',
  inEnglish(() =>
    panel([ask(1), ask(2, working), ask(3, working)], [pin(1), pin(2), pin(3)], async (on) => {
      assert.deepEqual(order(on), [1, 2, 3])
      await arrive(on)
      await on.change([ask(1, working), ask(2, working), ask(3)])
      assert.deepEqual(order(on), [1, 2, 3])
      assert.deepEqual(says(on), ['Bot: working', 'Bot: working', 'You: new question'], 'its words are new at once')
      await leave(on)
      assert.deepEqual(order(on), [3, 1, 2])
    })
  )
)

const openItem = async ({ root, settle }: Panel, number: number) => {
  root
    .all('button.item')
    .find((row) => numberOf(row) === number)!
    .press()
  await settle(200)
}

test(
  'an open card does not hold the threads: a question that comes goes on top, and the card stays open',
  inEnglish(() =>
    panel([ask(1), ask(2, working), ask(3, working)], [pin(1), pin(2), pin(3)], async (on) => {
      await openItem(on, 2)
      await arrive(on)
      await on.change([ask(1, working), ask(2, working), ask(3)])
      assert.deepEqual(order(on), [1, 2, 3], 'not under the pointer')
      await leave(on)
      assert.deepEqual([order(on), open(on)], [[3, 1, 2], [2]])
      await on.change([ask(1), ask(2, working), ask(3, working)])
      assert.deepEqual([order(on), open(on)], [[1, 2, 3], [2]])
    })
  )
)

for (const width of [380, 999])
  test(
    `a new question out of sight beside an open card is named in the header until its row is in sight, at ${width} px`,
    inEnglish(() =>
      panel(
        [ask(1), ask(2, working), ask(3, working)],
        [pin(1), pin(2), pin(3)],
        async (on) => {
          const line = () => words(on.root, '.header .asks-away')
          const row = (number: number) =>
            on.root.all('.threads .thread').find((one) => one.text.includes(`Item ${number}`))!
          await openItem(on, 2)
          for (const number of [1, 3]) row(number).away = true
          await on.change([ask(1), ask(2, working), ask(3, working)])
          assert.deepEqual(line(), [], 'one that was read is not news')
          await on.change([ask(1), ask(2, working), ask(3, { createdAt: NOW, questionId: 'q3b' })])
          assert.deepEqual(line(), ['3 asks: Item 3'])
          row(3).away = false
          await on.scrolls()
          assert.deepEqual(line(), [])
          row(3).away = true
          await on.scrolls()
          assert.equal(line().length, 1)
          await openItem(on, 2)
          assert.deepEqual(line(), [], 'nor with no card open')
        },
        {},
        {},
        { width, stored: [['seen', { [`${BOT}#1`]: 'q1' }]] }
      )
    )
  )

test(
  'no row moves while a field of theirs has the keyboard, until it goes elsewhere',
  inEnglish(() =>
    panel([ask(1), ask(2, working), ask(3, working)], [pin(1), pin(2), pin(3)], async (on) => {
      await openItem(on, 2)
      await on.press('Edit thread Item 2')
      const field = on.root.all('.edit-name input')[0]!
      Object.assign(document, { activeElement: field })
      await on.type('Paths', field)
      await on.change([ask(1, working), ask(2, working), ask(3)])
      assert.deepEqual(order(on), [1, 2, 3])
      assert.equal(on.root.all('.edit-name input')[0]!.attributes.value, 'Paths')
      Object.assign(document, { activeElement: null })
      await on.fire('document focusout', {})
      await on.settle()
      assert.deepEqual([order(on), open(on)], [[3, 1, 2], [2]])
      assert.equal(on.root.all('.edit-name input')[0]!.attributes.value, 'Paths')
    })
  )
)

test(
  'the order of a saved board is not held, whatever is open or under the pointer, until every bot was read',
  inEnglish(() => {
    let reading = [BOT]
    return panel(
      [ask(1, working), ask(2, working), ask(3, working)],
      [pin(1), pin(2), pin(3)],
      async (on) => {
        await arrive(on)
        await on.change([ask(1, working), ask(2), ask(3, working)])
        assert.deepEqual(order(on), [2, 1, 3])
        reading = []
        await on.change([ask(1, working), ask(2, working), ask(3)])
        assert.deepEqual(order(on), [3, 1, 2], 'nor as the last of them is read')
        await on.change([ask(1), ask(2, working), ask(3, working)])
        assert.deepEqual(order(on), [3, 1, 2], 'from then on it is')
      },
      {},
      {},
      { opened: 1, reading: () => reading }
    )
  })
)

test(
  'a press on a thread that went on to another item under the resting pointer opens nothing until the pointer moves',
  inEnglish(() =>
    panel([ask(1), ask(2, working), ask(3)], [...two(1, 2), pin(3)], async (on) => {
      const row = () => on.root.all('.threads .thread')[0]!.all('button.item')[0]!
      await arrive(on)
      await on.pressAt(row())
      assert.deepEqual(open(on), [1])
      await on.pressAt(row())
      assert.deepEqual(open(on), [])
      await on.change([ask(1, working), ask(2), ask(3)])
      assert.equal(numberOf(row()), 2, 'the row is now about the other item')
      await on.pressAt(row(), { slid: true })
      assert.deepEqual(open(on), [])
      await on.pressAt(row())
      assert.deepEqual(open(on), [2])
    })
  )
)

/** Where a silent bot can be nudged, with what is pinned and the card opened first. */
const PLACES: { place: string; pins: ThreadChange[]; world?: World; at: string }[] = [
  { place: 'the row of its thread', pins: [pin(1)], at: '.threads .thread .nudge' },
  { place: 'its card in a thread', pins: [pin(1)], world: { opened: 1 }, at: '.threads li.expanded .nudge' },
  { place: 'its row among the others of a thread', pins: two(2, 1), world: { opened: 2 }, at: '.thread-items .nudge' },
  { place: 'its row in the list', pins: [pin(2)], at: '.items-list .nudge' },
  { place: 'its card in the list', pins: [pin(2)], world: { opened: 1 }, at: '.items-list li.expanded .nudge' }
]
for (const { place, pins, world, at } of PLACES)
  for (const width of [380, 999])
    test(
      `a nudge from ${place} sends one message however often it is pressed, and hands the item to its bot, at ${width} px`,
      inEnglish(async () => {
        let left = () => {}
        const leaves = new Promise<void>((done) => (left = done))
        await panel(
          [silent(1, { server: 'NAS' }), ask(2)],
          pins,
          async (on) => {
            const buttons = () => on.root.all(at)
            assert.equal(buttons().length, 1, 'one button for it')
            assert.equal(needs(on), '2')
            await on.pressAt(buttons()[0]!)
            await on.pressAt(buttons()[0]!, { slid: true, count: 2 })
            for (const again of buttons()) again.press()
            await on.settle()
            const sent = [{ number: 1, bot: BOT, server: 'NAS' }]
            assert.deepEqual(nudges(on), sent)
            left()
            await on.settle()
            // sent, and the board not read again: nothing more to send
            for (const again of buttons()) again.press()
            await on.change([nudged(1, { server: 'NAS' }), ask(2)])
            assert.equal(buttons().length, 0)
            assert.deepEqual(nudges(on), sent)
            assert.equal(needs(on), '1', 'it no longer counts')
            assert.ok(words(on.root, '.whose').some((one) => /^Bot: nudged at /.test(one)))
          },
          {},
          {},
          { width, details: () => ({ pictures: [] }), nudgesTake: () => leaves, ...world }
        )
      })
    )

test(
  'a nudge that did not leave says so on its row, still counts, and can be pressed again',
  inEnglish(() => {
    let why: string | null = 'the NAS is away'
    return panel(
      [silent(1), ask(2, working)],
      [pin(1), pin(2)],
      async (on) => {
        const button = () => on.root.all('.threads .nudge')[0]!
        await on.pressAt(button())
        assert.equal(says(on)[0], 'You: the nudge was not sent')
        assert.match(on.root.all('.threads .whose')[0]!.attributes.title!, /the NAS is away/)
        assert.match(words(on.root, '.told')[0]!, /Item 1.*the NAS is away/)
        assert.equal(needs(on), '1')
        why = null
        await on.pressAt(button())
        assert.equal(nudges(on).length, 2)
        await on.change([nudged(1), ask(2, working)])
        assert.match(says(on)[0]!, /^Bot: nudged at /)
        // quiet for 2 more hours: the person's again, with a new press
        const again = { kind: 'missed_wake' as const, at: NOW - 3 * HOUR, nudgedAt: NOW - 2 * HOUR, autoNudged: false }
        await on.change([silent(1, { stalled: { ...again, yours: true } }), ask(2, working)])
        assert.match(says(on)[0]!, /^You: bot silent since /)
        await on.pressAt(button())
        assert.equal(nudges(on).length, 3)
      },
      {},
      {},
      { nudgeRefused: () => why }
    )
  })
)

test(
  'a press does not nudge the bot of a row that slid under the resting pointer',
  inEnglish(() =>
    panel([silent(1), silent(2), ask(3)], [pin(3)], async (on) => {
      const button = (number: number) =>
        on.root
          .all('.items-list li')
          .find((row) => row.attributes.id === `item-${BOT}#${number}`)!
          .all('.nudge')[0]!
      await on.pressAt(button(1))
      await on.pressAt(button(2), { slid: true })
      assert.deepEqual(nudges(on), [{ number: 1, bot: BOT, server: null }])
      await on.pressAt(button(2))
      assert.equal(nudges(on).length, 2)
    })
  )
)

test(
  'what a thread has that asks nothing of anybody stays on its row, quietly',
  inEnglish(() =>
    panel([ask(1, { noLongerAsked: ['Which colour?'] }), ask(2, { createdAt: NOW + 1000 })], [pin(1)], async (on) => {
      assert.deepEqual(says(on), ['You: question'])
      assert.match(words(on.root, '.threads .also')[0]!, /^1 question is no longer asked · 1 new item$/)
    })
  )
)

for (const width of [380, 1585])
  test(
    `of two bots with one item number, each on its computer, the one whose button is pressed is nudged, at ${width} px`,
    inEnglish(async () => {
      const far = { bot: 'Weeder', server: 'NAS', title: 'Hoses' }
      const pinFar: ThreadChange = { do: 'pin', bot: 'Weeder', number: 1 }
      const here = { number: 1, bot: BOT, server: null }
      const there = { number: 1, bot: 'Weeder', server: 'NAS' }
      const places: [ThreadChange[], string, string | null][] = [
        [[pin(1), pinFar], '.threads .thread', null],
        [[], '.items-list li', null],
        [[pin(1), pinFar], '.threads .thread', 'its card']
      ]
      for (const [pins, rows, card] of places)
        for (const items of [
          [silent(1), silent(1, far)],
          [silent(1, far), silent(1)]
        ])
          await panel(
            items,
            pins,
            async (on) => {
              const row = (title: string) =>
                on.root.all(rows).find((one) => one.all('.nudge, .item').length && one.text.includes(title))!
              const pressed = async (title: string) => {
                // from 1,000 px it is at the right alone, apart from the rows
                if (!card && width < 1_000) return on.pressAt(row(title).all('.nudge')[0]!)
                row(title).all('button.item')[0]!.press()
                await on.settle(200)
                const open = width < 1_000 ? row(title) : cardOf(on)!
                assert.ok(open.text.includes(title))
                await on.pressAt(open.all('.nudge')[0]!)
              }
              await pressed('Hoses')
              assert.deepEqual(nudges(on), [there])
              await pressed('Item 1')
              assert.deepEqual(nudges(on), [there, here])
            },
            {},
            {},
            { width }
          )
    })
  )

test(
  'a Nudge that comes under the resting pointer, on a row or in an open card, takes no press until the pointer moves',
  inEnglish(() =>
    panel([ask(1, working), ask(2)], [pin(1), pin(2)], async (on) => {
      const first = () => on.root.all('.threads .thread').find((one) => one.text.includes('Item 1'))!
      const button = () => first().all('.nudge')[0]!
      await arrive(on)
      // the pointer moves on the row, then its bot goes silent
      const rest = () => on.rest(first().all('.item')[0]!)
      await rest()
      await on.change([silent(1), ask(2)])
      await on.pressAt(button(), { slid: true })
      assert.deepEqual([nudges(on), open(on)], [[], []])
      await on.pressAt(button())
      assert.equal(nudges(on).length, 1)
      await on.change([ask(1, working), ask(2)])
      await openItem(on, 1)
      await rest()
      await on.change([
        silent(1, {
          stalled: { kind: 'missed_wake', at: NOW - 2 * HOUR, nudgedAt: null, autoNudged: false, yours: true }
        }),
        ask(2)
      ])
      await on.pressAt(button(), { slid: true })
      assert.equal(nudges(on).length, 1, 'nor in the card')
      await on.pressAt(button())
      assert.equal(nudges(on).length, 2)
    })
  )
)

test(
  'the Nudge in an open card takes no press when the card slid under the resting pointer',
  inEnglish(() =>
    panel(
      [silent(1), silent(2)],
      [pin(1), pin(2)],
      async (on) => {
        const card = () => on.root.all('.threads li.expanded .nudge')[0]!
        await on.pressAt(on.root.all('.threads .thread')[1]!.all('.nudge')[0]!)
        assert.equal(nudges(on).length, 1)
        await on.pressAt(card(), { slid: true })
        assert.equal(nudges(on).length, 1)
        await on.pressAt(card())
        assert.equal(nudges(on).length, 2)
      },
      {},
      {},
      { opened: 1 }
    )
  )
)

test(
  'Clear comes with the end of a thread and takes no press until the pointer moves',
  inEnglish(() =>
    panel([silent(1), ask(2)], [pin(1), pin(2)], async (on) => {
      const row = () => on.root.all('.threads .thread').find((one) => one.text.includes('Item 1'))!
      const cleared = () => on.asked.filter((one) => one.name === 'thread.change').length
      await on.rest(row().all('.item')[0]!)
      await on.finish(1)
      const clear = () => on.root.all('.threads .clear')[0]!
      await on.pressAt(clear(), { slid: true })
      assert.equal(cleared(), 0)
      await on.pressAt(clear())
      assert.equal(cleared(), 1)
    })
  )
)

test(
  'a snoozed item has no Nudge on its row, in a thread or in the list, however silent its bot is',
  inEnglish(() =>
    panel([silent(1, { snoozedUntil: NOW + HOUR }), silent(2, { snoozedUntil: NOW + HOUR })], [pin(1)], async (on) => {
      await on.press('1 snoozed')
      assert.ok(words(on.root, '.items-list li').some((line) => line.includes('Item 2')))
      assert.equal(on.root.all('.nudge').length, 0)
    })
  )
)

for (const width of [380, 999])
  test(
    `the open card stays where it is as the head of its thread grows over it, at ${width} px`,
    inEnglish(() =>
      panel(
        [ask(1), ask(2, working)],
        two(1, 2),
        async (on) => {
          const body = on.root.all('li.expanded .detail')[0]!
          const label = () => words(on.root, '.thread-head .whose')[0]!
          const short = label()
          // the name over it wraps to one more line once the label beside it is longer
          const top = () => 300 + (label() === short ? 0 : 46) - scrollerAt(on.root, width).scrollTop
          body.getBoundingClientRect = () => ({
            left: 0,
            top: top(),
            width: 100,
            height: 10,
            right: 100,
            bottom: top()
          })
          await on.change([ask(1), ask(2)])
          assert.notEqual(label(), short)
          assert.equal(top(), 300)
          await on.change([ask(1), ask(2, working)])
          assert.equal(top(), 300)
        },
        {},
        {},
        { width, opened: 1 }
      )
    )
  )

test(
  'the open card stays where it is as the label in the head of its thread gets a part that has no room',
  inEnglish(() =>
    panel(
      [ask(1), ask(2, working)],
      two(1, 2),
      async (on) => {
        const parts = () => on.root.all('.thread-head .whose-part')
        // a second part stands on a line of its own, which makes the head higher until it is left out
        const wraps = () => parts().filter((part) => !('data-left-out' in part.attributes)).length > 1
        const top = () => 300 + (wraps() ? 11 : 0) - document.documentElement.scrollTop
        const at = (from: () => number, height: number) => () => ({
          left: 0,
          top: from(),
          width: 100,
          height,
          right: 100,
          bottom: from() + height
        })
        on.root.all('li.expanded .detail')[0]!.getBoundingClientRect = at(top, 10)
        const measure = MountedNode.prototype.getBoundingClientRect
        MountedNode.prototype.getBoundingClientRect = function () {
          const head = this.closest('.thread-head')
          if (head && this.matches('.whose-said')) return at(() => 0, 20)()
          if (head && this.matches('.whose-part'))
            return 'data-left-out' in this.attributes ? at(() => 0, 0)() : at(() => parts().indexOf(this) * 20, 20)()
          return measure.call(this)
        }
        try {
          await on.change([ask(1), silent(2)])
          assert.equal(parts().length, 2)
          assert.ok(!wraps(), 'left out')
          assert.equal(top(), 300)
        } finally {
          MountedNode.prototype.getBoundingClientRect = measure
        }
      },
      {},
      {},
      { opened: 1 }
    )
  )
)

test(
  'the open card stays where it is on a page that ends over the end of the panel too',
  inEnglish(() =>
    panel(
      [ask(1), ask(2, working)],
      two(1, 2),
      async (on) => {
        const page = document.documentElement
        const padding = () => parseFloat(document.body.style.paddingBottom || '0')
        const ends = () => 700 + padding()
        Object.defineProperties(page, {
          scrollHeight: { get: () => Math.max(1_000, ends()) },
          scrollTop: {
            get: () => scrolled,
            set: (to: number) => void (scrolled = Math.min(to, Math.max(1_000, ends()) - 1_000))
          }
        })
        let scrolled = 0
        Object.assign(document, {
          body: { style: {}, getBoundingClientRect: () => ({ bottom: ends() - scrolled }) }
        })
        const label = () => words(on.root, '.thread-head .whose')[0]!
        const short = label()
        const top = () => 300 + (label() === short ? 0 : 46) - scrolled
        on.root.all('li.expanded .detail')[0]!.getBoundingClientRect = () =>
          ({ left: 0, top: top(), width: 100, height: 10, right: 100, bottom: top() }) as never
        await on.change([ask(1), ask(2)])
        assert.equal(top(), 300)
      },
      {},
      {},
      { opened: 1 }
    )
  )
)

test(
  'a press that takes the keyboard from a field of the threads moves no row before it is let go',
  inEnglish(() =>
    panel([ask(1), ask(2, working), ask(3, working), ask(4)], [pin(1), pin(2), pin(3)], async (on) => {
      await openItem(on, 2)
      await on.press('Edit thread Item 2')
      Object.assign(document, { activeElement: on.root.all('.edit-name input')[0]! })
      await on.change([ask(1, working), ask(2, working), ask(3), ask(4)])
      const target = on.root.all('.items-list button.item')[0]!
      await on.fire('document pointerdown', { clientX: 5, clientY: 5, target })
      Object.assign(document, { activeElement: null })
      await on.fire('document focusout', {})
      await on.settle()
      await on.change([ask(1, working), ask(2), ask(3), ask(4)])
      assert.deepEqual(order(on), [1, 2, 3], 'the button is still down')
      await on.fire('document pointerup', {})
      await on.settle()
      assert.deepEqual(order(on), [2, 3, 1])
    })
  )
)

for (const [what, type, event] of [
  ['the menu of a right click opens', 'contextmenu', {}],
  ['the pointer moves with no button down', 'pointermove', { clientX: 90, clientY: 5, buttons: 0 }]
] as const)
  test(
    `a press whose release is never told holds the order of the threads no longer than until ${what}`,
    inEnglish(() =>
      panel([ask(1), ask(2, working), ask(3, working), ask(4)], [pin(1), pin(2), pin(3)], async (on) => {
        const target = on.root.all('.items-list button.item')[0]!
        await on.fire('document pointerdown', { clientX: 5, clientY: 5, button: 2, target })
        await on.change([ask(1, working), ask(2), ask(3), ask(4)])
        assert.deepEqual(order(on), [1, 2, 3])
        await on.fire(`document ${type}`, { ...event, target })
        await on.settle()
        assert.deepEqual(order(on), [2, 3, 1])
      })
    )
  )

for (const width of [380, 999])
  test(
    `a question of another item of the open thread is named only while that item and the head are out of sight, at ${width} px`,
    inEnglish(() =>
      panel(
        [ask(1), ask(2, working)],
        two(1, 2),
        async (on) => {
          const line = () => words(on.root, '.header .asks-away')
          const head = on.root.all('.thread-head')[0]!
          const own = () => on.root.all('.thread-items li').find((row) => row.text.includes('Item 2'))!
          const look = async (headAway: boolean, ownAway: boolean) => {
            head.away = headAway
            own().away = ownAway
            await on.scrolls()
            return line()
          }
          await on.change([ask(1), ask(2, { createdAt: NOW, questionId: 'q2b' })])
          assert.deepEqual(await look(true, true), ['2 asks: Item 2'])
          on.root.all('.threads .thread')[0]!.away = false
          assert.deepEqual(await look(true, false), [], 'its own line is in sight')
          assert.deepEqual(await look(false, true), [], 'the head says it')
        },
        {},
        {},
        { width, opened: 1 }
      )
    )
  )

test(
  'a press on the line that names a question brings its row into view, and opens and closes nothing',
  inEnglish(() =>
    panel(
      [ask(1), ask(2, working), ask(3, working)],
      [...two(1, 2), pin(3)],
      async (on) => {
        const shown: string[] = []
        const watch = (row: MountedNode) => {
          row.scrollIntoView = () => void shown.push(words(row, '.line-name, .item-link')[0]!)
          row.away = true
        }
        const line = () => on.root.all('.header button.asks-away')[0]!
        watch(on.root.all('.threads .thread')[1]!)
        await on.change([ask(1), ask(2, working), ask(3, { createdAt: NOW, questionId: 'q3b' })])
        await on.pressAt(line())
        assert.deepEqual([shown, open(on)], [['Item 3'], [1]])
        // the status line has the place of the one that went
        const status = () => on.root.all('.status-line')[0]!
        await on.pressAt(status(), { slid: true })
        assert.equal(status().attributes['aria-expanded'], 'false')
        on.root.all('.thread-head')[0]!.away = true
        watch(on.root.all('.thread-items li').find((row) => row.text.includes('Item 2'))!)
        await on.change([ask(1), ask(2, { createdAt: NOW, questionId: 'q2b' }), ask(3, working)])
        await on.pressAt(line())
        assert.deepEqual([shown, open(on)], [['Item 3', 'Item 2'], [1]])
        assert.equal(on.asked.filter((one) => /answer|snooze|nudge|merge/.test(one.name)).length, 0)
      },
      {},
      {},
      { opened: 1 }
    )
  )
)

test(
  'each line of what was just done starts with the number of its item, apart from words that may be cut',
  inEnglish(() =>
    panel([ask(11), ask(12), ask(13)], [], async (on) => {
      for (const number of [11, 12, 13]) {
        const row = on.root.all('.items-list li').find((one) => one.attributes.id === `item-${BOT}#${number}`)!
        await on.pressAt(row.all('.line-acts .icon-button').find((one) => /nooze/.test(one.attributes['aria-label']!))!)
      }
      const lines = on.root.all('.announce')
      assert.deepEqual(
        lines.map((one) => one.all('.number')[0]?.text.replace(/\D/g, '')),
        ['11', '12', '13']
      )
      assert.match(lines[1]!.all('.said')[0]!.text, /^Item 12: snoozed until /)
      assert.match(lines[1]!.attributes.title!, /^12, Item 12: snoozed until /)
      assert.match(lines[1]!.all('button')[0]!.attributes['aria-label']!, /12, Item 12/)
    })
  )
)

test(
  'a label of a few letters is marked as such: it is shown whole, and a longer one may give way',
  inEnglish(() =>
    panel([ask(1, working), silent(2)], [pin(1), pin(2)], async ({ root }) => {
      const labels = root.all('.threads .whose').map((one) => [one.attributes.class, 'data-short' in one.attributes])
      assert.deepEqual(labels, [
        ['whose you', false],
        ['whose bot', true]
      ])
    })
  )
)
