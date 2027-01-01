// The keyboard in the list after an answer, a snooze, a merge or a nudge: the row it is on keeps its place until the
// person leaves it, so J and K go on to the rows that stood beside it there, and it is never on nothing.
import { assert, test } from 'orca/testing'
import type { BotItem } from '../protocol'
import type { MountedNode } from './mounted'
import { ask, BOT, inEnglish, NOW, panel, pin, sent, toMerge, words, type Panel, type World } from './whole-panel'

const HOUR = 3_600_000
/** The time to take an answer back, and for which its row says that it was sent. */
const LEAVES = 4_500
const SAID = 6_000
/** Longer than a key waits after the keyboard was moved. */
const A_MOMENT = 1_000

const working: Partial<BotItem> = { status: 'in_progress', question: null, questionId: null, quickReply: null }
const five = () => [1, 2, 3, 4, 5].map((number) => ask(number))
/** The same items, some of them changed. */
const but = (items: BotItem[], changed: Record<number, Partial<BotItem>>) =>
  items.map((one) => ({ ...one, ...changed[one.number] }))

const focused = () => document.activeElement as unknown as MountedNode
/** The item whose row or card the keyboard is in, null for none. */
const on = () => {
  const row = focused()?.closest('li')
  const id = row?.attributes.id ?? row?.parentNode?.closest('li')?.attributes.id
  return id ? Number(id.split('#')[1]) : null
}
const rows = ({ root }: Panel) =>
  root.all('.pile-rows button.item').map((one) => Number(one.attributes['data-key']!.split('#')[1]))
const rowOf = ({ root }: Panel, number: number) => root.querySelector(`button.item[data-key="${BOT}#${number}"]`)!
/** The keyboard goes there by a key, as the page hears it. */
const goTo = async (here: Panel, number: number) => {
  await here.fire('window keydown', { key: 'Tab', target: here.root })
  rowOf(here, number).focus()
  await here.fire('document focusin', {})
  await here.settle(A_MOMENT)
}
/** J or K, and that the keyboard left where it was, which a browser tells the page. */
const go = async (here: Panel, key: string) => {
  await here.key(key)
  await here.fire('document focusout', {})
}
/** Gives the row's own reply with the keyboard, as Enter on its button does. */
const reply = async (here: Panel, number: number) => {
  const button = rowOf(here, number).parentNode!.all('.line-acts .send')[0]!
  button.focus()
  await here.fire('window keydown', { key: 'Enter', target: button })
  button.send('click', { detail: 0 })
  await here.settle(200)
}
const answered = ({ asked }: Panel) => sent(asked).map((one) => (one as { number: number }).number)
const inList = (check: (here: Panel) => Promise<void>, items = five(), world: World = {}) =>
  inEnglish(() => panel(items, [], check, {}, {}, { width: 1585, ...world }))

/** Item 2 is answered from its row, or in its card, and the board then has it with its bot. */
const WAYS: [string, number, (here: Panel) => Promise<void>][] = [
  ['from its row', 1585, (here) => reply(here, 2)],
  [
    'in its card',
    380,
    async (here) => {
      await here.key('ArrowRight')
      await here.settle(A_MOMENT)
      await here.key('1')
    }
  ]
]
for (const [how, width, give] of WAYS)
  for (const [key, to] of [
    ['j', 3],
    ['k', 1]
  ] as const)
    test(
      `after an answer ${how}, ${key.toUpperCase()} goes on beside the place of its row, whenever it is pressed`,
      inEnglish(async () => {
        // while it can be taken back, once it left, and long after its row had gone
        for (const late of [500, LEAVES, LEAVES + SAID])
          await inList(
            async (here) => {
              await goTo(here, 2)
              await give(here)
              await here.settle(Math.min(late, LEAVES))
              if (late >= LEAVES) {
                assert.deepEqual(answered(here), [2])
                await here.change(but(five(), { 2: working }))
              }
              await here.settle(late - LEAVES)
              assert.equal(on(), 2, `${late} ms: the keyboard is where it was`)
              assert.deepEqual(rows(here), [1, 2, 3, 4, 5], 'its row keeps its place')
              await go(here, key)
              assert.equal(on(), to, `${late} ms`)
              await here.settle(LEAVES + SAID)
              assert.equal(on(), to, 'and it stays there')
              if (late >= LEAVES) assert.deepEqual(rows(here), [1, 3, 4, 5, 2], 'the row goes once it is left')
            },
            five(),
            { width }
          )()
      })
    )

