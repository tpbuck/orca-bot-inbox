// Where the keyboard goes on from once the panel moved it, or the row it was on: no key acts on an item the person did
// not go to, and J, K and the arrows go on from the place that was left.
import { assert, test } from 'orca/testing'
import {
  LEAVES,
  SAID,
  A_MOMENT,
  working,
  five,
  but,
  focused,
  on,
  rows,
  rowOf,
  goTo,
  go,
  reply,
  answered,
  inList
} from './on-rows'
import { inEnglish, NOW, panel, pin, sent, words, type Panel } from './whole-panel'

const without = (...gone: number[]) => five().filter(({ number }) => !gone.includes(number))
const did = ({ asked }: Panel) =>
  asked
    .filter(({ name }) => ['item.snooze', 'item.answer', 'chat.open', 'item.nudge'].includes(name))
    .map(({ name }) => name)
/** A key on what has the keyboard, and the click a browser makes of Enter and Space there unless the key was kept. */
const act = async (here: Panel, key: string) => {
  const target = focused()
  let kept = false
  const keep = () => void (kept = true)
  if (key !== 'Enter' && key !== ' ') return here.key(key)
  await here.fire('window keydown', { key, target, repeat: false, preventDefault: keep, stopPropagation: keep })
  if (!kept) target.send('click', { detail: 0 })
  await here.settle(200)
}
const refusals = ({ root }: Panel) => root.all('[data-key-refused]').length

for (const width of [380, 1585])
  test(
    `on the row of another item that the panel gave it, no key acts however late, until the person goes on (${width} px)`,
    inList(
      async (here) => {
        await goTo(here, 2)
        await here.change(without(2))
        assert.equal(on(), 3)
        await here.pass(20 * 60_000)
        await here.settle(10_000)
        for (const key of ['r', 'c', 'Enter', ' ', '1', 'ArrowRight', '1']) {
          await act(here, key)
          assert.equal(refusals(here), 1, `${key}: its row shows that it was not taken`)
          await here.settle(A_MOMENT)
        }
        rowOf(here, 3).parentNode!.all('.line-acts .send')[0]!.focus()
        await act(here, 'Enter')
        assert.deepEqual(did(here), [])
        assert.equal(here.root.all('li.expanded').length, 0)
        rowOf(here, 3).focus()
        // pressed long after, J goes on from there, and then keys act again
        await go(here, 'j')
        assert.equal(on(), 4)
        assert.equal(refusals(here), 0)
        await here.settle(A_MOMENT)
        await here.key('r')
        assert.deepEqual(did(here), ['item.snooze'])
      },
      five().map((one) => ({ ...one, chatId: 'chat' })),
      { width }
    )
  )

for (const key of ['j', 'k', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'Tab', 'press'])
  test(
    `${key === 'press' ? 'a press' : key} says that the person knows where the keyboard is: keys act again`,
    inList(async (here) => {
      await goTo(here, 2)
      await here.change(without(2))
      await here.settle(A_MOMENT)
      if (key === 'press') await here.fire('window pointerdown', { target: here.root })
      else await go(here, key)
      await here.settle(A_MOMENT)
      await here.key('r')
      assert.deepEqual(did(here), ['item.snooze'])
    })
  )

test(
  'other keys do not say so, nor does one pressed with Control or Command',
  inList(async (here) => {
    await goTo(here, 2)
    await here.change(without(2))
    await here.settle(A_MOMENT)
    for (const key of ['?', '?', 'x', 'PageDown', 'Shift']) await here.key(key)
    await here.fire('window keydown', { key: 'Tab', ctrlKey: true, target: focused() })
    await here.key('r')
    assert.deepEqual(did(here), [])
  })
)

