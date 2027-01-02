// An open card that is answered folds at once, with the Undo on its row: what folds it, what Undo brings back, and that
// a press or a key too many reaches nothing that came under it.
import { assert, test } from 'orca/testing'
import type { BotItem } from '../protocol'
import type { MountedNode } from './mounted'
import { working } from './on-rows'
import {
  ask,
  BOT,
  four,
  inEnglish,
  isOff,
  isOpen,
  mouse,
  opened,
  openRow,
  panel,
  type Panel,
  pickIn,
  pin,
  repliesSent,
  replyIn,
  rowOf,
  scrollerAt,
  sent,
  THREE,
  three,
  undos,
  words
} from './whole-panel'

/** The time to take an answer back, and for which its row says that it was sent. */
const LEAVES = 4_500
const SAID = 6_000
const PLAN = () => ({
  files: { attached: [{ id: 'f1', name: 'plan.md', type: 'text/markdown' as const, bytes: 9 }], names: [], on: null }
})
/** Longer than a press or a key too many is kept from what came under it. */
const A_MOMENT = 1_000

const focused = () => document.activeElement as unknown as MountedNode
const own = ({ root }: Panel) => root.all('li.expanded textarea.own')[0]!
const useOwn = ({ root }: Panel) => root.all('li.expanded [data-aimed="own"]')[0]!
const announced = ({ root }: Panel) => words(root, '.told .said')
/** Enter on a button: the key, then the click without a count that a browser makes of it unless it was kept. */
const enter = async (here: Panel, button = focused(), repeat = false) => {
  let kept = false
  const keep = () => void (kept = true)
  await here.fire('window keydown', {
    key: 'Enter',
    target: button,
    repeat,
    preventDefault: keep,
    stopPropagation: keep
  })
  if (!kept) button.send('click', { detail: 0 })
  await here.settle()
}
const WAYS: [string, string, (here: Panel) => Promise<void>][] = [
  ['the mouse', 'No', (here) => mouse(here, replyIn(here, 'No'))],
  [
    'Enter on a reply',
    'No',
    async (here) => {
      replyIn(here, 'No').focus()
      await enter(here)
    }
  ],
  [
    'a digit',
    'No',
    async (here) => {
      // from its row, where the keyboard is as it was opened
      rowOf(here, 1).focus()
      await here.key('2')
    }
  ],
  [
    'Enter in the field of own words',
    'Not before May',
    async (here) => {
      own(here).focus()
      await here.type('Not before May', own(here))
      await here.key('Enter', own(here))
    }
  ],
  [
    'the button beside own words',
    'Not before May',
    async (here) => {
      await here.type('Not before May', own(here))
      await mouse(here, useOwn(here))
    }
  ]
]
for (const [how, reply, give] of WAYS)
  for (const width of [380, 999])
    for (const pinned of [false, true])
      test(
        `a card answered by ${how} folds at once, with one Undo on its row (${width} px${pinned ? ', pinned' : ''})`,
        opened(
          async (here) => {
            await give(here)
            assert.equal(isOpen(here), false)
            assert.equal(undos(here).length, 1)
            assert.ok(undos(here)[0]!.attributes['aria-label']!.includes(reply))
            assert.ok(rowOf(here, 1).text.includes('gets your answer'), rowOf(here, 1).text)
            assert.equal(focused(), rowOf(here, 1), 'the keyboard is on its row, not on Undo')
            assert.deepEqual(sent(here.asked), [], 'it can still be taken back')
            await here.settle(LEAVES)
            assert.deepEqual(repliesSent(here.asked), [[reply]])
            assert.equal(undos(here).length, 0)
            assert.equal(isOpen(here), false)
          },
          { width },
          four(),
          pinned
        )
      )

