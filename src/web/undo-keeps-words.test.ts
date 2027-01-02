// What was typed, picked or noted in a card opened again while its answer leaves stays when the answer is taken back.
// A card with one question has a field meanwhile only once its bot asks several others and the person goes on to these.
import { assert, test } from 'orca/testing'
import type { ItemDetail } from '../protocol'
import type { Draft } from './drafts'
import type { MountedNode } from './mounted'
import {
  ask,
  BOT,
  FASTER,
  inEnglish,
  mouse,
  panel,
  pickIn,
  REPLIES,
  repliesSent,
  replyIn,
  rowOf,
  states,
  THREE,
  three,
  TWO,
  undos,
  words,
  type Panel,
  type World
} from './whole-panel'

const LEAVES = 5_000
const NEW = 'Only the north bed'
const OLD = 'Not before May'
const ONE = [{ question: 'Ask 1?', replies: REPLIES }]
const inFields = (root: MountedNode) => root.all('li.expanded .own').map((one) => one.attributes.value ?? '')
const stored = (on: Panel, number = 1) =>
  (on.stored.get('drafts') as Record<string, Draft> | undefined)?.[`${BOT}#${number}`]
const open = async (on: Panel, root = on.root) => {
  const row = root.querySelector(`button.item[data-key="${BOT}#1"]`)!
  if (row.attributes['aria-expanded'] !== 'true') row.press()
  await on.settle(200)
}
const isLeaving = (on: Panel) => on.root.all('.take-back').length > 0

/** One question whose answer leaves, when its bot asks `next` instead and the person goes on to these. */
const askedAnew = (
  answer: (on: Panel) => Promise<void>,
  check: (on: Panel) => Promise<void>,
  next: ItemDetail['decisions'] = THREE,
  { sends = 0, ...world }: World & { sends?: number } = {}
) =>
  inEnglish(() => {
    let now = { questionId: 'q1', decisions: ONE as ItemDetail['decisions'] }
    return panel(
      [ask(1), ask(2)],
      [],
      async (on) => {
        await answer(on)
        now = { questionId: 'q1b', decisions: next }
        const asks = next.map(({ question }) => question)
        await on.change([three({ questionId: 'q1b', question: asks[0]!, asks }), ask(2)])
        await open(on)
        await on.press('Show the new questions')
        assert.ok(isLeaving(on), 'the answer can still be taken back')
        await check(on)
        await on.settle(LEAVES)
        assert.equal(repliesSent(on.asked).length, sends, 'nothing is sent by it')
        assert.equal(stored(on, 2), undefined, 'nothing is on the other item')
      },
      {},
      {},
      { opened: 1, details: (number) => (number === 1 ? now : {}), ...world }
    )
  })
const choose = (on: Panel) => mouse(on, replyIn(on, 'No'))
const write = async (on: Panel) => {
  await on.type(OLD)
  await on.press('Use this answer')
}
const typeIn = (on: Panel, at: number, text: string) => on.type(text, on.root.all('.qb')[at]!.all('.own')[0])
const undoOn: Record<string, (on: Panel) => Promise<void>> = {
  'the bar of the card': (on) => mouse(on, on.root.all('.send-bar .undo')[0]!),
  'the row': async (on) => {
    rowOf(on, 1).press()
    await on.settle()
    await mouse(on, undos(on)[0]!)
  },
  'the header': async (on) => {
    // where neither the row nor the card is in sight
    await on.press('Requests')
    await mouse(on, on.root.all('.told .take-back')[0]!)
    on.root
      .all('button')
      .find((one) => one.text.trim().startsWith('Inbox'))!
      .press()
    await on.settle()
  }
}

for (const [where, undo] of Object.entries(undoOn))
  test(
    `words typed to the new questions stay when the answer is taken back in ${where}`,
    askedAnew(choose, async (on) => {
      await typeIn(on, 1, NEW)
      await undo(on)
      assert.ok(!isLeaving(on))
      await open(on)
      assert.deepEqual(stored(on)?.typed, { [TWO[1]!.question]: NEW })
      assert.deepEqual(states(on.root), ['Open', 'Picked, not sent', 'Open'])
      await on.reopen()
      await open(on)
      assert.ok(on.root.all('li.expanded')[0]!.text.includes(NEW), 'also once the panel was closed')
    })
  )

test(
  'so they do when the answer was given from the row',
  askedAnew(
    async (on) => {
      rowOf(on, 1).press()
      await on.settle()
      await on.press('Reply Yes to Garden Builder')
    },
    async (on) => {
      await typeIn(on, 0, NEW)
      await undoOn['the bar of the card']!(on)
      assert.deepEqual(inFields(on.root), [NEW, '', ''])
    }
  )
)

test(
  'choices picked and ticked there stay too',
  askedAnew(choose, async (on) => {
    await pickIn(on, 0, 'Yes')
    await pickIn(on, 2, 'Beans')
    await undoOn['the bar of the card']!(on)
    assert.equal(stored(on)?.held[TWO[0]!.question], 'Yes')
    assert.deepEqual(stored(on)?.picked, { [THREE[2]!.question]: ['Beans'] })
  })
)

const BESIDE: Record<string, { act: (on: Panel) => Promise<void>; fields: string[] }> = {
  'in another field': { act: (on) => typeIn(on, 1, NEW), fields: [OLD, NEW, ''] },
  'behind them': { act: (on) => typeIn(on, 0, `${OLD}, or June`), fields: [`${OLD}, or June`, '', ''] },
  'in their place, under them': { act: (on) => typeIn(on, 0, NEW), fields: [`${OLD}\n${NEW}`, '', ''] }
}
for (const [how, { act, fields }] of Object.entries(BESIDE))
  test(
    `the words of the answer and new ones are both there: ${how}`,
    askedAnew(write, async (on) => {
      await act(on)
      await undoOn['the bar of the card']!(on)
      assert.deepEqual(inFields(on.root), fields)
      assert.match(words(on.root, '.moved')[0] ?? '', /for an earlier question/, 'they answer nothing by themselves')
    })
  )

