// Marking a picture opened large, in the whole panel: by pointer and by keyboard, what stays open when the bot asks
// again meanwhile, and what a key or a press does and does not reach.
import { assert, test } from 'orca/testing'
import { letterAt } from '../test-fixtures'
import type { BotItem, ItemDetail, NoteRequest } from '../protocol'
import { MAX_NOTES } from '../notes'
import type { DraftNote, StoredNotes } from './draft-notes'
import type { MountedNode } from './mounted'
import { ask, BOT, inEnglish, mouse, panel, part, pin, sent, TWO, words, type Panel, type World } from './whole-panel'

const KEY = `notes ${BOT}#1`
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
const READ = { state: 'read', type: 'image/png', data: 'AAAA', parts: 1 }
const layer = ({ root }: Panel) => root.all('.mark-layer')[0]!
const field = ({ root }: Panel) => root.all('.note-box textarea')[0]
const focused = () => document.activeElement as unknown as MountedNode
const isLarge = ({ root }: Panel) => root.all('dialog.large').length === 1
const stored = ({ stored: all }: Panel) => (all.get(KEY) as StoredNotes | undefined)?.notes ?? []
const presses = ({ asked }: Panel) =>
  asked.filter(({ name }) => name === 'item.notes').map(({ input }) => input as NoteRequest)

/** From one point of the layer to another, in px on screen: the picture is drawn at half its size. */
async function drag(on: Panel, [x, y]: [number, number], [toX, toY]: [number, number] = [x, y]): Promise<void> {
  const one = layer(on)
  const { left, top } = one.getBoundingClientRect()
  const at = (px: number, py: number) => ({ button: 0, pointerId: 1, clientX: left + px, clientY: top + py })
  one.send('pointerdown', at(x, y))
  one.send('pointermove', at(toX, toY))
  one.send('pointerup', at(toX, toY))
  await on.settle()
}
/** A key on the layer or in a note, as the dialog hears it after them. */
const key = (on: Panel, name: string, fields: Record<string, unknown> = {}, where = focused()) => {
  where.send('keydown', { key: name, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...fields })
  return on.settle()
}

/** The panel with the picture of item 1 open over it and, unless told otherwise, the marking on. */
const marking = (check: (on: Panel) => Promise<void>, world: World = {}, start = true, items = [ask(1)]) =>
  inEnglish(() =>
    panel(
      items,
      [pin(1)],
      async (on) => {
        if (!on.button('Enlarge picture Bed map')) await on.press(on.button('1 picture') ? '1 picture' : '2 pictures')
        await on.press('Enlarge picture Bed map')
        await on.settle()
        if (start) await on.press(on.root.all('.mark-toggle')[0]!.text.trim())
        await check(on)
      },
      {},
      {},
      { opened: 1, picture: READ, ...world }
    )
  )

test(
  'a press marks a place and a drag an area, in px of the picture itself, each with a note under the question',
  marking(async (on) => {
    await drag(on, [30, 40])
    assert.ok(focused() === field(on), 'the keyboard is in its note')
    await on.type('Wider', field(on))
    await on.press('Done')
    await drag(on, [100, 50], [150, 90])
    await on.type('Less of this', field(on))
    await on.press('Done')
    await on.settle(1_000)
    assert.deepEqual(
      stored(on).map(({ question, file, place, size, text }) => ({ question, file, place, size, text })),
      [
        { place: { x: 60, y: 80 }, text: 'Wider' },
        { place: { x: 200, y: 100, w: 100, h: 80 }, text: 'Less of this' }
      ].map((own) => ({ question: note('').question, file: note('').file, size: note('').size, ...own }))
    )
    assert.deepEqual(words(on.root, '.note-pin b'), ['1', '2'])
    assert.deepEqual(sent(on.asked), [])
  })
)

