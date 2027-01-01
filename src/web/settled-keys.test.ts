// A key pressed just as what it acts on becomes another item or question does nothing, and shows it. For a question that
// lasts a moment, for an item until the person goes on, and after anything they did themselves it acts at once.
import { assert, test } from 'orca/testing'
import type { ItemDetail } from '../protocol'
import { elementAt, type MountedNode } from './mounted'
import {
  ask,
  BOT,
  inEnglish,
  openFirst,
  panel,
  pin,
  REPLIES,
  repliesSent,
  THREE,
  three,
  wait,
  words,
  type Panel
} from './whole-panel'

const LEAVES = 6_000
/** Longer than a key waits after a change. */
const A_MOMENT = 1_000
const did = ({ asked }: Panel) =>
  asked
    .filter(({ name }) => ['item.snooze', 'chat.open'].includes(name))
    .map(
      ({ name, input }) =>
        `${name} ${(input as { number?: number; chatId?: string }).number ?? (input as { chatId: string }).chatId}`
    )
const row = ({ root }: Panel, at = 0) => root.all('.threads button.item')[at]!
const isOpen = ({ root }: Panel) => root.all('li.expanded').length > 0
/** The keyboard goes there, as the page hears it. */
const goTo = async (on: Panel, element: MountedNode) => {
  element.focus()
  await on.fire('document focusin', {})
  await on.settle(A_MOMENT)
}
/** Waits until it is so, as often as the page draws. */
const until = async (isSo: () => boolean, what: string) => {
  for (let ms = 0; !isSo(); ms++) {
    assert.ok(ms < 2_000, what)
    await new Promise<void>((done) => wait(done, 1))
  }
}
/** The key, as soon as the change is drawn on the row of the first thread. */
const justAfter = async <T>(on: Panel, change: () => Promise<unknown>, press: () => Promise<T>): Promise<T> => {
  const about = () => `${row(on).attributes['data-key']} ${on.root.all('.detail')[0]?.attributes['data-asked']}`
  const before = about()
  const changing = change()
  await until(() => about() !== before, 'the card changes')
  const pressed = await press()
  await changing
  return pressed
}
const focused = () => document.activeElement as unknown as MountedNode | null
const refusals = ({ root }: Panel) => root.all('[data-key-refused]').length
/**
 * The key on what has the keyboard, and the click a browser makes of Enter on a button unless the key was kept from it;
 * whether the row showed that it was not taken.
 */
const strike = async (on: Panel, key: string, repeat = false): Promise<boolean> => {
  const target = focused() ?? on.root.all('body')[0]!
  let kept = true
  // a field hears its own keys
  if (target.localName === 'button') target.addEventListener('keydown', () => (kept = false))
  const pressing = on.key(key, target, repeat)
  const isShown = refusals(on) === 1
  if (!kept && (key === 'Enter' || key === ' ')) target.send('click', { detail: 0 })
  await pressing
  return isShown
}
/** The key twice, the second as soon as the first has changed the card and moved the keyboard to `to`. */
const twice = (on: Panel, key: string, to: () => MountedNode, held = false) =>
  justAfter(
    on,
    () => strike(on, key),
    async () => {
      await until(() => focused() === to(), 'the keyboard goes on')
      return strike(on, key, held)
    }
  )
const working = { status: 'in_progress' as const, question: null, questionId: null, quickReply: null }
const chat = (number: number) => ({ chatId: `chat-${number}` })

/** A thread of two items whose line is about the first, until that one's bot goes on and the second asks. */
const goesOn = (check: (on: Panel, goOn: () => Promise<void>) => Promise<void>) =>
  inEnglish(() =>
    panel(
      [ask(1, chat(1)), ask(2, { ...working, ...chat(2) })],
      [pin(1), { do: 'add', thread: 't0-0', bot: BOT, number: 2 }],
      async (on) => {
        await goTo(on, row(on))
        await check(on, () => on.change([ask(1, { ...working, ...chat(1) }), ask(2, chat(2))]))
      }
    )
  )

