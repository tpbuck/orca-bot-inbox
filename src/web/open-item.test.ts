// From 1,000 px the open item is drawn whole at the right, and its row stays a row: what is where, and that whatever a
// press or a key does at the right is for that item, in the whole panel on made-up boards.
import { assert, test } from 'orca/testing'
import { MountedNode } from './mounted'
import {
  ask,
  BOT,
  four,
  inEnglish,
  isOff,
  opened,
  panel,
  pickIn,
  pin,
  repliesSent,
  replyIn,
  rowOf,
  sent,
  THREE,
  three,
  toMerge,
  wait,
  words,
  type Panel
} from './whole-panel'

const WIDE = { width: 1390 }
const shown = ({ root }: Panel) => root.all('.open-item')[0]?.attributes['data-key'] ?? null
const here = ({ root }: Panel) => root.all('button.item').filter((row) => row.attributes['aria-current'] === 'true')
const on = () => document.activeElement as unknown as MountedNode
const body = ({ root }: Panel) => root.all('.ev-body')[0]!
const key = (number: number) => `${BOT}#${number}`
/** The number keys wait this long after another item came. */
const SETTLED = 700

test(
  'the open item stands at the right, whole, and its row stays a row that is marked',
  opened(async (at) => {
    const { root } = at
    assert.equal(shown(at), key(1))
    assert.equal(root.all('li.expanded').length, 0)
    assert.equal(root.all('.left-pane .detail').length, 0)
    assert.equal(root.all('.side .detail').length, 1)
    assert.ok(replyIn(at, 'Yes'))
    assert.deepEqual(
      here(at).map((row) => row.attributes['data-key']),
      [key(1)]
    )
    assert.match(root.all('.ev-head')[0]!.text, /Item 1/)
  }, WIDE)
)

test(
  'a pinned thread stands over the scroll of the list, and its open item at the right too',
  opened(
    async (at) => {
      const { root } = at
      assert.equal(root.all('.left-side .thread').length, 0)
      assert.equal(root.all('.standing .thread').length, 1)
      assert.equal(root.all('.thread .detail').length, 0)
      assert.equal(shown(at), key(1))
    },
    WIDE,
    four(),
    true
  )
)

test(
  'under 1,000 px the card opens in its row, as before, and the threads scroll with the list',
  opened(
    async ({ root }) => {
      assert.equal(root.all('li.expanded .detail').length, 1)
      assert.equal(root.all('.open-item').length, 0)
      assert.equal(root.all('.left .thread').length, 1)
    },
    { width: 999 },
    four(),
    true
  )
)

test(
  'a press on another row changes the item at the right, and an answer there goes to that one',
  opened(async (at) => {
    await at.pressAt(rowOf(at, 3))
    await at.settle()
    assert.equal(shown(at), key(3))
    await at.pressAt(replyIn(at, 'No'))
    await at.settle(4_500)
    assert.deepEqual(
      sent(at.asked).map((one) => (one as { number: number }).number),
      [3]
    )
    assert.deepEqual(repliesSent(at.asked), [['No']])
  }, WIDE)
)

/** What the item at the right shows, and how far it is scrolled. */
const reading = (at: Panel) => [
  words(at.root, '.side .qb'),
  at.root.all('.side .own').map((one) => one.attributes.value ?? ''),
  body(at).scrollTop
]
for (const pinned of [false, true])
  for (const where of ['.row-undo', '.header .take-back'])
    test(
      `several answers sent leave the right side empty, and Undo (${where}) brings them back as they were${pinned ? ', pinned' : ''}`,
      opened(
        async (at) => {
          await at.settle(SETTLED)
          await pickIn(at, 0, 'No')
          await at.type('Two metres', at.root.all('.side .qb')[1]!.all('textarea')[0]!)
          body(at).scrollTop = 240
          body(at).send('scroll', { currentTarget: body(at) })
          const before = reading(at)
          await at.pressAt(at.root.all('.side .send-bar .send')[0]!)
          assert.equal(shown(at), null, 'nothing else opens')
          assert.equal(at.root.all('.row-undo').length, 1)
          assert.equal(at.root.all('.header .take-back').length, 1)
          await at.pressAt(at.root.all(where)[0]!)
          await at.settle(300)
          assert.equal(shown(at), key(1))
          assert.deepEqual(reading(at), before)
          await at.settle(5_000)
          assert.deepEqual(sent(at.asked), [])
        },
        { ...WIDE, details: () => ({ decisions: THREE, moreDecisions: 0 }) },
        [three(), ask(2)],
        pinned
      )
    )