test(
  'nothing is marked until it is asked for, and a note without words is none',
  marking(
    async (on) => {
      await drag(on, [30, 40])
      assert.ok(!field(on))
      await on.press('Mark up')
      await drag(on, [60, 40])
      await on.press('Done')
      await on.settle(1_000)
      assert.equal(on.root.all('.note-pin').length, 0)
      assert.equal(stored(on).length, 0)
      assert.equal(on.root.all('.notes').length, 0)
    },
    {},
    false
  )
)

test(
  'the keyboard alone marks: arrows move the cross, Shift and arrows draw a box, Enter writes there',
  marking(async (on) => {
    assert.ok(focused() === layer(on))
    await key(on, 'ArrowRight')
    await key(on, 'ArrowRight')
    await key(on, 'Enter')
    assert.ok(focused() === field(on))
    await on.type('Here', field(on))
    await key(on, 'Enter')
    assert.ok(!field(on), 'Enter ends the note')
    assert.ok(focused() === layer(on), 'the next key is for the layer')
    await key(on, 'ArrowDown')
    for (let at = 0; at < 2; at++) await key(on, 'ArrowDown', { shiftKey: true })
    for (let at = 0; at < 3; at++) await key(on, 'ArrowRight', { shiftKey: true })
    await key(on, 'Enter')
    await on.type('This area', field(on))
    await key(on, 'Enter')
    await on.settle(1_000)
    assert.deepEqual(
      stored(on).map(({ place }) => place),
      [
        { x: 420, y: 300 },
        { x: 400, y: 300, w: 60, h: 40 }
      ]
    )
  })
)

test(
  'Escape ends the note, then the marking, then the picture, and loses no word',
  marking(async (on) => {
    await drag(on, [30, 40])
    await on.type('Wider', field(on))
    await key(on, 'Escape')
    assert.ok(!field(on) && isLarge(on))
    assert.equal(on.root.all('.mark-layer.on').length, 1)
    await key(on, 'Escape')
    assert.ok(isLarge(on))
    assert.equal(on.root.all('.mark-layer.on').length, 0)
    await key(on, 'Escape', {}, on.root.all('dialog.large')[0])
    assert.ok(!isLarge(on))
    assert.deepEqual(words(on.root, '.notes .note-text'), ['Wider'])
  })
)

test(
  'Escape from a button over the picture ends the marking first too',
  marking(async (on) => {
    await key(on, 'Escape', {}, on.button('Done marking'))
    assert.ok(isLarge(on))
    assert.equal(on.root.all('.mark-layer.on').length, 0)
  })
)

test(
  'Command and Enter in a note sends all that are on the question',
  marking(
    async (on) => {
      await drag(on, [30, 40])
      await on.type('Wider', field(on))
      await key(on, 'Enter', { metaKey: true })
      assert.deepEqual(
        presses(on).map(({ notes }) => notes.map(({ text }) => text)),
        [['Words a', 'Wider']]
      )
      assert.ok(
        words(on.root, '.notes-bar')[0]?.includes('2 notes leaving in a few seconds'),
        words(on.root, '.notes-bar')[0]
      )
      await on.press('Undo sending 2 notes')
      assert.ok(on.root.all('.notes-bar')[0]!.text.includes('Send 2 notes now'))
    },
    { stored: [[KEY, { notes: [note('a')], removed: {} }]] }
  )
)

test(
  'digits and letters typed in a note answer and snooze nothing behind it, nor right after it is closed',
  marking(async (on) => {
    await drag(on, [30, 40])
    for (const one of ['1', 'r', 'Enter']) await on.key(one, field(on) ?? focused())
    await on.key('1')
    await on.key('Escape')
    await on.key('Escape')
    await on.key('1', on.root.all('li.thread')[0])
    await on.settle(5_000)
    assert.deepEqual(sent(on.asked), [])
    assert.ok(!on.asked.some(({ name }) => name === 'item.snooze'))
  })
)

test(
  'a note opens from its mark to be changed, one that was sent only to be read',
  marking(async (on) => {
    await drag(on, [30, 40])
    await on.type('Wider', field(on))
    await on.press('Done')
    on.root.all('.note-pin')[0]!.press()
    await on.settle()
    await on.type('Much wider', field(on))
    await on.press('Done')
    await on.press('Send note now')
    assert.equal(presses(on)[0]!.notes[0]!.text, 'Much wider')
    on.root.all('.note-pin')[0]!.press()
    await on.settle()
    assert.ok(!field(on))
    assert.deepEqual(words(on.root, '.note-box .note-said'), ['Much wider'])
  })
)

