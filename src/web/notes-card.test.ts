// The notes on pictures as a card shows and sends them, in the whole panel: by themselves, with an answer, and what
// it says of those that stayed, left, or may not have arrived.
import { assert, test } from 'orca/testing'
import type { ItemKey } from '../items'
import type { BotItem, NoteRequest } from '../protocol'
import type { DraftNote, StoredNotes } from './draft-notes'
import {
  ask,
  BOT,
  inEnglish,
  panel,
  pickIn,
  pin,
  pressLine,
  repliesSent,
  sent,
  three,
  TWO,
  words,
  type Panel,
  type World
} from './whole-panel'

const keyOf = (number: number): ItemKey => `${BOT}#${number}`
const note = (id: string, fields: Partial<DraftNote> = {}): DraftNote => ({
  id,
  question: { id: 'q1', text: 'Ask 1?' },
  file: { id: 'p1', name: 'Bed map' },
  place: { x: 10, y: 20 },
  size: { w: 800, h: 600 },
  text: `Words ${id}`,
  ...fields
})
const holds = (number: number, ...notes: DraftNote[]): [string, unknown] => [
  `notes ${keyOf(number)}`,
  { notes, removed: {} }
]
/** Past the time to take an answer back. */
const LEAVES = 5_000
const presses = ({ asked }: Panel) =>
  asked.filter(({ name }) => name === 'item.notes').map(({ input }) => input as NoteRequest)
const storedIds = ({ stored }: Panel, number = 1) =>
  ((stored.get(`notes ${keyOf(number)}`) as StoredNotes | undefined)?.notes ?? []).map(({ id }) => id)
const parts = (on: Panel) => words(on.root, '.notes .notes-h')
const buttons = (on: Panel) => words(on.root, '.notes .notes-go button')

/** The panel with the card of item 1 open and the notes `a` and `b` on its question, unless it holds others. */
const withNotes = (check: (on: Panel) => Promise<void>, world: World = {}, items: BotItem[] = [ask(1), ask(2)]) =>
  inEnglish(() =>
    panel(items, [pin(1)], check, {}, {}, { opened: 1, stored: [holds(1, note('a'), note('b'))], ...world })
  )

test(
  'the card lists the notes under their question, and a press sends them by themselves: the question stays open',
  withNotes(async (on) => {
    assert.deepEqual(parts(on), ['2 notes not sent yet'])
    assert.deepEqual(words(on.root, '.notes .note-text'), ['Words a', 'Words b'])
    assert.match(words(on.root, '.notes-go')[0]!, /^Send 2 notes now ?or with your answer$/)
    await on.press('Send 2 notes now')
    const [press, ...more] = presses(on)
    assert.equal(more.length, 0)
    assert.deepEqual({ ...press, id: '' }, {
      id: '',
      number: 1,
      bot: BOT,
      server: null,
      question: note('a').question,
      notes: [note('a'), note('b')]
    } as NoteRequest)
    assert.match(words(on.root, '.notes-go')[0]!, /^On Bed map\. The question stays open\. ?Undo$/)
    await on.settle(LEAVES)
    await on.notesBecome('sent')
    assert.deepEqual(parts(on), [`2 notes sent to ${BOT}`])
    assert.deepEqual(sent(on.asked), [], 'no answer')
    assert.ok(on.root.all('.reply').length, 'its choices are still there')
  })
)

test(
  'a card without notes has nothing of them on it',
  withNotes(
    async (on) => {
      assert.equal(on.root.all('.notes, .notes-go, .closed-notes').length, 0)
      assert.ok(!on.root.text.includes('not sent'))
    },
    { stored: [] }
  )
)

test(
  'notes are locked from the press on, before the board tells of it: they can not be changed, removed or sent twice',
  inEnglish(async () => {
    let take = (_: unknown) => {}
    const taken = new Promise((done) => (take = done))
    await panel(
      [ask(1)],
      [pin(1)],
      async (on) => {
        const send = on.button('Send 2 notes now')!
        send.press()
        send.press()
        await on.settle()
        assert.equal(presses(on).length, 1)
        assert.equal(on.root.all('.note-row-acts button').length, 0)
        take(null)
        await on.settle()
        await on.settle()
        assert.equal(on.root.all('.note-row-acts button').length, 0)
      },
      {},
      {},
      {
        opened: 1,
        stored: [holds(1, note('a'), note('b'))],
        notesPressed: () => taken.then(() => ({ taken: true, leavesAt: Date.now() + 4_000, stayed: [] }))
      }
    )
  })
)