for (const [key, acts] of [
  ['r', 'item.snooze 2'],
  ['c', 'chat.open chat-2']
] as const)
  test(
    `${key.toUpperCase()} pressed just as a thread goes on to its next item does nothing to that one, and does once the person goes on`,
    goesOn(async (on, goOn) => {
      await justAfter(on, goOn, () => on.key(key, row(on)))
      assert.deepEqual(did(on), [])
      assert.equal(on.root.all('[data-key-refused]').length, 1, 'it shows that the key was not taken')
      await on.settle(A_MOMENT)
      await on.key(key, row(on))
      assert.deepEqual(did(on), [], 'however late')
      await on.key('ArrowLeft', row(on))
      assert.equal(on.root.all('[data-key-refused]').length, 0)
      await on.key(key, row(on))
      assert.deepEqual(did(on), [acts])
    })
  )

for (const key of ['Enter', ' ', 'ArrowRight'])
  test(
    `"${key}" on the line of a thread does not open the item it has just gone on to`,
    goesOn(async (on, goOn) => {
      // the press a browser makes of Enter on a button, unless the key was kept from it
      const press = async () => {
        let kept = true
        const target = row(on)
        target.addEventListener('keydown', () => (kept = false))
        await on.key(key, target)
        if (!kept && key !== 'ArrowRight') target.send('click', { detail: 0 })
        await on.settle()
      }
      await justAfter(on, goOn, press)
      assert.equal(isOpen(on), false)
      await on.settle(A_MOMENT)
      await press()
      assert.equal(isOpen(on), false, 'however late')
      await on.key('ArrowLeft', row(on))
      await press()
      assert.equal(isOpen(on), true)
    })
  )

test(
  'a digit pressed just as the question is replaced answers neither, and answers the new one a moment later',
  inEnglish(() => {
    let decisions: ItemDetail['decisions'] = [{ question: 'Green?', replies: REPLIES }]
    return panel(
      [ask(1)],
      [pin(1)],
      async (on) => {
        const body = on.root.all('body')[0]!
        for (const from of [() => row(on), () => body]) {
          await openFirst(on)
          await goTo(on, from())
          const before = repliesSent(on.asked).length
          decisions = [{ question: `Red ${before}?`, replies: REPLIES }]
          const change = () => on.change([ask(1, { questionId: `q1-${before}`, activityAt: Date.now() })])
          await justAfter(on, change, () => on.key('1', from()))
          await on.settle(LEAVES)
          assert.equal(repliesSent(on.asked).length, before)
          await on.key('1', from())
          await on.settle(LEAVES)
          assert.equal(repliesSent(on.asked).length, before + 1)
        }
      },
      {},
      {},
      { details: () => ({ decisions }) }
    )
  })
)

test(
  'keys pressed one after another act at once: to another row, to open it, and to answer what it asks',
  inEnglish(() =>
    panel([ask(1, chat(1)), ask(2, chat(2)), ask(3, chat(3))], [pin(1), pin(2)], async (on) => {
      row(on).focus()
      await on.pass(0)
      await on.key('j')
      await on.pass(0)
      await on.key('c')
      await on.key('ArrowRight')
      await on.key('1')
      await on.settle(LEAVES)
      assert.deepEqual([did(on), repliesSent(on.asked)], [['chat.open chat-2'], [['Yes']]])
    })
  )
)

for (const key of ['j', 'k', 'Escape', 'Tab'])
  test(
    `${key} is heard even as what the keyboard is on has just changed`,
    goesOn(async (on, goOn) => {
      let heard = false
      row(on).addEventListener('keydown', () => (heard = true))
      await justAfter(on, goOn, () => on.key(key, row(on)))
      assert.ok(heard)
      assert.equal(refusals(on), 0)
    })
  )

