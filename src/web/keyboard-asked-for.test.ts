// An item the person asked for takes keys at once. One that came under the keyboard by itself, in the list or as a
// pinned thread went on, takes none until the person goes on from there, and a key it did not take is explained.
import { assert, test } from 'orca/testing'
import { t } from '../i18n'
import { inLanguage } from '../test-fixtures'
import type { BotItem } from '../protocol'
import {
  A_MOMENT,
  but,
  five,
  focused,
  go,
  goTo,
  HOUR,
  inList,
  LEAVES,
  on,
  reply,
  rowOf,
  SAID,
  working
} from './on-rows'
import { BOT, inEnglish, NOW, panel, pin, wait, words, type Panel } from './whole-panel'

const without = (...gone: number[]) => five().filter(({ number }) => !gone.includes(number))
/** What was done to which item. */
const did = ({ asked }: Panel) =>
  asked
    .filter(({ name }) => ['item.snooze', 'item.answer', 'chat.open'].includes(name))
    .map(({ name, input }) => `${name} ${(input as { number: number }).number}`)
/** A key on what has the keyboard, and the click a browser makes of Enter there; whether the key was kept from it. */
const act = async (here: Panel, key: string) => {
  const target = focused()
  let kept = true
  target.addEventListener('keydown', () => (kept = false))
  const pressing = here.key(key, target)
  if (!kept && key === 'Enter') target.send('click', { detail: 0 })
  await pressing
  await here.settle(200)
  return kept
}
const refusals = ({ root }: Panel) => root.all('[data-key-refused]').length
const heard = ({ root }: Panel) => words(root, '.keyboard-went').join()
/** What the header says in sight. */
const said = ({ root }: Panel) => words(root, '.told .announce')
const isOpen = ({ root }: Panel) => root.all('li.expanded').length > 0

/** A pinned thread of 1, 2 and 3, with the keyboard on its row, which is about 1; 4 and 5 are in the list. */
const inThread = (check: (here: Panel) => Promise<void>, width = 1585, items: BotItem[] = five()) =>
  inEnglish(() =>
    panel(
      items,
      [pin(1), ...[2, 3].map((number) => ({ do: 'add' as const, thread: 't0-0', bot: BOT, number }))],
      async (here) => {
        await goTo(here, 1)
        await check(here)
      },
      {},
      {},
      // as the worker's answer does, this comes after the key has been dealt with
      { width, snoozesTake: () => new Promise((done) => wait(done, 1)) }
    )
  )
const lineOf = ({ root }: Panel, number: number) =>
  root.all('.thread-items .item-link').find((one) => one.text.includes(`Item ${number}`))!
const open = async (here: Panel) => {
  await here.key('ArrowRight')
  await here.settle(A_MOMENT)
}

for (const width of [380, 1585])
  for (const by of ['mouse', 'Enter'])
    test(
      `an item of a thread opened by ${by} on its line takes keys at once (${width} px)`,
      inThread(async (here) => {
        await open(here)
        const line = lineOf(here, 2)
        if (by === 'mouse') {
          await here.fire('window pointerdown', { target: line })
          line.focus()
          line.send('click', { detail: 1 })
          await here.settle(200)
        } else {
          line.focus()
          await act(here, 'Enter')
        }
        await here.settle(A_MOMENT)
        assert.equal(on(), 2)
        assert.deepEqual([heard(here), said(here)], ['', []])
        assert.equal(await act(here, 'r'), false)
        assert.deepEqual(did(here), ['item.snooze 2'])
      }, width)
    )

test(
  'so does a digit: it answers the item that was opened from its line',
  inThread(async (here) => {
    await open(here)
    lineOf(here, 2).focus()
    await act(here, 'Enter')
    await here.settle(A_MOMENT)
    await act(here, '1')
    await here.settle(LEAVES)
    assert.deepEqual(did(here), ['item.answer 2'])
  })
)

for (const unfold of [true, false])
  test(
    `an item asked for from elsewhere takes keys at once${unfold ? '' : ', only brought into view too'}`,
    inList(async (here) => {
      await goTo(here, 2)
      await here.fire('item.focus', { bot: BOT, number: 4, unfold })
      await here.settle(A_MOMENT)
      assert.equal(on(), 4)
      assert.equal(heard(here), '')
      await act(here, 'r')
      assert.deepEqual(did(here), ['item.snooze 4'])
    })
  )

test(
  'an item asked for that the panel had given the keyboard to takes keys from then on',
  inList(async (here) => {
    await goTo(here, 2)
    await here.change(without(2))
    await here.settle(A_MOMENT)
    await act(here, 'r')
    assert.equal(said(here).length, 1)
    await here.fire('item.focus', { bot: BOT, number: 3, unfold: false })
    await here.settle(A_MOMENT)
    assert.deepEqual([heard(here), said(here), refusals(here)], ['', [], 0])
    await act(here, 'r')
    assert.deepEqual(did(here), ['item.snooze 3'])
  })
)