test(
  'an answer with its row out of sight leaves the list where it is, and J goes on from that row',
  opened(async (at) => {
    await at.settle(SETTLED)
    const list = at.root.all('.left-side')[0]!
    const line = rowOf(at, 1).closest('li')!
    const box = at.root.getBoundingClientRect()
    list.getBoundingClientRect = () => ({ ...box, top: 50, bottom: 850 })
    line.getBoundingClientRect = () => ({ ...box, top: 300 - list.scrollTop, bottom: 330 - list.scrollTop })
    let came = 0
    rowOf(at, 1).scrollIntoView = () => void came++
    list.scrollTop = 900
    await at.pressAt(replyIn(at, 'No'))
    assert.deepEqual([shown(at), list.scrollTop, came], [null, 900, 0])
    assert.equal(at.root.all('.header .take-back').length, 1)
    assert.ok(on() === rowOf(at, 1))
    await at.key('j', on())
    await at.settle(300)
    assert.equal(shown(at), key(2))
  }, WIDE)
)

test(
  'an item that a filter hides, once answered, has its Undo in the header, which opens it again',
  opened(
    async (at) => {
      await at.settle(SETTLED)
      const filter = at.root.all('.items-list .chip').find((one) => /^\s*Quiet 5\+ days/.test(one.text))!
      filter.press()
      await at.settle()
      const undo = () => at.root.all('.header .take-back')[0]!
      await at.pressAt(replyIn(at, 'No'))
      assert.equal(shown(at), null)
      assert.ok(undo())
      await at.pressAt(undo())
      assert.equal(shown(at), key(1))
      await at.settle(5_000)
      assert.deepEqual(sent(at.asked), [])
    },
    WIDE,
    [ask(1), ask(2), ask(3, { activityAt: Date.now() - 6 * 86_400_000 })]
  )
)

test(
  'a second press where the reply was does nothing, nor does one for the reply of the item opened right after',
  opened(async (at) => {
    await at.settle(SETTLED)
    await at.pressAt(replyIn(at, 'No'))
    await at.pressAt(at.root.all('.side')[0]!, { slid: true, count: 2 })
    assert.equal(shown(at), null)
    void at.pressAt(rowOf(at, 2))
    while (!at.root.all('.side button.reply').length) await new Promise((done) => wait(done, 2))
    assert.equal(shown(at), key(2))
    await at.pressAt(replyIn(at, 'No'))
    await at.settle(5_000)
    assert.deepEqual(
      sent(at.asked).map((one) => (one as { number: number }).number),
      [1]
    )
    assert.equal(shown(at), key(2), 'and it stays as the first answer leaves')
  }, WIDE)
)

test(
  'opened again while its answer leaves, the item stays, with Undo in it, also once that left',
  opened(async (at) => {
    await at.settle(SETTLED)
    await at.pressAt(replyIn(at, 'No'))
    await at.pass(1_000)
    await at.pressAt(rowOf(at, 1))
    assert.equal(shown(at), key(1))
    assert.equal(at.root.all('.side .take-back').length, 1)
    assert.equal(at.root.all('.row-undo, .header .take-back').length, 0, 'the item says it itself')
    await at.settle(5_000)
    assert.deepEqual(repliesSent(at.asked), [['No']])
    assert.equal(shown(at), key(1))
  }, WIDE)
)

test(
  'Undo with another item open brings its own back in the place of that one, whose words stay',
  opened(async (at) => {
    await at.settle(SETTLED)
    await at.pressAt(replyIn(at, 'No'))
    await at.pressAt(rowOf(at, 2))
    await at.type('By the gate', at.root.all('.side .own')[0]!)
    await at.pass(1_000)
    await at.pressAt(at.root.all('.row-undo')[0]!)
    assert.equal(shown(at), key(1))
    await at.settle(5_000)
    assert.deepEqual(sent(at.asked), [])
    await at.pressAt(rowOf(at, 2))
    assert.equal(at.root.all('.side .own')[0]!.attributes.value, 'By the gate')
  }, WIDE)
)