test(
  'after an item was added to a thread by a key, the row after it that got the keyboard takes no key that acts either',
  inEnglish(() =>
    panel(
      five(),
      [pin(1)],
      async (here) => {
        await goTo(here, 2)
        await here.key('ArrowRight')
        await here.settle(A_MOMENT)
        const add = here.root.all('li.expanded .act').find((one) => /^Add to/.test(one.text.trim()))!
        add.focus()
        await act(here, 'Enter')
        await here.settle(A_MOMENT)
        assert.equal(on(), 3)
        await here.key('r')
        await act(here, 'Enter')
        assert.deepEqual(did(here), [])
        assert.equal(here.root.all('li.expanded').length, 0)
        await go(here, 'k')
        await go(here, 'j')
        await act(here, 'Enter')
        assert.equal(here.root.all('li.expanded').length, 1)
      },
      {},
      {},
      { width: 1585 }
    )
  )
)

test(
  'a screen reader hears which item closed and which one the keyboard is on, until the person goes on',
  inList(async (here) => {
    const said = () => words(here.root, '.keyboard-went')
    await goTo(here, 2)
    assert.deepEqual(said(), [''])
    await here.change(without(2))
    assert.deepEqual(said(), ['2, Item 2 was closed. The keyboard is now on 3, Item 3.'])
    await here.change(without(2, 3))
    assert.deepEqual(said(), ['3, Item 3 was closed. The keyboard is now on 4, Item 4.'])
    await go(here, 'j')
    await here.settle()
    assert.deepEqual(said(), [''])
  })
)

for (const key of ['j', 'k', 'ArrowDown', 'ArrowUp'])
  for (const pause of [0, A_MOMENT])
    test(
      `two items that go one after the other${pause ? ', the second a while later' : ''}: ${key} goes on from that place`,
      inList(async (here) => {
        await goTo(here, 2)
        await here.change(without(2))
        if (pause) await here.pass(pause)
        await here.change(without(2, 3))
        assert.equal(on(), 4)
        await here.pass(A_MOMENT)
        await go(here, key)
        assert.equal(on(), key === 'j' || key === 'ArrowDown' ? 5 : 1)
      })
    )

test(
  'an answered row that went on, and then closes: J goes on from where it stood, by mouse too',
  inList(async (here) => {
    await here.fire('window pointerdown', { target: here.root })
    rowOf(here, 2).focus()
    await here.change(but(five(), { 2: working }))
    assert.deepEqual(rows(here), [1, 3, 4, 5, 2])
    await here.change(without(2))
    await go(here, 'j')
    assert.equal(on(), 3)
  })
)

for (const [key, to] of [
  ['ArrowDown', 3],
  ['ArrowUp', 1]
] as const)
  test(
    `${key} goes on beside the place of a row that went, as J and K do`,
    inList(async (here) => {
      // the row answered with the mouse went to the end
      await here.fire('window pointerdown', { target: here.root })
      rowOf(here, 2).focus()
      await here.change(but(five(), { 2: working }))
      assert.deepEqual(rows(here), [1, 3, 4, 5, 2])
      await here.pass(A_MOMENT * 20)
      await go(here, key)
      assert.equal(on(), to)
      // closed under the mouse, its row leaves the keyboard on nothing
      await here.change(five())
      await here.fire('window pointerdown', { target: here.root })
      rowOf(here, 2).focus()
      await here.change(without(2))
      await go(here, key)
      assert.equal(on(), to)
      // just as the item went, the key is for its place
      await here.change(five())
      await goTo(here, 2)
      const gone = here.change(without(2))
      for (let tries = 0; on() !== 3 && tries < 500; tries++) await new Promise((done) => setTimeout(done, 1))
      await go(here, key)
      await gone
      assert.equal(on(), to)
    })
  )

test(
  'with the keyboard on nothing and no place to go on from, the arrows scroll the page as they did',
  inList(async (here) => {
    await here.key('ArrowDown', here.root.all('body')[0]!)
    assert.equal(on(), null)
  })
)

for (const [key, to] of [
  ['j', 3],
  ['k', 2]
] as const)
  test(
    `a neighbour that moves past the row that was pressed is not that row going: ${key} goes on from where it is`,
    inList(async (here) => {
      await here.fire('window pointerdown', { target: here.root })
      rowOf(here, 1).focus()
      await here.change(but(five(), { 2: { activityAt: NOW, questionId: 'q2b' } }))
      assert.deepEqual(rows(here), [2, 1, 3, 4, 5])
      await here.pass(A_MOMENT * 20)
      await go(here, key)
      assert.equal(on(), to)
    })
  )