const AGAIN = ask(1, { questionId: 'q2', question: 'And now?' })
/** Two versions of one picture, by when they were attached. */
const OLDER = { id: 'p1', name: 'Bed map', at: 1_000 }
const NEWER = { id: 'p2', name: 'Bed map', at: 2_000 }
const detail = (fields: Partial<ItemDetail>) => fields
for (const [what, next, then] of [
  ['the same file', AGAIN, detail({})],
  ['a newer version', AGAIN, detail({ pictures: [NEWER] })],
  ['another file', AGAIN, detail({ pictures: [{ id: 'p3', name: 'Gate' }] })],
  ['no file', AGAIN, detail({ pictures: [] })],
  [
    'several questions',
    ask(1, {
      questionId: 'q2',
      question: TWO[0]!.question,
      moreQuestions: 1,
      asks: TWO.map(({ question }) => question),
      quickReply: null
    }),
    detail({
      decisions: TWO,
      pictures: [{ id: 'p4', name: 'Paths' }],
      parts: { scope: null, shared: '', brief: null, parts: [part({ pictures: ['p4'] }), part()] }
    })
  ]
] as [string, BotItem, Partial<ItemDetail>][])
  for (const width of [380, 1_585])
    test(
      `the picture, the open note and the keyboard stay when the bot asks again with ${what}, at ${width} px`,
      inEnglish(async () => {
        let now: Partial<ItemDetail> = { pictures: [OLDER] }
        await marking(
          async (on) => {
            await drag(on, [30, 40])
            await on.type('Wid', field(on))
            const open = field(on)!
            now = then
            await on.change([next])
            await on.settle()
            await on.settle()
            assert.ok(isLarge(on))
            assert.ok(field(on) === open && focused() === open, 'the same field, with the cursor in it')
            await on.type('Wider', open)
            await on.press('Done')
            await on.settle(1_000)
            assert.deepEqual(
              stored(on).map(({ question, file, text }) => [question.id, file.id, text]),
              [['q1', 'p1', 'Wider']],
              'on the question and the version it was begun for'
            )
            const hints = words(on.root, '.mark-hint').join(' ')
            assert.match(
              hints,
              what === 'a newer version' ? /attached a newer version/ : /asked something else since.*About "Ask 1\?"/
            )
          },
          { width, details: () => now }
        )()
      })
    )

test(
  'a newer version is shown by a press, and marked for the new question; the notes stay with the earlier one',
  inEnglish(async () => {
    let now: Partial<ItemDetail> = { pictures: [OLDER] }
    await marking(
      async (on) => {
        await drag(on, [30, 40])
        await on.type('Wider', field(on))
        await on.press('Done')
        now = { pictures: [NEWER] }
        await on.change([AGAIN])
        await on.settle()
        await on.press('Show the newer one')
        await on.settle()
        assert.equal(on.root.all('.note-pin').length, 0)
        await drag(on, [50, 60])
        await on.type('Still too small', field(on))
        await on.press('Done')
        await on.settle(1_000)
        assert.deepEqual(
          stored(on).map(({ question, file }) => [question.id, file.id]),
          [
            ['q1', 'p1'],
            ['q2', 'p2']
          ]
        )
      },
      { details: () => now }
    )()
  })
)

test(
  'the picture stays when its item closes, and says that its notes can only be copied',
  marking(async (on) => {
    await drag(on, [30, 40])
    await on.type('Wider', field(on))
    await on.press('Done')
    await on.change([])
    assert.ok(isLarge(on))
    assert.ok(words(on.root, '.mark-hint').join(' ').includes('The item is closed since.'))
    assert.deepEqual(words(on.root, '.notes-bar .notes-go button'), ['Copy'])
  })
)

