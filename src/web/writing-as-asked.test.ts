// The bot asks something else while the person is in the answer field: what they write next stays with the question
// the field was for, and the card says what changed before anything counts as an answer to the new one.
import { assert, test } from 'orca/testing'
import type { ItemDetail } from '../protocol'
import type { MountedNode } from './mounted'
import {
  ask,
  inEnglish,
  isOff,
  openFirst,
  panel,
  partly,
  pin,
  REPLIES,
  sent,
  THREE,
  three,
  words,
  type Panel
} from './whole-panel'

const focused = () => document.activeElement as unknown as MountedNode
const field = ({ root }: Panel) => root.all('li.expanded .own')[0]!
const wrote = (on: Panel) => field(on).attributes.value ?? ''
const isReplaced = ({ root }: Panel) => root.all('.replaced').length > 0
const question = ({ root }: Panel) => words(root, '.ask-block .q')[0]
/** Typed, pasted or dictated where the keyboard is: nothing when that is gone. */
const write = async (on: Panel, text: string) => {
  if (!focused().isConnected || focused().localName !== 'textarea') return
  await on.type((focused().attributes.value ?? '') + text, focused())
}
/** The card of an item that asks `Green?`, the keyboard in its empty answer field, and what its bot asks next. */
const writing = (check: (on: Panel, asksNext: (next?: ItemDetail['decisions']) => Promise<void>) => Promise<void>) =>
  inEnglish(() => {
    let decisions: ItemDetail['decisions'] = [{ question: 'Green?', replies: REPLIES }]
    let asks = 1
    return panel(
      [ask(1)],
      [pin(1)],
      async (on) => {
        await openFirst(on)
        await check(on, async (next = [{ question: 'Red?', replies: REPLIES }]) => {
          decisions = next
          await on.change([ask(1, { questionId: `q1-${++asks}`, activityAt: Date.now() })])
          await on.settle()
        })
      },
      {},
      {},
      { details: () => ({ decisions }) }
    )
  })

test(
  'words begun after the question was replaced stay with the one the empty field was for, and the card says so first',
  writing(async (on, asksNext) => {
    field(on).focus()
    const was = field(on)
    await asksNext()
    assert.ok(isReplaced(on), 'said before a word is written')
    assert.equal(question(on), 'Green?')
    assert.ok(focused() === was && was.isConnected, 'the same field, so that dictation goes on in it')
    await write(on, 'After the rain')
    await on.key('Enter', field(on))
    await on.settle(6_000)
    assert.deepEqual(sent(on.asked), [], 'nothing is sent for the question that was replaced')
    assert.equal(question(on), 'Red?')
    assert.equal(wrote(on), 'After the rain')
    assert.match(words(on.root, '.moved')[0]!, /You wrote this for an earlier question/)
  })
)

test(
  'Enter in the empty field gives no recommended reply to the question that came since',
  writing(async (on, asksNext) => {
    field(on).focus()
    await asksNext()
    await on.key('Enter', field(on))
    await on.settle(6_000)
    assert.deepEqual(sent(on.asked), [])
    assert.equal(question(on), 'Red?')
  })
)

test(
  'clearing the words of a replaced question brings no new one under the cursor',
  writing(async (on, asksNext) => {
    field(on).focus()
    await write(on, 'Afte')
    await asksNext()
    await on.type('', field(on))
    assert.ok(isReplaced(on))
    await write(on, 'Not yet')
    assert.deepEqual([question(on), wrote(on)], ['Green?', 'Not yet'])
  })
)

test(
  'nor does clearing them when the keyboard was elsewhere as the question was replaced',
  writing(async (on, asksNext) => {
    field(on).focus()
    await write(on, 'Afte')
    on.root.all('.threads button.item')[0]!.focus()
    await asksNext()
    field(on).focus()
    await on.type('', field(on))
    assert.ok(isReplaced(on))
    await write(on, 'Not yet')
    assert.deepEqual([question(on), wrote(on)], ['Green?', 'Not yet'])
  })
)

