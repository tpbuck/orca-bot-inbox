// The notes of the drafts in the plugin's store: read back as the panel opens, and kept there whatever is answered,
// asked or closed meanwhile, whatever another panel stores, and whatever the store fails to take.
import { assert, test } from 'orca/testing'
import { letterAt, wordsSent } from '../test-fixtures'
import { html, render, useState } from '../vendor/preact.mjs'
import type { ItemKey } from '../items'
import type { NoteSending } from '../protocol'
import type { DraftNote, StoredNotes } from './draft-notes'
import type { Drafts } from './drafts'
import { MountedNode } from './mounted'
import { useStoredNotes, type NotesState } from './stored-notes'
import { ask, BOT, inEnglish, NOW, panel, pin, repliesSent, type Panel, type World } from './whole-panel'

const keyOf = (number: number): ItemKey => `${BOT}#${number}`
const KEY = keyOf(1)
const note = (id: string, text = `Words ${id}`): DraftNote => ({
  id,
  number: letterAt(id),
  question: { id: 'q1', text: 'Ask 1?' },
  file: { id: 'p1', name: 'Bed map' },
  place: { x: 10, y: 20 },
  size: { w: 800, h: 600 },
  text
})
const holds = (number: number, ...notes: DraftNote[]): [string, unknown] => [
  `notes ${keyOf(number)}`,
  { notes, removed: {} }
]
const before = [holds(1, note('a'), note('b'))]
/** Past the time to take an answer back. */
const LEAVES = 5_000
/** Past the time after which a save or a read that failed is tried again. */
const AGAIN = 6_000
const storedOf = (stored: Map<string, unknown>, number = 1) =>
  ((stored.get(`notes ${keyOf(number)}`) as StoredNotes | undefined)?.notes ?? []).map(({ text }) => text)

test(
  'notes stay stored as their question is answered, its draft ends, its item closes and the panel opens anew',
  inEnglish(() =>
    panel(
      [ask(1), ask(2)],
      [pin(1)],
      async (on) => {
        await on.press('Yes')
        await on.settle(LEAVES)
        assert.deepEqual(repliesSent(on.asked), [['Yes']])
        assert.deepEqual(storedOf(on.stored), ['Words a', 'Words b'])
        await on.reopen()
        await on.change([ask(1, { questionId: 'q1b' }), ask(2)])
        await on.change([ask(2)])
        await on.reopen()
        await on.settle()
        assert.deepEqual(storedOf(on.stored), ['Words a', 'Words b'])
      },
      {},
      {},
      {
        opened: 1,
        stored: before,
        notesWithAnswer: (ids) => ({ went: [], stayed: ids.map((id) => ({ id, reason: 'Not saved first' })) })
      }
    )
  )
)

test(
  'a note the worker sent is stored as sent, beside words typed since, and goes once the bot asks something else',
  inEnglish(() => {
    let sendings: NoteSending[] = []
    return panel(
      [ask(1)],
      [pin(1)],
      async (on) => {
        await on.type('Two beds')
        sendings = [
          {
            id: 's1',
            bot: BOT,
            number: 1,
            question: note('a').question,
            notes: ['a'],
            words: wordsSent('a'),
            state: 'sent',
            at: NOW
          }
        ]
        await on.change([ask(1)])
        const stored = on.stored.get(`notes ${KEY}`) as StoredNotes
        assert.deepEqual(stored.notes, [{ ...note('a'), sent: NOW }, note('b')])
        const drafts = on.stored.get('drafts') as Record<string, { typed: unknown; notes?: unknown }>
        assert.deepEqual(drafts[KEY]!.typed, { 'Ask 1?': 'Two beds' })
        assert.ok(!('notes' in drafts[KEY]!), 'they are stored in a place of their own')
        await on.change([ask(1, { questionId: 'q2', question: 'Another?' })])
        assert.deepEqual(storedOf(on.stored), ['Words b'])
      },
      {},
      {},
      { opened: 1, stored: before, sendings: () => sendings }
    )
  })
)

