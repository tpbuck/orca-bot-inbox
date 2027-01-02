// The rows move by themselves while the pointer is on its way to one of them: the press must not reach the row that took
// its place. Here the rows of the list, the threads and the replies of a card stand one under the other, as on screen.
import { assert, test } from 'orca/testing'
import { MountedNode } from './mounted'
import { answered, five, inList, reply, rowOf } from './on-rows'
import { ask, inEnglish, openFirst, panel, pin, repliesSent, toMerge, type Panel } from './whole-panel'

/** Longer than a press waits after what is under it moved. */
const A_MOMENT = 1_000
const LEAVES = 6_000
const ROW = 40
const WIDE = 40
/** How much higher an open card is. */
const CARD = 400

/** How far down the buttons and the replies of the open card stand, as a picture over them has it. */
let over = 0
/** Where the reply "No" of a card in the list stands, if not beside its other buttons. */
let replyAt: Point | null = null
/** Draws as on screen while it checks: a row under the one before it, its buttons at its end, one beside the other. */
const onScreen = (check: (on: Panel) => Promise<void>) => async (on: Panel) => {
  const own = MountedNode.prototype.getBoundingClientRect
  const rect = (left: number, top: number, width: number, height: number) => ({
    ...{ left, top, width, height },
    ...{ right: left + width, bottom: top + height }
  })
  over = 0
  replyAt = null
  MountedNode.prototype.getBoundingClientRect = function (this: MountedNode) {
    if (replyAt && this === on.root.all('.reply')[1]) return rect(replyAt.clientX - 5, replyAt.clientY - 5, 10, 10)
    const rows = on.root.all('.pile-rows > li')
    const at = rows.findIndex((row) => row.contains(this))
    if (at >= 0) {
      const row = rows[at]!
      const top = at * ROW + (rows.slice(0, at).some((one) => one.matches('.expanded')) ? CARD : 0)
      const acts = row.all('.line-acts button, .row-undo')
      if (acts.includes(this)) return rect(300 + acts.indexOf(this) * WIDE, top, WIDE, ROW)
      if (this.matches('.item') || this === row) return rect(0, top, 300, ROW)
      // what a card has under its head, with the button that confirms a merge where the next row stands once it folds
      if (this.text.trim() === 'Merge') return rect(260, top + 2 * ROW, WIDE, ROW)
      return rect(1_000 + row.all('button').indexOf(this) * WIDE, top + ROW + over, WIDE, ROW)
    }
    const replies = on.root.all('.reply')
    if (replies.includes(this)) return rect(0, 5_000 + over + replies.indexOf(this) * ROW, 300, ROW)
    return own.call(this)
  }
  // as it is told of a scroll, the panel looks where everything stands
  await on.scrolls()
  await on.settle(A_MOMENT)
  try {
    await check(on)
  } finally {
    MountedNode.prototype.getBoundingClientRect = own
  }
}
const middle = (element: MountedNode) => {
  const { left, top, width, height } = element.getBoundingClientRect()
  return { clientX: left + width / 2, clientY: top + height / 2 }
}
type Point = ReturnType<typeof middle>
/** What can be pressed there. */
const at = ({ root }: Panel, { clientX: x, clientY: y }: Point) =>
  root
    .all('button')
    .filter((one) => {
      const { left, right, top, bottom } = one.getBoundingClientRect()
      return x >= left && x < right && y >= top && y < bottom
    })
    .at(-1)!
// the pointer goes and presses at once: a wait of the test's is longer than one of the panel's
const move = (on: Panel, to: Point) => {
  Object.assign(document, { elementFromPoint: (x: number, y: number) => at(on, { clientX: x, clientY: y }) })
  void on.fire('document pointermove', { ...to, target: at(on, to) })
}
const down = (on: Panel, to: Point) => void on.fire('document pointerdown', { ...to, target: at(on, to) })
const up = async (on: Panel, to: Point, count = 1) => {
  const target = at(on, to)
  let kept = false
  const press = { ...to, detail: count, target, defaultPrevented: false, stopPropagation: () => (kept = true) }
  const event = { ...press, preventDefault: () => void (event.defaultPrevented = true) }
  void on.fire('document click', event)
  if (!kept) target.send('click', { detail: count })
  await on.settle()
}
/** `count` as the browser counts the presses of a double one. */
const press = (on: Panel, to: Point, count = 1) => (down(on, to), up(on, to, count))