for (const pinned of [false, true])
  for (const [how, reply, give] of WAYS)
    test(
      `Undo after ${how} opens the card as it was before the press${pinned ? ', pinned' : ''}`,
      opened(
        async (here) => {
          // where the keyboard is as the answer is given
          let before: string | undefined
          let row: string | undefined
          const look = () => ([before, row] = [place(), rowOf(here, 1).text])
          const typed = reply === 'Not before May'
          await give({
            ...here,
            key: (key, on, repeat) => (look(), here.key(key, on, repeat)),
            fire: (event, payload) => (look(), here.fire(event, payload)),
            pressAt: (element, options) => (look(), here.pressAt(element, options))
          })
          await mouse(here, undos(here)[0]!)
          await here.settle(200)
          assert.equal(openRow(here), `${BOT}#1`)
          assert.equal(own(here).attributes.value ?? '', typed ? reply : '')
          assert.deepEqual(words(here.root, 'li.expanded .reply.chosen'), [], 'nothing was given before the press')
          assert.equal(place(), before, 'the keyboard is where it was')
          await here.settle(LEAVES + SAID)
          assert.deepEqual(sent(here.asked), [])
          assert.equal(openRow(here), `${BOT}#1`, 'and it stays open')
          assert.equal(rowOf(here, 1).text, row, 'its row says what it said before')
        },
        {},
        four(),
        pinned
      )
    )
const place = () => {
  const on = focused()
  return on?.attributes['data-field'] ?? on?.attributes['data-aimed'] ?? on?.attributes['data-key']
}

test(
  'several questions: no pick folds the card, the button that sends them does, and Undo brings every pick back',
  opened(
    async (here) => {
      await pickIn(here, 0, 'No')
      await pickIn(here, 1, 'Yes')
      assert.ok(isOpen(here))
      const before = words(here.root, '.qb')
      assert.ok(before[0]!.includes('No') && before[1]!.includes('Yes'), before.join(' | '))
      await mouse(here, here.root.all('.send-bar .send')[0]!)
      assert.equal(isOpen(here), false)
      assert.equal(undos(here).length, 1)
      assert.equal(focused(), rowOf(here, 1))
      await mouse(here, undos(here)[0]!)
      await here.settle(200)
      assert.ok(isOpen(here))
      assert.ok(focused().matches('.send'), 'the keyboard is on the button that sends them')
      assert.ok(!isOff(focused()))
      assert.deepEqual(words(here.root, '.qb'), before)
      await mouse(here, here.root.all('.send-bar .send')[0]!)
      await here.settle(LEAVES)
      assert.deepEqual(repliesSent(here.asked), [['No', 'Yes']])
      assert.equal(isOpen(here), false, 'with a question left open too')
    },
    { details: () => ({ decisions: THREE, moreDecisions: 0 }) },
    [three(), ask(2)]
  )
)

test(
  'words typed to another question while the answers leave are kept by Undo',
  opened(
    async (here) => {
      await pickIn(here, 0, 'No')
      await mouse(here, here.root.all('.send-bar .send')[0]!)
      await mouse(here, rowOf(here, 1))
      const field = here.root.all('.qb textarea')[1]!
      await here.type('Two metres', field)
      await mouse(here, here.root.all('.send-bar .undo')[0]!)
      await here.settle(200)
      assert.ok(here.root.all('.qb textarea').some((one) => one.attributes.value === 'Two metres'))
      assert.deepEqual(sent(here.asked), [])
    },
    { details: () => ({ decisions: THREE, moreDecisions: 0 }) },
    [three(), ask(2)]
  )
)

for (const [what, find] of [
  ['the next row', (here: Panel) => rowOf(here, 2)],
  ['the Undo of its own row', (here: Panel) => undos(here)[0]!],
  ['the check of another row', (here: Panel) => rowOf(here, 2).parentNode!.all('.line-acts .send')[0]!],
  ['its own row', (here: Panel) => rowOf(here, 1)]
] as const)
  test(
    `a double click on a reply gives one answer, and does nothing to ${what}, which came under the pointer`,
    opened(async (here) => {
      await mouse(here, replyIn(here, 'No'))
      await here.pressAt(find(here), { slid: true, count: 2 })
      await here.pressAt(find(here), { slid: true })
      // the hand rests there: nothing acts however late it presses again
      await here.pass(A_MOMENT)
      await here.pressAt(find(here), { slid: true })
      assert.equal(isOpen(here), false)
      assert.equal(undos(here).length, 1)
      await here.settle(LEAVES)
      assert.deepEqual(repliesSent(here.asked), [['No']])
    })
  )

