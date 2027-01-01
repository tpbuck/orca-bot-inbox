// The button that opens the bot's chat, and the key C: what the card says when no chat could be opened, where, and for
// how long. It is no error of an answer, so it stands by the button and never where a refused answer is told.
import { assert, test } from 'orca/testing'
import { wordsOf } from '../notes'
import type { BotItem, NoteSending } from '../protocol'
import { ask, BOT, inEnglish, panel, type Panel, type World } from './whole-panel'

const LABEL = "Open Garden Builder's chat"
const ALONE = 'The chat could not be opened.'
const LINE = `${ALONE} Your answers still reach Garden Builder.`
const one = (fields: Partial<BotItem> = {}) => ask(1, { chatId: 'c1', ...fields })
const two = ask(2, { chatId: 'c2' })
const lines = ({ root }: Panel) => root.all('.chat-note').map((line) => line.text)
/** What the header says of what was just done. */
const said = ({ root }: Panel) => root.all('.announce .said').map((one) => one.text)
const rowOf = ({ root }: Panel, number: number) =>
  root.all('button.item').find((each) => each.attributes['data-key'] === `${BOT}#${number}`)!
const asks = ({ asked }: Panel) => asked.filter(({ name }) => name === 'chat.open').length

const onCard = (what: string, world: World, check: (on: Panel) => Promise<void>) =>
  test(
    what,
    inEnglish(() => panel([one(), two], [], check, {}, {}, { opened: 1, ...world }))
  )

onCard('a chat that opens leaves no line', {}, async (on) => {
  await on.press(LABEL)
  assert.equal(asks(on), 1)
  assert.deepEqual(lines(on), [])
})

onCard(
  'a chat that could not be opened is told by the button, by a press and by C, and not as an error',
  { chatOpens: () => false },
  async (on) => {
    const { root, press, key, button } = on
    await press(LABEL)
    assert.deepEqual(lines(on), [LINE])
    const [line] = root.all('.chat-note')
    assert.equal(root.all('.acts .chat-note').length, 1, 'it stands in the row of the button')
    assert.equal(line!.attributes.role, 'status')
    assert.equal(root.all('.note.error').length, 0)
    await key('c', button(LABEL))
    assert.equal(asks(on), 2)
    assert.deepEqual(lines(on), [LINE])
  }
)

onCard(
  'an error of Orca stays readable there, without a word on answers, which may not arrive either',
  { chatOpens: () => 'Orca server NAS is not answering' },
  async (on) => {
    await on.press(LABEL)
    assert.deepEqual(lines(on), ['The chat could not be opened: Orca server NAS is not answering'])
    assert.equal(on.root.all('.note.error').length, 0)
  }
)

let opens = false
onCard('the line goes once a later press opens the chat', { chatOpens: () => opens }, async (on) => {
  await on.press(LABEL)
  assert.deepEqual(lines(on), [LINE])
  opens = true
  await on.press(LABEL)
  assert.deepEqual(lines(on), [])
})

onCard('the line goes when the bot asks something else', { chatOpens: () => false }, async (on) => {
  await on.press(LABEL)
  await on.change([one({ activityAt: Date.now() }), two])
  assert.deepEqual(lines(on), [LINE], 'another word of the bot is no other question')
  await on.change([one({ question: 'Which bed?', questionId: 'q1b' }), two])
  assert.deepEqual(lines(on), [])
})

onCard(
  'a refused answer and a chat that could not be opened are told apart, each in its place',
  { chatOpens: () => false, refuses: () => 'The bot could not be reached' },
  async (on) => {
    await on.press(LABEL)
    await on.press('Yes')
    await on.settle(6_000)
    assert.deepEqual(
      on.root.all('.decision .note.error').map((note) => note.text),
      ['The bot could not be reached']
    )
    assert.deepEqual(lines(on), [ALONE], 'no word that answers arrive: this one did not')
  }
)

const held = () => {
  let release = () => {}
  const until = new Promise<void>((done) => (release = done))
  return { until, release }
}

const leaving = held()
onCard(
  'nothing says that answers arrive while one is leaving',
  { chatOpens: () => false, answersTake: leaving.until },
  async (on) => {
    await on.press(LABEL)
    await on.press('Yes')
    assert.deepEqual(lines(on), [ALONE], 'it can still be undone')
    await on.settle(5_000)
    assert.deepEqual(lines(on), [ALONE], 'it may not have arrived')
    leaving.release()
    await on.settle(100)
  }
)

