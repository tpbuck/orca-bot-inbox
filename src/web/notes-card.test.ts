// The notes on pictures as a card shows and sends them, in the whole panel: by themselves, with an answer, and what
// it says of those that stayed, left, or may not have arrived.
import { assert, test } from 'orca/testing'
import { letterAt, wordsSent } from '../test-fixtures'
import type { ItemKey } from '../items'
import type { Board, BotItem, NoteRequest, NoteSending } from '../protocol'
import type { DraftNote, StoredNotes } from './draft-notes'
import type { MountedNode } from './mounted'
import {
  ask,
  BOT,
  inEnglish,
  mouse,
  panel,
  pickIn,
  pin,
  pressLine,
  repliesSent,
  sent,
  three,
  toMerge,
  TWO,
  words,
  type Panel,
  type World
} from './whole-panel'

const keyOf = (number: number): ItemKey => `${BOT}#${number}`
const note = (id: string, fields: Partial<DraftNote> = {}): DraftNote => ({
  id,
  number: letterAt(id),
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
/**
 * Time goes by for the clock and the timers alike. What is removed goes by both: each time the board is read its timer
 * starts again, with what the clock says is left.
 */
const goesBy = async (on: Panel, ms: number) => {
  for (let gone = 0; gone < ms; gone += 1_000) {
    await on.settle(1_000)
    await on.pass(1_000)
  }
  await on.settle(1_000)
}
const presses = ({ asked }: Panel) =>
  asked.filter(({ name }) => name === 'item.notes').map(({ input }) => input as NoteRequest)
const storedIds = ({ stored }: Panel, number = 1) =>
  ((stored.get(`notes ${keyOf(number)}`) as StoredNotes | undefined)?.notes ?? []).map(({ id }) => id)
const parts = (on: Panel) => words(on.root, '.notes .notes-h')
const buttons = (on: Panel) => words(on.root, '.notes .notes-go button')

/** The panel with the card of item 1 open and the notes `a` and `b` on its question, unless it holds others. */
const withNotes = (
  check: (on: Panel) => Promise<void>,
  world: World = {},
  items: BotItem[] = [ask(1), ask(2)],
  quality: Board['quality'] = {}
) =>
  inEnglish(() =>
    panel(items, [pin(1)], check, quality, {}, { opened: 1, stored: [holds(1, note('a'), note('b'))], ...world })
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
      assert.ok(words(on.root, '.notes .error').includes('Note 2 was not sent. Its words are not stored yet'))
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
    await pressLine(on, 0)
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
      assert.ok(on.root.text.includes('Note 2 was not sent. Changed meanwhile'), on.root.text)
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
      await pressLine(on, 0)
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
      await goesBy(on, LEAVES)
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
    const undos = on.root.all('button').filter((one) => nameOf(one) === 'Undo removing 2 notes')
    assert.equal(undos.length, 2, 'in the header and in their place')
    assert.ok(undos.every((one) => one.matches('.take-back')))
    await on.press('Undo removing 2 notes')
    assert.deepEqual(words(on.root, '.closed-notes .note-text'), ['Words a', 'Words b'])
    await on.press('Remove them')
    await goesBy(on, LEAVES)
    assert.equal(on.root.all('.closed-notes').length, 0)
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

const focused = () => document.activeElement as unknown as MountedNode
/** The keyboard on the button, which is then pressed with it. */
async function pressWithKey(on: Panel, label: string): Promise<void> {
  on.button(label)!.focus()
  await on.press(label)
}
const nameOf = (one: MountedNode) => one.attributes['aria-label'] ?? one.text.trim()
/** The keyboard is on something of the card that the next key does not answer with. */
const isOnReply = () => !!focused().closest('.replies') || !focused().isConnected

test(
  'after Send the keyboard is on Undo, after Undo on Send, and once Undo is over on no reply',
  withNotes(async (on) => {
    await pressWithKey(on, 'Send 2 notes now')
    assert.equal(nameOf(focused()), 'Undo sending 2 notes')
    await pressWithKey(on, 'Undo sending 2 notes')
    assert.equal(nameOf(focused()), 'Send 2 notes now')
    await pressWithKey(on, 'Send 2 notes now')
    await on.notesBecome('sent')
    assert.ok(focused().isConnected && !isOnReply(), nameOf(focused()))
    assert.ok(focused().matches('.notes'), 'on the part of the notes that were sent')
  })
)

test(
  'after Remove the keyboard is on the next note, and after the last on no reply, also once they are gone',
  withNotes(async (on) => {
    await pressWithKey(on, 'Remove note 1')
    assert.equal(nameOf(focused()), 'Remove note 2')
    await pressWithKey(on, 'Remove note 2')
    assert.ok(focused().isConnected && !isOnReply(), nameOf(focused()))
    await goesBy(on, LEAVES)
    assert.equal(on.root.all('.notes').length, 0)
    assert.ok(focused().matches('button.item'), nameOf(focused()))
  })
)

test(
  'after the last note of the list is removed the keyboard is on the one before it, and after its Undo on it again',
  withNotes(async (on) => {
    await pressWithKey(on, 'Remove note 2')
    assert.equal(nameOf(focused()), 'Remove note 1')
    await pressWithKey(on, 'Undo removing note 2')
    assert.equal(nameOf(focused()), 'Remove note 2')
  })
)

test(
  'a double click on Remove takes one note away, which comes back with its words',
  withNotes(async (on) => {
    const first = on.button('Remove note 1')!
    await on.pressAt(first)
    // what is under the pointer by now
    await on.pressAt(on.button('Undo removing note 1')!, { slid: true, count: 2 })
    assert.deepEqual(words(on.root, '.notes .note-text'), ['Words a', 'Words b'])
    assert.ok(on.button('Undo removing note 1') && on.button('Remove note 2'), 'the second press did nothing')
    assert.ok(on.root.text.includes('Send note now'), 'it does not count any more')
    assert.ok(!on.button('Undo removing note 1')!.matches('.take-back'), 'a word beside Change and Remove')
    await on.pressAt(on.button('Undo removing note 1')!)
    assert.deepEqual(parts(on), ['2 notes not sent yet'])
    await on.press('Remove note 1')
    await goesBy(on, LEAVES)
    assert.deepEqual(storedIds(on), ['b'])
    assert.ok(on.button('Remove note 2'), 'the other keeps its number')
  })
)

test(
  'after Send, Undo and Remove by mouse the keyboard is on the notes, where Space presses nothing',
  withNotes(async (on) => {
    const isOnNotes = () => focused().isConnected && focused().matches('.notes')
    for (const label of ['Send 2 notes now', 'Undo sending 2 notes', 'Remove note 1', 'Undo removing note 1']) {
      await mouse(on, on.button(label)!)
      assert.ok(isOnNotes(), label)
    }
    await mouse(on, on.button('Send 2 notes now')!)
    await on.notesBecome('sent')
    assert.ok(isOnNotes(), 'once they are sent')
  })
)
test(
  'the second press of a double click on Send is refused by the Undo there, and leaves the keyboard beside it',
  withNotes(async (on) => {
    await mouse(on, on.button('Send 2 notes now')!)
    await mouse(on, on.button('Undo sending 2 notes')!, 2)
    assert.ok(on.button('Undo sending 2 notes') && focused().matches('.notes'), nameOf(focused()))
  })
)
test(
  'a key after a press of the mouse goes on as keys do: from Send to Undo',
  withNotes(async (on) => {
    await mouse(on, on.button('Send 2 notes now')!)
    await mouse(on, on.button('Undo sending 2 notes')!)
    on.button('Send 2 notes now')!.focus()
    await on.key('Enter', focused())
    await on.press('Send 2 notes now')
    assert.equal(nameOf(focused()), 'Undo sending 2 notes')
  })
)

const changing = ({ root }: Panel) => root.all('.notes textarea')[0]
test(
  'a double click on Change opens the field and leaves the keyboard in it, also where Done is narrower',
  withNotes(async (on) => {
    for (const under of [() => on.button('Change note 1')!, () => on.root.all('.notes li')[0]!]) {
      await mouse(on, on.button('Change note 1')!)
      await mouse(on, under(), 2)
      assert.ok(changing(on) && focused() === changing(on), nameOf(focused()))
      await mouse(on, on.button('Change note 1')!)
      assert.ok(!changing(on), 'one press on Done closes it')
    }
    assert.deepEqual(presses(on), [])
  })
)

test(
  'the keyboard is on Change, never on Send, once Done closed the field, by one press or two',
  withNotes(async (on) => {
    for (const presses of [[1], [1, 2]]) {
      await mouse(on, on.button('Change note 1')!)
      for (const count of presses) await mouse(on, on.button('Change note 1')!, count)
      assert.ok(!changing(on))
      assert.equal(nameOf(focused()), 'Change note 1')
    }
    // the keyboard was still in the field as it went
    await mouse(on, on.button('Change note 1')!)
    changing(on)!.focus()
    await on.pressAt(on.button('Change note 1')!)
    assert.ok(focused().matches('.notes'), nameOf(focused()))
  })
)

test(
  'a removed note is not sent, and does not come back when the panel is closed right after',
  withNotes(async (on) => {
    await on.press('Remove note 1')
    await on.press('Send note now')
    assert.deepEqual(
      presses(on).map(({ notes }) => notes.map(({ id }) => id)),
      [['b']]
    )
    await on.press('Undo sending 1 note')
    await on.reopen()
    if (!on.root.all('.notes').length) await pressLine(on, 0)
    assert.deepEqual(parts(on), ['1 note not sent yet'], 'it counts for nothing')
    assert.ok(on.button('Undo removing note 1'), 'the rest of its time it can still be taken back')
    await on.press('Yes')
    await goesBy(on, LEAVES)
    assert.deepEqual(
      (sent(on.asked)[0] as { notes: { id: string }[] }).notes.map(({ id }) => id),
      ['b']
    )
    assert.ok(!storedIds(on).includes('a'))
  })
)
test(
  'a note whose removal was taken back stays, also once the panel was closed, in its place and with its number',
  withNotes(async (on) => {
    await on.press('Remove note 1')
    await on.press('Undo removing note 1')
    await on.settle(LEAVES)
    await on.reopen()
    assert.deepEqual(storedIds(on), ['a', 'b'])
    if (!on.root.all('.notes').length) await pressLine(on, 0)
    assert.deepEqual(words(on.root, '.notes .mark-n'), ['1', '2'])
  })
)
test(
  'a note written on in another panel after it was removed here stays, with these words',
  withNotes(async (on) => {
    await on.press('Remove note 1')
    const key = `notes ${keyOf(1)}`
    const { notes, removed } = on.stored.get(key) as StoredNotes
    const { removing: _, ...before } = notes[0]!
    on.stored.set(key, {
      notes: [{ ...before, text: 'Words a, and lower', changed: before.changed! + 1 }, notes[1]!],
      removed
    })
    await on.fire('storage', { key })
    await goesBy(on, LEAVES)
    assert.deepEqual(storedIds(on), ['a', 'b'])
    assert.deepEqual(words(on.root, '.notes .note-text'), ['Words a, and lower', 'Words b'])
  })
)

/** Presses the button that slid under a pointer at rest: it must do nothing, then works once aimed at. */
async function slidesUnder(on: Panel, from: MountedNode, label: string, name: string): Promise<void> {
  const count = () => on.asked.filter((one) => one.name === name).length
  const before = count()
  await on.rest(from)
  await on.pressAt(on.button(label)!, { slid: true })
  assert.equal(count(), before, `${label} was not aimed at`)
  await on.pressAt(on.button(label)!)
  assert.equal(count(), before + 1, label)
}
test(
  'a press meant for what was there before does not send notes, take them back, send them again or settle them',
  withNotes(async (on) => {
    await slidesUnder(on, on.button('Yes')!, 'Send 2 notes now', 'item.notes')
    await slidesUnder(on, on.button('Yes')!, 'Undo sending 2 notes', 'item.notes.undo')
    await on.press('Send 2 notes now')
    await on.notesBecome('unknown')
    await slidesUnder(on, on.button('Yes')!, 'They arrived', 'item.notes.arrived')
    await on.change([ask(1), ask(2)])
  })
)
test(
  'Send again is aimed at too, and what a press is about are the words of the notes',
  withNotes(async (on) => {
    await on.press('Send 2 notes now')
    await on.notesBecome('unknown')
    await slidesUnder(on, on.button('Yes')!, 'Send again', 'item.notes')
    await on.press('Undo sending 2 notes')
    const about = () => on.root.all('.notes .notes-go')[0]!.attributes['data-asked']!
    const before = about()
    assert.ok(before.includes('Words a'))
    await on.press('Change note 1')
    await on.type('Other words', on.root.all('.notes textarea')[0])
    assert.notEqual(about(), before)
  })
)

test(
  'Enter that ends a Korean letter does not end the note, Command and Enter sends from it',
  withNotes(async (on) => {
    await on.press('Change note 1')
    const field = on.root.all('.notes textarea')[0]!
    field.send('keydown', { key: 'Enter', isComposing: true })
    await on.settle()
    assert.equal(on.root.all('.notes textarea').length, 1)
    field.send('keydown', { key: 'Enter', metaKey: true })
    await on.settle()
    assert.deepEqual(
      presses(on).map(({ notes }) => notes.map(({ id }) => id)),
      [['a', 'b']]
    )
    assert.equal(nameOf(focused()), 'Undo sending 2 notes')
  })
)

test(
  'notes that leave can not be changed or removed, and have one Undo which ends with its time',
  withNotes(async (on) => {
    await on.press('Send 2 notes now')
    assert.ok(!on.button('Change note 1') && !on.button('Remove note 1'))
    await on.notesBecome('sending')
    const undo = on.root.all('.notes [data-notes-do="undo"]')
    assert.ok(undo[0]!.matches('.take-back'), 'filled like every Undo of what is leaving')
    assert.deepEqual(
      undo.map((one) => one.attributes.disabled),
      ['true']
    )
    undo[0]!.press()
    await on.settle()
    assert.ok(!on.asked.some(({ name }) => name === 'item.notes.undo'))
  })
)

test(
  'the numbers of the notes go on after some were sent, and the parts of two sendings stay two',
  withNotes(
    async (on) => {
      await on.press('Send note now')
      await on.notesBecome('sent')
      assert.deepEqual(words(on.root, '.notes .mark-n'), ['3', '1', '2'])
      assert.deepEqual(parts(on), [`1 note sent to ${BOT}`, `2 notes sent to ${BOT}`])
    },
    {
      stored: [holds(1, note('a'), note('b'), note('c'))],
      sendings: () => [
        {
          id: 's0',
          bot: BOT,
          number: 1,
          question: note('a').question,
          notes: ['a', 'b'],
          words: wordsSent('a', 'b'),
          state: 'sent',
          at: Date.now() - 60_000
        }
      ]
    }
  )
)

test(
  'words written in another panel while an answer left are kept and not called sent',
  inEnglish(async () => {
    let went: NoteSending[] = []
    await withNotes(
      async (on) => {
        await on.press('Change note 1')
        await on.type('Words a, and lower', on.root.all('.notes textarea')[0])
        // the other panel's answer took both along as they were
        went = [
          {
            id: 's0',
            bot: BOT,
            number: 1,
            question: note('a').question,
            notes: ['a', 'b'],
            words: wordsSent('a', 'b'),
            state: 'sent',
            at: Date.now(),
            answer: true
          }
        ]
        await on.change([ask(1), ask(2)])
        await on.press('Done')
        assert.deepEqual(parts(on), ['1 note not sent yet', `1 note sent to ${BOT} with your answer`])
        assert.deepEqual(words(on.root, '.notes .note-text'), ['Words a, and lower', 'Words b'])
        await on.press('Send note now')
        assert.deepEqual(
          presses(on)[0]!.notes.map(({ text }) => text),
          ['Words a, and lower']
        )
      },
      { sendings: () => went }
    )()
  })
)

const AGAIN = ask(1, { questionId: 'q1b', question: 'And now?' })
for (const width of [380, 1_585])
  test(
    `notes on the earlier version are told of as the new question is answered, at ${width} px`,
    withNotes(
      async (on) => {
        await on.change([AGAIN, ask(2)])
        const row = () => on.root.all('li.thread .item')[0]!.text
        assert.ok(row().includes('You: new question, 2 notes not sent'), row())
        await on.press('Yes')
        await on.settle(LEAVES)
        assert.match(on.root.all('.told')[0]!.text, /2 notes not sent\. .*was sent to Garden Builder/)
        const at = Date.now()
        const yourAnswer = { at, answers: [{ question: 'And now?', reply: 'Yes' }], asked: 'q1b', noReply: false }
        const answered = { status: 'waiting', question: null, questionId: null, quickReply: null } as const
        await on.change([ask(1, { ...answered, answeredAt: at, yourAnswer }), ask(2)])
        assert.ok(row().includes('You: 2 notes not sent'), row())
        if (!on.root.all('.notes').length) await pressLine(on, 0)
        assert.deepEqual(parts(on), [`2 notes on the earlier version not sent: ${BOT} has asked again since`])
      },
      { width }
    )
  )

test(
  'after a press that is refused the board is read again: notes that went all the same are not left as not sent',
  inEnglish(async () => {
    let went: NoteSending[] = []
    await withNotes(
      async (on) => {
        await on.press('Send 2 notes now')
        assert.deepEqual(parts(on), [`2 notes sent to ${BOT}`])
      },
      {
        sendings: () => went,
        notesPressed: ({ notes, question }) => {
          const ids = notes.map(({ id }) => id)
          const words = wordsSent(...ids)
          went = [{ id: 's0', bot: BOT, number: 1, question, notes: ids, words, state: 'sent', at: Date.now() }]
          return { taken: false, reason: 'These notes were sent, or are on their way' }
        }
      }
    )()
  })
)

test(
  'a press meant for what was there before removes no note, and a second one on Remove is none of its own',
  withNotes(async (on) => {
    await on.rest(on.button('Yes')!)
    await on.pressAt(on.button('Remove note 1')!, { slid: true })
    assert.ok(on.button('Remove note 1'), 'it was not aimed at')
    await on.pressAt(on.button('Remove note 1')!)
    // the row of the second note slid to where the first was
    await on.pressAt(on.button('Remove note 2')!, { slid: true })
    await on.pressAt(on.button('Remove note 2')!, { slid: true, count: 2 })
    assert.ok(on.button('Remove note 2'))
    await on.pressAt(on.button('Remove note 2')!)
    assert.ok(on.button('Undo removing note 2'))
  })
)

test(
  'the notes of a closed item are removed, and all brought back, only by a press that was aimed',
  withNotes(async (on) => {
    /** The one in the place of the button, not the one said over the panel. */
    const undo = () => on.root.all('[data-notes-do="restore all"]')[0]!
    await on.finish(1)
    await on.change([ask(2)])
    on.root.all('.closed-notes-head')[0]!.press()
    await on.settle()
    await on.rest(on.button('Copy')!)
    await on.pressAt(on.button('Remove them')!, { slid: true })
    assert.ok(on.button('Remove them'))
    await on.pressAt(on.button('Remove them')!)
    assert.ok(!on.button('Remove them'))
    await on.pressAt(undo(), { slid: true })
    assert.ok(!on.button('Remove them'), 'the Undo in its place was not aimed at')
    await on.pressAt(undo())
    assert.ok(on.button('Remove them'))
  })
)

test(
  'no notes leave while a merge of the item runs',
  inEnglish(async () => {
    let over = () => {}
    const { item, quality } = toMerge(1)
    await withNotes(
      async (on) => {
        await on.press('Merge example/garden-app#42')
        await on.press('Merge')
        const send = on.root.all('[data-notes-do="send"]')[0]!
        assert.equal(send.attributes.disabled, 'true')
        over()
      },
      { mergeTakes: new Promise((done) => (over = done)) },
      [item, ask(2)],
      quality
    )()
  })
)

test(
  'the question stays as it is while the cursor is in a note on it, and the next one comes after',
  withNotes(async (on) => {
    await on.press('Change note 1')
    await on.change([ask(1, { questionId: 'q1b', question: 'And now?' }), ask(2)])
    assert.equal(on.root.all('.notes textarea').length, 1)
    assert.ok(!parts(on)[0]!.includes('on the earlier version'), 'the card still asks what the note is on')
  })
)

test(
  'a note written while the answer leaves stays with those before it when the answer is taken back',
  inEnglish(() => {
    const later = note('c', { changed: Date.now() + 60_000 })
    return withNotes(async (on) => {
      await on.type('Half')
      await on.press('No')
      const key = `notes ${keyOf(1)}`
      // written in another panel
      on.stored.set(key, { notes: [note('a'), note('b'), later], removed: {} })
      await on.fire('storage', { key })
      await on.settle(200)
      await on.press('Undo sending No')
      assert.deepEqual(words(on.root, '.notes .note-text'), ['Words a', 'Words b', 'Words c'])
      assert.equal(on.root.all('.own')[0]!.attributes.value, 'Half')
      await on.settle(LEAVES)
      assert.deepEqual([sent(on.asked), presses(on)], [[], []])
    })()
  })
)
