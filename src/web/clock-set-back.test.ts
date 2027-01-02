// The computer's clock set back while the panel is open: what is typed after is as new as ever.
import { assert, test } from 'orca/testing'
import type { Draft } from './drafts'
import type { MountedNode } from './mounted'
import { ask, BOT, inEnglish, panel, repliesSent, type Panel } from './whole-panel'

const LEAVES = 5_000
const BACK = { '5 s': 5_000, 'an hour': 3_600_000 }
const field = (root: MountedNode) => root.all('.own')[0]!
const inField = (root: MountedNode) => field(root).attributes.value ?? ''
const stored = (on: Panel) =>
  Object.values((on.stored.get('drafts') as Record<string, Draft> | undefined)?.[`${BOT}#1`]?.typed ?? {})
/** One letter after the other, each seen in the field before the next is typed. */
const typeIn = async (on: Panel, root: MountedNode, words: string) => {
  for (const letter of words) await on.type(inField(root) + letter, field(root))
}
const askedAnew = (at: number) =>
  ask(1, {
    question: 'And the gate?',
    questionId: 'q2',
    activityAt: at,
    yourAnswer: { at, asked: 'q1', answers: [{ question: 'Ask 1?', reply: 'By the pond' }], noReply: false }
  })
const open = async (on: Panel, root: MountedNode) => {
  const row = root.querySelector(`button.item[data-key="${BOT}#1"]`)!
  if (row.attributes['aria-expanded'] !== 'true') row.press()
  await on.settle()
  await on.settle()
}

for (const [howFar, ms] of Object.entries(BACK))
  for (const panels of ['one panel', 'two panels'])
    for (const [what, clears] of [
      ['cleared', true],
      ['sent, and the bot asks something new', false]
    ] as const)
      test(
        `words typed after others were ${what} are kept with the clock set back by ${howFar}, in ${panels}`,
        inEnglish(() =>
          panel(
            [ask(1)],
            [],
            async (on) => {
              const b = panels === 'two panels' ? (await on.beside()).root : null
              if (b) await open(on, b)
              await on.type('By the pond')
              if (clears) {
                await on.pass(-ms)
                await on.type('')
              } else {
                await on.press('Use this answer')
                await on.settle(LEAVES)
                const at = Date.now()
                await on.pass(-ms)
                await on.change([askedAnew(at)])
                assert.deepEqual(repliesSent(on.asked), [['By the pond']])
              }
              for (const root of b ? [on.root, b] : [on.root]) await open(on, root)
              // what was removed in the first is written on in the other, and the other way round
              await typeIn(on, b ?? on.root, 'Oak')
              assert.deepEqual([inField(b ?? on.root), stored(on)], ['Oak', ['Oak']])
              await on.type('', field(b ?? on.root))
              await typeIn(on, b ?? on.root, 'Ash')
              assert.deepEqual([inField(b ?? on.root), stored(on)], ['Ash', ['Ash']])
              await on.type('', field(b ?? on.root))
              await on.pass(-ms)
              await typeIn(on, on.root, 'E')
              await on.type('')
              await typeIn(on, on.root, 'Elm')
              assert.deepEqual([inField(on.root), stored(on)], ['Elm', ['Elm']])
              if (b) assert.equal(inField(b), 'Elm')
              await on.reopen()
              await open(on, on.root)
              assert.equal(inField(on.root), 'Elm')
            },
            {},
            {},
            { opened: 1 }
          )
        )
      )
