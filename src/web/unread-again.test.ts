// An open card whose item can't be read again, in the whole panel: what it shows and what is typed on it stay.
import { assert, test } from 'orca/testing'
import { ANSWER_WAIT_MS } from '../time-limits'
import type { MountedNode } from './mounted'
import { ask, BOT, inEnglish, panel, sent, words, type Panel } from './whole-panel'

const BUSY = 'only the older part of its history could be read (Orca is busy)'
const LINE = `This could not be read again and may be out of date: ${BUSY}`
const lines = (root: MountedNode) => words(root, '.unread-again')
const field = ({ root }: Panel) => root.all('.own')[0]!
const shows = ({ asked }: Panel) => asked.filter(({ name }) => name === 'item.show').length

test(
  'a card open with words typed stays as it is when its item can’t be read again, and says so until it can',
  inEnglish(async () => {
    let unread: string | null = null
    await panel(
      [ask(1)],
      [],
      async (on) => {
        const own = field(on)
        own.focus()
        await on.type('After the')
        unread = BUSY
        await on.change([ask(1)])
        await on.press('Refresh')
        assert.deepEqual(lines(on.root), [LINE])
        assert.equal(field(on), own, 'the same field')
        assert.equal(document.activeElement, own)
        assert.equal(own.attributes.value, 'After the')
        await on.type('After the rain', own)
        assert.ok(on.button('Yes'))
        unread = null
        await on.press('Refresh')
        assert.deepEqual(lines(on.root), [])
        assert.equal(field(on), own)
        assert.equal(own.attributes.value, 'After the rain')
      },
      {},
      undefined,
      { opened: 1, itemUnread: () => unread }
    )
  })
)

test(
  'words typed on a card that missed a new question stay with the one it shows: the answer names it, and may be refused',
  inEnglish(async () => {
    let unread: string | null = null
    await panel(
      [ask(1)],
      [],
      async (on) => {
        await on.type('After the rain')
        unread = BUSY
        await on.change([ask(1, { question: 'And the fence?', questionId: 'q1b' })])
        assert.deepEqual(lines(on.root), [LINE])
        assert.equal(field(on).attributes.value, 'After the rain')
        await on.key('Enter', field(on))
        await on.settle(5_000)
        assert.deepEqual(
          sent(on.asked).map((one) => (one as { asked: string }).asked),
          ['q1']
        )
        // as long as the worker may take, and not the 30 s Orca gives a request otherwise
        const { timeoutMs } = on.asked.find(({ name }) => name === 'item.answer')!
        assert.equal(timeoutMs, ANSWER_WAIT_MS)
        // the card folded as it was answered
        on.root.querySelector(`button.item[data-key="${BOT}#1"]`)!.press()
        await on.settle()
        assert.match(words(on.root, '.note.error').join(' '), /asks something else/)
        assert.deepEqual(words(on.root, '.answered .ar'), ['After the rain'], 'kept, to send or change')
      },
      {},
      undefined,
      { opened: 1, itemUnread: () => unread, refuses: () => `${BOT} asks something else now: nothing was sent` }
    )
  })
)

test(
  'a card folded while it could not be read again is read once it opens',
  inEnglish(async () => {
    let unread: string | null = null
    await panel(
      [ask(1)],
      [],
      async (on) => {
        const press = async () => {
          on.root.querySelector(`button.item[data-key="${BOT}#1"]`)!.press()
          await on.settle()
          await on.settle()
        }
        unread = BUSY
        await on.press('Refresh')
        await press()
        unread = null
        const before = shows(on)
        await press()
        assert.equal(shows(on), before + 1)
        assert.deepEqual(lines(on.root), [])
      },
      {},
      undefined,
      { opened: 1, itemUnread: () => unread }
    )
  })
)

test(
  'a card whose item could never be read says why, as it has nothing to show',
  inEnglish(() =>
    panel(
      [ask(1)],
      [],
      async ({ root }) => {
        assert.deepEqual(lines(root), [])
        assert.deepEqual(words(root, '.detail .note.error'), [`Could not read the item: ${BUSY}`])
        assert.equal(root.all('.own').length, 0)
      },
      {},
      undefined,
      { opened: 1, itemUnread: () => BUSY }
    )
  )
)