/** What makes a thread go on from 1 to 2 by itself, and what was done to 1 by then. */
const goesOn: Record<string, { how: (here: Panel) => Promise<void>; done?: string[]; inRow?: true }> = {
  'its item closed': { how: (here) => here.change(without(1)) },
  'its item closed while its card was open': {
    how: async (here) => {
      await open(here)
      await here.change(without(1))
    },
    inRow: true
  },
  'the bot of its item works': { how: (here) => here.change(but(five(), { 1: working })) },
  'the person answered its item, and the answer left': {
    how: async (here) => {
      await open(here)
      await act(here, '1')
      await here.settle(LEAVES)
      await here.change(but(five(), { 1: working }))
      if (isOpen(here)) await here.change(without(1))
      await here.settle(SAID)
    },
    done: ['item.answer 1'],
    inRow: true
  },
  'the person snoozed its item': { how: async (here) => void (await act(here, 'r')), done: ['item.snooze 1'] }
}
for (const [why, { how, done = [], inRow = false }] of Object.entries(goesOn))
  // an item that was open at the right stays there, and the keyboard with it
  for (const width of inRow ? [380, 999] : [380, 1585])
    test(
      `a thread that went on to its next item takes no key there until the person goes on: ${why} (${width} px)`,
      inThread(async (here) => {
        await how(here)
        await here.settle(A_MOMENT * 3)
        assert.equal(on(), 2)
        assert.match(heard(here), /The keyboard is now on 2, Item 2\.$/)
        for (const key of ['r', 'Enter', '1', 'ArrowRight', '1'])
          assert.equal(await act(here, key), true, `${key} is kept`)
        assert.deepEqual(did(here), done)
        assert.equal(isOpen(here), false)
        assert.equal(refusals(here), 1)
        await act(here, 'ArrowLeft')
        assert.deepEqual(
          [heard(here), said(here).filter((one) => /before you answer/.test(one)), refusals(here)],
          ['', [], 0]
        )
        await act(here, 'r')
        assert.deepEqual(did(here), [...done, 'item.snooze 2'])
      }, width)
    )

test(
  'a thread whose card the person folds goes back to its first item, which takes keys at once',
  inThread(async (here) => {
    await open(here)
    lineOf(here, 2).focus()
    await act(here, 'Enter')
    await here.settle(A_MOMENT)
    await act(here, 'Enter')
    assert.equal(on(), 1)
    assert.equal(heard(here), '')
    await act(here, 'r')
    assert.deepEqual(did(here), ['item.snooze 1'])
  }, 999)
)

/** Every way to fold the card of a thread by hand: a press on the button, or Enter on it, or a key. */
const FOLDS: [string, number, (here: Panel) => Promise<void>][] = (
  [
    ['the Fold button', 380, ({ root }: Panel) => root.all('.thread .act').find((one) => one.text.trim() === 'Fold')],
    ['the name of the thread', 999, ({ root }: Panel) => root.all('.thread .thread-name')[0]]
  ] as const
)
  .flatMap(([what, width, find]): [string, number, (here: Panel) => Promise<void>][] => [
    [
      `a press on ${what}`,
      width,
      async (here) => {
        const button = find(here)!
        await here.fire('window pointerdown', { target: button })
        button.focus()
        button.send('click', { detail: 1 })
        // the row it gives the keyboard to waits for a moment, as any row does
        await here.settle(A_MOMENT)
      }
    ],
    [
      `Enter on ${what}`,
      width,
      async (here) => {
        find(here)!.focus()
        await act(here, 'Enter')
      }
    ]
  ])
  .concat(
    ['ArrowLeft', 'Escape', 'Enter'].map((key) => [
      `${key} on the row`,
      999,
      async (here) => void (await act(here, key))
    ])
  )
  .concat([
    [
      'Escape in the item at the right, and once more on its row',
      1585,
      async (here) => {
        await act(here, 'Escape')
        await act(here, 'Escape')
      }
    ]
  ])