type Small = {
  texts: (number?: number) => string[]
  put: (note: DraftNote, number?: number) => void
  remove: (id: string, number?: number) => void
  state: (number?: number) => NotesState
}
/** A panel that is nothing but its stored notes: several of them share the one store. */
function openSmall(sendings: NoteSending[] = []): Small {
  const now = {} as { drafts: Drafts; notes: ReturnType<typeof useStoredNotes> }
  const Notes = () => {
    const [drafts, setDrafts] = useState<Drafts>({})
    Object.assign(now, { drafts, notes: useStoredNotes(drafts, setDrafts, sendings) })
    return null
  }
  render(html`<${Notes} />`, new MountedNode('div') as unknown as HTMLElement)
  return {
    texts: (number = 1) => (now.drafts[keyOf(number)]?.notes ?? []).map(({ text }) => text),
    put: (note, number = 1) => now.notes.put(keyOf(number), note),
    remove: (id, number = 1) => now.notes.remove(keyOf(number), id),
    state: (number = 1) => now.notes.stateOf(keyOf(number))
  }
}
const withStore = (check: (on: Panel) => Promise<void>, world: World = {}) =>
  inEnglish(() => panel([ask(1)], [pin(1)], check, {}, {}, world))
/** What a panel opened now reads back. */
async function readBack(on: Panel, number = 1): Promise<string[]> {
  const anew = openSmall()
  await on.settle()
  return anew.texts(number)
}

test(
  'two panels that note two items, or the same one, keep the notes of both, and each shows those of the other',
  withStore(async (on) => {
    const [a, b] = [openSmall(), openSmall()]
    await on.settle()
    a.put(note('a'), 1)
    await on.settle()
    b.put(note('b'), 2)
    b.put(note('c'), 1)
    await on.settle()
    assert.deepEqual(await readBack(on, 1), ['Words a', 'Words c'])
    assert.deepEqual(await readBack(on, 2), ['Words b'])
    assert.deepEqual(b.texts(), ['Words a', 'Words c'])
    a.put(note('a', 'Wider'))
    await on.settle()
    assert.deepEqual(a.texts(), ['Wider', 'Words c'])
    b.put(note('c', 'Lower'))
    await on.settle()
    assert.deepEqual(await readBack(on), ['Wider', 'Lower'], 'the words typed last in each')
    assert.deepEqual(b.texts(), ['Wider', 'Lower'])
  })
)

test(
  'a note removed in one panel does not come back from another, which keeps the one it put since',
  withStore(
    async (on) => {
      const [a, b] = [openSmall(), openSmall()]
      await on.settle()
      a.remove('a')
      a.remove('b')
      await on.settle()
      assert.deepEqual(storedOf(on.stored), [])
      b.put(note('c'))
      await on.settle()
      assert.deepEqual(await readBack(on), ['Words c'])
      assert.deepEqual(b.texts(), ['Words c'])
    },
    { stored: before }
  )
)

test(
  'words typed into a note another panel removed meanwhile are kept',
  withStore(
    async (on) => {
      const [a, b] = [openSmall(), openSmall()]
      await on.settle()
      a.remove('a')
      await on.settle()
      b.put(note('a', 'Words a, and more'))
      await on.settle()
      assert.deepEqual((await readBack(on)).sort(), ['Words a, and more', 'Words b'])
    },
    { stored: before }
  )
)

test(
  'a store that says for a moment that it holds nothing takes no note from the panel',
  withStore(
    async (on) => {
      const a = openSmall()
      await on.settle()
      on.stored.clear()
      a.put(note('c'))
      await on.settle()
      assert.deepEqual(await readBack(on), ['Words a', 'Words b', 'Words c'])
    },
    { stored: before }
  )
)

test('a save that fails is told, and tried again until it lands, with no more typing', () => {
  let fails = false
  return withStore(
    async (on) => {
      const a = openSmall()
      assert.equal(a.state(), 'reading')
      await on.settle()
      assert.equal(a.state(), 'saved')
      fails = true
      a.put(note('a', 'The last words'))
      await on.settle()
      assert.deepEqual([a.state(1), a.state(2)], ['unsaved', 'saved'])
      await on.settle(AGAIN)
      assert.equal(a.state(), 'unsaved')
      fails = false
      await on.settle(AGAIN)
      assert.equal(a.state(), 'saved')
      assert.deepEqual(await readBack(on), ['The last words'])
    },
    { unwritable: (key) => fails && key.startsWith('notes ') }
  )()
})

test('notes that can not be read are not written over nor marked, those of other items are saved, and it is tried again', () => {
  let fails = true
  return withStore(
    async (on) => {
      const a = openSmall()
      await on.settle()
      assert.deepEqual([a.state(1), a.state(2)], ['unreadable', 'saved'])
      a.put(note('c'), 1)
      a.put(note('d'), 2)
      await on.settle()
      assert.deepEqual([a.texts(1), storedOf(on.stored, 1)], [[], ['Words a', 'Words b']])
      assert.deepEqual(storedOf(on.stored, 2), ['Words d'])
      fails = false
      await on.settle(AGAIN)
      assert.deepEqual([a.state(1), a.texts(1)], ['saved', ['Words a', 'Words b']])
    },
    { stored: before, unreadable: (key) => fails && key === `notes ${KEY}` }
  )()
})