const act = (on: Panel, number: number, name: string) =>
  name === 'row' ? rowOf(on, number) : rowOf(on, number).parentNode!.all('.line-acts button').find(ACTS[name]!)!
const label = (button: MountedNode) => button.attributes['aria-label'] ?? ''
const ACTS: Record<string, (button: MountedNode) => boolean> = {
  tick: (button) => button.matches('.send'),
  clock: (button) => label(button).startsWith('Snooze'),
  pin: (button) => label(button).startsWith('Pin')
}
/** What the panel asked for, besides what it reads. */
const done = ({ asked }: Panel) =>
  asked.filter(({ name }) => /answer|snooze|change/.test(name)).map(({ input }) => (input as { number: number }).number)
const opened = ({ root }: Panel) => root.all('li.expanded').length
const marked = ({ root }: Panel) => root.all('[data-refused]')
const more = () => [ask(9, { activityAt: Date.now() + 60_000 }), ...five()]
const listed = (check: (on: Panel) => Promise<void>) => inList(onScreen(check))

for (const name of ['row', 'tick', 'clock', 'pin'])
  for (const from of ['its row', 'elsewhere'])
    test(
      `a pointer on its way from ${from} to the ${name} of a row does nothing to the one that took its place`,
      listed(async (on) => {
        const aim = middle(act(on, 2, name))
        move(on, from === 'its row' ? { ...aim, clientX: 20 } : { clientX: 20, clientY: 9_000 })
        await on.change(more())
        move(on, aim)
        assert.ok(at(on, aim) !== act(on, 2, name), 'another row is there now')
        await press(on, aim)
        assert.ok(marked(on).length === 1 && marked(on)[0] === at(on, aim), 'the button shows it')
        await on.settle(LEAVES)
        assert.deepEqual([done(on), opened(on)], [[], 0])
        await press(on, aim)
        await on.settle(LEAVES)
        assert.deepEqual([done(on).length, opened(on)], name === 'row' ? [0, 1] : [1, 0], 'a moment later it acts')
        assert.equal(marked(on).length, 0, 'and the mark went')
      })
    )

test(
  'a finger that comes down where the rows just moved does nothing',
  listed(async (on) => {
    const aim = middle(act(on, 2, 'tick'))
    await on.change(more())
    await press(on, aim)
    await on.settle(LEAVES)
    assert.deepEqual(answered(on), [])
  })
)

test(
  'a press counts from the moment the button goes down, however long it is held',
  listed(async (on) => {
    const aim = middle(act(on, 2, 'tick'))
    await on.change(more())
    move(on, aim)
    down(on, aim)
    await on.settle(A_MOMENT)
    await up(on, aim)
    await on.settle(LEAVES)
    assert.deepEqual(answered(on), [])
  })
)

test(
  'a row that took the place of the pressed one while the button was down is not answered',
  listed(async (on) => {
    const aim = middle(act(on, 2, 'tick'))
    move(on, aim)
    down(on, aim)
    await on.change(more())
    await on.settle(A_MOMENT)
    await up(on, aim)
    await on.settle(LEAVES)
    assert.deepEqual(answered(on), [])
  })
)

test(
  'a change that leaves the row where it is refuses nothing there',
  listed(async (on) => {
    const aim = middle(act(on, 2, 'tick'))
    move(on, { ...aim, clientX: 20 })
    await on.change([...five(), ask(9, { activityAt: 1 })])
    move(on, aim)
    await press(on, aim)
    await on.settle(LEAVES)
    assert.deepEqual(answered(on), [2])
  })
)