test(
  'five questions answered one after the other, slowly or fast: none is left out',
  inEnglish(async () => {
    for (const pause of [0, 500, LEAVES, LEAVES + SAID])
      await inList(async (here) => {
        const done: Record<number, Partial<BotItem>> = {}
        await goTo(here, 1)
        for (const number of [1, 2, 3, 4, 5]) {
          if (number > 1) await go(here, 'j')
          assert.equal(on(), number)
          await reply(here, number)
          await here.settle(pause)
          for (const gone of answered(here)) done[gone] = working
          await here.change(but(five(), done))
        }
        await here.settle(LEAVES)
        assert.deepEqual(answered(here), [1, 2, 3, 4, 5], `${pause} ms`)
      })()
  })
)

test(
  'an answer taken back leaves the keyboard on its row, and J goes on from there',
  inList(async (here) => {
    await goTo(here, 2)
    await reply(here, 2)
    assert.ok(focused().matches('.row-undo'))
    await here.fire('window keydown', { key: 'Enter', target: focused() })
    focused().send('click', { detail: 0 })
    await here.settle(LEAVES + SAID)
    assert.deepEqual(answered(here), [])
    assert.ok(focused().matches('.item'))
    assert.equal(on(), 2)
    await go(here, 'j')
    assert.equal(on(), 3)
  })
)

test(
  'the last row, and a row alone in its group: it stays until it is left, and J at the end stays at the end',
  inList(
    async (here) => {
      for (const number of [3, 2]) {
        await goTo(here, number)
        await reply(here, number)
        await here.settle(LEAVES)
      }
      await here.change([ask(1, { activityAt: NOW - 1000 }), ...old(working)])
      await here.settle(SAID)
      // 2 was alone among the quiet
      assert.equal(on(), 2)
      assert.match(words(here.root, '.pile-rows')[0]!, /Quiet/)
      await go(here, 'k')
      assert.equal(on(), 1)
      assert.ok(!/Quiet/.test(words(here.root, '.pile-rows')[0]!))
    },
    [ask(1, { activityAt: NOW - 1000 }), ...old()]
  )
)
function old(fields: Partial<BotItem> = {}): BotItem[] {
  return [ask(3, { activityAt: NOW - 30 * HOUR, ...fields }), ask(2, { activityAt: NOW - 200 * HOUR, ...fields })]
}

test(
  'under a filter the row stays too, and J goes on among what the filter shows',
  inList(async (here) => {
    here.root
      .all('.filters .chip')
      .find((one) => /Last hour/.test(one.text))!
      .press()
    await here.settle()
    await goTo(here, 2)
    await reply(here, 2)
    await here.settle(LEAVES)
    await here.change(but(five(), { 2: working }))
    await here.settle(SAID)
    assert.equal(on(), 2)
    await go(here, 'j')
    await here.settle()
    assert.equal(on(), 3)
    assert.deepEqual(rows(here), [1, 3, 4, 5])
  })
)

for (const opened of [false, true])
  test(
    `snoozed by a key with its card ${opened ? 'open' : 'folded'}, the row stays until it is left, and a second R does nothing`,
    inList(async (here) => {
      const snoozes = () => here.asked.filter(({ name }) => name === 'item.snooze').length
      await goTo(here, 2)
      if (opened) await here.key('ArrowRight')
      await here.settle(A_MOMENT)
      await here.key('r')
      await here.settle(SAID)
      assert.equal(snoozes(), 1)
      assert.equal(here.root.all('li.expanded').length, 0)
      assert.equal(on(), 2)
      assert.match(words(here.root, '.pile-rows li')[2]!, /snoozed to/)
      await here.key('r')
      assert.equal(snoozes(), 1)
      await go(here, 'j')
      await here.settle()
      assert.equal(on(), 3)
      assert.deepEqual(rows(here), [1, 3, 4, 5])
    })
  )

test(
  'the keyboard in the details beside a card goes to its row as the card folds, and J goes on from there',
  inList(async (here) => {
    await goTo(here, 2)
    await here.key('ArrowRight')
    await here.settle(A_MOMENT)
    await here.key('1')
    here.root.all('.ev-body')[0]!.focus()
    await here.settle(LEAVES)
    await here.change(but(five(), { 2: working }))
    await here.settle(SAID)
    assert.ok(focused().matches('.item'))
    assert.equal(on(), 2)
    await go(here, 'j')
    assert.equal(on(), 3)
  })
)