const ANEW = { question: 'And the fence?', questionId: 'q1b' }
const snoozes = ({ asked }: Panel) => asked.filter(({ name }) => name === 'item.snooze').map(({ input }) => input)

test(
  'a card that missed a new question is read again with the next list: it asks the new one then',
  inEnglish(async () => {
    let unread: string | null = null
    await panel(
      [ask(1)],
      [],
      async (on) => {
        unread = BUSY
        await on.change([ask(1, ANEW)])
        assert.deepEqual(words(on.root, '.detail .q'), ['Ask 1?'])
        unread = null
        await on.change([ask(1, ANEW)])
        assert.deepEqual(lines(on.root), [])
        assert.deepEqual(words(on.root, '.detail .q'), ['And the fence?'])
      },
      {},
      undefined,
      { opened: 1, itemUnread: () => unread }
    )
  })
)

test(
  'words typed for the old question stay on the card once the new one could be read',
  inEnglish(async () => {
    let unread: string | null = null
    await panel(
      [ask(1)],
      [],
      async (on) => {
        field(on).focus()
        await on.type('After the rain')
        unread = BUSY
        await on.change([ask(1, ANEW)])
        unread = null
        await on.change([ask(1, ANEW)])
        assert.deepEqual(lines(on.root), [])
        assert.equal(field(on).attributes.value, 'After the rain')
        assert.match(words(on.root, '.replaced').join(' '), /asks something else now/)
      },
      {},
      undefined,
      { opened: 1, itemUnread: () => unread }
    )
  })
)

test(
  'a card that can’t be read is tried once with each list, however often the board is sent again',
  inEnglish(async () => {
    let unread: string | null = null
    let tries = 0
    await panel(
      [ask(1)],
      [],
      async (on) => {
        unread = BUSY
        const before = tries
        for (let times = 0; times < 5; times++) await on.change([ask(1, ANEW)])
        await on.settle(5_000)
        assert.equal(tries, before + 1)
      },
      {},
      undefined,
      // every board tells of the same read of the bots
      { opened: 1, itemUnread: () => (tries++, unread), readAt: Date.now() }
    )
  })
)

test(
  'an item is read once at a time: what is asked for meanwhile is one read after it',
  inEnglish(async () => {
    let goOn = () => {}
    let takes: Promise<void> | undefined
    await panel(
      [ask(1)],
      [],
      async (on) => {
        const before = shows(on)
        takes = new Promise((done) => (goOn = done))
        let underWay = 0
        for (const questionId of ['q1b', 'q1c', 'q1d']) {
          await on.change([ask(1, { ...ANEW, questionId })])
          underWay = Math.max(underWay, shows(on) - before)
        }
        assert.equal(underWay, 0, 'the first is still waited for')
        takes = undefined
        goOn()
        await on.settle(200)
        assert.equal(shows(on), before + 2)
      },
      {},
      undefined,
      { opened: 1, itemReads: () => takes }
    )
  })
)

test(
  'a card whose answer was refused, as its bot asks something else, is read again at once',
  inEnglish(async () => {
    let unread: string | null = null
    await panel(
      [ask(1)],
      [],
      async (on) => {
        unread = BUSY
        await on.change([ask(1, ANEW)])
        unread = null
        await on.press('Yes')
        await on.settle(5_000)
        assert.equal(sent(on.asked).length, 1)
        assert.deepEqual(lines(on.root), [])
        // the card folded as it was answered
        on.root.querySelector(`button.item[data-key="${BOT}#1"]`)!.press()
        await on.settle()
        assert.match(words(on.root, '.note.error').join(' '), /asks something else/)
        assert.match(words(on.root, '.replaced').join(' '), /asks something else now/)
        await on.press('Show the new questions')
        assert.deepEqual(words(on.root, '.detail .q'), ['And the fence?'])
      },
      {},
      undefined,
      {
        opened: 1,
        itemUnread: () => unread,
        refuses: () => `${BOT} asks something else now: nothing was sent`,
        readAt: Date.now()
      }
    )
  })
)

