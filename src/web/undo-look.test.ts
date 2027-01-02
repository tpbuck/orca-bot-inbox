// Undo looks the same wherever it takes back an answer or a snooze; those of notes are in notes-card.test.ts.
import { assert, test } from 'orca/testing'
import type { MountedNode } from './mounted'
import {
  ask,
  BOT,
  inEnglish,
  mouse,
  opened,
  panel,
  pickIn,
  pin,
  replyIn,
  rowOf,
  THREE,
  three,
  type Panel
} from './whole-panel'

const LEAVES = 4_500
/** Later than a press is taken for one pressed twice. */
const A_MOMENT = 1_000

const named = ({ root }: Panel) => root.all('button').filter((one) => one.text.trim() === 'Undo')
const isFilled = (one: MountedNode) => one.matches('.take-back')
/** That so many are there, all filled. */
const undos = (here: Panel, count: number, where: string) => {
  assert.equal(named(here).length, count, where)
  assert.ok(named(here).every(isFilled), where)
}

for (const pinned of [false, true])
  test(
    `Undo is filled on the row of an answered item and in its card opened again, and what follows it is not${pinned ? ', pinned' : ''}`,
    opened(
      async (here) => {
        await mouse(here, replyIn(here, 'No'))
        undos(here, 1, 'on the row')
        await here.pass(A_MOMENT)
        await here.pressAt(rowOf(here, 1))
        undos(here, 1, 'in the card')
        await here.pressAt(rowOf(here, 1))
        await here.settle(LEAVES)
        assert.equal(here.root.all('.take-back').length, 0)
      },
      {},
      undefined,
      pinned
    )
  )

test(
  'Undo of several answers is filled',
  opened(
    async (here) => {
      await pickIn(here, 1, 'No')
      await mouse(here, here.root.all('.send-bar .send')[0]!)
      undos(here, 1, 'on the row')
      await here.pass(A_MOMENT)
      await here.pressAt(rowOf(here, 1))
      undos(here, 1, 'in the card')
    },
    { details: () => ({ decisions: THREE, moreDecisions: 0 }) },
    [three(), ask(2)]
  )
)

test(
  'Undo in the header is filled, of an answer out of sight and of a snooze',
  inEnglish(async () => {
    await panel(
      [ask(1), ask(2)],
      [pin(1), { do: 'add', thread: 't0-0', bot: BOT, number: 2 }],
      async (here) => {
        await mouse(here, replyIn(here, 'No'))
        await here.pressAt(here.root.all('.threads button.item')[0]!)
        here.root
          .all('.thread-items button')
          .find((one) => one.text.includes('Item 2'))!
          .press()
        await here.settle()
        undos(here, 1, 'of the answer')
        assert.ok(named(here)[0]!.closest('.told'))
      },
      {},
      {},
      { width: 1585, opened: 1 }
    )
    await opened(async (here) => {
      rowOf(here, 2).focus()
      await here.key('r')
      undos(here, 1, 'of the snooze')
      assert.ok(named(here)[0]!.closest('.told'))
    })()
  })
)