test(
  'Undo gives the notes back to be changed and sent again, as another press',
  withNotes(async (on) => {
    await on.press('Send 2 notes now')
    await on.press('Undo sending 2 notes')
    assert.deepEqual(parts(on), ['2 notes not sent yet'])
    await on.press('Change note 1')
    await on.type('Other words', on.root.all('.notes textarea')[0])
    await on.press('Send 2 notes now')
    const [first, second] = presses(on)
    assert.equal(second!.notes[0]!.text, 'Other words')
    assert.notEqual(first!.id, second!.id)
  })
)

test(
  'an Undo that holds the notes back before that is stored says so, and one that came too late says that',
  inEnglish(async () => {
    let answer: { undone: boolean; reason?: string } = { undone: false, reason: 'Held back, not stored yet' }
    await panel(
      [ask(1)],
      [pin(1)],
      async (on) => {
        await on.press('Send 2 notes now')
        await on.press('Undo sending 2 notes')
        assert.ok(words(on.root, '.error').includes('Held back, not stored yet'))
        assert.ok(!on.root.text.includes('Too late'))
        answer = { undone: false }
        await on.press('Undo sending 2 notes')
        assert.ok(words(on.root, '.error').includes('Too late to take them back: they have left.'))
        assert.ok(!on.root.text.includes('Held back'))
      },
      {},
      {},
      { opened: 1, stored: [holds(1, note('a'), note('b'))], notesUndone: () => answer }
    )
  })
)

test(
  'a note that stays says why, by its number, and can be sent anew',
  withNotes(
    async (on) => {
      await on.press('Send 2 notes now')
      assert.deepEqual(parts(on), ['1 note not sent yet', '1 note leaving in a few seconds'])
      assert.ok(words(on.root, '.notes .error').includes('Note 1 was not sent. Its words are not stored yet'))
      await on.press('Send note now')
      assert.deepEqual(
        presses(on).map(({ notes }) => notes.map(({ id }) => id)),
        [['a', 'b'], ['b']]
      )
    },
    {
      notesPressed: ({ notes }) => ({
        taken: true,
        leavesAt: Date.now() + 4_000,
        stayed: notes.filter(({ id }) => id === 'b').map(({ id }) => ({ id, reason: 'Its words are not stored yet' }))
      })
    }
  )
)

test(
  'a press that is not taken leaves all the notes, with the reason once',
  withNotes(
    async (on) => {
      await on.press('Send 2 notes now')
      assert.deepEqual(parts(on), ['2 notes not sent yet'])
      assert.deepEqual(words(on.root, '.notes .error'), ['Note 1, 2 was not sent. The item is asked anew'])
    },
    { notesPressed: () => ({ taken: false, reason: 'The item is asked anew' }) }
  )
)

test(
  'notes refused after the press stand as not sent, with what the worker said',
  withNotes(async (on) => {
    await on.press('Send 2 notes now')
    await on.notesBecome('refused', 'The bot asked something else first')
    assert.deepEqual(parts(on), ['2 notes not sent yet'])
    assert.deepEqual(words(on.root, '.notes .error'), ['Note 1, 2 was not sent. The bot asked something else first'])
  })
)

test(
  'a press whose answer is lost is made again under the same id',
  inEnglish(async () => {
    let lost = 1
    await panel(
      [ask(1)],
      [pin(1)],
      async (on) => {
        await on.press('Send 2 notes now')
        await on.settle(1_500)
        const ids = presses(on).map(({ id }) => id)
        assert.equal(ids.length, 2)
        assert.equal(new Set(ids).size, 1)
        assert.equal(words(on.root, '.notes .error').length, 0)
      },
      {},
      {},
      {
        opened: 1,
        stored: [holds(1, note('a'), note('b'))],
        notesPressed: () =>
          lost-- > 0
            ? Promise.reject(new Error('timed out'))
            : { taken: true, leavesAt: Date.now() + 4_000, stayed: [] }
      }
    )
  })
)

test(
  'notes that may not have arrived are sent again only by a press that says they may come twice',
  withNotes(async (on) => {
    await on.press('Send 2 notes now')
    await on.notesBecome('unknown')
    assert.deepEqual(parts(on), ['2 notes may not have arrived'])
    assert.deepEqual(buttons(on), ['Send again', 'They arrived'])
    assert.ok(on.root.text.includes(`Sent again, ${BOT} may get them twice.`))
    await on.press('Send again')
    const [first, second] = presses(on)
    assert.ok(!('again' in first!))
    assert.equal(second!.again, true)
    assert.notEqual(first!.id, second!.id)
  })
)

test(
  '"They arrived" only settles what is shown: nothing is sent',
  withNotes(async (on) => {
    await on.press('Send 2 notes now')
    await on.notesBecome('unknown')
    await on.press('They arrived')
    assert.equal(presses(on).length, 1)
    assert.deepEqual(parts(on), [`2 notes sent to ${BOT}`])
  })
)