test(
  'after a merge that was the answer the row stays until it is left, and J goes on to the one after it',
  inEnglish(() => {
    const { item, quality } = toMerge(2)
    const items = [ask(1), item, ask(3)]
    return panel(
      items,
      [],
      async (here) => {
        await goTo(here, 2)
        await here.key('ArrowRight')
        await here.settle(A_MOMENT)
        for (const label of ['Merge example/garden-app#42', 'Merge']) {
          here.button(label)!.focus()
          await here.fire('window keydown', { key: 'Enter', target: focused() })
          focused().send('click', { detail: 0 })
          await here.settle(200)
        }
        await here.change(but(items, { 2: { ...working, prs: [], saidReady: [] } }))
        await here.settle(SAID)
        assert.equal(here.root.all('li.expanded').length, 0)
        assert.equal(on(), 2)
        assert.deepEqual(rows(here), [2, 1, 3])
        await go(here, 'j')
        await here.settle()
        assert.equal(on(), 1)
        assert.deepEqual(rows(here), [1, 3, 2])
      },
      quality,
      { merged: true, told: true, answered: true },
      { width: 1585 }
    )
  })
)

test(
  'rows that arrive or leave meanwhile do not move the place',
  inList(async (here) => {
    await goTo(here, 2)
    await reply(here, 2)
    await here.settle(LEAVES)
    const later = but(five(), { 2: working }).filter(({ number }) => number !== 3)
    await here.change([ask(9, { activityAt: NOW + 1000 }), ...later])
    await here.settle(SAID)
    assert.deepEqual(rows(here), [9, 1, 2, 4, 5])
    await go(here, 'j')
    assert.equal(on(), 4)
  })
)

test(
  'an item that is over under the keyboard gives it to the row after it, or before it at the end, where no key acts at once',
  inList(async (here) => {
    for (const [number, left, next] of [
      [2, [1, 3, 4, 5], 3],
      [5, [1, 3, 4], 4]
    ] as const) {
      await goTo(here, number)
      const changing = here.change(five().filter((one) => (left as readonly number[]).includes(one.number)))
      await changing
      assert.equal(on(), next)
      await here.key('r')
      assert.ok(!here.asked.some(({ name }) => name === 'item.snooze'), 'it was pressed for the item that went')
    }
    assert.ok(focused().matches('.item'))
  })
)

test(
  'J pressed just as the item went is for its place: it goes to the row after it, and a moment later on from there',
  inList(async (here) => {
    await goTo(here, 2)
    const gone = here.change(five().filter(({ number }) => number !== 2))
    while (on() !== 3) await new Promise((done) => setTimeout(done))
    await go(here, 'j')
    await gone
    assert.equal(on(), 3)
    await here.settle(A_MOMENT)
    await go(here, 'j')
    assert.equal(on(), 4)
  })
)

test(
  'a while after the item went, J goes on from the row that has the keyboard now',
  inList(async (here) => {
    await goTo(here, 2)
    await here.change(five().filter(({ number }) => number !== 2))
    await here.pass(A_MOMENT)
    assert.equal(on(), 3)
    await go(here, 'j')
    assert.equal(on(), 4)
  })
)

test(
  'pinned by a key, the item takes the keyboard to its thread and never by way of the row after it',
  inList(async (here) => {
    await goTo(here, 2)
    // the last button of a row pins its item
    rowOf(here, 2).parentNode!.all('.line-acts button').at(-1)!.focus()
    await here.fire('window keydown', { key: 'Enter', target: focused() })
    focused().send('click', { detail: 0 })
    const been = new Set<number | null>()
    for (let tries = 0; tries < 100; tries++) {
      been.add(on())
      await new Promise((done) => setTimeout(done, 2))
    }
    assert.equal(here.root.all('li.thread').length, 1)
    assert.equal(on(), 2)
    assert.ok(!been.has(3), [...been].join(', '))
  })
)

test(
  'answered with the mouse the row goes as before, and J goes on from where it stood',
  inList(async (here) => {
    await here.fire('window pointerdown', { target: here.root })
    const button = rowOf(here, 2).parentNode!.all('.line-acts .send')[0]!
    button.focus()
    await here.pressAt(button)
    await here.settle(LEAVES)
    assert.deepEqual(answered(here), [2])
    await here.change(but(five(), { 2: working }))
    await here.settle(SAID)
    assert.deepEqual(rows(here), [1, 3, 4, 5, 2])
    await go(here, 'j')
    assert.equal(on(), 3)
    await go(here, 'j')
    assert.equal(on(), 4, 'once only')
  })
)