test(
  'what the person moved by a press takes the next press at once',
  listed(async (on) => {
    const first = middle(rowOf(on, 1))
    move(on, first)
    await press(on, first)
    assert.equal(opened(on), 1)
    await press(on, first)
    assert.equal(opened(on), 0, 'pressed again it folds')
  })
)

test(
  'a picture that is drawn over the replies moves them: a press on its way to one does not give the one before it',
  inEnglish(() =>
    panel(
      [ask(1)],
      [pin(1)],
      onScreen(async (on) => {
        await openFirst(on)
        const replies = () => on.root.all('.reply')
        await on.settle(A_MOMENT)
        const aim = middle(replies()[1]!)
        over = ROW
        await on.fire('document load', { target: on.root })
        move(on, aim)
        assert.ok(at(on, aim) === replies()[0])
        await press(on, aim)
        await on.settle(LEAVES)
        assert.deepEqual(repliesSent(on.asked), [])
      })
    )
  )
)

for (const by of ['the page itself', 'the person'])
  test(
    `a press right after ${by} scrolled ${by === 'the person' ? 'acts' : 'does nothing'}`,
    inEnglish(() =>
      panel(
        [ask(1)],
        [pin(1)],
        onScreen(async (on) => {
          await openFirst(on)
          await on.settle(A_MOMENT)
          const aim = middle(on.root.all('.reply')[1]!)
          if (by === 'the person') void on.fire('document wheel', {})
          over = ROW
          void on.scrolls()
          move(on, aim)
          await press(on, aim)
          await on.settle(LEAVES)
          assert.equal(repliesSent(on.asked).length, by === 'the person' ? 1 : 0)
        })
      )
    )
  )

for (const name of ['clock', 'pin'])
  test(
    `after the ${name} of a row the one of the next row waits 0.6 s, then the first press of a hand that moved acts`,
    listed(async (on) => {
      const aim = middle(act(on, 2, name))
      move(on, aim)
      await press(on, aim)
      const next = { ...aim, clientX: aim.clientX + 7 }
      assert.ok(at(on, next) === act(on, 3, name), 'the next row is there')
      await on.settle(A_MOMENT)
      move(on, next)
      await press(on, next)
      assert.deepEqual([done(on), marked(on).length], [[2, 3], 0])
      // the third row slides there: a press at once may be the second one of the press before
      const again = { ...aim, clientX: aim.clientX - 2 }
      move(on, again)
      await press(on, again)
      assert.deepEqual([done(on), marked(on).length], [[2, 3], 1])
    })
  )

test(
  'a press 20 px beside where the pointer was as a bot moved the rows is refused once, and the next one acts',
  listed(async (on) => {
    const aim = middle(act(on, 2, 'clock'))
    move(on, { ...aim, clientX: aim.clientX - 20 })
    await on.change(more())
    await on.settle(A_MOMENT)
    move(on, aim)
    await press(on, aim)
    assert.deepEqual([done(on), marked(on).length], [[], 1])
    await press(on, aim, 2)
    assert.deepEqual([done(on).length, marked(on).length], [1, 0], 'the one refused is not the first of a double press')
  })
)

/** Presses as fast as the browser counts them together, until the 0.6 s are over and once more. */
const pressesOn = async (on: Panel, to: Point, acted: () => boolean) => {
  void press(on, to)
  void press(on, to, 2)
  assert.deepEqual([acted(), marked(on).length], [false, 1], 'too soon')
  await on.settle(A_MOMENT)
  await press(on, to, 3)
  assert.equal(acted(), true, 'the 0.6 s are over')
}

