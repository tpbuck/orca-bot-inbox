// The notes of the drafts in the plugin's store, through the whole panel: read back as it opens, and kept there
// whatever is answered, asked or closed meanwhile.
import { assert, test } from 'orca/testing'
import type { NoteSending } from '../protocol'
import type { DraftNote } from './draft-notes'
import { ask, BOT, inEnglish, NOW, panel, pin, repliesSent } from './whole-panel'

const KEY = `${BOT}#1`
const note = (id: string, text = `Words ${id}`): DraftNote => ({
  id,
  question: { id: 'q1', text: 'Ask 1?' },
  file: { id: 'p1', name: 'Bed map' },
  place: { x: 10, y: 20 },
  size: { w: 800, h: 600 },
  text
})
const before: [string, unknown][] = [
  ['notes', [KEY]],
  [`notes ${KEY}`, [note('a'), note('b')]]
]
/** Past the time to take an answer back. */
const LEAVES = 5_000
const textsOf = (stored: Map<string, unknown>) => (stored.get(`notes ${KEY}`) as DraftNote[]).map(({ text }) => text)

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
        assert.deepEqual(textsOf(on.stored), ['Words a', 'Words b'])
        await on.reopen()
        await on.change([ask(1, { questionId: 'q1b' }), ask(2)])
        await on.change([ask(2)])
        await on.reopen()
        await on.settle()
        assert.deepEqual(textsOf(on.stored), ['Words a', 'Words b'])
        assert.deepEqual(on.stored.get('notes'), [KEY])
      },
      {},
      {},
      { opened: 1, stored: before }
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
          { id: 's1', bot: BOT, number: 1, question: note('a').question, notes: ['a'], state: 'sent', at: NOW }
        ]
        await on.change([ask(1)])
        assert.deepEqual(on.stored.get(`notes ${KEY}`), [{ ...note('a'), sent: NOW }, note('b')])
        const drafts = on.stored.get('drafts') as Record<string, { typed: unknown; notes?: unknown }>
        assert.deepEqual(drafts[KEY]!.typed, { 'Ask 1?': 'Two beds' })
        assert.ok(!('notes' in drafts[KEY]!), 'they are stored in a place of their own')
        await on.change([ask(1, { questionId: 'q2', question: 'Another?' })])
        assert.deepEqual(textsOf(on.stored), ['Words b'])
      },
      {},
      {},
      { opened: 1, stored: before, sendings: () => sendings }
    )
  })
)

test(
  'notes that can not be read are not written over',
  inEnglish(() =>
    panel(
      [ask(1)],
      [pin(1)],
      async (on) => {
        await on.type('Two beds')
        assert.deepEqual(textsOf(on.stored), ['Words a', 'Words b'])
      },
      {},
      {},
      { opened: 1, stored: before, unreadable: (key) => key.startsWith('notes ') }
    )
  )
)