for (const [way, width, fold] of FOLDS) {
  test(
    `a thread folded by ${way} that shows the item it was opened from takes keys at once`,
    inThread(async (here) => {
      await open(here)
      lineOf(here, 2).focus()
      await act(here, 'Enter')
      await here.settle(A_MOMENT)
      assert.equal(on(), 2)
      await fold(here)
      assert.deepEqual([isOpen(here), on(), heard(here)], [false, 1, ''])
      assert.equal(await act(here, 'r'), false)
      assert.deepEqual([did(here), said(here).filter((one) => /before you answer/.test(one))], [['item.snooze 1'], []])
    }, width)
  )
  for (const [what, changed] of [
    ['went to work', working],
    ['was snoozed elsewhere', { snoozedUntil: NOW + HOUR * 24 }]
  ] as const)
    test(
      `a thread folded by ${way} whose item ${what} shows another one, which takes no key`,
      inThread(async (here) => {
        await open(here)
        await here.change(but(five(), { 1: changed }))
        assert.equal(on(), 1, 'its card stays')
        await fold(here)
        assert.deepEqual([isOpen(here), on()], [false, 2])
        for (const late of [0, A_MOMENT * 2]) {
          await here.settle(late)
          assert.equal(await act(here, 'r'), true)
        }
        assert.deepEqual(
          [did(here), said(here)],
          [[], ['You are on 2 now, not on 1: press J, Tab or click before you answer.']]
        )
        await act(here, 'ArrowLeft')
        assert.equal(await act(here, 'r'), false)
        assert.deepEqual(did(here), ['item.snooze 2'])
      }, width)
    )
}

test(
  'the sentence waits while the header says of an answer that it was not sent, and never stands before another notice',
  inList(
    async (here) => {
      await goTo(here, 2)
      await reply(here, 2)
      await here.settle(LEAVES)
      const notSent = said(here)
      assert.equal(notSent.length, 1)
      assert.match(notSent[0]!, /not sent: the NAS is away/)
      await go(here, 'j')
      await here.change(without(3))
      assert.equal(await act(here, 'r'), true)
      assert.deepEqual(said(here), notSent)
      await here.settle(SAID)
      assert.deepEqual(said(here), ['3 was closed. You are on 4 now: press J, Tab or click before you answer.'])
    },
    five(),
    { refuses: () => 'the NAS is away' }
  )
)

test(
  'a key that was not taken is explained in the header, once it was pressed and until the person goes on',
  inList(async (here) => {
    await goTo(here, 2)
    await here.change(without(2))
    await here.settle(A_MOMENT)
    assert.deepEqual(said(here), [])
    for (const key of ['r', '1']) {
      await act(here, key)
      assert.deepEqual(said(here), ['2 was closed. You are on 3 now: press J, Tab or click before you answer.'])
    }
    await here.settle(SAID * 2)
    assert.equal(said(here).length, 1, 'it stays')
    // that one closes too: nothing was refused on the next one yet
    await here.change(without(2, 3))
    assert.deepEqual(said(here), [])
    await act(here, 'Enter')
    assert.deepEqual(said(here), ['3 was closed. You are on 4 now: press J, Tab or click before you answer.'])
    await go(here, 'j')
    await here.settle(200)
    assert.deepEqual(said(here), [])
  })
)

test(
  'the item that was left is not said to be closed when it was not, and a press ends the sentence too',
  inThread(async (here) => {
    await here.change(but(five(), { 1: working }))
    await here.settle(A_MOMENT)
    await act(here, 'r')
    assert.deepEqual(said(here), ['You are on 2 now, not on 1: press J, Tab or click before you answer.'])
    await here.fire('window pointerdown', { target: here.root })
    await here.settle(200)
    assert.deepEqual(said(here), [])
  })
)

test(
  'the sentence leaves an Undo in the header where it is',
  inList(async (here) => {
    await goTo(here, 2)
    await act(here, 'r')
    const undo = () => here.root.all('.told .announce').find((one) => one.all('button').length)
    const before = undo()?.style.cssText?.split(';')[0]
    assert.ok(before)
    await go(here, 'j')
    await here.change(but(five(), { 2: { snoozedUntil: NOW + HOUR * 24 } }).filter(({ number }) => number !== 3))
    assert.equal(on(), 4)
    await act(here, 'r')
    assert.equal(said(here).length, 2)
    assert.equal(undo()?.style.cssText?.split(';')[0], before)
  })
)

test(
  'the last item of the list that closes takes the sentence with it',
  inList(
    async (here) => {
      await goTo(here, 1)
      await here.change(five().slice(1, 2))
      await act(here, 'r')
      assert.equal(said(here).length, 1)
      await here.change([])
      assert.deepEqual([heard(here), said(here)], ['', []])
    },
    five().slice(0, 2)
  )
)

test('the sentence is there in French and Korean', async () => {
  for (const [language, closed, went] of [
    ['fr', /^402 est close\. Tu .*403.*J.*Tab/, /^Tu .*403.*402.*J.*Tab/],
    ['ko', /^402.*403.*J.*Tab/, /403.*402.*J.*Tab|402.*403.*J.*Tab/]
  ] as const) {
    let told: string[] = []
    await inLanguage(
      language,
      () => void (told = [t().told.keyKept('402', '403', true), t().told.keyKept('402', '403', false)])
    )
    assert.match(told[0]!, closed)
    assert.match(told[1]!, went)
  }
})