test('notes that can not be read right before they are saved are not written over', () => {
  let fails = false
  return withStore(
    async (on) => {
      const [a, b] = [openSmall(), openSmall()]
      await on.settle()
      b.put(note('c'))
      await on.settle()
      fails = true
      a.put(note('d'))
      await on.settle()
      assert.deepEqual([a.state(), storedOf(on.stored)], ['unsaved', ['Words a', 'Words b', 'Words c']])
      fails = false
      await on.settle(AGAIN)
      assert.deepEqual(storedOf(on.stored), ['Words a', 'Words b', 'Words c', 'Words d'])
    },
    { stored: before, unreadable: (key) => fails && key === `notes ${KEY}` }
  )()
})

test('while the store can not say which items have notes none can be marked', () => {
  let fails = true
  return withStore(
    async (on) => {
      const a = openSmall()
      await on.settle()
      assert.equal(a.state(2), 'unreadable')
      fails = false
      await on.settle(AGAIN)
      assert.deepEqual([a.state(2), a.texts(1)], ['saved', ['Words a', 'Words b']])
    },
    { stored: before, unreadable: (key) => fails && key === '*' }
  )()
})

test(
  'no note is put before the stored ones are read',
  withStore(
    async (on) => {
      const a = openSmall()
      a.put(note('c'))
      await on.settle()
      assert.deepEqual(
        [a.texts(), storedOf(on.stored)],
        [
          ['Words a', 'Words b'],
          ['Words a', 'Words b']
        ]
      )
    },
    { stored: before }
  )
)

test(
  'a note that waits, is on its way or may have arrived can be neither changed nor removed',
  withStore(
    async (on) => {
      const a = openSmall([
        {
          id: 's1',
          bot: BOT,
          number: 1,
          question: note('a').question,
          notes: ['a'],
          words: wordsSent('a'),
          state: 'waiting',
          at: NOW
        }
      ])
      await on.settle()
      a.put(note('a', 'Right path'))
      a.remove('a')
      a.put(note('b', 'Lower'))
      await on.settle()
      assert.deepEqual(a.texts(), ['Words a', 'Lower'])
    },
    { stored: before }
  )
)

test(
  'the store keeps no key for an item whose notes were removed long ago',
  withStore(
    async (on) => {
      openSmall()
      await on.settle()
      assert.ok(!on.stored.has(`notes ${KEY}`))
    },
    { stored: [[`notes ${KEY}`, { notes: [], removed: { a: NOW - 30 * 86_400_000 } }]] }
  )
)

test('a read that says an item has no notes, though its key is there, takes none of them: it is read again', () => {
  let blank = true
  return withStore(
    async (on) => {
      const a = openSmall()
      await on.settle()
      assert.ok(on.stored.has(`notes ${KEY}`))
      assert.equal(a.state(), 'unreadable')
      a.put(note('c'))
      await on.settle()
      assert.deepEqual(storedOf(on.stored), ['Words a', 'Words b'])
      blank = false
      await on.settle(AGAIN)
      assert.deepEqual([a.state(), a.texts()], ['saved', ['Words a', 'Words b']])
      blank = true
      a.put(note('c'))
      await on.settle()
      assert.equal(a.state(), 'unsaved')
      assert.deepEqual(storedOf(on.stored), ['Words a', 'Words b'], 'nor as they are saved')
      blank = false
      await on.settle(AGAIN)
      assert.deepEqual(storedOf(on.stored), ['Words a', 'Words b', 'Words c'])
    },
    { stored: before, blank: (key) => blank && key === `notes ${KEY}` }
  )()
})

for (const [what, value] of Object.entries({
  'another shape': { version: 2, all: ['a'] },
  'one note of another shape': { notes: [note('a'), { id: 'b', line: 4 }], removed: {} },
  'notes it can not read': { notes: [{ id: 'b', line: 4 }], removed: {} }
}))
  test(
    `a key that holds ${what} is neither deleted nor written over, and nothing can be marked`,
    withStore(
      async (on) => {
        const a = openSmall()
        await on.settle()
        a.put(note('c'))
        await on.settle()
        assert.equal(a.state(), 'unreadable')
        assert.deepEqual(on.stored.get(`notes ${KEY}`), value)
      },
      { stored: [[`notes ${KEY}`, value]] }
    )
  )

