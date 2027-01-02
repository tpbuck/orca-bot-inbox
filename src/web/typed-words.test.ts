// Words typed in a card go only once they were sent, or once the person removes them: not beside a choice that was
// sent, not with an item that leaves the list for a while, and not with a save that failed.
import { assert, test } from 'orca/testing'
import type { BotItem } from '../protocol'
import type { Draft } from './drafts'
import {
  ask,
  BOT,
  inEnglish,
  openFirst,
  panel,
  pin,
  REPLIES,
  repliesSent,
  SEEDS,
  sent,
  words,
  type Panel
} from './whole-panel'

const DAY = 86_400_000
const LEAVES = 5_000
const WORDS = 'Only by the pond'
const field = ({ root }: Panel) => root.all('.own')[0]
const inField = (on: Panel) => field(on)?.attributes.value ?? ''
const note = ({ root }: Panel) => words(root, '.moved')[0] ?? ''
const stored = (on: Panel, number = 1) =>
  (on.stored.get('drafts') as Record<string, Draft> | undefined)?.[`${BOT}#${number}`]
const typedIn = (on: Panel) => Object.values(stored(on)?.typed ?? {}).filter((one) => one.trim())
/** The item once the board says what was answered, until its bot writes. */
const answeredWith = (reply: string, at = Date.now(), fields: Partial<BotItem> = {}) =>
  ask(1, {
    status: 'waiting',
    answeredAt: at,
    quickReply: null,
    yourAnswer: { at, asked: 'q1', answers: [{ question: 'Ask 1?', reply }], noReply: false },
    ...fields
  })
/** Asked anew once that answer was read. */
const askedAnew = (reply: string, question: string) => {
  const { yourAnswer } = answeredWith(reply)
  return ask(1, { question, questionId: 'q2', activityAt: Date.now(), yourAnswer })
}

// the same words again are another question all the same
for (const question of ['And the gate?', 'Ask 1?'])
  test(
    `words a choice was pressed over stay, as no answer to the question after it: ${question}`,
    inEnglish(() =>
      panel([ask(1)], [pin(1)], async (on) => {
        await openFirst(on)
        await on.type(WORDS)
        await on.press('Yes')
        await on.settle(LEAVES)
        assert.deepEqual(repliesSent(on.asked), [['Yes']], 'the choice alone is sent')
        assert.deepEqual(typedIn(on), [WORDS])
        await on.change([answeredWith('Yes')])
        await on.settle()
        await openFirst(on)
        assert.match(words(on.root, '.own-unsent')[0] ?? '', /were not sent: “Only by the pond”/)
        await on.change([askedAnew('Yes', question)])
        await on.settle()
        assert.equal(inField(on), WORDS)
        assert.match(note(on), /You wrote this for an earlier question/)
        await on.press('No')
        await on.settle(LEAVES)
        assert.deepEqual(repliesSent(on.asked), [['Yes'], ['No']], 'one press never sends them')
        assert.deepEqual(typedIn(on), [WORDS], 'and they stay still')
        await on.reopen()
        assert.deepEqual(typedIn(on), [WORDS])
      })
    )
  )

test(
  'words typed in a card stay when the tick on its row is pressed',
  inEnglish(() =>
    panel(
      [ask(1)],
      [],
      async (on) => {
        await on.type(WORDS)
        on.root.querySelector(`button.item[data-key="${BOT}#1"]`)!.press()
        await on.settle()
        await on.press('Reply Yes to Garden Builder')
        await on.settle(LEAVES)
        assert.deepEqual(repliesSent(on.asked), [['Yes']])
        assert.deepEqual(typedIn(on), [WORDS])
      },
      {},
      {},
      { opened: 1 }
    )
  )
)