test(
  'an answer refused before the list has the new question: the card shows that one, has the words, and sends nothing again',
  inEnglish(async () => {
    let now = { questionId: 'q1', question: 'Ask 1?' }
    await panel(
      [ask(1)],
      [],
      async (on) => {
        await on.type('After the rain')
        await on.key('Enter', field(on))
        now = ANEW
        await on.settle(5_000)
        const row = on.root.querySelector(`button.item[data-key="${BOT}#1"]`)!
        if (row.attributes['aria-expanded'] !== 'true') row.press()
        await on.settle(200)
        assert.match(words(on.root, '.note.error').join(' '), /asks something else/)
        assert.equal(words(on.root, '.replaced').length, 1)
        assert.ok(!on.button('Send again'), 'what the bot no longer asks is not sent again')
        await on.press('Show the new questions')
        assert.deepEqual(words(on.root, '.detail .q'), ['And the fence?'])
        assert.equal(field(on).attributes.value, 'After the rain')
        assert.equal(sent(on.asked).length, 1)
      },
      {},
      undefined,
      {
        opened: 1,
        refuses: () => `${BOT} asks something else now: nothing was sent`,
        details: () => ({
          questionId: now.questionId,
          decisions: [{ question: now.question, replies: [{ label: 'Yes', recommended: true }] }]
        })
      }
    )
  })
)

test(
  'the panel asks for the next list by itself while the open card is unread, as the worker tells only of a changed one',
  inEnglish(async () => {
    let unread: string | null = null
    let tries = 0
    await panel(
      [ask(1)],
      [],
      async (on) => {
        const lists = () => on.asked.filter(({ name }) => name === 'board.load').length
        unread = BUSY
        await on.change([ask(1, ANEW)])
        const [read, listed] = [tries, lists()]
        await on.settle(40_000)
        assert.deepEqual([tries, lists()], [read, listed], 'not at once')
        await on.settle(8_000)
        assert.deepEqual([tries, lists()], [read + 1, listed + 1])
        assert.deepEqual(lines(on.root), [LINE])
        unread = null
        await on.settle(48_000)
        assert.deepEqual(lines(on.root), [])
        assert.deepEqual(words(on.root, '.detail .q'), ['And the fence?'])
        await on.settle(48_000)
        assert.equal(lists(), listed + 2, 'and no more once it is read')
      },
      {},
      undefined,
      { opened: 1, itemUnread: () => (tries++, unread), readAt: Date.now() }
    )
  })
)

const tomorrow = async (on: Panel) => {
  await on.press('Snooze until…')
  on.root.all('.menu button')[0]!.press()
  await on.settle()
}
test(
  'a snooze from a card that shows an older question than the bot asks is refused, and the card read again',
  inEnglish(async () => {
    let unread: string | null = null
    await panel(
      [ask(1)],
      [],
      async (on) => {
        unread = BUSY
        await on.change([ask(1, ANEW)])
        unread = null
        await tomorrow(on)
        assert.deepEqual(snoozes(on), [])
        assert.match(
          words(on.root, '.note.error').join(' '),
          new RegExp(`${BOT} asks something else now: nothing was snoozed`)
        )
        await on.settle()
        assert.deepEqual(words(on.root, '.detail .q'), ['And the fence?'])
        await tomorrow(on)
        assert.deepEqual(
          snoozes(on).map((one) => (one as { asked: string }).asked),
          ['q1b']
        )
      },
      {},
      undefined,
      { opened: 1, itemUnread: () => unread, readAt: Date.now() }
    )
  })
)

test(
  'a snooze beside words for the question before is refused too: the new one is not on the card yet',
  inEnglish(() =>
    panel(
      [ask(1)],
      [],
      async (on) => {
        field(on).focus()
        await on.type('After the rain')
        await on.change([ask(1, ANEW)])
        assert.equal(words(on.root, '.replaced').length, 1)
        await tomorrow(on)
        assert.deepEqual(snoozes(on), [])
        assert.equal(field(on).attributes.value, 'After the rain')
        await on.press('Show the new questions')
        await tomorrow(on)
        assert.equal(snoozes(on).length, 1)
      },
      {},
      undefined,
      { opened: 1 }
    )
  )
)

test(
  'a snooze from the row is of the question the row names',
  inEnglish(() =>
    panel([ask(1), ask(2)], [], async (on) => {
      await on.change([ask(1, ANEW), ask(2)])
      await on.press('Snooze until tomorrow, 9 AM')
      assert.deepEqual(
        snoozes(on).map((one) => (one as { asked: string }).asked),
        ['q1b']
      )
    })
  )
)