test(
  'a board read while the answer leaves takes nothing from the card that Undo opens',
  inEnglish(async () => {
    let isSlow = false
    await opened(
      async (here) => {
        await mouse(here, replyIn(here, 'No'))
        isSlow = true
        await here.press('Refresh')
        await mouse(here, undos(here)[0]!)
        assert.ok(focused().matches('button.reply'), 'its replies are there at once')
      },
      { itemReads: () => (isSlow ? new Promise(() => {}) : undefined) }
    )()
  })
)

test(
  'a file that takes the place of the item at the right leaves the Undo of its answer in the header',
  opened(
    async (here) => {
      const files = () => here.root.all('.open-file').length
      const told = () => here.root.all('.told button')
      await mouse(here, replyIn(here, 'No'))
      assert.equal(told().length, 0, 'the item says it itself')
      await mouse(here, here.root.all('.side .file-open button')[0]!)
      assert.equal(files(), 1)
      assert.equal(told().length, 1)
      await mouse(here, told()[0]!)
      assert.equal(files(), 1, 'the file stays')
      await here.settle(LEAVES)
      assert.deepEqual(repliesSent(here.asked), [])
    },
    { width: 1585, details: PLAN, files: () => ({ state: 'read', type: 'text/plain', data: btoa('# Beds'), parts: 1 }) }
  )
)

test(
  'a pointer that moved on to another row opens it',
  opened(async (here) => {
    await mouse(here, replyIn(here, 'No'))
    await here.pressAt(rowOf(here, 2))
    assert.equal(openRow(here), `${BOT}#2`)
    await here.settle(LEAVES)
    assert.deepEqual(repliesSent(here.asked), [['No']])
    assert.equal(openRow(here), `${BOT}#2`, 'and it stays open as the first one leaves')
  })
)

test(
  'Enter pressed twice, or held, gives one answer and presses nothing else; later it opens the card',
  opened(async (here) => {
    replyIn(here, 'No').focus()
    await enter(here)
    assert.equal(focused(), rowOf(here, 1))
    await enter(here)
    await enter(here, focused(), true)
    assert.equal(isOpen(here), false)
    assert.equal(undos(here).length, 1)
    await here.settle(LEAVES)
    assert.deepEqual(repliesSent(here.asked), [['No']])
    await enter(here, rowOf(here, 1))
    assert.ok(isOpen(here))
  })
)

test(
  'Enter pressed twice on the check of a folded row does not press the Undo that takes its place',
  inEnglish(() =>
    panel(
      four(),
      [],
      async (here) => {
        const check = rowOf(here, 2).parentNode!.all('.line-acts .send')[0]!
        check.focus()
        await enter(here, check)
        assert.ok(focused().matches('.row-undo'))
        await enter(here)
        assert.equal(undos(here).length, 1)
        await here.settle(LEAVES)
        assert.equal(sent(here.asked).length, 1)
      },
      {},
      {},
      { width: 999 }
    )
  )
)

test(
  'Undo by a key opens the card with the keyboard on the reply, which a second Enter does not press',
  opened(async (here) => {
    replyIn(here, 'No').focus()
    await enter(here)
    await here.settle(A_MOMENT)
    undos(here)[0]!.focus()
    await enter(here)
    assert.ok(isOpen(here))
    assert.ok(focused().matches('button.reply'))
    await enter(here)
    assert.ok(isOpen(here), 'the second press gave no answer')
    await here.settle(LEAVES)
    assert.deepEqual(sent(here.asked), [])
  })
)