const note = {
  id: 'a',
  number: 1,
  question: { id: 'q1', text: 'Ask 1?' },
  file: { id: 'p1', name: 'Bed map' },
  place: { x: 10, y: 20 },
  size: { w: 800, h: 600 },
  text: 'Wider'
}
const sending = (state: NoteSending['state']): NoteSending => ({
  id: 's1',
  number: 1,
  bot: BOT,
  server: null,
  question: note.question,
  notes: ['a'],
  words: wordsOf([note]),
  state,
  at: Date.now()
})
for (const [what, sendings, line] of [
  ['was not sent', [], ALONE],
  ['is leaving', [sending('sending')], ALONE],
  ['may not have arrived', [sending('unknown')], ALONE],
  ['was sent', [sending('sent')], LINE]
] as const)
  onCard(
    `with a note that ${what} the line says ${line === LINE ? 'that' : 'nothing of whether'} answers arrive`,
    {
      chatOpens: () => false,
      sendings: () => [...sendings],
      stored: [[`notes ${BOT}#1`, { notes: [note], removed: {} }]]
    },
    async (on) => {
      await on.press(LABEL)
      assert.deepEqual(lines(on), [line])
    }
  )

onCard('C on a folded row, which has no button, tells it in the header', { chatOpens: () => false }, async (on) => {
  await on.key('c', rowOf(on, 2))
  assert.deepEqual(lines(on), [])
  assert.deepEqual(said(on), [`Item 2: ${ALONE}`])
})

const folded = (what: string, world: World, check: (on: Panel) => Promise<void>) =>
  test(
    what,
    inEnglish(() => panel([one(), two], [], check, {}, {}, { chatOpens: () => false, ...world }))
  )

folded(
  'what C says of the chat leaves the refusal of an answer to the same item in the header',
  { refuses: () => 'The bot could not be reached' },
  async (on) => {
    await on.press(`Reply Yes to ${BOT}`)
    await on.settle(5_000)
    const refusal = said(on)
    assert.match(refusal.join(), /not sent: The bot could not be reached/)
    await on.key('c', rowOf(on, 1))
    assert.deepEqual(said(on), [...refusal, `Item 1: ${ALONE}`])
  }
)

folded('and an answer that is leaving', {}, async (on) => {
  await on.press(`Reply Yes to ${BOT}`)
  const before = said(on)
  assert.match(before.join(), /leaves in a few seconds/)
  await on.key('c', rowOf(on, 1))
  assert.deepEqual(said(on), [...before, `Item 1: ${ALONE}`])
})

const slowly = held()
folded(
  'and the Undo of a snooze made while Orca looked for the chat',
  { chatsTake: () => slowly.until },
  async (on) => {
    await on.key('c', rowOf(on, 1))
    await on.key('r', rowOf(on, 1))
    const undo = () => on.root.all('.announce button').map((each) => each.attributes['aria-label'])
    assert.deepEqual(undo(), ['Undo snoozing 1, Item 1'])
    slowly.release()
    await on.settle(100)
    assert.deepEqual(undo(), ['Undo snoozing 1, Item 1'])
    assert.equal(said(on).at(-1), `Item 1: ${ALONE}`)
  }
)

const looking = held()
onCard(
  'a chat that could not be opened is told in the header once the bot asks something else meanwhile',
  { chatOpens: () => false, chatsTake: () => looking.until },
  async (on) => {
    await on.press(LABEL)
    await on.change([one({ question: 'Which bed?', questionId: 'q1b' }), two])
    looking.release()
    await on.settle(100)
    assert.deepEqual(lines(on), [], 'it is no part of the new question')
    assert.deepEqual(said(on), [`Item 1: ${ALONE}`])
  }
)

onCard('the line is gone when its card is opened again', { chatOpens: () => false }, async (on) => {
  await on.press(LABEL)
  assert.deepEqual(lines(on), [LINE])
  for (const open of [0, 1]) {
    rowOf(on, 1).press()
    await on.settle(200)
    assert.equal(on.root.all('li.expanded').length, open)
  }
  assert.deepEqual(lines(on), [])
})

test(
  'the line stands on its own item alone, also when neither asks anything',
  inEnglish(() => {
    const quiet = { status: 'in_progress', question: null, questionId: null, quickReply: null, chatId: 'c' } as const
    return panel(
      [ask(1, quiet), ask(2, quiet)],
      [],
      async (on) => {
        await on.press(LABEL)
        assert.equal(lines(on).length, 1)
        await on.fire('item.focus', { bot: BOT, number: 2 })
        await on.settle(200)
        assert.equal(on.root.all('li.expanded')[0]!.attributes.id, `item-${BOT}#2`)
        assert.deepEqual(lines(on), [])
      },
      {},
      {},
      { opened: 1, chatOpens: () => false }
    )
  })
)

onCard('the button takes a press only where the pointer was moved on it', {}, async (on) => {
  await on.rest(on.button('Snooze until…')!)
  await on.pressAt(on.button(LABEL)!, { slid: true })
  await on.settle(200)
  assert.equal(asks(on), 0, 'it slid under the resting pointer')
  assert.equal(on.root.all('[data-refused]').length, 1)
  await on.pressAt(on.button(LABEL)!)
  await on.settle(200)
  assert.equal(asks(on), 1)
})
