// The one list of pinned threads, and the nudge a silent bot gets from its row: the whole panel on made-up boards.
import { assert, test } from 'orca/testing'
import type { BotItem, ThreadChange } from '../protocol'
import type { MountedNode } from './mounted'
import { ask, BOT, inEnglish, NOW, panel, pin, words, type Panel, type World } from './whole-panel'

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

test(
  'no row moves while a card of theirs is open or a field of theirs is typed in, nor does a card in the list hold them',
  inEnglish(() =>
    panel([ask(1), ask(2, working), ask(3, working), ask(4)], [pin(1), pin(2), pin(3)], async (on) => {
      const openItem = async (number: number) => {
        on.root
          .all('button.item')
          .find((row) => numberOf(row) === number)!
          .press()
        await on.settle(200)
      }
      await openItem(2)
      await on.press('Edit thread Item 2')
      await on.type('Paths', on.root.all('.edit-name input')[0])
      await on.change([ask(1, working), ask(2, working), ask(3), ask(4)])
      assert.deepEqual(order(on), [1, 2, 3])
      assert.equal(on.root.all('.edit-name input')[0]!.attributes.value, 'Paths')
      assert.deepEqual(open(on), [2])
      await openItem(2)
      assert.deepEqual(order(on), [3, 1, 2], 'folded, they take their places')
      await openItem(4)
      await on.change([ask(1), ask(2, working), ask(3, working), ask(4)])
      assert.deepEqual(order(on), [1, 2, 3])
    })
  )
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
  for (const width of [380, 1585])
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