test(
  'an answer refused is said on the folded row, and its card offers it again; Undo of that brings the refusal back',
  inEnglish(async () => {
    let why: string | null = 'The bot is asleep.'
    for (const pinned of [false, true]) {
      why = 'The bot is asleep.'
      await opened(
        async (here) => {
          await own(here).focus()
          await here.type('Not before May', own(here))
          await here.key('Enter', own(here))
          await here.settle(LEAVES)
          assert.equal(isOpen(here), false)
          const row = () => rowOf(here, 1).parentNode!.text
          // a pinned row has room for who has to act, and what for
          const says = pinned ? 'You: answer not sent' : 'The bot is asleep.'
          assert.ok(row().includes(says), row())
          await here.settle(SAID * 2)
          assert.ok(row().includes(says), 'for as long as it is so')
          await here.pressAt(rowOf(here, 1))
          assert.ok(here.button('Send again'), 'the card offers to send it again')
          assert.ok(here.root.text.includes('Not before May'))
          await mouse(here, here.button('Send again')!)
          assert.equal(isOpen(here), false)
          await mouse(here, undos(here)[0]!)
          await here.settle(200)
          assert.ok(here.button('Send again'), 'as it was before')
          assert.ok(here.root.all('li.expanded .error').some((one) => one.text.includes('The bot is asleep.')))
          why = null
          await mouse(here, here.button('Send again')!)
          await here.settle(LEAVES)
          assert.deepEqual(repliesSent(here.asked), [['Not before May'], ['Not before May']])
          assert.ok(!row().includes('asleep') && !row().includes('not sent'))
        },
        { refuses: () => why },
        four(),
        pinned
      )()
    }
  })
)

test(
  'the bot asks something else while an answer leaves: Undo keeps the words, and the keyboard is on no new reply',
  inEnglish(async () => {
    let question = 'Ask 1?'
    await opened(
      async (here) => {
        own(here).focus()
        await here.type('Not before May', own(here))
        await here.key('Enter', own(here))
        question = 'Plant now?'
        await here.change([ask(1, { question, questionId: 'q1b', quickReply: null }), ...four().slice(1)])
        assert.equal(undos(here).length, 1, 'it can still be taken back')
        await mouse(here, undos(here)[0]!)
        await here.settle(300)
        assert.ok(isOpen(here))
        assert.ok(
          here.root.all('li.expanded textarea').some((one) => one.attributes.value === 'Not before May'),
          'the words are on the card'
        )
        assert.ok(!focused().matches('button.reply'))
        await here.settle(LEAVES)
        assert.deepEqual(sent(here.asked), [])
      },
      {
        details: (number) =>
          number === 1 ? { decisions: [{ question, replies: [{ label: 'Yes', recommended: true }] }] } : {}
      }
    )()
  })
)

test(
  'an answer refused because the bot asks something else: the card says so, and has the words',
  inEnglish(async () => {
    let now = { question: 'Green?', id: 'q1' }
    await opened(
      async (here) => {
        await own(here).focus()
        await here.type('Not before May', own(here))
        await here.key('Enter', own(here))
        now = { question: 'Red?', id: 'q1-2' }
        await here.settle(LEAVES)
        await here.pressAt(rowOf(here, 1))
        await here.settle(200)
        assert.equal(here.root.all('li.expanded .replaced').length, 1)
        const typed = here.root.all('li.expanded textarea').map((one) => one.attributes.value ?? '')
        assert.ok([here.root.text, ...typed].some((one) => one.includes('Not before May')))
      },
      {
        refuses: () => 'It asks something else now.',
        details: () => ({
          questionId: now.id,
          decisions: [{ question: now.question, replies: [{ label: 'Yes', recommended: true }] }]
        })
      }
    )()
  })
)

test(
  'the page that closes while an answer leaves: the row says it was not sent, and the words are in its card',
  opened(async (here) => {
    await here.type('Not before May', own(here))
    await mouse(here, useOwn(here))
    await here.settle(500)
    await here.reopen()
    assert.equal(isOpen(here), false)
    assert.ok(rowOf(here, 1).parentNode!.text.includes('not sent'), rowOf(here, 1).parentNode!.text)
    await here.pressAt(rowOf(here, 1))
    await here.settle()
    assert.ok(here.root.text.includes('Not before May'))
    assert.deepEqual(sent(here.asked), [])
  })
)

