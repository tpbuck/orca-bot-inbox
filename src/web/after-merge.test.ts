// A card whose question a merge answered: that answer can't be changed, so the card offers no change of it, and
// words of one's own that were refused meanwhile stay on it until the bot asks something they can go to.
import { assert, test } from 'orca/testing'
import { item } from '../test-fixtures'
import { startDraft, stillWanted } from './drafts'
import {
  ask,
  BOT,
  inEnglish,
  isOff,
  openFirst,
  panel,
  pin,
  REPLIES,
  repliesSent,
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
  assert.deepEqual([one.question, one.held, one.typed], [null, {}, { 'Ask 1?': 'After lunch' }])
  assert.ok(stillWanted(left, board) === left)
  assert.deepEqual(stillWanted(left, { ...board, items: [item({ number: 1, bot: BOT, questionId: 'q2' })] }), left)
})
