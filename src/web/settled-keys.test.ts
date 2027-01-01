// A key pressed just as what it acts on becomes another item or question does nothing, and shows it; a moment later,
// and after anything the person did themselves, it acts at once.
import { assert, test } from 'orca/testing'
import type { ItemDetail } from '../protocol'
import type { MountedNode } from './mounted'
import { ask, BOT, inEnglish, openFirst, panel, pin, REPLIES, repliesSent, wait, type Panel } from './whole-panel'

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
/** The key, as soon as the change is drawn on the row of the first thread. */
const justAfter = async (on: Panel, change: () => Promise<void>, press: () => Promise<void>) => {
  const about = () => `${row(on).attributes['data-key']} ${on.root.all('.detail')[0]?.attributes['data-asked']}`
  const before = about()
  const changing = change()
  while (about() === before) await new Promise<void>((done) => wait(done, 1))
  await press()
  await changing
}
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
    `${key.toUpperCase()} pressed just as a thread goes on to its next item does nothing to that one, and does a moment later`,
    goesOn(async (on, goOn) => {
      await justAfter(on, goOn, () => on.key(key, row(on)))
      assert.deepEqual(did(on), [])
      assert.equal(on.root.all('[data-key-refused]').length, 1, 'it shows that the key was not taken')
      await on.settle(A_MOMENT)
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

test(
  'a key that acts on nothing that changed is never kept: J, and letters typed in a field',
  goesOn(async (on, goOn) => {
    await goOn()
    const from = document.activeElement as unknown as MountedNode
    await on.key('j', from)
    assert.ok((document.activeElement as unknown as MountedNode) === row(on))
    const field = on.root.all('.items-list select')[0]!
    await goOn()
    let heard = false
    field.addEventListener('keydown', () => (heard = true))
    await on.key('r', field)
    assert.ok(heard)
  })
)