test(
  'a change of an answer already sent folds the card too, and Undo leaves the one sent',
  opened(
    async (here) => {
      const before = words(here.root, '.detail')
      assert.match(before[0]!, /1YesSent/)
      await mouse(
        here,
        here.root.all('li.expanded button.reply').find((one) => one.text.includes('No'))!
      )
      assert.equal(isOpen(here), false)
      assert.equal(undos(here).length, 1)
      await mouse(here, undos(here)[0]!)
      await here.settle(200)
      assert.ok(isOpen(here))
      assert.deepEqual(words(here.root, '.detail'), before, 'what was sent stands')
      await here.settle(LEAVES)
      assert.deepEqual(sent(here.asked), [])
    },
    {},
    [
      ask(1, {
        answeredAt: Date.now() - 5_000,
        yourAnswer: {
          at: Date.now() - 5_000,
          answers: [{ question: 'Ask 1?', reply: 'Yes' }],
          asked: 'q1',
          noReply: false
        }
      }),
      ask(2)
    ]
  )
)

test(
  'it is announced once that an answer leaves, and once that it was sent',
  opened(async (here) => {
    await mouse(here, replyIn(here, 'No'))
    const leaving = announced(here)
    assert.equal(leaving.length, 1)
    assert.ok(leaving[0]!.includes('No'))
    const live = () => here.root.all('[role="status"]').filter((one) => /\bNo\b/.test(one.text))
    assert.equal(live().length, 1)
    await here.settle(LEAVES)
    assert.equal(live().length, 1)
    assert.notDeepEqual(announced(here), leaving)
  })
)

test(
  'the board is read again once an answer given in a card has left, as before, unless another card is open by then',
  inEnglish(async () => {
    const reads = ({ asked }: Panel) => asked.filter(({ name }) => name === 'board.load').length
    await opened(async (here) => {
      await mouse(here, replyIn(here, 'No'))
      const before = reads(here)
      await here.settle(LEAVES)
      assert.equal(reads(here), before + 1)
    })()
    await opened(async (here) => {
      await mouse(here, replyIn(here, 'No'))
      await here.pressAt(rowOf(here, 3))
      const before = reads(here)
      await here.settle(LEAVES)
      assert.equal(reads(here), before)
    })()
  })
)

test(
  'details opened in the card are open again after Undo',
  opened(
    async (here) => {
      const details = () => here.root.all('li.expanded .evidence-link')[0]!
      await mouse(here, details())
      assert.equal(details().attributes['aria-expanded'], 'true')
      await mouse(here, replyIn(here, 'No'))
      await mouse(here, undos(here)[0]!)
      await here.settle(200)
      assert.equal(details().attributes['aria-expanded'], 'true')
    },
    { details: () => ({ description: 'A bed along the south wall.' }) }
  )
)

test(
  'a card opened again while its answer leaves stays open once it was sent, where the person put it',
  opened(async (here) => {
    await mouse(here, replyIn(here, 'No'))
    await here.pressAt(rowOf(here, 1))
    assert.ok(isOpen(here))
    await here.settle(LEAVES + SAID)
    assert.deepEqual(repliesSent(here.asked), [['No']])
    assert.equal(openRow(here), `${BOT}#1`)
    assert.ok(here.root.all('li.expanded .pending').length === 0)
  })
)