test(
  'nothing can be marked while the notes can not be read, and it says so',
  marking(
    async (on) => {
      const toggle = on.button('Mark up')!
      assert.equal(toggle.attributes.disabled, 'true')
      assert.match(words(on.root, '.mark-hint.error')[0]!, /can not be read right now, so nothing can be marked/)
      toggle.press()
      await on.settle()
      assert.equal(on.root.all('.mark-layer.on').length, 0)
    },
    { unreadable: (one) => one.startsWith('notes '), stored: [[KEY, { notes: [note('a')], removed: {} }]] },
    false
  )
)

test(
  'a note not stored is said on the picture, and its words stay',
  marking(
    async (on) => {
      await drag(on, [30, 40])
      await on.type('Wider', field(on))
      await on.settle(2_000)
      assert.match(words(on.root, '.notes-bar .error')[0]!, /not saved yet/)
      assert.equal(field(on)!.attributes.value, 'Wider')
    },
    { unwritable: (one) => one.startsWith('notes ') }
  )
)

test(
  'no note is begun that the item has no room for, and it says so',
  marking(
    async (on) => {
      await drag(on, [30, 40])
      assert.ok(!field(on))
      assert.match(words(on.root, '.notes-bar .error')[0]!, /takes no more notes/)
    },
    {
      stored: [
        [
          KEY,
          {
            notes: Array.from({ length: MAX_NOTES }, (_, at) =>
              note(`n${at}`, {
                text: 'w'.repeat(1_000),
                question: { id: 'q0', text: 'Before?' },
                file: { id: 'p0', name: 'Old' }
              })
            ),
            removed: {}
          }
        ]
      ]
    }
  )
)

test(
  'a picture that can not be shown, or that no question has, is not marked',
  inEnglish(async () => {
    await panel(
      [ask(1)],
      [pin(1)],
      async (on) => assert.ok(!on.button('Mark up')),
      {},
      {},
      { opened: 1, picture: { state: 'too-large' } }
    )
  })
)

test(
  'twenty notes of a thousand characters are all kept, listed and sent in one press',
  marking(
    async (on) => {
      await on.press('Close')
      assert.deepEqual(words(on.root, '.notes .notes-h'), ['20 notes not sent yet'])
      await on.press('Send 20 notes now')
      assert.equal(presses(on)[0]!.notes.length, 20)
    },
    {
      stored: [
        [
          KEY,
          { notes: Array.from({ length: 20 }, (_, at) => note(`n${at}`, { text: 'w'.repeat(1_000) })), removed: {} }
        ]
      ]
    },
    false
  )
)

const isMarking = ({ root }: Panel) => root.all('.mark-layer.on').length === 1
/** The button over the picture, not the one of the card behind it. */
const over = ({ root }: Panel, label: string) =>
  root.all('dialog.large button').find((one) => [one.attributes['aria-label'], one.text.trim()].includes(label))!
const pressOver = (on: Panel, label: string) => {
  over(on, label).press()
  return on.settle()
}
const pins = ({ root }: Panel) => root.all('.note-pin')
/** A press and its release, on the layer or on what lies over it; `count` as the browser counts a double one. */
async function click(on: Panel, element: MountedNode, [x, y]: [number, number], count = 1): Promise<void> {
  const { left, top } = layer(on).getBoundingClientRect()
  const at = { button: 0, pointerId: 1, clientX: left + x, clientY: top + y }
  element.send('pointerdown', at)
  element.send('pointerup', at)
  await on.settle()
  // the browser clicks what the press and the release have in common
  if (element.isConnected) element.send('click', { detail: count })
  await on.settle()
}

test(
  'a double click on a place leaves one open note with the keyboard in it',
  marking(async (on) => {
    await click(on, layer(on), [30, 40])
    await click(on, pins(on)[0]!, [31, 40], 2)
    assert.ok(field(on) && focused() === field(on))
    assert.equal(pins(on).length, 1)
    await on.type('Wider', field(on))
    await on.press('Done')
    await on.settle(600)
    await click(on, pins(on)[0]!, [30, 40])
    assert.equal(field(on)!.attributes.value, 'Wider', 'a mark opens by one press')
    await on.settle(600)
    await click(on, pins(on)[0]!, [30, 40])
    assert.ok(!field(on), 'and closes by another')
  })
)