test(
  'an answer takes the notes along, its Undo brings both back',
  withNotes(async (on) => {
    await on.press('Yes')
    assert.deepEqual(parts(on), ['2 notes leaving with your answer'])
    assert.equal(on.root.all('.note-row-acts button').length, 0, 'locked')
    await on.press('Undo')
    assert.deepEqual(parts(on), ['2 notes not sent yet'])
    await on.settle(LEAVES)
    assert.deepEqual(sent(on.asked), [])
    assert.deepEqual(storedIds(on), ['a', 'b'])
    await on.press('Yes')
    await on.settle(LEAVES)
    const [answer] = sent(on.asked) as { notes: unknown[] }[]
    assert.deepEqual(answer!.notes, [note('a'), note('b')])
    assert.deepEqual(presses(on), [], 'not by themselves too')
  })
)

test(
  'notes that did not go with an answer say why, and the panel says no more than the worker does',
  withNotes(
    async (on) => {
      await on.press('Yes')
      await on.settle(LEAVES)
      assert.deepEqual(repliesSent(on.asked), [['Yes']])
      const told = on.root.all('.told')[0]?.text ?? ''
      assert.ok(told.includes('1 note not sent: Changed meanwhile.'), told)
      await pressLine(on, 0)
      assert.ok(on.root.text.includes(`1 note sent to ${BOT} with your answer`), on.root.text)
      assert.ok(on.root.text.includes('Note 1 was not sent. Changed meanwhile'), on.root.text)
    },
    {
      notesWithAnswer: ([first, ...rest]) => ({
        went: [first!],
        stayed: rest.map((id) => ({ id, reason: 'Changed meanwhile' }))
      })
    }
  )
)

test(
  'a refused answer leaves its notes as they were',
  withNotes(
    async (on) => {
      await on.press('Yes')
      await on.settle(LEAVES)
      assert.deepEqual(parts(on), ['2 notes not sent yet'])
    },
    { refuses: () => 'It asks something else' }
  )
)

test(
  'a note moved from a press that was taken back to an answer shows what became of it there',
  withNotes(async (on) => {
    await on.press('Send 2 notes now')
    await on.notesBecome('refused', 'Too late')
    await on.press('Yes')
    await on.settle(LEAVES)
    await on.settle(LEAVES)
    await pressLine(on, 0)
    assert.ok(on.root.text.includes(`2 notes sent to ${BOT} with your answer`), on.root.text)
    assert.ok(!on.root.text.includes('was not sent'))
  })
)

test(
  'notes on an earlier question stay with it and say so; an answer leaves them, a press sends them',
  withNotes(async (on) => {
    await on.change([ask(1, { questionId: 'q1b' }), ask(2)])
    assert.deepEqual(parts(on), [`2 notes on the earlier version not sent: ${BOT} has asked again since`])
    assert.deepEqual(buttons(on), ['Send 2 anyway'])
    await on.press('Yes')
    await on.settle(LEAVES)
    assert.ok(!('notes' in (sent(on.asked)[0] as object)))
    assert.deepEqual(storedIds(on), ['a', 'b'])
  })
)

test(
  'notes on an earlier question leave by a press of their own, about that question',
  withNotes(async (on) => {
    await on.change([ask(1, { questionId: 'q1b' }), ask(2)])
    await on.press('Send 2 anyway')
    assert.deepEqual(presses(on)[0]!.question, note('a').question)
    assert.ok(on.root.text.includes(`${BOT} has asked something else since.`))
  })
)

test(
  'a bot that asks something else before the notes leave is told of beside their Undo',
  withNotes(async (on) => {
    await on.press('Send 2 notes now')
    assert.ok(!on.root.text.includes('asked something else'))
    await on.change([ask(1, { questionId: 'q9', question: 'Another?' }), ask(2)])
    assert.ok(on.root.all('.notes-go')[0]!.text.includes(`${BOT} has asked something else since.`))
    assert.ok(on.button('Undo sending 2 notes'))
  })
)

test(
  'notes that leave after the bot asked something else are no more on the card: the panel says that they went',
  withNotes(async (on) => {
    await on.press('Send 2 notes now')
    await on.change([ask(1, { questionId: 'q9', question: 'Another?' }), ask(2)])
    await on.notesBecome('sent')
    assert.equal(on.root.all('.notes').length, 0)
    assert.deepEqual(words(on.root, '.told .said'), [`1, Item 1: 2 notes were sent to ${BOT}`])
  })
)