test(
  'of two answers that leave from one thread its line is about the last one, with the Undo of that',
  inEnglish(() =>
    panel(
      [ask(1), ask(2)],
      [pin(1), { do: 'add', thread: 't0-0', bot: BOT, number: 2 }],
      async (here) => {
        for (const number of [1, 2]) {
          if (number === 2) {
            await here.pressAt(here.root.all('.threads button.item')[0]!)
            const line = here.root.all('.thread-items button').find((one) => one.text.includes('Item 2'))!
            line.press()
            await here.settle()
          }
          replyIn(here, 'No').press()
          await here.settle()
        }
        assert.equal(isOpen(here), false)
        assert.equal(undos(here).length, 1)
        assert.equal(undos(here)[0]!.closest('li')!.attributes.id, `item-${BOT}#2`)
        await here.settle(LEAVES)
        assert.equal(sent(here.asked).length, 2)
      },
      {},
      {},
      { width: 999, opened: 1 }
    )
  )
)

for (const width of [380, 999])
  for (const by of ['mouse', 'key', 'digit with the keyboard on nothing'])
    test(
      `the row of a long card answered far down comes into view at the top of the list as the card folds (${by}, ${width} px)`,
      opened(
        async (here) => {
          const page = scrollerAt(here.root, width)
          const line = rowOf(here, 1).closest('li')!
          const top = () => 300 - page.scrollTop
          line.getBoundingClientRect = () => ({ ...here.root.getBoundingClientRect(), top: top(), bottom: top() + 30 })
          // a stand-in element is lower with every test before this one
          const header = here.root.all('.header')[0]!
          header.getBoundingClientRect = () => ({
            ...here.root.getBoundingClientRect(),
            top: 0,
            bottom: width < 1_000 ? 50 : 40
          })
          // from 1,000 px the list begins under its own edge
          const side = here.root.all('.left-side')[0]!
          side.getBoundingClientRect = () => ({ ...here.root.getBoundingClientRect(), top: 50, bottom: 850 })
          page.scrollTop = 900
          if (by === 'mouse') await mouse(here, replyIn(here, 'No'))
          else {
            const target = by === 'key' ? replyIn(here, 'No') : here.root.all('body')[0]!
            // the stand-in document has no body of its own
            Object.assign(document, { body: here.root.all('body')[0] })
            target.focus()
            await here.key('2', target)
          }
          assert.equal(isOpen(here), false)
          assert.equal(top(), 58, 'just under the edge')
          const at = page.scrollTop
          await here.settle(LEAVES + SAID)
          assert.equal(page.scrollTop, at, 'and nothing moves as the answer leaves')
        },
        { width }
      )
    )

const threadRow = ({ root }: Panel) => root.all('.threads button.item')[0]!
test(
  'the folded row of a thread says that the answer leaves while its Undo is there, then what else waits in it',
  inEnglish(async () => {
    for (const width of [380, 999])
      await panel(
        [ask(1), ask(2), ask(3)],
        [pin(1), ...[2, 3].map((number) => ({ do: 'add' as const, thread: 't0-0', bot: BOT, number }))],
        async (here) => {
          await mouse(here, replyIn(here, 'No'))
          assert.equal(undos(here).length, 1)
          assert.match(threadRow(here).text, /^item 1\D.*Bot: gets your answer in a few seconds/)
          assert.ok(!threadRow(here).text.includes('You:'))
          await mouse(here, undos(here)[0]!)
          await here.settle(200)
          assert.match(here.root.all('.thread-head')[0]!.text, /You: 3 questions/, 'taken back, all three wait')
          await mouse(here, replyIn(here, 'No'))
          await here.settle(LEAVES)
          await here.change([ask(1, working), ask(2), ask(3)])
          assert.equal(undos(here).length, 0)
          assert.match(threadRow(here).text, /You: 2 questions/)
        },
        {},
        {},
        { width, opened: 1 }
      )
  })
)

test(
  'opened again while its answer leaves, the thread says what else waits in it',
  inEnglish(() =>
    panel(
      [ask(1), ask(2)],
      [pin(1), { do: 'add', thread: 't0-0', bot: BOT, number: 2 }],
      async (here) => {
        await mouse(here, replyIn(here, 'No'))
        await here.pass(A_MOMENT)
        await here.pressAt(threadRow(here))
        assert.ok(isOpen(here))
        assert.match(here.root.all('.thread-head')[0]!.text, /You: question/)
      },
      {},
      {},
      { opened: 1 }
    )
  )
)

