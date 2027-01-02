// A card that folds by an answer brings its next row under the pointer. A second press there, because nothing seemed to
// happen, reaches nothing: neither a row nor its buttons, until the hand has gone elsewhere.
import { assert, test } from 'orca/testing'
import type { MountedNode } from './mounted'
import {
  BOT,
  four,
  inEnglish,
  isOpen,
  mouse,
  opened,
  openRow,
  type Panel,
  pin,
  repliesSent,
  replyIn,
  rowOf,
  undos
} from './whole-panel'

/** The time to take an answer back. */
const LEAVES = 4_500
/** Longer than a press too many is taken for the same one. */
const A_MOMENT = 1_000

const acts = (here: Panel, number: number, match = 'button') =>
  rowOf(here, number).parentNode!.all(`.line-acts ${match}`)
const marked = ({ root }: Panel) => root.all('[data-refused]')
/** Nothing came of a press but the answer before it. */
const didNothing = (here: Panel) => {
  assert.equal(isOpen(here), false)
  assert.ok(undos(here).length < 2)
  assert.equal(here.root.all('.threads button.item').length, 0)
  assert.ok(!here.asked.some(({ name }) => /^(?:item\.snooze|thread\.change)$/.test(name)))
}
for (const finger of [false, true])
  for (const [what, find] of [
    ['the check', (here: Panel) => acts(here, 2, '.send')[0]!],
    ['the pin', (here: Panel) => acts(here, 2).at(-1)!],
    ['the row itself', (here: Panel) => rowOf(here, 2)]
  ] as const)
    for (const by of what === 'the check' ? [2, 6, 20] : [6])
      test(
        `while an answer can be taken back, a second press ${by} px beside does nothing to ${what} of the next row, and shows it (${finger ? 'finger' : 'mouse'})`,
        opened(async (here) => {
          await here.pressAt(replyIn(here, 'No'), { finger })
          for (const [at, later] of [650, 850, 2_000].entries()) {
            await here.pass(later)
            await here.pressAt(find(here), { by: at % 2 ? -by : by, finger })
            didNothing(here)
            assert.ok(
              marked(here).length === 1 && marked(here)[0] === find(here),
              'the press shows that it did nothing'
            )
          }
          await here.settle(LEAVES)
          assert.deepEqual(repliesSent(here.asked), [['No']])
        })
      )

test(
  'a pointer that left and came back is kept from the next row only while the answer can be taken back',
  opened(async (here) => {
    await mouse(here, replyIn(here, 'No'))
    await here.pass(700)
    await here.rest(rowOf(here, 3))
    await here.pressAt(acts(here, 2, '.send')[0]!, { by: -50 })
    didNothing(here)
    await here.rest(rowOf(here, 3))
    assert.equal(marked(here).length, 0, 'the mark goes as the pointer moves on')
    await here.settle(LEAVES)
    await here.pass(4_000)
    await here.pressAt(acts(here, 2, '.send')[0]!, { by: -50 })
    await here.settle(LEAVES)
    assert.deepEqual(repliesSent(here.asked), [['No'], ['Yes']])
  })
)

test(
  'a pointer that never left is kept from the next row after that too, until it leaves or the wheel turns; a finger is not',
  inEnglish(async () => {
    for (const how of ['leaves', 'wheel', 'finger'] as const)
      await opened(async (here) => {
        const finger = how === 'finger'
        await here.pressAt(replyIn(here, 'No'), { finger })
        await here.settle(LEAVES)
        await here.pass(10_000)
        if (!finger) {
          await here.pressAt(rowOf(here, 2), { by: 20 })
          assert.equal(isOpen(here), false)
          if (how === 'wheel') await here.fire('document wheel', {})
          else await here.rest(rowOf(here, 3))
        }
        await here.pressAt(rowOf(here, 2), { by: { leaves: -50, wheel: 2, finger: 10 }[how], finger })
        assert.equal(openRow(here), `${BOT}#2`, how)
      })()
  })
)

test(
  'from 1,000 px Undo comes where the reply was: a second press there takes nothing back until the pointer has moved',
  inEnglish(async () => {
    for (const [by, isBack] of [
      [2, false],
      [8, true]
    ] as const)
      await opened(
        async (here) => {
          const undo = () => here.root.all('.side .take-back')[0]
          await mouse(here, replyIn(here, 'No'))
          await here.pressAt(undo()!, { by })
          assert.ok(undo(), 'too soon')
          await here.pass(A_MOMENT)
          await here.pressAt(undo()!, { by: isBack ? by : 1 })
          assert.equal(!undo(), isBack)
          assert.equal(openRow(here), `${BOT}#1`)
          await here.settle(LEAVES)
          assert.deepEqual(repliesSent(here.asked), isBack ? [] : [['No']])
        },
        { width: 1585 }
      )()
  })
)

test(
  'its own Undo takes a press the pointer went to, however near, and none it slid under',
  inEnglish(async () => {
    for (const [by, isBack] of [
      [2, false],
      [8, true]
    ] as const)
      await opened(async (here) => {
        await mouse(here, replyIn(here, 'No'))
        await here.pressAt(undos(here)[0]!, { by })
        assert.equal(isOpen(here), false, 'too soon')
        await here.pass(A_MOMENT)
        await here.pressAt(undos(here)[0]!, { by: isBack ? by : 1 })
        assert.equal(isOpen(here), isBack)
      })()
  })
)

test(
  'the Undo of another row is no place for a second press either',
  opened(async (here) => {
    await mouse(here, replyIn(here, 'No'))
    await here.pressAt(rowOf(here, 2))
    await mouse(here, replyIn(here, 'No'))
    await here.pass(A_MOMENT)
    const [first] = rowOf(here, 1).parentNode!.all('button.row-undo')
    await here.pressAt(first!, { by: 8 })
    await here.settle(LEAVES)
    assert.deepEqual(repliesSent(here.asked), [['No'], ['No']])
  })
)

test(
  'Undo pressed, another reply near it is given by the next press',
  opened(async (here) => {
    await mouse(here, replyIn(here, 'No'))
    await here.pressAt(undos(here)[0]!)
    await here.pass(A_MOMENT)
    await here.pressAt(replyIn(here, 'Yes'), { by: 8 })
    await here.settle(LEAVES)
    assert.deepEqual(repliesSent(here.asked), [['Yes']])
  })
)