test(
  'Enter pressed twice, or held, on a reply gives one answer, and does not open the item again',
  opened(async (at) => {
    await at.settle(SETTLED)
    const enter = async (repeat = false) => {
      const target = on()
      let isKept = false
      const keep = () => void (isKept = true)
      await at.fire('window keydown', { key: 'Enter', target, repeat, preventDefault: keep, stopPropagation: keep })
      if (!isKept) target.send('click', { detail: 0 })
      await at.settle(50)
    }
    replyIn(at, 'No').focus()
    await enter()
    assert.ok(on() === rowOf(at, 1))
    await enter()
    await enter(true)
    assert.equal(shown(at), null)
    await at.settle(5_000)
    assert.deepEqual(repliesSent(at.asked), [['No']])
  }, WIDE)
)

test(
  'a press on the row of the open item leaves it open',
  opened(async (at) => {
    await at.pressAt(rowOf(at, 1))
    await at.settle()
    assert.equal(shown(at), key(1))
  }, WIDE)
)

test(
  'J and K show the next item once they rest on it, and what they only pass is not opened',
  opened(async (at) => {
    rowOf(at, 1).focus()
    await at.key('j', rowOf(at, 1))
    await at.settle(300)
    assert.equal(shown(at), key(2))
    assert.ok(on() === rowOf(at, 2), 'the keyboard is on the row')
    const reads = () => at.asked.filter(({ name }) => name === 'item.show').map(({ input }) => input)
    const before = reads().length
    // pressed one right after the other
    const go = (row: MountedNode) => at.key('j', row)
    void go(rowOf(at, 2))
    await new Promise((done) => wait(done, 3))
    assert.equal(shown(at), key(2), 'not before the keyboard rested there')
    await go(rowOf(at, 3))
    await at.settle(300)
    assert.equal(shown(at), key(4))
    assert.equal(reads().length, before + 1)
  }, WIDE)
)

test(
  'Enter goes into the item, Escape back to its row, and once more closes it',
  opened(async (at) => {
    const row = rowOf(at, 2)
    row.focus()
    row.send('click', { detail: 0 })
    await at.settle()
    await at.settle()
    assert.equal(shown(at), key(2))
    assert.ok(on() === body(at))
    await at.key('Escape')
    assert.ok(on() === rowOf(at, 2))
    assert.equal(shown(at), key(2))
    await at.key('Escape')
    assert.equal(shown(at), null)
  }, WIDE)
)

test(
  'a number key does nothing in the first moment after another item came, and answers that one after it',
  opened(async (at) => {
    rowOf(at, 1).focus()
    void at.key('j', rowOf(at, 1))
    while (!at.root.all('.side .q').some((one) => one.text.includes('Ask 2?')))
      await new Promise((done) => wait(done, 2))
    await at.key('1')
    await at.settle(5_000)
    assert.deepEqual(sent(at.asked), [])
    await at.key('1')
    await at.settle(5_000)
    assert.deepEqual(
      sent(at.asked).map((one) => (one as { number: number }).number),
      [2]
    )
  }, WIDE)
)

test(
  'the same after a press opened it',
  opened(async (at) => {
    await at.pressAt(rowOf(at, 2))
    rowOf(at, 2).focus()
    await at.key('1')
    await at.settle(5_000)
    assert.deepEqual(sent(at.asked), [])
  }, WIDE)
)

test(
  'number keys answer wherever the keyboard is in the item, and R and C are for that item',
  opened(async (at) => {
    await at.settle(SETTLED)
    body(at).focus()
    await at.key('r')
    const snoozed = at.asked
      .filter(({ name }) => name === 'item.snooze')
      .map(({ input }) => input as { number: number })
    assert.deepEqual(
      snoozed.map(({ number }) => number),
      [1]
    )
  }, WIDE)
)

test(
  'a number key with the keyboard on the body of the item answers it, and on the row of another one it does nothing',
  opened(async (at) => {
    await at.settle(SETTLED)
    rowOf(at, 3).focus()
    await at.key('1')
    assert.equal(at.root.all('.take-back').length, 0)
    body(at).focus()
    await at.key('1')
    await at.settle(5_000)
    assert.deepEqual(
      sent(at.asked).map((one) => (one as { number: number }).number),
      [1]
    )
  }, WIDE)
)

