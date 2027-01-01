// The button that opens the bot's chat, and the key C: what the card says when no chat could be opened, where, and for
// how long. It is no error of an answer, so it stands by the button and never where a refused answer is told.
import { assert, test } from 'orca/testing'
import type { BotItem } from '../protocol'
import { ask, inEnglish, panel, type Panel, type World } from './whole-panel'

const LABEL = "Open Garden Builder's chat"
const LINE = 'The chat could not be opened. Your answers still reach Garden Builder.'
const one = (fields: Partial<BotItem> = {}) => ask(1, { chatId: 'c1', ...fields })
const two = ask(2, { chatId: 'c2' })
const lines = ({ root }: Panel) => root.all('.chat-note').map((line) => line.text)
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
    assert.deepEqual(lines(on), [LINE])
  }
)

onCard('C on a folded row, which has no button, tells it in the header', { chatOpens: () => false }, async (on) => {
  const row = on.root.all('button.item').find((each) => each.attributes['data-key']!.endsWith('#2'))!
  await on.key('c', row)
  assert.deepEqual(lines(on), [])
  assert.match(
    on.root
      .all('.announce')
      .map((each) => each.text)
      .join(' '),
    /Item 2: The chat could not be opened/
  )
})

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
