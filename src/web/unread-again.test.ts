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