for (const name of ['row', 'tick', 'clock', 'pin'])
  test(
    `the ${name} of a row that is pressed on and on after the rows moved takes the first press after 0.6 s, and no more`,
    listed(async (on) => {
      await on.change(more())
      const aim = middle(act(on, 2, name))
      move(on, aim)
      const undo = () => on.root.all('.row-undo').length
      await pressesOn(on, aim, () => done(on).length + opened(on) + undo() === 1)
      // where the tick was its Undo stands now, where a snoozed row was the next one
      await press(on, aim, 4)
      assert.deepEqual([name === 'row' ? [2] : done(on), undo()], name === 'tick' ? [[], 1] : [[2], 0])
      await on.settle(LEAVES)
      assert.deepEqual(name === 'row' ? [2] : done(on), [2])
    })
  )

const answerSecond = async (on: Panel) => {
  const tick = middle(act(on, 2, 'tick'))
  move(on, tick)
  await press(on, tick)
  await on.settle()
}
const undoOf = ({ root }: Panel) => root.all('.row-undo')[0]!

test(
  'Undo that moved with its row and is pressed on and on takes the answer back once the 0.6 s are over',
  listed(async (on) => {
    await answerSecond(on)
    await on.change(more())
    const aim = middle(undoOf(on))
    move(on, aim)
    await pressesOn(on, aim, () => on.root.all('.row-undo').length === 0)
    await on.settle(LEAVES)
    assert.deepEqual(answered(on), [])
  })
)

test(
  'a double press on its way to the next row does not take back the answer whose Undo came there',
  listed(async (on) => {
    await answerSecond(on)
    const aim = middle(act(on, 3, 'tick'))
    await on.change(more())
    assert.ok(at(on, aim) === undoOf(on), 'the Undo of the row before is there')
    move(on, aim)
    void press(on, aim)
    await press(on, aim, 2)
    await on.settle(LEAVES)
    assert.deepEqual(answered(on), [2])
  })
)

test(
  'quick presses after one that snoozed a row do nothing to the next one, however many',
  listed(async (on) => {
    const aim = middle(act(on, 2, 'clock'))
    move(on, aim)
    await press(on, aim)
    void press(on, aim, 2)
    await on.settle(A_MOMENT)
    await press(on, aim, 3)
    await press(on, aim, 4)
    assert.deepEqual(done(on), [2])
  })
)

test(
  'a reply that is pressed on and on after it moved takes the first press after 0.6 s',
  inEnglish(() =>
    panel(
      [ask(1)],
      [pin(1)],
      onScreen(async (on) => {
        await openFirst(on)
        await on.settle(A_MOMENT)
        over = ROW
        void on.fire('document load', { target: on.root })
        const aim = middle(on.root.all('.reply')[1]!)
        move(on, aim)
        await pressesOn(on, aim, () => on.root.all('.row-undo').length === 1)
        await on.settle(LEAVES)
        assert.deepEqual(repliesSent(on.asked), [['No']])
      })
    )
  )
)

test(
  'Merge that is pressed on and on after it moved takes the first press after 0.6 s, and asks before it merges',
  inEnglish(() => {
    const { item: one, quality } = toMerge(1)
    const check = onScreen(async (on) => {
      const head = middle(rowOf(on, 1))
      move(on, head)
      await press(on, head)
      await on.settle(A_MOMENT)
      over = ROW
      void on.fire('document load', { target: on.root })
      const aim = middle(on.button('Merge example/garden-app#42')!)
      move(on, aim)
      await pressesOn(on, aim, () => !!on.button('Merge'))
      assert.ok(!on.asked.some(({ name }) => name === 'pr.merge'))
    })
    return panel([one, ...five().slice(1)], [], check, quality, undefined, { width: 1585 })
  })
)

test(
  'a hand that did not move since its snooze is shown each time that the next row took no press',
  listed(async (on) => {
    const aim = middle(act(on, 2, 'clock'))
    move(on, aim)
    await press(on, aim)
    for (const _ of [1, 2]) {
      await on.settle(A_MOMENT)
      await press(on, aim)
      assert.deepEqual([done(on), marked(on).length], [[2], 1])
    }
  })
)