test(
  'an open item that closes stays to read, says so, and takes no answer; typed words stay',
  opened(async (at) => {
    const field = at.root.all('.side .own')[0]!
    await at.type('By the gate', field)
    await at.finish(1)
    assert.equal(shown(at), key(1))
    assert.deepEqual(words(at.root, '.closed-note'), [
      'This item was closed. You can still read it here, but not answer it.'
    ])
    assert.equal(replyIn(at, 'Yes').attributes.disabled, 'true')
    assert.equal(at.root.all('.side .own')[0]!.value, 'By the gate')
    await at.settle(SETTLED)
    await at.pressAt(replyIn(at, 'Yes'))
    body(at).focus()
    await at.key('1')
    await at.settle(5_000)
    assert.deepEqual(sent(at.asked), [])
    await at.pressAt(rowOf(at, 2))
    await at.settle()
    assert.equal(shown(at), key(2))
  }, WIDE)
)

test(
  'an open item whose bot asks something else keeps the old question, with no answer to it, until the new one is asked for',
  opened(async (at) => {
    const [, ...others] = four()
    await at.change([ask(1, { question: 'Paint it?', questionId: 'q1b', quickReply: null }), ...others])
    await at.settle()
    assert.match(at.root.all('.side .q')[0]!.text, /Ask 1\?/)
    await at.settle(SETTLED)
    assert.ok(at.root.all('.side button.reply').every(isOff))
    await at.pressAt(replyIn(at, 'Yes'))
    await at.settle(5_000)
    assert.deepEqual(sent(at.asked), [])
    await at.press('Show the new questions')
    assert.match(at.root.all('.side .q')[0]!.text, /Paint it\?/)
    await at.settle(SETTLED)
    await at.pressAt(replyIn(at, 'Yes'))
    await at.settle(5_000)
    assert.deepEqual(
      sent(at.asked).map((one) => (one as { asked: string }).asked),
      ['q1b']
    )
  }, WIDE)
)

test(
  'a merge that was the answer leaves the right side empty; opened again, the item takes no reply until the board says what is next',
  inEnglish(() => {
    const { item, quality } = toMerge(1)
    let held = false
    return panel(
      [item, ask(2)],
      [],
      async (at) => {
        await at.press(at.root.all('.merge-button')[0]!.text.trim())
        held = true
        at.root
          .all('.side button')
          .find((one) => one.text.trim() === 'Merge')!
          .focus()
        await at.press('Merge')
        await at.settle(200)
        assert.equal(shown(at), null)
        assert.ok(on() === rowOf(at, 1), 'the keyboard is on its row')
        await at.pass(6_000)
        await at.pressAt(rowOf(at, 1))
        assert.equal(shown(at), key(1))
        assert.ok(at.root.all('.side button.reply').every(isOff))
      },
      quality,
      { merged: true, told: true, answered: true },
      { ...WIDE, opened: 1, boardRead: () => (held ? new Promise(() => {}) : undefined) }
    )
  })
)

test(
  'the reason an item can not be read stands at the right',
  opened(
    async (at) => {
      assert.match(at.root.all('.ev-body')[0]!.text, /NAS is away/)
    },
    { ...WIDE, itemUnread: () => 'NAS is away' }
  )
)

test(
  'pinning the open item leaves it open at the right',
  opened(async (at) => {
    await at.press('Pin as a new thread')
    await at.settle(200)
    assert.equal(shown(at), key(1))
    assert.equal(at.root.all('.standing .thread').length, 1)
  }, WIDE)
)

test(
  'what was typed and where the keyboard was stay as the panel gets narrower and wider again',
  opened(async (at) => {
    const field = at.root.all('.side .own')[0]!
    field.focus()
    await at.type('By the gate', field)
    await at.widen(900)
    assert.equal(at.root.all('li.expanded .own')[0]!.value, 'By the gate')
    assert.ok(on() === at.root.all('li.expanded .own')[0])
    await at.widen(1390)
    assert.equal(at.root.all('.side .own')[0]!.value, 'By the gate')
    assert.ok(on() === at.root.all('.side .own')[0])
  }, WIDE)
)

test(
  'a thread of several items lists them under the open one, and a press there changes the item',
  inEnglish(() =>
    panel(
      four(),
      [pin(1), { do: 'add', thread: 't0-0', bot: BOT, number: 2 }],
      async (at) => {
        const list = at.root.all('.side .thread-items .item-link')
        assert.equal(list.length, 1)
        list[0]!.press()
        await at.settle()
        await at.settle()
        assert.equal(shown(at), key(2))
      },
      {},
      {},
      { ...WIDE, opened: 1 }
    )
  )
)