test(
  'words a choice was pressed over are there as well',
  askedAnew(
    async (on) => {
      await on.type(OLD)
      await choose(on)
    },
    async (on) => {
      await typeIn(on, 1, NEW)
      await undoOn['the bar of the card']!(on)
      assert.deepEqual(inFields(on.root), [OLD, NEW, ''])
    }
  )
)

test(
  'the answer taken back is no pick of the same question asked again among others',
  askedAnew(
    choose,
    async (on) => {
      await typeIn(on, 1, NEW)
      await undoOn['the bar of the card']!(on)
      assert.deepEqual(stored(on)?.held, {})
      assert.deepEqual(states(on.root), ['Open', 'Picked, not sent'])
    },
    [ONE[0]!, TWO[1]!]
  )
)

test(
  'with nothing said to the new questions the card is as it was before the answer',
  askedAnew(choose, async (on) => {
    await undoOn['the bar of the card']!(on)
    assert.equal(stored(on), undefined)
    assert.deepEqual(inFields(on.root), ['', '', ''])
  })
)

test(
  'of several questions, what is typed to another one while an answer leaves stays',
  inEnglish(() =>
    panel(
      [three(), ask(2)],
      [],
      async (on) => {
        await pickIn(on, 0, 'No')
        await on.press('Send 1 of 3 answers')
        await open(on)
        await typeIn(on, 1, NEW)
        await undoOn['the bar of the card']!(on)
        assert.equal(stored(on)?.held[TWO[0]!.question], 'No')
        assert.equal(stored(on)?.typed[TWO[1]!.question], NEW)
        await on.settle(LEAVES)
        assert.deepEqual(repliesSent(on.asked), [])
      },
      {},
      {},
      { opened: 1, details: (number) => (number === 1 ? { decisions: THREE } : {}) }
    )
  )
)

test(
  'what another panel typed to the new questions meanwhile stays beside what was typed here',
  inEnglish(async () => {
    let b: MountedNode
    await askedAnew(
      async (on) => {
        b = (await on.beside()).root
        await open(on, b)
        await choose(on)
      },
      async (on) => {
        await on.type('From the other panel', b.all('.qb')[2]!.all('.own')[0])
        await typeIn(on, 1, NEW)
        await undoOn['the bar of the card']!(on)
        assert.ok(!isLeaving(on))
        await on.settle(500)
        const typed = { [TWO[1]!.question]: NEW, [THREE[2]!.question]: 'From the other panel' }
        assert.deepEqual(stored(on)?.typed, typed)
        for (const root of [on.root.all('body')[0]!, b])
          for (const text of Object.values(typed))
            assert.ok(JSON.stringify(inFields(root)).includes(text) || root.text.includes(text))
      }
    )()
  })
)

test(
  'what was typed to the new questions stays when the answer is refused',
  askedAnew(
    choose,
    async (on) => {
      await typeIn(on, 1, NEW)
      await on.settle(LEAVES)
      assert.deepEqual(inFields(on.root), ['', NEW, ''])
    },
    THREE,
    { sends: 1, refuses: () => 'Garden Builder asks something else now: nothing was sent' }
  )
)

/** Presses the Undo that slid under the pointer, again and again, which keeps the answer; stops once it has left. */
const holds = async (on: Panel, times: number) => {
  const undo = () => on.root.all('.send-bar .undo')[0]
  await on.rest(on.root.all('.qb')[2]!)
  for (let time = 0; time < times && undo() && !undo()!.matches('.gone'); time++)
    await on.pressAt(undo()!, { slid: true })
}
/** So many presses take longer than the four seconds, and so many longer than an answer is ever kept. */
const MANY = 14
const TOO_MANY = 70

test(
  'what was typed while a refused Undo kept the answer for longer stays once an Undo is taken',
  askedAnew(write, async (on) => {
    const from = performance.now()
    await holds(on, MANY)
    await typeIn(on, 0, NEW)
    await typeIn(on, 1, NEW)
    await holds(on, 2)
    assert.ok((performance.now() - from) * FASTER > 4_000, 'longer than an answer waits by itself')
    assert.ok(isLeaving(on))
    assert.deepEqual(repliesSent(on.asked), [])
    await undoOn['the bar of the card']!(on)
    assert.ok(!isLeaving(on))
    assert.deepEqual(inFields(on.root), [`${OLD}\n${NEW}`, NEW, ''])
  })
)

test(
  'what was typed stays when the answer leaves at the limit, however often its Undo was pressed',
  askedAnew(
    write,
    async (on) => {
      await typeIn(on, 1, NEW)
      await holds(on, TOO_MANY)
      await on.settle(500)
      assert.ok(!isLeaving(on))
      assert.deepEqual(repliesSent(on.asked), [[OLD]], 'tried once')
      assert.deepEqual(inFields(on.root), [OLD, NEW, ''])
      await on.reopen()
      await open(on)
      assert.deepEqual(stored(on)?.typed, { [TWO[0]!.question]: OLD, [TWO[1]!.question]: NEW })
    },
    THREE,
    { sends: 1, refuses: () => 'Garden Builder asks something else now: nothing was sent' }
  )
)