for (const [key, to] of [
  ['j', 3],
  ['k', 1]
] as const)
  test(
    `so it is with pinned threads, where the one that moved is the one whose turn changed (${key})`,
    inEnglish(() =>
      panel(
        but(five(), { 1: working, 2: working, 3: working }),
        [pin(1), pin(2), pin(3)],
        async (here) => {
          const order = () =>
            here.root.all('.threads button.item').map((one) => Number(one.attributes['data-key']!.split('#')[1]))
          assert.deepEqual(order(), [1, 2, 3])
          await here.fire('window pointerdown', { target: here.root })
          rowOf(here, 1).focus()
          await here.change(but(five(), { 1: working, 3: working }))
          assert.deepEqual(order(), [2, 1, 3])
          await go(here, key)
          assert.equal(on(), to === 1 ? 2 : to)
        },
        {},
        {},
        { width: 1585 }
      )
    )
  )

for (const [key, to] of [
  ['j', 3],
  ['k', 1]
] as const)
  test(
    `from a reply in an open card ${key} goes on beside its row, and R and C are for its item`,
    inList(
      async (here) => {
        for (const [act, name] of [
          ['c', 'chat.open'],
          ['r', 'item.snooze']
        ] as const) {
          await goTo(here, 2)
          await here.key('ArrowRight')
          await here.settle(A_MOMENT)
          const reply = here.root.all('li.expanded button.reply')[1]!
          reply.focus()
          await go(here, key)
          assert.equal(on(), to)
          here.root.all('li.expanded button.reply')[1]!.focus()
          await here.fire('document focusin', {})
          await here.settle(A_MOMENT)
          await here.key(act)
          const last = here.asked.filter((one) => one.name === name).at(-1)
          assert.ok(last, act)
          if (act === 'r') assert.equal((last.input as { number: number }).number, 2)
          await here.key('ArrowLeft')
          await here.settle(A_MOMENT)
        }
      },
      five().map((one) => ({ ...one, chatId: `chat ${one.number}` }))
    )
  )

test(
  'a row kept for the keyboard and answered there stays in that place while it is said that it was sent',
  inList(async (here) => {
    await goTo(here, 3)
    await here.change(but(five(), { 3: { activityAt: NOW + 1000, questionId: 'q3b' } }))
    assert.deepEqual(rows(here), [1, 2, 3, 4, 5])
    await here.settle(A_MOMENT)
    await reply(here, 3)
    await go(here, 'j')
    await here.settle(500)
    assert.deepEqual(rows(here), [1, 2, 3, 4, 5], 'left while its answer can be taken back')
    await here.settle(LEAVES + SAID)
    assert.deepEqual(rows(here), [3, 1, 2, 4, 5])
  })
)

test(
  'once an answer given in a card has left, its row is in view after the one that follows it',
  inList(
    async (here) => {
      await goTo(here, 2)
      await here.key('ArrowRight')
      await here.settle(A_MOMENT)
      const seen: number[] = []
      for (const number of [1, 2, 3, 4, 5]) rowOf(here, number).scrollIntoView = () => void seen.push(number)
      await here.key('1')
      await here.settle(LEAVES)
      assert.deepEqual(seen.slice(-2), [3, 2])
    },
    five(),
    { width: 380 }
  )
)

test(
  'an item that closes while its answer is typed gives the keyboard to no row: the letters typed on do nothing',
  inList(async (here) => {
    await goTo(here, 2)
    await here.key('ArrowRight')
    await here.settle(A_MOMENT)
    const field = here.root.all('li.expanded textarea')[0]!
    field.focus()
    await here.type('Not befo', field)
    await here.key('o', field)
    await here.change(without(2))
    assert.equal(on(), null)
    for (const key of ['r', 'j', 'c']) await here.key(key, here.root.all('body')[0]!)
    assert.equal(on(), null)
    assert.deepEqual(did(here), [])
  })
)