test(
  'words from an earlier question go with no ticks of a question that takes several, until they are used',
  inEnglish(() => {
    const draft = { question: null, asks: [], held: {}, typed: { 'Ask 1?': WORDS }, unused: ['Ask 1?'] }
    const earlier = { ...draft, reopened: null, changed: [], at: Date.now() }
    return panel(
      [askedAnew('Yes', 'Which seeds?')],
      [pin(1)],
      async (on) => {
        await openFirst(on)
        assert.equal(inField(on), WORDS)
        assert.match(note(on), /earlier question/)
        const tick = async (label: string) => {
          const row = on.root.all('.replies li').find((one) => one.text.includes(label))!
          row.all('input')[0]!.send('change', {})
          await on.settle()
        }
        await tick('Beans')
        await on.press('Send')
        await on.settle(LEAVES)
        assert.deepEqual(repliesSent(on.asked), [['Beans']])
        assert.deepEqual(typedIn(on), [WORDS])
      },
      {},
      {},
      { stored: [['drafts', { [`${BOT}#1`]: earlier }]], details: () => ({ decisions: [SEEDS] }) }
    )
  })
)

test(
  'words from an earlier question are part of an answer of several once they are used, or changed',
  inEnglish(async () => {
    for (const take of [(on: Panel) => on.press('Use this answer'), (on: Panel) => on.type(`${WORDS}, twice`)]) {
      const draft = { question: null, asks: [], held: {}, typed: { 'Ask 1?': WORDS }, moved: 'Ask 1?' }
      const earlier = { ...draft, reopened: null, changed: [], at: Date.now() }
      await panel(
        [askedAnew('Yes', 'Which seeds?')],
        [pin(1)],
        async (on) => {
          await openFirst(on)
          await take(on)
          assert.deepEqual(sent(on.asked), [], 'nothing leaves by it')
          assert.equal(note(on), '')
          const now = inField(on)
          await on.press('Send')
          await on.settle(LEAVES)
          assert.deepEqual(repliesSent(on.asked), [[now]])
          assert.deepEqual(typedIn(on), [], 'sent, they are gone')
        },
        {},
        {},
        { stored: [['drafts', { [`${BOT}#1`]: earlier }]], details: () => ({ decisions: [SEEDS] }) }
      )
    }
  })
)

test(
  'words beside a choice stay when the panel closed before it heard that the choice was sent',
  inEnglish(() => {
    const asks = [{ question: 'Ask 1?', replies: REPLIES }]
    const draft = { question: 'q1', asks, held: { 'Ask 1?': 'Yes' }, typed: { 'Ask 1?': WORDS } }
    const before = { ...draft, reopened: null, changed: [], at: Date.now() - 60_000 }
    return panel(
      [answeredWith('Yes', Date.now() - 30_000)],
      [pin(1)],
      async (on) => {
        await on.settle()
        assert.deepEqual([stored(on)?.held, typedIn(on)], [{}, [WORDS]])
      },
      {},
      {},
      { stored: [['drafts', { [`${BOT}#1`]: before }]] }
    )
  })
)

test(
  'words that were sent, or cleared by hand, never come back: not with Undo, a reload or an item that returns',
  inEnglish(async () => {
    const goneAfter: Record<string, (on: Panel) => Promise<void>> = {
      sent: async (on) => {
        await on.type(WORDS)
        await on.press('Use this answer')
        await on.settle(LEAVES)
        assert.deepEqual(repliesSent(on.asked), [[WORDS]])
      },
      cleared: async (on) => {
        await on.type(WORDS)
        await on.type('')
      },
      'cleared, then a choice taken back': async (on) => {
        await on.type(WORDS)
        await on.type('')
        await on.press('Yes')
        await on.press('Undo sending Yes')
      }
    }
    for (const [name, go] of Object.entries(goneAfter))
      await panel([ask(1)], [pin(1)], async (on) => {
        await openFirst(on)
        await go(on)
        assert.deepEqual(typedIn(on), [], name)
        await on.change([])
        await on.settle()
        await on.change([askedAnew(name === 'sent' ? WORDS : 'Yes', 'Ask 1?')])
        await on.reopen()
        await on.settle()
        if (!field(on)) await openFirst(on)
        assert.equal(inField(on), '', name)
        assert.deepEqual(typedIn(on), [], name)
      })
  })
)