test('two panels that save in the same instant keep the words of both, in the store and on both screens', () => {
  let hold: Promise<void> | undefined
  return withStore(
    async (on) => {
      const [a, b] = [openSmall(), openSmall()]
      await on.settle()
      // each has read the store before the other one writes
      let go = () => {}
      hold = new Promise((done) => (go = done))
      a.put(note('a', 'A typed the last words'))
      b.put(note('b', 'B wrote here'))
      b.put(note('c'))
      await on.settle()
      hold = undefined
      go()
      await on.settle()
      await on.settle()
      const all = ['A typed the last words', 'B wrote here', 'Words c']
      assert.deepEqual([storedOf(on.stored), a.texts(), b.texts()], [all, all, all])
      a.put(note('d'))
      await on.settle()
      assert.deepEqual(a.texts(), [...all, 'Words d'])
    },
    { stored: before, storeTakes: (what, key) => (what === 'set' && key.startsWith('notes ') ? hold : undefined) }
  )()
})

test('a note removed as another panel saves in the same instant stays removed', () => {
  let hold: Promise<void> | undefined
  return withStore(
    async (on) => {
      const [a, b] = [openSmall(), openSmall()]
      await on.settle()
      let go = () => {}
      hold = new Promise((done) => (go = done))
      a.remove('a')
      b.put(note('c'))
      await on.settle()
      hold = undefined
      go()
      await on.settle()
      await on.settle()
      const all = ['Words b', 'Words c']
      assert.deepEqual([storedOf(on.stored), a.texts(), b.texts()], [all, all, all])
    },
    { stored: before, storeTakes: (what, key) => (what === 'set' && key.startsWith('notes ') ? hold : undefined) }
  )()
})

test('what goes on being typed while a save runs is saved to the last letter', () => {
  let slow = false
  return withStore(
    async (on) => {
      const a = openSmall()
      await on.settle()
      slow = true
      for (const words of ['L', 'Lo', 'Low', 'Lowe', 'Lower']) {
        a.put(note('a', words))
        await on.settle()
      }
      await on.settle(3_000)
      assert.deepEqual([a.state(), a.texts()[0], storedOf(on.stored)[0]], ['saved', 'Lower', 'Lower'])
    },
    {
      stored: before,
      storeTakes: (what, key) =>
        slow && what === 'set' && key.startsWith('notes ') ? new Promise((done) => setTimeout(done, 1_000)) : undefined
    }
  )()
})

test('of two panels the words written last stay, also over a save that failed before and is tried again', () => {
  let fails = false
  return withStore(
    async (on) => {
      const [a, b] = [openSmall(), openSmall()]
      await on.settle()
      fails = true
      a.put(note('a', 'A first'))
      a.remove('b')
      await on.settle()
      fails = false
      b.put(note('a', 'B later'))
      b.put(note('b', 'B later too'))
      await on.settle()
      await on.settle(AGAIN)
      const all = ['B later', 'B later too']
      assert.deepEqual([storedOf(on.stored), a.texts(), b.texts()], [all, all, all])
    },
    { stored: before, unwritable: (key) => fails && key.startsWith('notes ') }
  )()
})

test(
  'an open panel shows at once what another one wrote, and remembers for it which notes were removed',
  withStore(
    async (on) => {
      const [a, b] = [openSmall(), openSmall()]
      await on.settle()
      b.put(note('c'))
      b.remove('a')
      await on.settle()
      assert.deepEqual(a.texts(), ['Words b', 'Words c'])
      assert.deepEqual(Object.keys((on.stored.get(`notes ${KEY}`) as StoredNotes).removed), ['a'])
      b.remove('b')
      b.remove('c')
      await on.settle()
      openSmall()
      await on.settle()
      assert.ok(on.stored.has(`notes ${KEY}`), 'the key stays while it remembers them')
    },
    { stored: before }
  )
)

test('a note remembered as removed for its seven days is forgotten, and is not written down over and over', () => {
  let writes = 0
  return withStore(
    async (on) => {
      const a = openSmall()
      await on.settle()
      a.remove('a')
      await on.settle()
      await on.pass(8 * 86_400_000)
      a.put(note('b', 'Later'))
      await on.settle()
      writes = 0
      await on.settle(1_000)
      assert.equal(writes, 0)
      assert.deepEqual((on.stored.get(`notes ${KEY}`) as StoredNotes).removed, {})
    },
    { stored: before, storeTakes: (what) => void (what === 'set' && writes++) }
  )()
})
