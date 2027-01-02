// A press on the Undo of an answer that the panel did not take, as the button had just moved there: the answer waits for
// the next press, for a while.
import { assert, test } from 'orca/testing'
import { MountedNode } from './mounted'
import { answered, but, five, inList, reply, rowOf } from './on-rows'
import {
  inEnglish,
  isOpen,
  openFirst,
  panel,
  pickIn,
  pin,
  repliesSent,
  replyIn,
  three,
  THREE,
  words,
  type Panel
} from './whole-panel'

/** Longer than an answer takes to leave after the last press on its Undo. */
const LEAVES = 6_500
/** So many presses, one after the other, take longer than the four seconds. */
const MANY = 14
/** So many take longer than an answer is ever kept. */
const TOO_MANY = 70

const acts = (on: Panel, number: number, match: string) => rowOf(on, number).parentNode!.all(match)
const tick = (on: Panel, number: number) => acts(on, number, '.line-acts .send')[0]!
const undoOf = (on: Panel, number: number) => acts(on, number, '.row-undo')[0]!
const isMarked = (button: MountedNode) => button.matches('[data-refused]')
/** Presses what slid under the pointer, again and again while `isThere`. */
const pressesOn = async (on: Panel, find: () => MountedNode | undefined, times = MANY) => {
  for (let time = 0; time < times; time++) {
    const button = find()
    if (!button || button.matches('.gone')) return time
    await on.pressAt(button, { slid: true })
  }
  return times
}
const answers = async (on: Panel, number: number) => {
  await on.pressAt(tick(on, number))
  await on.rest(rowOf(on, 5))
}

test(
  'an answer stays while its Undo takes no press, says so, and leaves once after the last one',
  inList(async (on) => {
    await answers(on, 2)
    assert.equal(await pressesOn(on, () => undoOf(on, 2)), MANY)
    assert.ok(isMarked(undoOf(on, 2)), 'the press was refused')
    assert.deepEqual(answered(on), [])
    await on.settle(LEAVES)
    assert.deepEqual(answered(on), [2])
  })
)

test(
  'the press that is taken at last takes the answer back',
  inList(async (on) => {
    await answers(on, 2)
    await pressesOn(on, () => undoOf(on, 2))
    await on.pressAt(undoOf(on, 2))
    await on.settle(LEAVES)
    assert.deepEqual(answered(on), [])
    assert.ok(tick(on, 2), 'it can be given again')
  })
)

test(
  'an answer leaves in the end, once, however long its Undo is pressed',
  inList(async (on) => {
    await answers(on, 2)
    const pressed = await pressesOn(on, () => undoOf(on, 2), TOO_MANY)
    assert.ok(pressed > MANY && pressed < TOO_MANY, `${pressed} presses`)
    await on.settle(LEAVES)
    assert.deepEqual(answered(on), [2])
  })
)

test(
  'presses on the Undo of one answer do not keep another',
  inList(async (on) => {
    await on.pressAt(tick(on, 3))
    await answers(on, 2)
    await pressesOn(on, () => undoOf(on, 2))
    assert.deepEqual(answered(on), [3])
    await on.settle(LEAVES)
    assert.deepEqual(answered(on), [3, 2])
  })
)

test(
  'a refused press beside Undo keeps nothing',
  inList(async (on) => {
    await answers(on, 2)
    await pressesOn(on, () => tick(on, 4))
    assert.ok(isMarked(tick(on, 4)))
    assert.deepEqual(answered(on), [2])
  })
)

test(
  'the panel closed while an answer is kept sends nothing, and keeps the answer',
  inList(async (on) => {
    await answers(on, 2)
    await pressesOn(on, () => undoOf(on, 2))
    await on.reopen()
    await on.settle(LEAVES)
    assert.deepEqual(answered(on), [])
    assert.match(rowOf(on, 2).parentNode!.text, /not sent/)
  })
)

test(
  'another open panel says all the while that the answer is being sent',
  inList(async (on) => {
    const { root } = await on.beside()
    root.querySelector(`button.item[data-key="${rowOf(on, 2).attributes['data-key']}"]`)!.press()
    await on.settle()
    await answers(on, 2)
    for (let times = 0; times < 5; times++) {
      await pressesOn(on, () => undoOf(on, 2), 3)
      await on.pass(2_500)
      assert.match(root.text, /Sending…/)
      assert.ok(!root.all('.reply').some((one) => one.attributes.disabled !== 'true'), 'it can send nothing')
    }
    assert.deepEqual(answered(on), [])
  })
)