test(
  'words typed on an item that leaves the list are in its field when it is back, also after the panel was closed',
  inEnglish(() =>
    panel([ask(1), ask(2)], [pin(1)], async (on) => {
      await openFirst(on)
      await on.type(WORDS)
      await on.change([ask(2)])
      await on.settle()
      assert.deepEqual(typedIn(on), [WORDS])
      await on.reopen()
      await on.change([ask(1), ask(2)])
      await on.settle()
      if (!field(on)) await openFirst(on)
      assert.equal(inField(on), WORDS)
      assert.equal(note(on), '', 'its question is the one they were written for')
      assert.deepEqual(sent(on.asked), [])
      await on.change([ask(2)])
      await on.pass(8 * DAY)
      await on.change([ask(2)])
      await on.settle()
      assert.equal(stored(on), undefined, 'they are not kept for ever')
    })
  )
)

test(
  'words beside a choice that was sent stay as another is picked and taken back, or kept as it was',
  inEnglish(() => {
    const draft = { question: null, asks: [], held: {}, typed: { 'Ask 1?': WORDS }, unused: ['Ask 1?'] }
    const at = Date.now() - DAY
    return panel(
      [answeredWith('Yes', at)],
      [pin(1)],
      async (on) => {
        await openFirst(on)
        await on.press('No')
        await on.press('Undo sending No')
        assert.deepEqual([stored(on)?.held, typedIn(on)], [{}, [WORDS]])
        await on.press('No')
        // the panel closes before it leaves
        await on.reopen()
        await on.settle()
        if (!on.button('Keep my answer')) await openFirst(on)
        await on.press('Keep my answer')
        assert.deepEqual([stored(on)?.held, typedIn(on)], [{}, [WORDS]])
        assert.deepEqual(sent(on.asked), [])
      },
      {},
      {},
      { stored: [['drafts', { [`${BOT}#1`]: { ...draft, reopened: null, changed: [], at: at + 1 } }]] }
    )
  })
)

const UNSAVED = /What you last wrote or picked here is not saved yet/
test(
  'words whose save failed are saved by themselves once the store takes them, the newest ones',
  inEnglish(() => {
    let fails = false
    return panel(
      [ask(1)],
      [pin(1)],
      async (on) => {
        await openFirst(on)
        await on.type('Only')
        fails = true
        await on.type('Only by')
        await on.type(WORDS)
        fails = false
        await on.settle(3_000)
        assert.deepEqual(typedIn(on), [WORDS])
        assert.ok(!UNSAVED.test(on.root.text))
        await on.reopen()
        if (!field(on)) await openFirst(on)
        assert.equal(inField(on), WORDS)
      },
      {},
      {},
      { unwritable: (key) => fails && key === 'drafts' }
    )
  })
)

/** A draft as another open panel would save it, on item `number`. */
const fromOther = (typed: string, at = Date.now(), number = 1): Draft => ({
  question: 'q1',
  asks: [{ question: `Ask ${number}?`, replies: REPLIES }],
  held: {},
  typed: { [`Ask ${number}?`]: typed },
  reopened: null,
  changed: [],
  at,
  by: { other: at }
})
const MEANWHILE: Record<string, { saved: (mine: Draft) => Record<string, Draft>; then: Record<number, string[]> }> = {
  'words on another item': {
    saved: (mine) => ({ [`${BOT}#1`]: mine, [`${BOT}#2`]: fromOther('By the gate', Date.now(), 2) }),
    then: { 1: [WORDS], 2: ['By the gate'], 3: ['Third'] }
  },
  'that words were removed': {
    saved: (mine) => ({
      [`${BOT}#1`]: mine,
      removed: { [`${BOT}#3`]: { by: { '': Date.now() + 1_000 }, at: Date.now() } } as never
    }),
    then: { 1: [WORDS], 3: [] }
  },
  'later words on the same item': {
    saved: () => ({ [`${BOT}#1`]: fromOther('Nowhere', Date.now() + 60_000) }),
    then: { 1: [`${WORDS}\nNowhere`] }
  }
}
for (const [what, { saved, then }] of Object.entries(MEANWHILE))
  test(
    `a save made again leaves what another panel saved meanwhile: ${what}`,
    inEnglish(() => {
      let fails = false
      return panel(
        [ask(1), ask(2), ask(3)],
        [pin(1)],
        async (on) => {
          await openFirst(on)
          await on.type('Only')
          const before = stored(on)!
          const third = stored(on, 3)!
          fails = true
          await on.type(WORDS)
          on.stored.set('drafts', { ...(what.includes('removed') ? {} : { [`${BOT}#3`]: third }), ...saved(before) })
          fails = false
          await on.settle(3_000)
          for (const [number, expected] of Object.entries(then))
            assert.deepEqual(Object.values(stored(on, Number(number))?.typed ?? {}), expected, `item ${number}`)
        },
        {},
        {},
        {
          unwritable: (key) => fails && key === 'drafts',
          stored: [['drafts', { [`${BOT}#3`]: fromOther('Third', Date.now(), 3) }]]
        }
      )
    })
  )

