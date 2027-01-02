// The panel open twice, such as in two windows, on one store: what is typed, sent or removed in one holds in the other.
import { assert, test } from 'orca/testing'
import { ANSWER_WAIT_MS } from '../time-limits'
import type { Draft } from './drafts'
import { MountedNode } from './mounted'
import {
  ask,
  BOT,
  choice,
  inEnglish,
  panel,
  pin,
  REPLIES,
  repliesSent,
  sent,
  THREE,
  three,
  wait,
  words,
  type Panel,
  type World
} from './whole-panel'

const LEAVES = 5_000
const field = (root: MountedNode) => root.all('.own')[0]!
const inField = (root: MountedNode) => field(root)?.attributes.value ?? ''
const stored = (on: Panel, number = 1) =>
  (on.stored.get('drafts') as Record<string, Draft> | undefined)?.[`${BOT}#${number}`]
const wordsOf = (draft: Draft | undefined) => Object.values(draft?.typed ?? {}).filter((one) => one.trim())
const typedIn = (on: Panel, number = 1) => wordsOf(stored(on, number))
const press = async (on: Panel, root: MountedNode, label: string) => {
  const found = root
    .all('button')
    .find((one) => [one.attributes['aria-label'], one.text.trim(), one.all('.label')[0]?.text].includes(label))
  assert.ok(found, `no button "${label}"`)
  found.press()
  await on.settle()
}
const openIn = async (on: Panel, root: MountedNode, number = 1) => {
  const row = root.querySelector(`button.item[data-key="${BOT}#${number}"]`)!
  if (row.attributes['aria-expanded'] !== 'true') row.press()
  await on.settle()
  await on.settle()
}
const askedAnew = (reply: string) =>
  ask(1, {
    question: 'And the gate?',
    questionId: 'q2',
    activityAt: Date.now(),
    yourAnswer: { at: Date.now(), asked: 'q1', answers: [{ question: 'Ask 1?', reply }], noReply: false }
  })
/** Two panels on one item and another, each with a card open. */
const both = (
  check: (on: Panel, b: MountedNode, asleep: (is: boolean) => void) => Promise<void>,
  world: World = {},
  first?: (on: Panel) => Promise<void>
) =>
  inEnglish(() =>
    panel(
      [ask(1), ask(2)],
      [],
      async (on) => {
        await first?.(on)
        const { root, asleep } = await on.beside()
        await check(on, root, asleep)
      },
      {},
      {},
      { opened: 1, ...world }
    )
  )

const ENDS: Record<string, { act: (on: Panel) => Promise<void>; sends: string[][] }> = {
  'finished and sent': {
    act: async (on) => {
      await on.type('half a sentence')
      await on.press('Use this answer')
      await on.settle(LEAVES)
    },
    sends: [['half a sentence']]
  },
  'cleared, and a choice sent': {
    act: async (on) => {
      await on.type('')
      await on.press('Yes')
      await on.settle(LEAVES)
    },
    sends: [['Yes']]
  },
  cleared: { act: (on) => on.type(''), sends: [] }
}
for (const [what, { act, sends }] of Object.entries(ENDS))
  for (const sleeps of [false, true])
    test(
      `words ${what} in one panel do not come back from the other${sleeps ? ', which slept' : ''}`,
      both(
        async (on, b, asleep) => {
          asleep(sleeps)
          await act(on)
          assert.deepEqual(repliesSent(on.asked), sends)
          await on.change([ask(2)])
          asleep(false)
          await on.pass(3 * 3_600_000)
          await on.change([askedAnew(sends[0]?.[0] ?? 'Yes'), ask(2)])
          await openIn(on, b, 2)
          await on.type('of B', field(b))
          await openIn(on, b)
          assert.deepEqual([typedIn(on), inField(b)], [[], ''])
          assert.ok(!JSON.stringify(on.stored.get('drafts')).includes('half'))
          assert.deepEqual(typedIn(on, 2), ['of B'])
        },
        {},
        (on) => on.type('half a sen')
      )
    )