/** Merges from the card of the first row, which folds: `check` hears where the button was that confirmed it. */
const afterMerging = (check: (on: Panel, confirm: Point) => Promise<void>) =>
  inEnglish(() => {
    const { item: one, quality } = toMerge(1)
    const merged = { merged: true, told: true, answered: true }
    return panel(
      [one, ...five().slice(1)],
      [],
      onScreen(async (on) => {
        const head = middle(rowOf(on, 1))
        move(on, head)
        await press(on, head)
        await on.settle(A_MOMENT)
        const merge = middle(on.button('Merge example/garden-app#42')!)
        move(on, merge)
        await press(on, merge)
        const confirm = middle(on.button('Merge')!)
        move(on, confirm)
        await press(on, confirm)
        await check(on, confirm)
      }),
      quality,
      merged,
      { width: 1585 }
    )
  })
/** From the confirmation onto the tick of the row that came there. */
const TO_TICK = 22
/** A pause between presses in which the 0.6 s do not pass, by the clock of the panel. */
const quickly = () => new Promise((done) => setTimeout(done, 250))

for (const late of [200, A_MOMENT, 3_000])
  test(
    `${late} ms after a merge folded its card, a second press beside the first does not answer the row that came there`,
    afterMerging(async (on, confirm) => {
      await on.settle(late)
      assert.equal(opened(on), 0, 'the card folded')
      const beside = { ...confirm, clientX: confirm.clientX + TO_TICK }
      assert.ok(at(on, beside).matches('.send'), 'the tick of another row is there')
      move(on, beside)
      await press(on, beside)
      assert.deepEqual([answered(on), marked(on).length], [[], 1])
      // the line was there to see: this one is for the row
      await on.settle(A_MOMENT)
      await press(on, beside)
      await on.settle(LEAVES)
      assert.equal(answered(on).length, 1)
    })
  )

for (const beside of [0, 6])
  test(
    `a hand that moves ${beside} px between its presses after a merge answers no row before it paused for 0.6 s`,
    afterMerging(async (on, confirm) => {
      const aim = { ...confirm, clientX: confirm.clientX + TO_TICK }
      const places = [aim, { ...aim, clientY: aim.clientY + beside }]
      for (const nth of [0, 1, 2, 3, 4]) {
        const to = places[nth % 2]!
        move(on, to)
        assert.ok(at(on, to).matches('.send'), 'the tick of another row is there')
        void press(on, to, beside ? 1 : nth + 1)
        assert.equal(marked(on).length, 1, `press ${nth + 1}`)
        await quickly()
      }
      assert.deepEqual(answered(on), [])
      await on.settle(A_MOMENT)
      await press(on, places[0]!)
      await on.settle(LEAVES)
      assert.equal(answered(on).length, 1, 'it paused')
    })
  )

test(
  'a press beside every button is no pause of a hand that presses on after a merge',
  afterMerging(async (on, confirm) => {
    const aim = { ...confirm, clientX: confirm.clientX + TO_TICK }
    move(on, aim)
    for (const nth of [0, 1, 2, 3, 4, 5]) {
      const onNothing = nth % 3 > 0
      if (onNothing) void on.fire('document click', { ...aim, detail: 1, target: on.root })
      else void press(on, aim)
      assert.equal(marked(on).length, onNothing ? 0 : 1, `press ${nth + 1}`)
      await quickly()
    }
    void press(on, aim)
    assert.equal(marked(on).length, 1)
    await on.settle(LEAVES)
    assert.deepEqual(answered(on), [])
  })
)

test(
  'pressing on after a merge ends once the pointer left the place',
  afterMerging(async (on, confirm) => {
    const aim = { ...confirm, clientX: confirm.clientX + TO_TICK }
    await on.settle(A_MOMENT)
    move(on, aim)
    void press(on, aim)
    assert.equal(marked(on).length, 1)
    const row = middle(rowOf(on, 4))
    move(on, row)
    await press(on, row)
    assert.equal(opened(on), 1, 'another place takes a press at once')
  })
)