test(
  'a quick reply on a row goes alone: the notes stay, the row and the Undo line say so',
  withNotes(
    async (on) => {
      const row = on.root.all(`[id="item-${BOT}#2"]`)[0]!
      assert.ok(row.text.includes('1 note not sent'), row.text)
      const yes = row.all('button.send')[0]!
      assert.match(yes.attributes['data-tip']!, /your note stays here, not sent/)
      yes.press()
      await on.settle()
      assert.ok(on.root.text.includes('your note stays here, not sent'))
      await on.settle(LEAVES)
      assert.ok(!('notes' in (sent(on.asked)[0] as object)))
      assert.deepEqual(storedIds(on, 2), ['c'])
    },
    { stored: [holds(2, note('c', { question: { id: 'q2', text: 'Ask 2?' } }))] }
  )
)

test(
  'the label of a row tells of the first note and no more once the last is gone',
  withNotes(
    async (on) => {
      const row = () => on.root.all('li.thread .item')[0]!.text
      assert.ok(row().includes('1 note not sent'), row())
      await on.press('Remove note 1')
      assert.ok(!row().includes('note'), row())
      assert.equal(on.root.all('.notes').length, 0)
    },
    { stored: [holds(1, note('a'))] }
  )
)

test(
  'each of several questions has its own notes: those go with an answer whose question it answers',
  withNotes(
    async (on) => {
      await pickIn(on, 0, 'Yes')
      assert.ok(on.root.all('.qb')[0]!.text.includes('1 note goes with it'), on.root.all('.qb')[0]!.text)
      await pickIn(on, 1, 'No')
      on.root.all('.answer.send')[0]!.press()
      await on.settle(LEAVES)
      await on.settle()
      const [answer] = sent(on.asked) as { notes: DraftNote[] }[]
      assert.deepEqual(
        answer!.notes.map(({ id }) => id),
        ['a', 'b']
      )
    },
    {
      details: () => ({ decisions: TWO }),
      stored: [
        holds(
          1,
          note('a', { question: { id: 'q1', text: TWO[0]!.question } }),
          note('b', { question: { id: 'q1', text: TWO[1]!.question } })
        )
      ]
    },
    [three({ moreQuestions: 1, asks: TWO.map(({ question }) => question) })]
  )
)

test(
  'notes of a closed item have a place of their own, where they can be copied or removed but not sent',
  withNotes(async (on) => {
    assert.equal(on.root.all('.closed-notes').length, 0)
    await on.finish(1)
    await on.change([ask(2)])
    assert.deepEqual(words(on.root, '.closed-notes-head'), ['›2 notes left: the item is closed'])
    on.root.all('.closed-notes-head')[0]!.press()
    await on.settle()
    const place = on.root.all('.closed-notes')[0]!
    assert.deepEqual(words(place, '.note-text'), ['Words a', 'Words b'])
    assert.ok(place.text.includes('Item 1'), place.text)
    assert.deepEqual(words(place, '.notes-go button'), ['Copy', 'Remove them'])
    await on.press('Remove them')
    assert.equal(on.root.all('.closed-notes').length, 0)
    await on.settle(1_000)
    assert.deepEqual(storedIds(on), [])
  })
)

test(
  'notes that can not be read say so on a card with a picture, and those not saved on any',
  inEnglish(async () => {
    await panel(
      [ask(1)],
      [pin(1)],
      async (on) => assert.ok(words(on.root, '.error').some((line) => /can not be read right now/.test(line))),
      {},
      {},
      { opened: 1, stored: [holds(1, note('a'))], unreadable: (key) => key.startsWith('notes ') }
    )
    await panel(
      [ask(1)],
      [pin(1)],
      async (on) => {
        await on.press('Change note 1')
        await on.type('New words', on.root.all('.notes textarea')[0])
        await on.settle(2_000)
        assert.ok(
          words(on.root, '.error').some((line) => /not saved yet/.test(line)),
          words(on.root, '.error').join()
        )
        assert.deepEqual(
          on.root.all('.notes textarea').map((one) => one.attributes.value),
          ['New words']
        )
      },
      {},
      {},
      { opened: 1, stored: [holds(1, note('a'))], unwritable: (key) => key.startsWith('notes ') }
    )
  })
)

test(
  'Enter ends a change of a note, and a digit right after answers nothing',
  withNotes(async (on) => {
    await on.press('Change note 1')
    const field = on.root.all('.notes textarea')[0]!
    field.focus()
    await on.key('1', field)
    await on.key('Enter', field)
    assert.equal(on.root.all('.notes textarea').length, 0)
    await on.key('1', on.root.all('.card, li.thread')[0])
    await on.settle(LEAVES)
    assert.deepEqual(sent(on.asked), [])
  })
)

test(
  'a button that sends notes does nothing when it slid under a resting pointer',
  withNotes(async (on) => {
    const far = on.button('Yes')!
    await on.rest(far)
    await on.pressAt(on.button('Send 2 notes now')!, { slid: true })
    assert.deepEqual(presses(on), [])
    await on.pressAt(on.button('Send 2 notes now')!)
    assert.equal(presses(on).length, 1)
  })
)