test(
  'pressed again where it went, the row is where J goes on from',
  inList(async (here) => {
    await here.fire('window pointerdown', { target: here.root })
    const button = rowOf(here, 2).parentNode!.all('.line-acts .send')[0]!
    button.focus()
    await here.pressAt(button)
    await here.settle(LEAVES)
    await here.change(but(five(), { 2: working }))
    await here.settle(SAID)
    await here.fire('window pointerdown', { target: rowOf(here, 2) })
    rowOf(here, 2).focus()
    await go(here, 'k')
    assert.equal(on(), 5)
  })
)

test(
  'a press elsewhere in between, once it has done what it does, lets the row go, and the place is forgotten',
  inList(async (here) => {
    await goTo(here, 2)
    await reply(here, 2)
    await here.settle(LEAVES)
    await here.change(but(five(), { 2: working }))
    await here.settle(SAID)
    assert.deepEqual(rows(here), [1, 2, 3, 4, 5])
    await here.fire('window pointerdown', { target: here.root })
    await here.fire('document pointerdown', { target: here.root })
    here.root.all('body')[0]!.focus()
    await here.fire('document focusout', {})
    await here.settle(200)
    assert.deepEqual(rows(here), [1, 2, 3, 4, 5], 'nothing moves under a button that is still down')
    await here.fire('document pointerup', {})
    await here.settle(200)
    assert.deepEqual(rows(here), [1, 3, 4, 5, 2])
    await go(here, 'j')
    assert.equal(on(), 1)
  })
)

test(
  'the page does not go along with the row that is left by a key',
  inList(async (here) => {
    await goTo(here, 2)
    await reply(here, 2)
    await here.settle(LEAVES)
    await here.change(but(five(), { 2: working }))
    await here.settle(SAID)
    const page = document.documentElement
    for (const line of here.root.all('.pile-rows > li'))
      line.getBoundingClientRect = () => {
        const top = here.root.all('.pile-rows > li').indexOf(line) * 30 - page.scrollTop
        return { left: 0, top, width: 400, height: 30, right: 400, bottom: top + 30 }
      }
    // the row goes at once, as the keyboard leaves it
    const pressed = here.key('j')
    await here.fire('document focusout', {})
    await pressed
    assert.deepEqual(rows(here), [1, 3, 4, 5, 2])
    assert.equal(on(), 3)
    assert.equal(page.scrollTop, 0)
  })
)

test(
  'a nudged item keeps its place until it is left',
  inList(
    async (here) => {
      await goTo(here, 2)
      const button = rowOf(here, 2).parentNode!.all('.nudge')[0]!
      button.focus()
      await here.fire('window keydown', { key: 'Enter', target: button })
      button.send('click', { detail: 0 })
      await here.settle(200)
      await here.change([silent(1), ask(2, working), silent(3)])
      await here.settle(SAID)
      assert.equal(on(), 2)
      assert.deepEqual(rows(here), [1, 2, 3])
      await go(here, 'j')
      assert.equal(on(), 3)
    },
    [silent(1), silent(2), silent(3)]
  )
)
function silent(number: number): BotItem {
  return ask(number, {
    ...working,
    status: 'waiting',
    stalled: { kind: 'missed_wake', at: NOW - HOUR, nudgedAt: null, autoNudged: false, yours: true }
  })
}

test(
  'the pinned threads keep their order while the keyboard is on one: J goes on to the thread that came after it',
  inEnglish(async () => {
    for (const width of [380, 1585])
      await panel(
        five(),
        [pin(1), pin(2), pin(3)],
        async (here) => {
          const order = () =>
            here.root.all('.threads button.item').map((one) => Number(one.attributes['data-key']!.split('#')[1]))
          const before = order()
          const [first, second] = before as [number, number]
          await goTo(here, first)
          await here.key('ArrowRight')
          await here.settle(A_MOMENT)
          await here.key('1')
          await here.settle(LEAVES)
          assert.deepEqual(answered(here), [first])
          await here.change(but(five(), { [first]: working }))
          await here.settle(SAID)
          assert.equal(on(), first)
          assert.deepEqual(order(), before)
          await go(here, 'j')
          await here.settle()
          assert.equal(on(), second)
          assert.deepEqual(order(), before, 'nor do they move while it goes from one to the next')
          await goTo(here, 4)
          await here.fire('document focusout', {})
          await here.settle()
          assert.equal(order().at(-1), first, 'once it is elsewhere that one goes to those of the bots')
        },
        {},
        {},
        { width }
      )
  })
)
