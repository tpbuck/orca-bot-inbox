// A card whose question a merge answered: that answer can't be changed, so the card offers no change of it, and
// words of one's own that were refused meanwhile stay on it until the bot asks something they can go to.
import { assert, test } from 'orca/testing'
import type { ItemDetail } from '../protocol'
import { item } from '../test-fixtures'
import { startDraft, stillWanted } from './drafts'
import {
  ask,
  BOT,
  inEnglish,
  isOff,
  openFirst,
  panel,
  pickIn,
  pin,
  REPLIES,
  repliesSent,
  three,
  toMerge,
  sent,
  shut,
  states,
  words,
  type Panel
} from './whole-panel'

const LEAVES = 6_000
/** The first item once a merge has answered it, until its bot writes. */
const merged = (at = Date.now()) =>
  ask(1, {
    status: 'waiting',
    answeredAt: at,
    quickReply: null,
    yourAnswer: {
      at,
      asked: 'q1',
      answers: [{ question: 'Ask 1?', reply: 'Yes' }],
      noReply: false,
      merged: true
    }
  })
const says = ({ root }: Panel) => words(root, '.detail')[0]!
const offersChange = ({ root, button }: Panel) =>
  root.all('.detail button.reply').some((one) => !isOff(one)) ||
  !!button('Send this answer') ||
  /Change your answer/.test(root.text)

test(
  'a card opened again after its merge answered the question offers no change of that answer',
  inEnglish(() =>
    panel([merged()], [pin(1)], async (on) => {
      await openFirst(on)
      assert.equal(words(on.root, '.detail .reply.mine .label')[0], 'Yes')
      assert.equal(on.root.all('.detail button.reply').length, 1)
      assert.equal(offersChange(on), false)
    })
  )
)

test(
  'an answer given by hand can still be changed',
  inEnglish(() => {
    const { merged: _, ...yourAnswer } = merged().yourAnswer!
    return panel([{ ...merged(), yourAnswer }], [pin(1)], async (on) => {
      await openFirst(on)
      assert.ok(offersChange(on))
    })
  })
)

const refusedWhile = (give: (on: Panel) => Promise<void>, check: (on: Panel) => Promise<void>) =>
  inEnglish(() =>
    panel(
      [ask(1)],
      [pin(1)],
      async (on) => {
        await openFirst(on)
        await give(on)
        await on.settle(LEAVES)
        assert.equal(repliesSent(on.asked).length, 1)
        await openFirst(on)
        assert.match(says(on), /still under way/)
        await on.change([merged()])
        await on.settle()
        await check(on)
      },
      {},
      {},
      { refuses: () => 'Nothing was sent: the merge is still under way' }
    )
  )

test(
  'words of one’s own refused during the merge stay on the card, and go to the field of the next question',
  refusedWhile(
    async (on) => {
      await on.type('After lunch')
      await on.key('Enter', on.root.all('.own')[0]!)
    },
    async (on) => {
      await openFirst(on)
      assert.match(says(on), /were not sent: “After lunch”/)
      assert.match(says(on), /your merge has answered this question/)
      assert.equal(offersChange(on), false)
      await on.reopen()
      await openFirst(on)
      assert.match(says(on), /“After lunch”/)
      await on.change([ask(1, { question: 'Red?', questionId: 'q1b', activityAt: Date.now() })])
      await on.settle()
      assert.equal(on.root.all('.own')[0]!.attributes.value, 'After lunch')
      assert.equal(on.root.all('.moved').length, 1)
      assert.equal(repliesSent(on.asked).length, 1)
    }
  )
)

/** The ways words are left over: refused while the merge runs, and never sent from the card that made it. */
const LEFT_OVER: Record<string, (next: ItemDetail['decisions'], check: (on: Panel) => Promise<void>) => Promise<void>> =
  {
    'refused during the merge': (next, check) =>
      leftOver(
        async (on) => {
          await on.type('After lunch')
          await on.key('Enter', on.root.all('.own')[0]!)
          await on.settle(LEAVES)
          assert.equal(sent(on.asked).length, 1)
          return Date.now()
        },
        next,
        check
      ),
    'not sent when its card made the merge': (next, check) =>
      leftOver(
        async (on) => {
          await on.type('After lunch')
          const at = Date.now()
          await on.press('Merge example/garden-app#42')
          await on.press('Merge')
          assert.deepEqual(sent(on.asked), [])
          return at
        },
        next,
        check
      )
  }