/** The keyboard goes from what is taken out of the page, as in a browser. */
const asInBrowser = () => {
  let on: MountedNode | null = null
  Object.defineProperty(document, 'activeElement', {
    get: () => (on?.isConnected ? on : null),
    set: (to: MountedNode | null) => (on = to)
  })
}
/** The first item's card open, its bot asking `next` once `asksNext` is called. */
const replaced = (
  next: ItemDetail['decisions'],
  check: (on: Panel, asksNext: () => Promise<void>) => Promise<void>,
  first: ItemDetail['decisions'] = [{ question: 'Green?', replies: REPLIES }]
) =>
  inEnglish(() => {
    let decisions = first
    return panel(
      [first.length > 1 ? three() : ask(1)],
      [pin(1)],
      async (on) => {
        asInBrowser()
        await openFirst(on)
        await check(on, () => {
          decisions = next
          return on.change([ask(1, { questionId: 'q1b', activityAt: Date.now() })])
        })
      },
      {},
      {},
      { details: () => ({ decisions }) }
    )
  })
const RED: ItemDetail['decisions'] = [{ question: 'Red?', replies: REPLIES }]
const OTHERWISE: ItemDetail['decisions'] = [
  { question: 'Green?', replies: ['Bury it', 'Keep it'].map((label) => ({ label, recommended: label === 'Bury it' })) }
]
const reply = ({ root }: Panel, at = 0) => root.all('li.expanded button.reply')[at]!

for (const [next, what, keys] of [
  [RED, 'another question', ['1', '2']],
  [OTHERWISE, 'the same question with other replies', ['1', 'Enter', ' ']]
] as const)
  for (const key of keys)
    test(
      `with the keyboard on a reply, "${key}" gives none to ${what} that has just come, and does a moment later`,
      replaced(next, async (on, asksNext) => {
        await goTo(on, reply(on))
        const isKept = await justAfter(on, asksNext, () => strike(on, key))
        assert.ok(isKept)
        await on.settle(LEAVES)
        assert.deepEqual(repliesSent(on.asked), [])
        await goTo(on, reply(on))
        await strike(on, key)
        await on.settle(LEAVES)
        assert.equal(repliesSent(on.asked).length, 1)
      })
    )

test(
  'a digit gives no reply that has just come to a question which the board says is the same',
  inEnglish(() => {
    let decisions: ItemDetail['decisions'] = [{ question: 'Green?', replies: REPLIES }]
    return panel(
      [ask(1)],
      [pin(1)],
      async (on) => {
        await openFirst(on)
        await goTo(on, row(on))
        decisions = OTHERWISE
        const isKept = await justAfter(
          on,
          () => on.press('Refresh'),
          () => strike(on, '1')
        )
        assert.ok(isKept)
        await on.settle(LEAVES)
        assert.deepEqual(repliesSent(on.asked), [])
      },
      {},
      {},
      { details: () => ({ decisions }) }
    )
  })
)

test(
  'with the keyboard on a reply of several questions, a digit picks none of the ones that have just come',
  replaced(
    THREE.map(({ question, ...rest }) => ({ ...rest, question: `${question} Now?` })),
    async (on, asksNext) => {
      await goTo(on, on.root.all('.qb')[1]!.all('.reply')[0]!)
      const isKept = await justAfter(on, asksNext, () => strike(on, '1'))
      assert.ok(isKept)
      assert.equal(on.root.all('.qb.picked').length, 0)
    },
    THREE
  )
)

/** What the page is told of Space let go: a browser makes its click of that, unless it is kept from it. */
const letGo = async (on: Panel) => {
  let kept = false
  await on.fire('window keyup', {
    key: ' ',
    target: focused(),
    preventDefault: () => (kept = true),
    stopPropagation: () => {}
  })
  return kept
}
test(
  'Space pressed before a change and let go after it presses nothing',
  replaced(OTHERWISE, async (on, asksNext) => {
    await goTo(on, reply(on))
    await on.key(' ')
    await asksNext()
    await on.settle(A_MOMENT)
    assert.ok(await letGo(on), 'however long it was held')
    await on.key(' ')
    assert.equal(await letGo(on), false)
  })
)

