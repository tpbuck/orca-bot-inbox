// The four seconds in which answers to several questions can be taken back: a change to one of them takes all back.
import { assert, test } from 'orca/testing'
import {
  choice,
  inEnglish,
  openBox,
  openFirst,
  panel,
  pickIn,
  pin,
  repliesSent,
  states,
  three,
  THREE,
  words,
  type Panel
} from './whole-panel'

const CHANGES: [string, (on: Panel) => Promise<void>, string[], string[][]][] = [
  [
    'another choice',
    async (on) => {
      await openBox(on, 0)
      await pickIn(on, 0, 'No')
    },
    ['Picked, not sent', 'Open', 'Picked, not sent'],
    [['No', 'Beans']]
  ],
  [
    '"Leave it open"',
    async (on) => {
      await openBox(on, 0)
      await on.press('Leave it open')
    },
    ['Open', 'Open', 'Picked, not sent'],
    [['Beans']]
  ],
  [
    'words typed',
    async (on) => {
      await openBox(on, 0)
      await on.type('Only by the pond', on.root.all('.qb')[0]!.all('.own')[0]!)
    },
    ['Picked, not sent', 'Open', 'Picked, not sent'],
    [['Only by the pond', 'Beans']]
  ],
  [
    'a box unticked',
    async (on) => {
      await openBox(on, 2)
      choice(on.root, 2, 'Beans').press()
      await on.settle()
    },
    ['Picked, not sent', 'Open', 'Open'],
    [['Yes']]
  ],
  [
    'a key',
    async (on) => {
      await openBox(on, 0)
      const reply = choice(on.root, 0, 'No')
      reply.focus()
      await on.key('2', reply)
    },
    ['Picked, not sent', 'Open', 'Picked, not sent'],
    [['No', 'Beans']]
  ]
]

for (const [how, change, after, sentThen] of CHANGES)
  test(
    `an answer changed by ${how} in the time to take it back stops the sending, and the picks stay`,
    inEnglish(() =>
      panel(
        [three()],
        [pin(1)],
        async (on) => {
          const { root, asked, settle, button } = on
          await openFirst(on)
          await pickIn(on, 0, 'Yes')
          await pickIn(on, 2, 'Beans')
          await on.press('Send 2 of 3 answers')
          await openFirst(on)
          assert.ok(root.all('.send-bar .undo').length)
          await change(on)
          assert.equal(root.all('.send-bar .undo').length, 0)
          await settle(6_000)
          assert.deepEqual(repliesSent(asked), [])
          assert.deepEqual(states(root), after)
          await on.press(button('Send 2 of 3 answers') ? 'Send 2 of 3 answers' : 'Send 1 of 3 answers')
          await settle(6_000)
          assert.deepEqual(repliesSent(asked), sentThen)
        },
        {},
        {},
        { details: () => ({ decisions: THREE }) }
      )
    )
  )

test(
  'an answer that is not on its way can be picked meanwhile, and the same choice again changes nothing',
  inEnglish(() =>
    panel(
      [three()],
      [pin(1)],
      async (on) => {
        const { root, asked, settle } = on
        await openFirst(on)
        await pickIn(on, 0, 'Yes')
        await on.press('Send 1 of 3 answers')
        await openFirst(on)
        await openBox(on, 0)
        await pickIn(on, 0, 'Yes')
        await pickIn(on, 1, 'No')
        assert.ok(root.all('.send-bar .undo').length)
        await settle(6_000)
        assert.deepEqual(repliesSent(asked), [['Yes']])
        assert.match(words(root, '.send-bar')[0]!, /1 answer is picked, not sent/)
      },
      {},
      {},
      { details: () => ({ decisions: THREE }) }
    )
  )
)