test(
  'pressing on after a merge ends with the four seconds',
  afterMerging(async (on, confirm) => {
    const aim = { ...confirm, clientX: confirm.clientX + TO_TICK }
    move(on, aim)
    let presses = 0
    do {
      void press(on, aim, ++presses)
      await quickly()
    } while (marked(on).length && presses < 30)
    await on.settle(LEAVES)
    assert.ok(presses > 5 && answered(on).length === 1, `press ${presses} acted`)
  })
)

test(
  'quick presses after a bot moved the rows near the pointer wait for the 0.6 s since that alone',
  listed(async (on) => {
    const aim = middle(act(on, 2, 'tick'))
    move(on, { ...aim, clientX: aim.clientX - 20 })
    await on.change(more())
    move(on, aim)
    await pressesOn(on, aim, () => on.root.all('.row-undo').length === 1)
  })
)

/** The card of the first item is open, and answered by a press on its reply "No", which stands `x` px from the left where the row of `number` comes as it folds. */
const answering = (x: number, number: number, check: (on: Panel, to: Point) => Promise<void>) =>
  listed(async (on) => {
    const to = { ...middle(rowOf(on, number)), clientX: x }
    const head = middle(rowOf(on, 1))
    move(on, head)
    await press(on, head)
    await on.settle(A_MOMENT)
    replyAt = to
    await on.scrolls()
    await on.settle(A_MOMENT)
    move(on, to)
    assert.ok(at(on, to) === on.root.all('.reply')[1])
    void press(on, to)
    replyAt = null
    await quickly()
    assert.deepEqual([opened(on), on.root.all('.row-undo').length], [0, 1], 'it folded, with Undo on its row')
    await check(on, to)
  })

test(
  'a press that was refused elsewhere right after an answer does not end the wait at the place of the answer',
  answering(150, 3, async (on, to) => {
    const other = middle(rowOf(on, 5))
    move(on, other)
    void press(on, other)
    assert.deepEqual([opened(on), marked(on).length], [0, 1])
    await on.pass(A_MOMENT)
    await on.settle(A_MOMENT)
    const beside = { ...to, clientX: to.clientX + 6 }
    move(on, beside)
    assert.ok(at(on, beside) === rowOf(on, 3), 'another row came there')
    await press(on, beside)
    assert.deepEqual([opened(on), marked(on).map((one) => one.attributes['data-refused'])], [0, ['again']])
  })
)

test(
  'Undo beside the answer that is pressed on and on takes it back once the 0.6 s are over',
  answering(295, 1, async (on, to) => {
    const undo = { ...to, clientX: to.clientX + 15 }
    move(on, undo)
    assert.ok(at(on, undo) === undoOf(on))
    void press(on, undo)
    assert.equal(on.root.all('.row-undo').length, 1, 'too soon')
    await on.pass(A_MOMENT)
    move(on, { ...undo, clientX: undo.clientX + 2 })
    await press(on, undo, 2)
    assert.equal(on.root.all('.row-undo').length, 0)
    await on.settle(LEAVES)
    assert.deepEqual(repliesSent(on.asked), [])
  })
)

for (const over of ['details', 'list'])
  test(
    `a turn of the wheel over the ${over} ${over === 'list' ? 'ends' : 'does not end'} the wait near the pointer as a bot moved the rows`,
    inEnglish(() =>
      panel(
        five(),
        [],
        onScreen(async (on) => {
          const aim = middle(act(on, 2, 'clock'))
          move(on, { ...aim, clientX: aim.clientX - 20 })
          await on.change(more())
          const target = on.root.all(over === 'list' ? '.left-side' : '.side')[0]!
          void on.fire('document wheel', { target })
          await on.scrolls('scroll', target)
          await on.settle(A_MOMENT)
          move(on, aim)
          await press(on, aim)
          assert.equal(marked(on).length, over === 'list' ? 0 : 1)
        }),
        {},
        undefined,
        { width: 1_390 }
      )
    )
  )

