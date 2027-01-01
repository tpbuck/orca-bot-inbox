// Every choice that moves by itself takes a press only where the pointer was moved on it: the thread to replace or to
// add to, the day of a snooze, the items a bot opened since, and the rows of the list of all items.
import { assert, test } from 'orca/testing'
import type { BotItem, ThreadChange } from '../protocol'
import type { MountedNode } from './mounted'
import { ask, BOT, inEnglish, panel, pin, type Panel } from './whole-panel'

const LATER = Date.now() + 60_000
/** The changes of the threads the panel asked for. */
const changes = ({ asked }: Panel) => asked.filter(({ name }) => name === 'thread.change').map(({ input }) => input)
const snoozes = ({ asked }: Panel) => asked.filter(({ name }) => name === 'item.snooze').length
const openKeys = ({ root }: Panel) => root.all('li.expanded').map((one) => one.attributes.id)
const four = [1, 2, 3, 4].map((number) => ask(number))

const choosing = (what: string, pins: ThreadChange[], opens: string | null, check: (on: Panel) => Promise<void>) =>
  test(
    what,
    inEnglish(() =>
      panel(
        four,
        pins,
        async (on) => {
          if (opens) await on.press(opens)
          await on.settle(200)
          await check(on)
        },
        {},
        {},
        { opened: 4 }
      )
    )
  )
/** The second choice slides under the pointer that rests on the first: it is not taken, then it is once aimed at. */
async function onlyAimed(on: Panel, choice: (at: number) => MountedNode, taken: () => number): Promise<void> {
  const before = taken()
  await on.rest(choice(0))
  await on.pressAt(choice(1), { slid: true })
  await on.settle(200)
  assert.equal(taken(), before, 'the one that slid there is not taken')
  assert.equal(on.root.all('[data-refused]').length, 1, 'and shows it')
  await on.pressAt(choice(1))
  await on.settle(200)
  assert.equal(taken(), before + 1)
}
const thread = (on: Panel) => (at: number) => on.root.all('.chooser-thread')[at]!

choosing(
  'the thread to replace is not the one that slid under the resting pointer',
  [pin(1), pin(2), pin(3)],
  'Pin as a new thread',
  (on) => onlyAimed(on, thread(on), () => changes(on).length)
)
choosing(
  'an item is not added to the thread that slid under the resting pointer',
  [pin(1), pin(2)],
  'Add to a thread',
  (on) => onlyAimed(on, thread(on), () => changes(on).length)
)
choosing('a day to snooze until is not the one that slid under the resting pointer', [], 'Snooze until…', (on) =>
  onlyAimed(
    on,
    (at) => on.root.all('.menu button')[at]!,
    () => snoozes(on)
  )
)

for (const [label, pins] of [
  ['Pin as a new thread', [pin(1), pin(2), pin(3)]],
  ['Add to a thread', [pin(1), pin(2)]]
] as const)
  choosing(`"${label}" opens its choices only where the pointer was moved on it`, [...pins], null, (on) =>
    onlyAimed(
      on,
      (at) => on.button(at ? label : 'Snooze until…')!,
      () => on.root.all('.chooser').length
    )
  )

test(
  'an item is taken out of its thread only where the pointer was moved on its own button',
  inEnglish(() =>
    panel(
      four.slice(0, 3),
      [pin(1), ...[2, 3].map((number): ThreadChange => ({ do: 'add', thread: 't0-0', bot: BOT, number }))],
      async (on) => {
        await on.press('Edit thread Item 1')
        await onlyAimed(
          on,
          (at) => on.button(`Take Item ${at + 2} out of this thread`)!,
          () => changes(on).length
        )
      },
      {},
      {},
      { opened: 1 }
    )
  )
)

test(
  'the thread to replace is picked by a key wherever the pointer rests',
  inEnglish(() =>
    panel(
      four,
      [pin(1), pin(2), pin(3)],
      async (on) => {
        await on.press('Pin as a new thread')
        await on.settle(200)
        await on.rest(thread(on)(0))
        thread(on)(1).send('click', { detail: 0 })
        await on.settle(200)
        assert.equal(changes(on).length, 1)
      },
      {},
      {},
      { opened: 4 }
    )
  )
)

test(
  'an item its bot opened since is added or left out only where the pointer was moved on that button',
  inEnglish(() => {
    const stray = (number: number): BotItem => ask(number, { createdAt: LATER + number })
    return panel(
      [ask(1), stray(2), stray(3)],
      [pin(1)],
      async (on) => {
        const button = (at: number) => on.root.all('.stray-actions .nudge')[at]!
        assert.equal(on.root.all('.stray-actions .nudge').length, 4)
        for (const at of [0, 1]) {
          await on.rest(button(at))
          await on.pressAt(button(at + 2), { slid: true })
          assert.deepEqual(changes(on), [])
        }
        await on.pressAt(button(1))
        assert.equal(changes(on).length, 1)
      },
      {},
      {},
      { opened: 1 }
    )
  })
)

const listed = (check: (on: Panel, row: (at: number) => MountedNode) => Promise<void>) =>
  inEnglish(() =>
    panel(four, [], (on) => check(on, (at) => on.root.all('.pile-rows button.item')[at]!), {}, {}, { width: 1585 })
  )

test(
  'a row of the list that slid under the resting pointer is not opened, until the pointer moves',
  listed(async (on, row) => {
    await on.rest(row(0))
    await on.pressAt(row(1), { slid: true })
    assert.deepEqual(openKeys(on), [])
    await on.pressAt(row(1))
    assert.equal(openKeys(on).length, 1)
  })
)

test(
  'a row of the list still opens under the resting pointer once it asks something else, folds by a second press, and opens by a key',
  listed(async (on, row) => {
    await on.rest(row(0))
    await on.change(four.map((one) => (one.number === 1 ? ask(1, { questionId: 'q1b' }) : one)))
    await on.pressAt(row(0), { slid: true })
    assert.equal(openKeys(on).length, 1)
    await on.pressAt(row(0), { slid: true, count: 2 })
    assert.equal(openKeys(on).length, 0)
    row(1).send('click', { detail: 0 })
    await on.settle()
    assert.equal(openKeys(on).length, 1)
  })
)

test(
  'a turn of the wheel alone gives no reply: the pointer has to move on it',
  inEnglish(() =>
    panel(
      [ask(1)],
      [pin(1)],
      async (on) => {
        const reply = (at: number) => on.root.all('li.expanded .reply')[at]!
        await on.rest(reply(0))
        Object.assign(document, { elementFromPoint: () => reply(1) })
        void on.fire('document wheel', {})
        await on.fire('document scroll', {})
        await on.pressAt(reply(1), { slid: true })
        assert.equal(on.root.all('.pending').length, 0)
        assert.equal(on.root.all('[data-refused]').length, 1)
      },
      {},
      {},
      { opened: 1 }
    )
  )
)

test(
  'what the wheel brought under the pointer takes a press; what slid there after does not',
  listed(async (on, row) => {
    await on.rest(row(0))
    Object.assign(document, { elementFromPoint: () => row(1) })
    void on.fire('document wheel', {})
    await on.fire('document scroll', {})
    await on.pressAt(row(1), { slid: true })
    assert.equal(openKeys(on).length, 1)
    await on.settle(1_000)
    Object.assign(document, { elementFromPoint: () => row(2) })
    await on.fire('document scroll', {})
    const before = openKeys(on)
    await on.pressAt(row(2), { slid: true })
    assert.deepEqual(openKeys(on), before, 'the page scrolled by itself')
  })
)