/** Words typed to `Ask 1?`, left over by `leave`, which tells when the merge was made, as the bot then asks `next`. */
function leftOver(
  leave: (on: Panel) => Promise<number>,
  next: ItemDetail['decisions'],
  check: (on: Panel) => Promise<void>
): Promise<void> {
  const { item: one, quality } = toMerge(1)
  let decisions: ItemDetail['decisions'] = [{ question: 'Ask 1?', replies: REPLIES }]
  let refused = true
  return panel(
    [one],
    [pin(1)],
    async (on) => {
      await openFirst(on)
      await on.change([merged(await leave(on))])
      await on.settle(LEAVES)
      refused = false
      decisions = next
      const asks = next.map(({ question }) => question)
      const fields = { questionId: 'q2', activityAt: Date.now() }
      await on.change([asks.length > 1 ? three({ ...fields, question: asks[0]!, asks }) : ask(1, fields)])
      await openFirst(on)
      await on.settle()
      on.asked.length = 0
      await check(on)
    },
    quality,
    { merged: true, told: true, answered: true },
    {
      details: () => ({ decisions }),
      refuses: () => (refused ? 'Nothing was sent: the merge is still under way' : null)
    }
  )
}
for (const [way, leave] of Object.entries(LEFT_OVER)) {
  test(
    `words ${way} are marked as written earlier when the next question has the same wording`,
    inEnglish(() =>
      leave([{ question: 'Ask 1?', replies: REPLIES }], async (on) => {
        assert.equal(on.root.all('.own')[0]!.attributes.value, 'After lunch')
        assert.match(words(on.root, '.moved')[0]!, /You wrote this for an earlier question/)
        await on.settle(LEAVES)
        assert.deepEqual(sent(on.asked), [])
      })
    )
  )
  test(
    `words ${way} are no answer to one of several questions with the same wording until they are used`,
    inEnglish(() =>
      leave(
        ['Snap to the grid?', 'Ask 1?', 'Wide paths?'].map((question) => ({ question, replies: REPLIES })),
        async (on) => {
          assert.deepEqual(states(on.root), ['Open', 'Open', 'Open'])
          assert.deepEqual(shut(on.root), [false, false, false])
          assert.match(words(on.root, '.qb .moved')[0]!, /You wrote this for an earlier question/)
          await pickIn(on, 0, 'Yes')
          await on.press('Send 1 of 3 answers')
          await on.settle(LEAVES)
          assert.deepEqual(repliesSent(on.asked), [['Yes']])
          await openFirst(on)
          assert.equal(on.root.all('.qb')[1]!.all('.own')[0]!.attributes.value, 'After lunch')
          await on.press('Done')
          assert.equal(states(on.root)[1], 'Picked, not sent')
        }
      )
    )
  )
}

test(
  'a reply refused during the merge leaves nothing to send once the merge has answered',
  refusedWhile(
    (on) => on.press('No'),
    async (on) => {
      await openFirst(on)
      assert.equal(offersChange(on), false)
      assert.match(says(on), /your merge has answered this question/)
    }
  )
)

test('a draft older than the merge that answered its question keeps its words alone, once and for all', () => {
  const at = 1_000
  const asks = [{ question: 'Ask 1?', replies: REPLIES }]
  const board = { items: [merged(at)], failures: [], reading: [], readAt: { [BOT]: at } }
  const kept = (fields: object) =>
    stillWanted({ [`${BOT}#1`]: { ...startDraft('q1', asks, at - 1), ...fields } }, board)
  assert.deepEqual(kept({ held: { 'Ask 1?': 'No' } }), {})
  const left = kept({ held: { 'Ask 1?': 'After lunch' }, typed: { 'Ask 1?': 'After lunch' } })
  const one = left[`${BOT}#1`]!
  assert.deepEqual([one.question, one.held, one.typed, one.moved], [null, {}, { 'Ask 1?': 'After lunch' }, 'Ask 1?'])
  assert.ok(stillWanted(left, board) === left)
  assert.deepEqual(stillWanted(left, { ...board, items: [item({ number: 1, bot: BOT, questionId: 'q2' })] }), left)
})