for (const pinned of [false, true])
  test(
    `the row keeps the question that was answered until the answer left or failed${pinned ? ', pinned' : ''}`,
    inEnglish(async () => {
      for (const refusal of [null, 'It asks something else now.']) {
        let question = 'Ask 1?'
        await opened(
          async (here) => {
            const row = () => rowOf(here, 1)
            const tip = () => row().attributes.title!
            await mouse(here, replyIn(here, 'No'))
            question = 'Plant now?'
            await here.change([
              ask(1, { question, questionId: 'q1b', quickReply: null, moreQuestions: 2 }),
              ...four().slice(1)
            ])
            assert.match(row().text, /gets your answer/)
            assert.match(tip(), /Ask 1\?/)
            assert.ok(!/Plant now|more question|New:/.test(row().text + tip()))
            if (!pinned) assert.match(row().text, /Ask 1\?/)
            assert.equal(row().all('.unread.on').length, 0, 'no mark of news beside it')
            await here.settle(LEAVES)
            assert.ok(!/gets your answer|Ask 1\?/.test(row().text + tip()))
            assert.match(tip(), /Plant now\?/)
            if (!pinned && !refusal) assert.match(row().text, /Plant now\?/)
          },
          { refuses: () => refusal },
          four(),
          pinned
        )()
      }
    })
  )

test(
  'Undo after the bot asked something else: the row has the new question at once',
  opened(async (here) => {
    await mouse(here, replyIn(here, 'No'))
    await here.change([ask(1, { question: 'Plant now?', questionId: 'q1b', quickReply: null }), ...four().slice(1)])
    await mouse(here, undos(here)[0]!)
    assert.match(rowOf(here, 1).attributes.title!, /Plant now\?/)
  })
)

test(
  'the row keeps that question while the answer is being sent, with no mark of news; opened again, it has the new one',
  inEnglish(async () => {
    let isThere = () => {}
    const answersTake = new Promise<void>((done) => (isThere = done))
    await opened(
      async (here) => {
        const tip = () => rowOf(here, 1).attributes.title!
        const news = () => rowOf(here, 1).all('.unread.on').length
        await mouse(here, replyIn(here, 'No'))
        await here.change([ask(1, { question: 'Plant now?', questionId: 'q1b', quickReply: null }), ...four().slice(1)])
        await here.pass(A_MOMENT)
        await here.pressAt(rowOf(here, 1))
        assert.match(tip(), /Plant now\?/, 'an open card')
        await here.pressAt(rowOf(here, 1))
        assert.match(tip(), /Ask 1\?/)
        await here.settle(LEAVES)
        assert.equal(sent(here.asked).length, 1)
        assert.match(tip(), /Ask 1\?/, 'on its way')
        isThere()
        await here.settle(200)
        assert.match(tip(), /Plant now\?/)
        await here.change([ask(1, { question: 'Dig now?', questionId: 'q1c', quickReply: null }), ...four().slice(1)])
        assert.equal(news(), 1, 'a new question is marked')
      },
      { answersTake }
    )()
  })
)

test(
  'the folded row of a thread says so too while the answer is being sent, however long that takes',
  inEnglish(async () => {
    let isThere = () => {}
    const answersTake = new Promise<void>((done) => (isThere = done))
    await panel(
      [ask(1), ask(2)],
      [pin(1), { do: 'add', thread: 't0-0', bot: BOT, number: 2 }],
      async (here) => {
        await mouse(here, replyIn(here, 'No'))
        await here.settle(LEAVES)
        assert.equal(undos(here).length, 0)
        assert.match(threadRow(here).text, /^item 1\D.*Bot: gets your answer in a few seconds/)
        isThere()
        await here.change([ask(1, working), ask(2)])
        assert.match(threadRow(here).text, /^item 2\D.*You: question/)
      },
      {},
      {},
      { opened: 1, answersTake }
    )
  })
)