for (const name of ['Done', 'Remove'])
  test(
    `a double click on ${name} starts no other note`,
    marking(async (on) => {
      await drag(on, [30, 40])
      await on.type('Wider', field(on))
      const button = on.root.all('.note-acts button').find((one) => one.text.trim() === name)!
      await click(on, button, [60, 70])
      await click(on, layer(on), [60, 70], 2)
      assert.ok(!field(on))
      assert.equal(pins(on).length, name === 'Done' ? 1 : 0)
    })
  )

test(
  'a double click on Mark up begins the marking and leaves the keyboard on the picture, one on Done marking ends it',
  marking(
    async (on) => {
      const toggle = () => on.root.all('.mark-toggle')[0]!
      for (const isOn of [true, false]) {
        for (const count of [1, 2]) await mouse(on, toggle(), count)
        assert.equal(layer(on).matches('.on'), isOn)
        assert.ok(focused() === (isOn ? layer(on) : toggle()))
      }
    },
    {},
    false
  )
)

test(
  'the last mark removed with the mouse leaves the keyboard on the picture, not on Send for the notes on others',
  marking(
    async (on) => {
      const other = () => on.root.all('dialog [data-notes-do="send"]')
      await drag(on, [30, 40])
      await on.type('Wider', field(on))
      assert.equal(other().length, 1)
      const button = on.root.all('.note-acts button').find((one) => one.text.trim() === 'Remove')!
      await click(on, button, [60, 70])
      await on.settle()
      assert.ok(other().length === 1 && focused() === layer(on))
    },
    { stored: [[KEY, { notes: [note('a', { file: { id: 'p0', name: 'Old' } })], removed: {} }]] }
  )
)

test(
  'only the left button marks, without Control, and a drag that leaves the picture ends at its edge',
  marking(async (on) => {
    const { left, top } = layer(on).getBoundingClientRect()
    for (const [nth, how] of [{ button: 2 }, { button: 1 }, { button: 0, ctrlKey: true }].entries()) {
      // each somewhere else: two on one spot are one double click
      const at = { pointerId: 1, clientX: left + 30 + nth * 40, clientY: top + 40, ...how }
      layer(on).send('pointerdown', at)
      layer(on).send('pointerup', at)
      await on.settle()
      assert.ok(!field(on), JSON.stringify(how))
    }
    await drag(on, [300, 200], [5_000, 5_000])
    await on.type('The corner', field(on))
    await on.press('Done')
    await on.settle(1_000)
    assert.deepEqual(
      stored(on).map(({ place }) => place),
      [{ x: 600, y: 400, w: 200, h: 200 }]
    )
  })
)

test(
  'Escape during a drag ends the drag alone, and letting go then marks nothing',
  marking(async (on) => {
    const { left, top } = layer(on).getBoundingClientRect()
    const at = (x: number) => ({ button: 0, pointerId: 1, clientX: left + x, clientY: top + 40 })
    layer(on).send('pointerdown', at(30))
    layer(on).send('pointermove', at(90))
    await on.settle()
    assert.equal(pins(on).length, 1)
    await key(on, 'Escape', {}, layer(on))
    assert.ok(isLarge(on) && isMarking(on))
    layer(on).send('pointerup', at(120))
    await on.settle()
    assert.ok(!field(on))
    assert.equal(pins(on).length, 0)
  })
)

test(
  'Escape from any button of the picture closes the open note first',
  marking(
    async (on) => {
      await drag(on, [30, 40])
      await on.type('Wider', field(on))
      await key(on, 'Escape', {}, over(on, 'Send 2 notes now'))
      assert.ok(!field(on) && isMarking(on) && isLarge(on))
      await key(on, 'Escape', {}, over(on, 'Send 2 notes now'))
      assert.ok(!isMarking(on) && isLarge(on))
    },
    { stored: [[KEY, { notes: [note('a')], removed: {} }]] }
  )
)