test(
  'a list that scrolls by itself while the person scrolls the details has just moved',
  inEnglish(() =>
    panel(
      five(),
      [pin(1)],
      onScreen(async (on) => {
        await openFirst(on)
        await on.settle(A_MOMENT)
        const aim = middle(on.root.all('.reply')[1]!)
        void on.fire('document wheel', { target: on.root.all('.side')[0] })
        over = ROW
        void on.scrolls()
        move(on, aim)
        await press(on, aim)
        assert.equal(marked(on).length, 1)
        await on.settle(LEAVES)
        assert.deepEqual(repliesSent(on.asked), [])
      }),
      {},
      undefined,
      { width: 1_390 }
    )
  )
)

/** Presses at a place of the screen again and again, for longer than the four seconds, as the rows go up and down under it. */
const pressesAsRowsMove = async (on: Panel, find: () => Point) => {
  for (let time = 0; time < 12; time++) {
    const aim = find()
    await on.change(time % 2 ? five() : more())
    move(on, aim)
    await press(on, aim)
  }
}
const undoAt = (on: Panel, number: number) => middle(rowOf(on, number).parentNode!.all('.row-undo')[0]!)

for (const from of ['afar', 'the button that answered'])
  test(
    `a press where Undo stood until just now keeps the answer, with the pointer from ${from}`,
    listed(async (on) => {
      const tick = middle(act(on, 2, 'tick'))
      move(on, tick)
      await press(on, tick)
      if (from === 'afar') move(on, { clientX: 20, clientY: 9_000 })
      await pressesAsRowsMove(on, () => undoAt(on, 2))
      assert.deepEqual(done(on), [])
      await on.settle(LEAVES)
      assert.deepEqual(done(on), [2])
    })
  )

test(
  'a press elsewhere on the rows that move keeps nothing',
  listed(async (on) => {
    const tick = middle(act(on, 2, 'tick'))
    move(on, tick)
    await press(on, tick)
    await pressesAsRowsMove(on, () => middle(act(on, 4, 'clock')))
    assert.deepEqual(done(on), [2])
  })
)

test(
  'a press on the empty ground where Undo stood until just now keeps the answer',
  listed(async (on) => {
    await reply(on, 5)
    const aim = undoAt(on, 5)
    const event = { ...aim, target: on.root, detail: 1 }
    for (let time = 0; time < 6; time++) {
      await on.change(five().slice(1))
      assert.ok(!at(on, aim), 'nothing stands there')
      void on.fire('document pointerdown', event)
      await on.fire('document click', event)
      await on.change(five())
    }
    assert.deepEqual(done(on), [])
    await on.settle(LEAVES)
    assert.deepEqual(done(on), [5])
  })
)

for (const way of ['down', 'up'])
  test(
    `of two answers whose Undo stood at the place of a press until just now neither leaves, as the rows go ${way}`,
    listed(async (on) => {
      const above = (count: number) => [
        ...Array.from({ length: count }, (_, at) => ask(20 + at, { activityAt: Date.now() + 60_000 })),
        ...five()
      ]
      let count = way === 'down' ? 0 : 8
      await on.change(above(count))
      await on.settle(A_MOMENT)
      for (const number of [2, 3]) {
        const tick = middle(act(on, number, 'tick'))
        move(on, tick)
        await press(on, tick)
      }
      for (let time = 0; time < 4; time++) {
        // the row that stands there first, and then the other one
        const aim = undoAt(on, way === 'down' ? 3 : 2)
        move(on, aim)
        for (let moves = 0; moves < 2; moves++) await on.change(above((count += way === 'down' ? 1 : -1)))
        assert.ok(!at(on, aim).matches('.row-undo'), 'another button stands there')
        await press(on, aim)
      }
      assert.deepEqual(done(on), [])
      await on.settle(LEAVES)
      assert.deepEqual(done(on).sort(), [2, 3])
    })
  )