test(
  'an older half of a sentence that was sent does not come back with the panel, when no save got through since',
  inEnglish(() => {
    let fails = false
    return panel(
      [ask(1)],
      [],
      async (on) => {
        await on.type('half a sen')
        fails = true
        await on.type('half a sentence')
        await on.press('Use this answer')
        await on.settle(LEAVES)
        await on.change([askedAnew('half a sentence')])
        await on.reopen()
        fails = false
        await on.settle(3_000)
        await openIn(on, on.root)
        assert.deepEqual([typedIn(on), inField(on.root)], [[], ''])
      },
      {},
      {},
      { opened: 1, unwritable: (key) => fails && key === 'drafts' }
    )
  })
)

test(
  'words on an item of its own in each panel are all kept, and each shows those of the other',
  both(async (on, b) => {
    await on.type('by A')
    await openIn(on, b, 2)
    await on.type('by B', field(b))
    assert.deepEqual([typedIn(on), typedIn(on, 2)], [['by A'], ['by B']])
    await openIn(on, b)
    assert.equal(inField(b), 'by A')
  })
)

test(
  'words typed in both on the same item while neither could save are all there, in both fields',
  inEnglish(() => {
    let fails = false
    return panel(
      [ask(1)],
      [],
      async (on) => {
        const { root: b } = await on.beside()
        await openIn(on, b)
        fails = true
        await on.type('By the pond')
        await on.type('By the gate', field(b))
        assert.deepEqual([inField(on.root), inField(b)], ['By the pond', 'By the gate'])
        fails = false
        await on.settle(4_000)
        const all = 'By the pond\nBy the gate'
        assert.deepEqual([inField(on.root), inField(b), typedIn(on)], [all, all, [all]])
        assert.deepEqual(sent(on.asked), [])
      },
      {},
      {},
      { opened: 1, unwritable: (key) => fails && key === 'drafts' }
    )
  })
)

for (const [what, { theirs, at }] of Object.entries({
  'behind the cursor leave it': { theirs: 'Mine, and theirs', at: 2 },
  'behind a cursor at the end leave it': { theirs: 'Mine, and theirs', at: 4 },
  'before the cursor move it along with the word it is in': { theirs: 'Theirs. Mine', at: 2 }
}))
  test(
    `words of the other panel that come in ${what}`,
    both(
      async (on, b) => {
        const typing = Object.assign(field(on.root), {
          selectionEnd: at,
          setSelectionRange(_from: number, to: number) {
            this.selectionEnd = to
          }
        })
        Object.defineProperty(typing, 'value', { get: () => inField(on.root) })
        typing.focus()
        const behind = inField(on.root).slice(at)
        await on.type(theirs, field(b))
        assert.equal(inField(on.root), theirs)
        assert.equal(typing.selectionEnd, theirs.startsWith('Mine') ? at : theirs.length - behind.length)
      },
      {},
      (on) => on.type('Mine')
    )
  )

test(
  'an answer on its way from one panel can’t be sent again from the other, and is back there once it is taken back',
  both(async (on, b) => {
    await openIn(on, b)
    await on.type('half a sentence')
    await on.press('Use this answer')
    assert.match(b.text, /Sending…/)
    assert.ok(!/not been sent|not sent/i.test(b.text), b.text)
    await on.press('Undo sending half a sentence')
    assert.deepEqual([inField(on.root), inField(b)], ['half a sentence', 'half a sentence'])
    assert.ok(!/Sending…/.test(b.text))
    await press(on, b, 'Use this answer')
    await on.settle(LEAVES)
    assert.deepEqual(repliesSent(on.asked), [['half a sentence']])
    assert.deepEqual(typedIn(on), [])
  })
)

test(
  'an answer whose panel closed before it left is offered to the other after a while',
  both(async (on, b) => {
    await openIn(on, b)
    await on.type('half a sentence')
    on.stored.set('drafts', {
      [`${BOT}#1`]: {
        ...stored(on)!,
        held: { 'Ask 1?': 'half a sentence' },
        by: { other: Date.now() + 1, ...stored(on)!.by },
        leaving: Date.now() + 400
      }
    })
    await on.fire('storage', { key: 'drafts' })
    assert.match(b.text, /Sending…/)
    await on.pass(10_000)
    assert.match(b.text, /Your answer has not been sent/)
  })
)