test(
  'Done marking closes the open note too and keeps its words',
  marking(async (on) => {
    await drag(on, [30, 40])
    await on.type('Wider', field(on))
    await on.press('Done marking')
    assert.ok(!field(on) && !isMarking(on) && isLarge(on))
    await on.settle(1_000)
    assert.deepEqual(
      stored(on).map(({ text }) => text),
      ['Wider']
    )
  })
)

test(
  'arrows move the cross from a mark and from Done marking too, and never change the picture',
  marking(
    async (on) => {
      const crossAt = () => on.root.all('.mark-cross')[0]?.style.cssText
      await key(on, 'ArrowRight', {}, on.button('Done marking'))
      const first = crossAt()
      assert.ok(first)
      assert.match(words(on.root, '.mark-layer [role="status"]')[0]!, /^Cross at 400, 300$/)
      await key(on, 'ArrowRight', {}, pins(on)[0])
      assert.notEqual(crossAt(), first)
      assert.ok(focused() === layer(on), 'Enter then marks there')
      assert.equal(on.root.all('dialog.large')[0]!.attributes['aria-label'], 'Bed map')
      await key(on, 'Enter')
      assert.ok(pins(on).some((one) => one.attributes['aria-label'] === 'New note, nothing written yet'))
    },
    {
      details: () => ({
        pictures: [
          { id: 'p1', name: 'Bed map' },
          { id: 'p2', name: 'Gate' }
        ]
      }),
      stored: [[KEY, { notes: [note('a')], removed: {} }]]
    }
  )
)

test(
  'Enter that ends a Korean letter does not end the note on the picture',
  marking(async (on) => {
    await drag(on, [30, 40])
    await key(on, 'Enter', { isComposing: true })
    assert.ok(field(on) && isLarge(on))
  })
)

test(
  'a press beside the picture does not close it while it is marked',
  marking(async (on) => {
    await drag(on, [30, 40])
    await on.type('Wider', field(on))
    const stage = on.root.all('dialog.large')[0]!
    for (const one of [layer(on).parentNode!, on.root.all('.large')[0]!]) {
      one.send('click', { detail: 1 })
      await on.settle()
      assert.ok(stage.isConnected && isLarge(on) && isMarking(on))
    }
  })
)

test(
  'on the picture too the keyboard goes from Send to Undo and back, and after Remove to the next mark',
  marking(
    async (on) => {
      const name = () => focused().attributes['aria-label'] ?? focused().text.trim()
      over(on, 'Send 2 notes now').focus()
      await pressOver(on, 'Send 2 notes now')
      assert.equal(name(), 'Undo sending 2 notes')
      await pressOver(on, 'Undo sending 2 notes')
      assert.equal(name(), 'Send 2 notes now')
      pins(on)[0]!.press()
      await on.settle()
      await pressOver(on, 'Remove')
      assert.equal(name(), 'Note 2: Words b')
      assert.deepEqual(words(on.root, '.note-pin b'), ['2'])
      await pressOver(on, 'Undo removing note 1')
      assert.deepEqual(words(on.root, '.note-pin b'), ['1', '2'])
    },
    { stored: [[KEY, { notes: [note('a'), note('b', { place: { x: 300, y: 200 } })], removed: {} }]] }
  )
)

test(
  'what is said over and under the picture has one place for as long as it is marked, and the line over it none before',
  inEnglish(async () => {
    let now: Partial<ItemDetail> = { pictures: [OLDER] }
    await marking(
      async (on) => {
        const places = () => ['.large-head .large-says', '.large-foot .notes-bar'].map((match) => on.root.all(match)[0])
        assert.ok(!places()[0] && places()[1], 'the picture has the room of what is not said')
        await on.press('Mark up')
        const before = places()
        assert.ok(before.every(Boolean))
        await drag(on, [30, 40])
        await on.type('Wider', field(on))
        await on.press('Done')
        await on.press('Send note now')
        now = { pictures: [NEWER] }
        await on.change([AGAIN])
        await on.settle()
        assert.match(before[0]!.text, /attached a newer version/)
        assert.deepEqual(
          places().map((one, at) => one === before[at]),
          [true, true]
        )
        assert.ok(on.button('Show the newer one')!.attributes['data-aimed'], 'it is pressed only when aimed at')
      },
      { details: () => now },
      false
    )()
  })
)