test(
  'words that came from an earlier question stay marked when the question is replaced again',
  writing(async (on, asksNext) => {
    field(on).focus()
    await write(on, 'One')
    await asksNext()
    await on.press('Show the new questions')
    await on.settle(200)
    field(on).focus()
    await asksNext([{ question: 'Blue?', replies: REPLIES }])
    await write(on, ' two')
    assert.deepEqual([question(on), wrote(on)], ['Red?', 'One two'])
    await on.press('Show the new questions')
    assert.deepEqual([question(on), wrote(on)], ['Blue?', 'One two'])
    assert.equal(on.root.all('.moved').length, 1)
  })
)

test(
  'with the keyboard elsewhere, or the same question asked again, the card goes on by itself',
  writing(async (on, asksNext) => {
    await asksNext()
    assert.deepEqual([isReplaced(on), question(on)], [false, 'Red?'])
    field(on).focus()
    await asksNext()
    assert.equal(isReplaced(on), false)
    await write(on, 'Yes, red')
    assert.equal(wrote(on), 'Yes, red')
  })
)

test(
  'a card left with nothing written shows the new question when it is opened again',
  writing(async (on, asksNext) => {
    field(on).focus()
    await asksNext()
    const row = () => on.root.all('.threads button.item')[0]!
    row().press()
    await on.settle()
    row().press()
    await on.settle()
    assert.deepEqual([isReplaced(on), question(on)], [false, 'Red?'])
  })
)

test(
  'the keyboard never goes by itself from the field of one question to that of another',
  writing(async (on, asksNext) => {
    // its name is all the keyboard is put back by once a field is drawn anew
    field(on).focus()
    const name = field(on).attributes['data-field']
    await asksNext()
    await on.press('Show the new questions')
    assert.notEqual(field(on).attributes['data-field'], name)
  })
)

test(
  'of several questions, an empty field whose question is not asked again stays with it too',
  inEnglish(() => {
    let decisions: ItemDetail['decisions'] = THREE
    return panel(
      [three()],
      [pin(1)],
      async (on) => {
        await openFirst(on)
        on.root.all('.qb')[1]!.all('.own')[0]!.focus()
        decisions = [THREE[0]!, THREE[2]!]
        await on.change([three({ questionId: 'q2', asks: ['Snap to the grid?', 'Which seeds?'], moreQuestions: 1 })])
        await on.settle()
        assert.ok(isReplaced(on))
        await write(on, 'Narrow')
        assert.equal(on.root.all('.qb')[1]!.all('.own')[0]!.attributes.value, 'Narrow')
      },
      {},
      {},
      { details: () => ({ decisions }) }
    )
  })
)

for (const given of [false, true])
  test(
    `the bar that sends ${given ? 'the rest of ' : ''}several questions says that they were replaced, as the notice may be out of sight`,
    inEnglish(() => {
      let decisions: ItemDetail['decisions'] = THREE
      const sentBefore = given ? partly([['Snap to the grid?', 'Yes']]) : {}
      return panel(
        [three(sentBefore)],
        [pin(1)],
        async (on) => {
          const bar = () => words(on.root, '.send-bar')[0]!
          await openFirst(on)
          assert.ok(!/asks something else/.test(bar()))
          on.root.all('.qb')[2]!.all('.own')[0]!.focus()
          decisions = [{ question: 'Red?', replies: REPLIES }]
          await on.change([ask(1, { question: 'Red?', questionId: 'q2', yourAnswer: three(sentBefore).yourAnswer })])
          await on.settle()
          assert.match(
            bar(),
            given ? /since your last answer was not sent/ : /asks something else now\. Nothing was sent/
          )
          await write(on, 'Beans')
          assert.match(bar(), /asks something else now/)
          assert.ok(isOff(on.root.all('.send-bar .send')[0]!))
          await on.press('Show the new questions')
          assert.equal(on.root.all('.send-bar').length, 0)
        },
        {},
        {},
        { details: () => ({ decisions }) }
      )
    })
  )