test(
  'an answer that takes as long as it may to leave is not offered by the other panel meanwhile',
  inEnglish(async () => {
    let left = () => {}
    const answersTake = new Promise<void>((done) => (left = done))
    await panel(
      [ask(1), ask(2)],
      [],
      async (on) => {
        const { root: b } = await on.beside()
        await openIn(on, b)
        await on.type('half a sentence')
        await on.press('Use this answer')
        await on.settle(LEAVES)
        assert.equal(sent(on.asked).length, 1)
        await on.pass(ANSWER_WAIT_MS - 2_000)
        assert.match(b.text, /Sending…/)
        left()
        await on.settle()
        assert.ok(!/Sending…/.test(b.text))
        assert.deepEqual(typedIn(on), [])
      },
      {},
      {},
      { opened: 1, answersTake }
    )
  })
)

test(
  'a card that can’t be read again shows the new question another panel answers as the one of now',
  inEnglish(async () => {
    const anew = { question: 'And the gate?', questionId: 'q2' }
    let isBusy = false
    await panel(
      [ask(1), ask(2)],
      [],
      async (on) => {
        const { root: b, asleep } = await on.beside()
        await openIn(on, b)
        assert.match(b.text, /Of the first question/)
        asleep(true)
        await on.change([ask(1, anew)])
        // read by the first panel, and by then not for the other
        isBusy = true
        asleep(false)
        await on.change([ask(1, anew)])
        assert.match(b.text, /Ask 1\?/)
        assert.equal(words(b, '.unread-again').length, 1)
        await on.type('By the hedge')
        assert.match(b.text, /And the gate\?/)
        assert.equal(inField(b), 'By the hedge')
        assert.deepEqual([b.all('.replaced').length, b.all('.unread-again').length], [0, 1], 'nothing leads back')
        assert.ok(!/Of the first question/.test(b.text), 'nor is the old explanation read as of the new one')
        await press(on, b, 'Use this answer')
        await on.settle(LEAVES)
        const [one] = sent(on.asked) as { asked: string; answers: unknown }[]
        assert.deepEqual(one && [one.asked, one.answers], [
          'q2',
          [{ question: 'And the gate?', reply: 'By the hedge' }]
        ])
      },
      {},
      {},
      {
        opened: 1,
        itemUnread: () => (isBusy ? 'Orca is busy' : null),
        details: () => ({ explanation: 'Of the first question.' })
      }
    )
  })
)

test(
  'a choice taken back gives each panel exactly what was there',
  both(async (on, b) => {
    await on.type('Only by the pond')
    const { by: _, ...before } = stored(on)!
    on.root.querySelector(`button.item[data-key="${BOT}#1"]`)!.press()
    await on.settle()
    await on.press('Reply Yes to Garden Builder')
    await on.press('Undo sending Yes')
    const { by: __, ...after } = stored(on)!
    assert.deepEqual(after, before)
    for (const root of [on.root, b]) await openIn(on, root)
    assert.deepEqual([inField(on.root), inField(b)], ['Only by the pond', 'Only by the pond'])
  })
)

/** A draft as an earlier panel saved it. */
const earlier = (number: number, typed: string): [string, Draft] => [
  `${BOT}#${number}`,
  {
    question: `q${number}`,
    asks: [{ question: `Ask ${number}?`, replies: REPLIES }],
    held: {},
    typed: { [`Ask ${number}?`]: typed },
    reopened: null,
    changed: [],
    at: Date.now() - 60_000
  }
]
const KEPT: World = {
  opened: 1,
  stored: [['drafts', Object.fromEntries([earlier(1, 'Kept'), earlier(2, 'Kept too')])]]
}

test(
  'a first read that fails is made again, and words typed meanwhile are saved beside those kept',
  inEnglish(() => {
    let fails = true
    return panel(
      [ask(1), ask(2)],
      [],
      async (on) => {
        await on.type('Early')
        assert.match(on.root.text, /not saved yet/)
        fails = false
        await on.settle(6_000)
        assert.ok(!/not saved yet/.test(on.root.text))
        assert.deepEqual([typedIn(on), typedIn(on, 2)], [['Kept\nEarly'], ['Kept too']])
        assert.equal(inField(on.root), 'Kept\nEarly')
      },
      {},
      {},
      { ...KEPT, unreadable: (key) => fails && key === 'drafts' }
    )
  })
)