const field = ({ root }: Panel) => root.all('li.expanded .own')[0]!
/** The cursor in the empty field of a question that its bot then replaced. */
const inField = async (on: Panel, asksNext: () => Promise<void>) => {
  await goTo(on, field(on))
  await asksNext()
  await on.settle(A_MOMENT)
  assert.equal(on.root.all('.replaced').length, 1)
}
const asksNow = ({ root }: Panel) => words(root, '.ask-block .q')[0]

for (const held of [false, true])
  test(
    `Enter ${held ? 'held' : 'pressed twice'} in the field shows the new question and gives it no reply`,
    replaced(RED, async (on, asksNext) => {
      await inField(on, asksNext)
      const isKept = await twice(on, 'Enter', () => reply(on), held)
      assert.equal(asksNow(on), 'Red?')
      assert.ok(isKept)
      await on.settle(A_MOMENT)
      // held for longer than any key waits
      if (held) await strike(on, 'Enter', true)
      await on.settle(LEAVES)
      assert.deepEqual(repliesSent(on.asked), [])
      await strike(on, 'Enter')
      await on.settle(LEAVES)
      assert.deepEqual(repliesSent(on.asked), [['Yes']])
    })
  )

test(
  'Enter held for longer than any key waits does not send words to a new question that has only a field',
  replaced([{ question: 'Which red?', replies: [] }], async (on, asksNext) => {
    await inField(on, asksNext)
    await on.type('After the rain', field(on))
    await twice(on, 'Enter', () => field(on), true)
    await on.settle(A_MOMENT)
    await strike(on, 'Enter', true)
    await on.settle(LEAVES)
    assert.equal(asksNow(on), 'Which red?')
    assert.deepEqual(repliesSent(on.asked), [])
  })
)

test(
  'Enter pressed twice does not send words to a new question that has only a field',
  replaced([{ question: 'Which red?', replies: [] }], async (on, asksNext) => {
    await inField(on, asksNext)
    await on.type('After the rain', field(on))
    const isKept = await twice(on, 'Enter', () => field(on))
    assert.equal(asksNow(on), 'Which red?')
    assert.ok(isKept)
    await on.settle(LEAVES)
    assert.deepEqual(repliesSent(on.asked), [])
    await strike(on, 'Enter')
    await on.settle(LEAVES)
    assert.deepEqual(repliesSent(on.asked), [['After the rain']])
  })
)

test(
  'a digit pressed twice on a replaced question shows the new one and gives it no reply',
  replaced(RED, async (on, asksNext) => {
    await inField(on, asksNext)
    await goTo(on, reply(on))
    const isKept = await twice(on, '1', () => reply(on))
    assert.equal(asksNow(on), 'Red?')
    assert.ok(isKept)
    await on.settle(LEAVES)
    assert.deepEqual(repliesSent(on.asked), [])
  })
)

test(
  'once the pointer pressed "Show the new questions" a digit answers at once',
  replaced(RED, async (on, asksNext) => {
    await inField(on, asksNext)
    await on.pressAt(on.button('Show the new questions')!)
    Object.assign(document, { elementFromPoint: elementAt })
    await strike(on, '2')
    await on.settle(LEAVES)
    assert.deepEqual(repliesSent(on.asked), [['No']])
  })
)

test(
  'what is typed in a field is never kept from it',
  replaced([{ question: 'Green?', replies: REPLIES }], async (on, asksNext) => {
    await goTo(on, field(on))
    const heard: string[] = []
    field(on).addEventListener('keydown', (({ key }: KeyboardEvent) => heard.push(key)) as never)
    await justAfter(on, asksNext, async () => {
      for (const key of ['r', '1', ' ']) await on.key(key, field(on))
    })
    assert.deepEqual(heard, ['r', '1', ' '])
    assert.equal(refusals(on), 0)
  })
)
