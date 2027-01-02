import { assert, test } from 'orca/testing'
import type { ItemDetail } from '../protocol'
import { item } from '../test-fixtures'
import { descriptionOpensFirst, detailsAfterBoardRead, detailsReading, detailsUnread, type Details } from './details'

const detail: ItemDetail = {
  questionId: 'q7',
  decisions: [{ question: 'Ship the garden planner today?', replies: [{ label: 'Yes', recommended: true }] }],
  moreDecisions: 0,
  explanation: null,
  description: null,
  history: [],
  brief: null,
  parts: null,
  pictures: [],
  uncounted: [],
  files: { attached: [], names: [], on: null }
}
const [seven, eight, nine] = ['Cofounder#7', 'Cofounder#8', 'Cofounder#9']
const shown: Details = {
  [seven]: { status: 'ready', detail },
  [eight]: { status: 'ready', detail },
  [nine]: { status: 'failed', reason: 'timed out' }
}

test('a board read keeps the unfolded card’s detail, so it never turns into an empty box', () => {
  assert.deepEqual(detailsAfterBoardRead(shown, [item({ number: 7 }), item({ number: 8 })], [seven]), {
    [seven]: { status: 'ready', detail }
  })
})

test('a board read keeps a detail still being read for the unfolded card', () => {
  assert.deepEqual(detailsAfterBoardRead({ [seven]: { status: 'loading' } }, [item({ number: 7 })], [seven]), {
    [seven]: { status: 'loading' }
  })
})

test('a board read drops every detail when no card is unfolded, or the unfolded one left the board', () => {
  assert.deepEqual(detailsAfterBoardRead(shown, [item({ number: 7 })], []), {})
  assert.deepEqual(detailsAfterBoardRead(shown, [item({ number: 8 })], [seven]), {})
  // the same number on the other computer is another item
  assert.deepEqual(detailsAfterBoardRead(shown, [item({ number: 7, bot: 'Greenhouse' })], [seven]), {})
})

test('a card being read shows loading, unless it already shows its content', () => {
  assert.deepEqual(detailsReading({}, seven), { [seven]: { status: 'loading' } })
  assert.deepEqual(detailsReading(shown, nine)[nine], { status: 'loading' })
  assert.equal(detailsReading(shown, seven), shown)
  assert.deepEqual(detailsReading(shown, 'Greenhouse#7')['Greenhouse#7'], { status: 'loading' })
})

test('a card that can’t be read again keeps what it shows and why; one never read says only why', () => {
  const kept = detailsUnread(shown, seven, 'timed out')
  assert.deepEqual(kept, { ...shown, [seven]: { status: 'ready', detail, unread: 'timed out' } })
  for (const before of [{}, { [seven]: { status: 'loading' } }] satisfies Details[])
    assert.deepEqual(detailsUnread(before, seven, 'timed out'), { [seven]: { status: 'failed', reason: 'timed out' } })
})

test('the description opens by default when short with nothing above it, or when it holds a checklist', () => {
  const long = 'Turn the soil in every bed before the frost. '.repeat(12)
  const checklist = `${long}\n\n- [ ] **1. Dig the beds.**\n- [x] **2. Sow the peas.**`
  assert.equal(descriptionOpensFirst({ ...detail, description: 'Short plan.' }), true)
  assert.equal(descriptionOpensFirst({ ...detail, description: long }), false)
  assert.equal(descriptionOpensFirst({ ...detail, description: 'Short plan.', explanation: 'Why it waits.' }), false)
  assert.equal(descriptionOpensFirst({ ...detail, description: checklist }), true)
  assert.equal(descriptionOpensFirst({ ...detail, description: checklist, explanation: 'Why it waits.' }), true)
  assert.equal(descriptionOpensFirst({ ...detail, description: `${long}\n- a plain bullet` }), false)
})