test(
  'what went of the notes by several sendings is one line under the picture, however many they were',
  marking(async (on) => {
    for (let at = 5; at > 0; at--) {
      await drag(on, [30 * at, 40])
      await on.type(`Words ${at}`, field(on))
      await key(on, 'Enter', { metaKey: true })
      await on.notesBecome('sent')
    }
    assert.deepEqual(words(on.root, '.notes-bar-part'), [`5 notes sent to ${BOT}.`])
    assert.ok(on.root.all('.notes').length === 5, 'the card has each sending by itself')
  }, {})
)

test(
  'a drag that leaves the picture ends at its edge',
  marking(async (on) => {
    await drag(on, [300, 200], [900, -50])
    await on.type('Up here', field(on))
    await on.press('Done')
    await on.settle(1_000)
    assert.deepEqual(stored(on)[0]!.place, { x: 600, y: 0, w: 200, h: 400 })
  })
)

test(
  'a press in the open note is not one on the picture',
  marking(async (on) => {
    await drag(on, [30, 40])
    await on.type('Wider', field(on))
    const open = field(on)!
    await click(on, open, [60, 60])
    assert.ok(field(on) === open && pins(on).length === 1)
    await click(on, on.root.all('.note-at')[0]!, [60, 60])
    assert.ok(field(on) === open && pins(on).length === 1)
  })
)

test(
  'Enter held down on the cross writes nothing: each note is a press of its own',
  marking(async (on) => {
    await key(on, 'ArrowRight')
    await key(on, 'Enter', { repeat: true })
    assert.ok(!field(on))
    await key(on, 'Enter')
    assert.ok(field(on))
  })
)

test(
  'a removed note still counts for the number of the next one, as its Undo brings it back',
  marking(
    async (on) => {
      await pressOver(on, 'Note 1: Words a')
      await pressOver(on, 'Remove')
      await drag(on, [90, 90])
      await on.type('Next', field(on))
      await on.press('Done')
      assert.deepEqual(words(on.root, '.note-pin b'), ['2'])
      await pressOver(on, 'Undo removing note 1')
      assert.deepEqual(words(on.root, '.note-pin b'), ['1', '2'])
    },
    { stored: [[KEY, { notes: [note('a')], removed: {} }]] }
  )
)

test(
  'after Send, Undo and Undo of a removal by mouse the keyboard is beside them on the picture, where Space presses nothing',
  marking(
    async (on) => {
      const isBeside = () => focused().isConnected && focused().matches('.notes-bar-part')
      for (const label of ['Send 2 notes now', 'Undo sending 2 notes', 'Send 2 notes now']) {
        await mouse(on, over(on, label))
        assert.ok(isBeside(), label)
      }
      await on.notesBecome('sent')
      assert.ok(isBeside(), 'once they are sent')
      assert.ok(isLarge(on))
    },
    { stored: [[KEY, { notes: [note('a'), note('b', { place: { x: 300, y: 200 } })], removed: {} }]] }
  )
)
test(
  'the keyboard is beside the others after the Undo of a removal by mouse on the picture',
  marking(
    async (on) => {
      pins(on)[0]!.press()
      await on.settle()
      await pressOver(on, 'Remove')
      await mouse(on, over(on, 'Undo removing note 1'))
      assert.ok(focused().isConnected && focused().matches('.notes-bar-part'))
      assert.deepEqual(words(on.root, '.note-pin b'), ['1', '2'])
    },
    { stored: [[KEY, { notes: [note('a'), note('b', { place: { x: 300, y: 200 } })], removed: {} }]] }
  )
)