test(
  'a store that says at first that it holds nothing costs no word, whether or not it can name its keys',
  inEnglish(async () => {
    for (const names of [true, false]) {
      let isBlank = true
      await panel(
        [ask(1), ask(2)],
        [],
        async (on) => {
          isBlank = false
          await on.type('Early')
          await on.settle(3_000)
          assert.deepEqual([typedIn(on), typedIn(on, 2)], [['Kept\nEarly'], ['Kept too']], String(names))
        },
        {},
        {},
        { ...KEPT, blank: (key) => isBlank && (key === 'drafts' || (key === '*' && !names)) }
      )
    }
  })
)

test(
  'words typed before a slow store has answered are saved once it has, and until then the card says they are not',
  inEnglish(() => {
    let answer = () => {}
    const answered = new Promise<void>((done) => (answer = done))
    return panel(
      [ask(1), ask(2)],
      [],
      async (on) => {
        await on.type('Early')
        assert.match(on.root.text, /not saved yet/)
        answer()
        await on.settle()
        assert.deepEqual([typedIn(on), typedIn(on, 2)], [['Kept\nEarly'], ['Kept too']])
        assert.equal(inField(on.root), 'Kept\nEarly')
        assert.ok(!/not saved yet/.test(on.root.text))
      },
      {},
      {},
      { ...KEPT, storeTakes: (what, key) => (what === 'get' && key === 'drafts' ? answered : undefined) }
    )
  })
)

test(
  'a row says that an answer is begun only when there is more than words of an earlier question',
  inEnglish(async () => {
    const [key, draft] = earlier(1, 'Kept')
    for (const [one, says] of [
      [{ ...draft, moved: 'Ask 1?' }, false],
      [{ ...draft, unused: ['Ask 1?'] }, false],
      [draft, true]
    ] as const)
      await panel(
        [ask(1)],
        [pin(1)],
        async (on) => assert.equal(/answer begun/.test(on.root.text), says),
        {},
        {},
        { stored: [['drafts', { [key]: one }]] }
      )
  })
)

/** Waits until it is so, as often as the page draws. */
const until = async (isSo: () => boolean, what: string) => {
  for (let ms = 0; !isSo(); ms++) {
    assert.ok(ms < 2_000, what)
    await new Promise<void>((done) => wait(done, 1))
  }
}
/** The words another panel writes in the field of that item, and the first moment they stand in this one. */
const comes = async (on: Panel, b: MountedNode, words: string) => {
  field(b).send('input', { target: { value: words } })
  await until(() => inField(on.root) === words, 'the words come in')
}
const refusals = ({ root }: Panel) => root.all('[data-key-refused]').length + root.all('[data-refused]').length
/** Longer than an answer waits after words came in. */
const READ = 1_500
const BOTH = 'Yes, go\nNo, wait for me'

test(
  'Enter sends nothing just after words of another panel came into the field, shows that, and sends them a second later',
  both(async (on, b) => {
    await openIn(on, b)
    await on.type('Yes, go')
    await comes(on, b, BOTH)
    await on.key('Enter', field(on.root))
    assert.equal(refusals(on), 1)
    assert.ok(!on.button(`Undo sending ${BOTH}`) && !/leaves in a few/.test(on.root.text))
    assert.equal(inField(on.root), BOTH)
    await on.settle(READ)
    assert.equal(refusals(on), 0)
    assert.deepEqual(sent(on.asked), [])
    await on.key('Enter', field(on.root))
    await on.settle(LEAVES)
    assert.deepEqual(repliesSent(on.asked), [[BOTH]])
  })
)

test(
  'words both wrote unseen wait for an Enter too once they stand together',
  inEnglish(() => {
    let fails = false
    return panel(
      [ask(1)],
      [],
      async (on) => {
        const { root: b } = await on.beside()
        await openIn(on, b)
        fails = true
        await on.type('Yes, go')
        await on.type('No, wait for me', field(b))
        fails = false
        await until(() => inField(on.root) === BOTH, 'both stand in the field')
        await on.key('Enter', field(on.root))
        assert.equal(refusals(on), 1)
        await on.settle(LEAVES)
        assert.deepEqual(sent(on.asked), [])
      },
      {},
      {},
      { opened: 1, unreadable: (key) => fails && key === 'drafts' }
    )
  })
)