test(
  'a row that shows its one question says only that it is for you, and the item at the right says what for',
  opened(async (at) => {
    const said = (row: MountedNode) => row.all('.whose')[0]!.text.trim()
    assert.equal(said(rowOf(at, 1)), 'You')
    assert.equal(said(rowOf(at, 2)), 'You')
    assert.match(at.root.all('.ev-head .whose')[0]!.text, /^You: (new )?question$/)
  }, WIDE)
)

test(
  'under 1,000 px the label of a row says what for, as it did',
  opened(
    async (at) => {
      assert.match(rowOf(at, 2).all('.whose')[0]!.text.trim(), /^You: (new )?question$/)
    },
    { width: 999 }
  )
)

test(
  'the head of an item in a thread of another name says that name too',
  inEnglish(() =>
    panel(
      four(),
      [pin(1), pin(2), { do: 'rename', thread: 't0-0', name: 'Spring' }],
      async (at) => {
        const title = () => at.root.all('.ev-title')[0]!.text.replace(/\s+/g, ' ').trim()
        assert.match(title(), /^Spring ?Item 1$/)
        rowOf(at, 2).press()
        await at.settle()
        await at.settle()
        assert.match(title(), /^Item 2$/)
      },
      {},
      {},
      { ...WIDE, opened: 1 }
    )
  )
)

const ofThread = () =>
  [pin(1), { do: 'add', thread: 't0-0', bot: BOT, number: 2 }] satisfies Parameters<typeof panel>[1]

test(
  'with the keyboard on another item of the thread, under the open one, no key answers, snoozes or opens a chat',
  inEnglish(() =>
    panel(
      four(),
      ofThread(),
      async (at) => {
        await at.settle(SETTLED)
        at.root.all('.side .thread-items .item-link')[0]!.focus()
        for (const pressed of ['1', 'r', 'c']) await at.key(pressed)
        await at.settle(5_000)
        assert.deepEqual(
          at.asked.filter(({ name }) => ['item.answer', 'item.snooze', 'chat.open'].includes(name)),
          []
        )
      },
      {},
      {},
      { ...WIDE, opened: 1 }
    )
  )
)

test(
  'the keyboard on a button that goes as the item closes stays in the item, not on its row',
  opened(async (at) => {
    at.root
      .all('.side button')
      .find((one) => /^Snooze until/.test(one.text.trim()))!
      .focus()
    await at.finish(1)
    assert.equal(shown(at), key(1))
    assert.ok(on() === body(at))
  }, WIDE)
)

/** Silent for as long as each other: only the item tells two of them apart. */
const SILENT_SINCE = Date.now() - 86_400_000
const quiet = (number: number) =>
  ask(number, {
    status: 'in_progress',
    question: null,
    questionId: null,
    stalled: { kind: 'quiet', at: SILENT_SINCE, nudgedAt: null, autoNudged: false }
  })
test(
  'a nudge under a still pointer, which came with another item, takes no press until the pointer moves',
  opened(
    async (at) => {
      const nudged = () => at.asked.filter(({ name }) => name === 'item.nudge').map(({ input }) => input)
      const nudge = () => at.root.all('.side .nudge')[0]!
      await at.rest(nudge())
      rowOf(at, 1).focus()
      await at.key('j', rowOf(at, 1))
      // longer than any press near the place where something moved is refused
      await at.settle(6_000)
      assert.equal(shown(at), key(2))
      await at.pressAt(nudge(), { slid: true })
      assert.deepEqual(nudged(), [])
      await at.pressAt(nudge())
      assert.deepEqual(
        nudged().map((one) => (one as { number: number }).number),
        [2]
      )
    },
    WIDE,
    [quiet(1), quiet(2), ask(3)]
  )
)

test(
  'with a file of the item in its place, the header offers the Undo of an answer that is leaving',
  opened(
    async (at) => {
      const inHeader = () => at.root.all('.header .take-back').length
      await at.settle(SETTLED)
      await at.pressAt(replyIn(at, 'Yes'))
      await at.pass(1_000)
      await at.pressAt(rowOf(at, 1))
      assert.equal(inHeader(), 0, 'the item says it itself')
      await at.pressAt(at.root.all('.side button').find((one) => one.text.includes('Open beds.md'))!)
      assert.equal(at.root.all('.side .open-file').length, 1)
      assert.equal(inHeader(), 1)
    },
    {
      ...WIDE,
      details: () => ({
        files: { attached: [{ id: 'f1', name: 'beds.md', type: 'text/markdown' }], names: [], on: null }
      })
    }
  )
)