const several = (check: (on: Panel) => Promise<void>) =>
  inEnglish(() => panel([three()], [pin(1)], check, {}, {}, { details: () => ({ decisions: THREE }) }))

test(
  'so does the Undo in the bar of a card with several questions',
  several(async (on) => {
    await openFirst(on)
    await pickIn(on, 0, 'Yes')
    await pickIn(on, 2, 'Beans')
    await on.press('Send 2 of 3 answers')
    await openFirst(on)
    const undo = () => on.root.all('.send-bar .undo')[0]
    await on.rest(on.root.all('.qb')[0]!)
    assert.equal(await pressesOn(on, undo), MANY)
    assert.deepEqual(repliesSent(on.asked), [])
    assert.match(words(on.root, '.send-bar')[0]!, /leave/)
    await on.settle(LEAVES)
    assert.deepEqual(repliesSent(on.asked), [['Yes', 'Beans']])
  })
)

test(
  'so does the Undo in an open card',
  inList(async (on) => {
    await answers(on, 2)
    await on.pressAt(rowOf(on, 2))
    const undo = () => on.root.all('li.expanded .pending .take-back')[0]
    await on.rest(rowOf(on, 5))
    assert.equal(await pressesOn(on, undo), MANY)
    assert.deepEqual(answered(on), [])
    await on.settle(LEAVES)
    assert.deepEqual(answered(on), [2])
  })
)

test(
  'so does the Undo in the header, which stays there meanwhile',
  inList(async (on) => {
    const own = MountedNode.prototype.getBoundingClientRect
    await answers(on, 2)
    await on.press('Requests')
    const undo = () => on.root.all('.told .take-back')[0]
    assert.ok(undo())
    // it is under the pointer at each press, and was not just before
    let left = 0
    MountedNode.prototype.getBoundingClientRect = function (this: MountedNode) {
      if (this !== undo()) return own.call(this)
      return { ...own.call(this), left, right: left + 100, top: 0, bottom: 40, width: 100, height: 40 }
    }
    try {
      for (let time = 0; time < MANY; time++) {
        left = time % 2 ? 500 : 0
        await on.scrolls()
        const at = { clientX: left + 50, clientY: 20, target: undo()! }
        let isKept = false
        void on.fire('document pointermove', at)
        void on.fire('document pointerdown', at)
        void on.fire('document pointerup', at)
        void on.fire('document click', {
          ...at,
          detail: 1,
          defaultPrevented: false,
          preventDefault: () => (isKept = true),
          stopPropagation: () => {}
        })
        assert.ok(isKept, `press ${time + 1} was refused`)
        await on.settle()
        assert.ok(undo(), 'still there')
      }
      assert.deepEqual(answered(on), [])
      await on.settle(LEAVES)
      assert.deepEqual(answered(on), [2])
      assert.equal(undo(), undefined)
    } finally {
      MountedNode.prototype.getBoundingClientRect = own
    }
  })
)

test(
  'so does a press of a quick row of them, which began with the answer',
  inList(async (on) => {
    await on.pressAt(tick(on, 2))
    await on.pass(1_000)
    for (let count = 2; count < MANY; count++) await on.pressAt(undoOf(on, 2), { slid: true, count })
    assert.deepEqual(answered(on), [])
    await on.pressAt(undoOf(on, 2))
    await on.settle(LEAVES)
    assert.deepEqual(answered(on), [])
  })
)

test(
  'so does a key on it that came too soon after its bot asked something else',
  inList(async (on) => {
    await reply(on, 2)
    for (let time = 0; time < MANY; time++) {
      await on.change(but(five(), { 2: { questionId: `q${time}`, question: `And bed ${time}?` } }))
      const event = { key: 'Enter', target: undoOf(on, 2), preventDefault: () => {}, stopPropagation: () => {} }
      await on.fire('window keydown', event)
    }
    assert.deepEqual(answered(on), [])
  })
)

test(
  'the place of an answer that folded its card is guarded for as long as the answer can be taken back',
  inList(
    async (on) => {
      await on.pressAt(replyIn(on, 'No'))
      // the hand went away and came back
      await on.pass(1_000)
      await on.rest(rowOf(on, 5))
      assert.equal(await pressesOn(on, () => undoOf(on, 1)), MANY)
      await on.pass(5_000)
      await on.pressAt(rowOf(on, 2), { by: -44 })
      assert.equal(isOpen(on), false)
      assert.ok(isMarked(rowOf(on, 2)))
      await on.settle(LEAVES)
      await on.pass(1_000)
      await on.pressAt(rowOf(on, 2), { by: 6 })
      assert.equal(isOpen(on), true)
    },
    five(),
    { opened: 1 }
  )
)