test(
  'a press that sends the words waits likewise, and typing goes on',
  both(async (on, b) => {
    await openIn(on, b)
    await on.type('Yes, go')
    const use = () =>
      on.root
        .all('.detail')[0]!
        .all('button')
        .find((one) => one.text.trim() === 'Use this answer')!
    await on.rest(use())
    await comes(on, b, BOTH)
    await on.pressAt(use(), { slid: true })
    assert.equal(refusals(on), 1)
    await comes(on, b, `${BOTH}, please`)
    await on.type(`${BOTH}, please.`)
    assert.equal(inField(on.root), `${BOTH}, please.`)
    await on.settle(READ)
    await on.pressAt(use())
    await on.settle(LEAVES)
    assert.deepEqual(repliesSent(on.asked), [[`${BOTH}, please.`]])
  })
)

test(
  'several answers wait to be sent after words came in for one of them',
  inEnglish(() =>
    panel(
      [three()],
      [],
      async (on) => {
        const { root: b } = await on.beside()
        await openIn(on, b)
        choice(on.root, 0, 'Yes').press()
        await on.settle()
        const send = () => on.root.all('.send-bar .send')[0]!
        await on.rest(send())
        const own = b.all('.qb')[1]!.all('textarea')[0]!
        own.send('input', { target: { value: 'Only by the gate' } })
        await until(() => on.root.all('.qb')[1]!.all('textarea')[0]?.attributes.value === 'Only by the gate', 'came')
        await on.pressAt(send(), { slid: true })
        assert.equal(refusals(on), 1)
        await on.settle(READ)
        await on.pressAt(send())
        await on.settle(LEAVES)
        assert.equal(sent(on.asked).length, 1)
      },
      {},
      {},
      { opened: 1, details: () => ({ decisions: THREE, questionId: 'q1' }) }
    )
  )
)

test(
  'an answer goes at once when no words came into its field: its own just typed, kept ones, or those of another item',
  inEnglish(async () => {
    for (const first of ['own', 'kept', 'another item'])
      await panel(
        [ask(1), ask(2)],
        [],
        async (on) => {
          if (first === 'another item') {
            const { root: b } = await on.beside()
            await openIn(on, b, 2)
            field(b).send('input', { target: { value: 'of B' } })
            await until(() => typedIn(on, 2).includes('of B'), 'stored')
          }
          if (first !== 'kept') field(on.root).send('input', { target: { value: 'By hand' } })
          await new Promise<void>((done) => wait(done, 1))
          await on.key('Enter', field(on.root))
          assert.equal(refusals(on), 0, first)
          await on.settle(LEAVES)
          assert.deepEqual(repliesSent(on.asked), [[first === 'kept' ? 'Kept' : 'By hand']], first)
        },
        {},
        {},
        first === 'kept' ? KEPT : { opened: 1 }
      )
  })
)

test(
  'a choice pressed over words of one’s own says at once that these stay, on the card and over the panel',
  inEnglish(() =>
    panel(
      [ask(1)],
      [],
      async (on) => {
        const STAY =
          'Your own words were not sent: “Only by the pond”. They move to the answer field of the next question.'
        const KEPT = 'What you wrote stays in the card, not sent.'
        await on.type('Only by the pond')
        on.root.querySelector(`button.item[data-key="${BOT}#1"]`)!.press()
        await on.settle()
        await on.press('Reply Yes to Garden Builder')
        assert.ok(on.root.text.includes(KEPT), 'also from its row')
        await on.press('Undo sending Yes')
        await openIn(on, on.root)
        await on.press('Yes')
        assert.ok(on.root.text.includes(KEPT), 'over the folded card')
        await openIn(on, on.root)
        assert.deepEqual(words(on.root, '.own-unsent'), [STAY])
        await on.press('Undo sending Yes')
        assert.deepEqual(words(on.root, '.own-unsent'), [])
        await on.press('Use this answer')
        await openIn(on, on.root)
        assert.deepEqual(words(on.root, '.own-unsent'), [], 'sent, they don’t stay')
      },
      {},
      {},
      { opened: 1 }
    )
  )
)
