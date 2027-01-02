// A card that folds as it is answered, with words of one's own in it, and with the panel open twice: no word is lost,
// none comes back once it was sent, and what is kept is said where it can be seen.
import { assert, test } from 'orca/testing'
import type { Draft } from './drafts'
import type { MountedNode } from './mounted'
import {
  ask,
  BOT,
  inEnglish,
  isOpen,
  mouse,
  panel,
  repliesSent,
  replyIn,
  rowOf,
  undos,
  type Panel,
  type World
} from './whole-panel'

const LEAVES = 5_000
/** Longer than words of another panel count as not read yet. */
const READ = 1_500
const field = (root: MountedNode) => root.all('li.expanded .own')[0]
const inField = (root: MountedNode) => field(root)?.attributes.value
const said = (root: MountedNode) => root.all('.announce .said').map((one) => one.text)
const row = (root: MountedNode, number = 1) => root.querySelector(`button.item[data-key="${BOT}#${number}"]`)!
const stored = (on: Panel) => (on.stored.get('drafts') as Record<string, Draft> | undefined)?.[`${BOT}#1`]
const typedIn = (on: Panel) => Object.values(stored(on)?.typed ?? {}).filter((one) => one.trim())
const enter = async (on: Panel, root: MountedNode) => {
  const own = field(root)!
  own.focus()
  await on.key('Enter', own)
}
const alone = (check: (on: Panel) => Promise<void>, world: World = {}) =>
  inEnglish(() => panel([ask(1), ask(2)], [], check, {}, {}, { opened: 1, ...world }))
/** Two panels, the card open in both. */
const both = (
  check: (on: Panel, a: MountedNode, b: MountedNode, asleep: (is: boolean) => void) => Promise<void>,
  world: World = {}
) =>
  alone(async (on) => {
    const a = on.root.all('body')[0]!
    const { root: b, asleep } = await on.beside()
    if (!field(b)) row(b).press()
    await on.settle()
    await on.settle()
    await check(on, a, b, asleep)
  }, world)

const STAYS = 'What you wrote stays in the card, not sent.'
test(
  'words beside a choice are said first over the folded card, as it leaves and once it has, and stand in it when opened',
  alone(async (on) => {
    await on.type('Only the north bed')
    await mouse(on, replyIn(on, 'Yes'))
    assert.equal(isOpen(on), false)
    await on.pass(1_000)
    await on.pressAt(rowOf(on, 1))
    assert.match(on.root.all('.own-unsent')[0]?.text ?? '', /“Only the north bed”/, 'also as it leaves')
    await on.pressAt(rowOf(on, 1))
    assert.deepEqual(
      said(on.root).map((one) => one.startsWith(STAYS)),
      [true],
      said(on.root).join()
    )
    await on.settle(LEAVES)
    assert.deepEqual(
      said(on.root).map((one) => one.startsWith(STAYS)),
      [true],
      said(on.root).join()
    )
    assert.deepEqual(typedIn(on), ['Only the north bed'])
    await on.settle(2_000)
    await on.pressAt(rowOf(on, 1))
    assert.match(on.root.all('.own-unsent')[0]?.text ?? '', /“Only the north bed”/)
    assert.deepEqual(repliesSent(on.asked), [['Yes']])
  })
)
test(
  'an answer in words of one’s own says nothing of words that stay',
  alone(async (on) => {
    await on.type('Only the north bed')
    await enter(on, on.root)
    assert.equal(isOpen(on), false)
    assert.ok(!said(on.root).some((one) => one.includes('stays in the card')))
  })
)

const MEANWHILE: Record<string, { act?: (on: Panel, b: MountedNode) => Promise<void>; back: string }> = {
  'does nothing': { back: 'Only the north bed' },
  'writes on': { act: (on, b) => on.type('Only the north bed, twice', field(b)), back: 'Only the north bed, twice' },
  'clears them': { act: (on, b) => on.type('', field(b)), back: 'Only the north bed' }
}
for (const [what, { act, back }] of Object.entries(MEANWHILE))
  test(
    `Undo brings the card back with the words answered, also where another panel ${what}`,
    both(async (on, a, b, asleep) => {
      await on.type('Only the north bed', field(a))
      await on.settle(READ)
      // it has not heard of the answer yet as it writes
      asleep(true)
      assert.equal(inField(b), 'Only the north bed')
      await enter(on, a)
      assert.equal(a.all('li.expanded').length, 0)
      await act?.(on, b)
      asleep(false)
      undos(on)[0]!.press()
      await on.settle(500)
      assert.equal(inField(a), back)
      assert.equal(inField(b), back)
      await on.settle(READ)
      await enter(on, a)
      await on.settle(LEAVES)
      assert.deepEqual(repliesSent(on.asked), [[back]])
      assert.deepEqual(typedIn(on), [], 'none is back once they were sent')
    })
  )

test(
  'an answer on its way from another panel folds no card here, and its row says that it leaves, also as the bot asks anew',
  both(async (on, a, b) => {
    await on.type('Only the north bed', field(a))
    await on.settle(READ)
    await enter(on, a)
    assert.equal(b.all('li.expanded').length, 1, 'the card open there stays open')
    assert.match(row(b).text, /Bot: gets your answer/)
    assert.equal(b.all('.row-undo').length, 0, 'only where it was given it can be taken back')
    await on.change([ask(1, { question: 'And the gate?', questionId: 'q2' }), ask(2)])
    assert.ok(row(b).isConnected)
    assert.match(row(a).text, /Ask 1\?/)
    await on.settle(LEAVES)
    assert.equal(repliesSent(on.asked).length, 1)
  })
)

test(
  'an Enter just after words of another panel came in folds no card; a second later it does',
  both(async (on, a, b) => {
    await on.type('Only the north bed', field(b))
    await enter(on, a)
    assert.equal(a.all('li.expanded').length, 1)
    assert.equal(a.all('.row-undo').length, 0)
    await on.settle(READ)
    await enter(on, a)
    assert.equal(a.all('li.expanded').length, 0)
    await on.settle(LEAVES)
    assert.deepEqual(repliesSent(on.asked), [['Only the north bed']])
  })
)

test(
  'words of an answer that did not leave, as the panel closed, are in the card again',
  alone(async (on) => {
    await on.type('Only the north bed')
    await enter(on, on.root)
    await on.reopen()
    assert.match(rowOf(on, 1).text, /You: answer not sent/)
    await on.pressAt(rowOf(on, 1))
    assert.ok(on.root.all('li.expanded')[0]!.text.includes('Only the north bed'))
    await on.settle(LEAVES)
    assert.deepEqual(repliesSent(on.asked), [])
  })
)

const NOT_LEFT: Record<string, { world: World; then: (on: Panel) => Promise<unknown> }> = {
  'as the panel closed': { world: {}, then: (on) => on.reopen() },
  'as it was refused': { world: { refuses: () => 'Orca is busy' }, then: (on) => on.settle(LEAVES) }
}
for (const [why, { world, then }] of Object.entries(NOT_LEFT))
  test(
    `words beside a choice that did not leave, ${why}, are in the card with it`,
    alone(async (on) => {
      await on.type('Only the north bed')
      await mouse(on, replyIn(on, 'Yes'))
      await then(on)
      assert.match(rowOf(on, 1).text, /You: answer not sent/)
      await on.pressAt(rowOf(on, 1))
      assert.match(on.root.all('li.expanded .own-unsent')[0]?.text ?? '', /“Only the north bed”/)
      assert.deepEqual(typedIn(on), ['Only the north bed'])
    }, world)
  )