test(
  'a save made again waits while the store says it holds nothing though it does',
  inEnglish(() => {
    let fails = false
    let isBlank = false
    return panel(
      [ask(1), ask(3)],
      [pin(1)],
      async (on) => {
        await openFirst(on)
        await on.type('Only')
        fails = true
        await on.type(WORDS)
        fails = false
        isBlank = true
        await on.settle(4_000)
        assert.ok(stored(on, 3), 'not written over')
        assert.match(on.root.text, UNSAVED)
        isBlank = false
        await on.settle(8_000)
        assert.deepEqual([typedIn(on), !!stored(on, 3)], [[WORDS], true])
        assert.ok(!UNSAVED.test(on.root.text))
      },
      {},
      {},
      {
        unwritable: (key) => fails && key === 'drafts',
        blank: (key) => isBlank && key === 'drafts',
        stored: [['drafts', { [`${BOT}#3`]: fromOther('Third', Date.now(), 3) }]]
      }
    )
  })
)

test(
  'words that can’t be saved say so on their card until they are, and only there',
  inEnglish(() => {
    let fails = true
    return panel(
      [ask(1), ask(2)],
      [pin(1), pin(2)],
      async (on) => {
        await openFirst(on)
        await on.type(WORDS)
        assert.ok(!UNSAVED.test(on.root.text), 'not for a save that may still get through')
        await on.settle(4_000)
        assert.match(words(on.root, '.detail')[0] ?? '', UNSAVED)
        fails = false
        await on.type(`${WORDS}, twice`)
        await on.settle(1_000)
        assert.ok(!UNSAVED.test(on.root.text))
        assert.deepEqual(typedIn(on), [`${WORDS}, twice`])
      },
      {},
      {},
      { unwritable: (key) => fails && key === 'drafts' }
    )
  })
)

test(
  'words that were sent while no save got through are not saved afterwards',
  inEnglish(() => {
    let fails = false
    return panel(
      [ask(1)],
      [pin(1)],
      async (on) => {
        await openFirst(on)
        await on.type('Only')
        fails = true
        await on.type(WORDS)
        await on.press('Use this answer')
        await on.settle(LEAVES)
        fails = false
        await on.settle(60_000)
        assert.deepEqual(repliesSent(on.asked), [[WORDS]])
        assert.equal(stored(on), undefined)
      },
      {},
      {},
      { unwritable: (key) => fails && key === 'drafts' }
    )
  })
)

test(
  'a card says that nothing is saved when the store could not be read',
  inEnglish(() =>
    panel(
      [ask(1)],
      [pin(1)],
      async (on) => {
        await openFirst(on)
        assert.ok(!UNSAVED.test(on.root.text), 'there is nothing to save')
        await on.type(WORDS)
        assert.match(on.root.text, UNSAVED)
      },
      {},
      {},
      { unreadable: (key) => key === 'drafts' }
    )
  )
)
