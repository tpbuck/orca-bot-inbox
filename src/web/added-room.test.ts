// The room that kept a row in its place goes once nobody needs it: height at the top of the list is scarce. An open
// card, the pointer, a button or words hold it: nothing moves by itself that is read, or that a press is on its way to.
import { assert, test } from 'orca/testing'
import { MountedNode } from './mounted'
import { ask, inEnglish, panel, scrollerAt, undos, type Panel } from './whole-panel'

/** What goes over the card is this high. */
const WENT = 47
/** Longer than the wait until the room goes. */
const LONG = 1_500
/** Too short for that. */
const SHORT = 100

type Room = {
  on: Panel
  above: () => number
  /** Where the open row stands. */
  top: () => number
  page: { scrollTop: number }
  details: MountedNode
  row: MountedNode
  hear: (event: string, fields?: object) => void
}
/**
 * Item 2 is open, and what stood over it went by itself: the card kept its place by room over the list. Unless it is to
 * stay open it is folded then, and the room stays until the pointer, which rested on the row, is told to be elsewhere.
 */
const withRoom = (width: number, check: (room: Room) => Promise<void>, { scrolled = 0, open = false } = {}) =>
  inEnglish(async () => {
    try {
      await panel(
        [ask(1), ask(2)],
        [],
        async (on) => {
          const { root } = on
          const left = root.all('.left')[0]!
          const page = scrollerAt(root, width)
          Object.assign(page, { scrollTop: scrolled })
          const above = () => parseFloat(left.style.paddingTop || '0')
          const row = root.all('li.expanded')[0]!
          const went = () => row.text.includes('Moved up')
          const top = () => 300 - (went() ? WENT : 0) + above() - page.scrollTop
          const at = (of: () => number) => () => ({
            top: of(),
            bottom: of() + 10,
            left: 0,
            right: 9,
            width: 9,
            height: 10
          })
          left.getBoundingClientRect = at(() => -page.scrollTop) as never
          if (width >= 1_000) root.all('.left-side')[0]!.getBoundingClientRect = at(() => 0) as never
          for (const part of [row, ...row.all('.detail, button.item')]) part.getBoundingClientRect = at(top) as never
          const was = top()
          await on.change([ask(1), ask(2, { title: 'Moved up' })])
          assert.equal(top(), was, 'it stands where it stood')
          assert.equal(above(), WENT - scrolled)
          // a hand that moves is elsewhere each time
          let moves = 0
          const hear = (event: string, fields: object = {}) =>
            void on.fire(event, { buttons: 0, target: root, clientX: ++moves, clientY: 0, ...fields })
          if (!open) {
            MountedNode.hovered = row
            row.all('button.item')[0]!.press()
            await on.settle(LONG)
            assert.equal(root.all('li.expanded').length, 0)
            assert.equal(above(), WENT - scrolled)
            MountedNode.hovered = null
          }
          await check({ on, above, top, page, details: root.all('.side')[0] ?? root, row, hear })
        },
        {},
        {},
        { width, opened: 2 }
      )
    } finally {
      MountedNode.hovered = null
    }
  })
const isHidden = (to: boolean) => Object.assign(document, { visibilityState: to ? 'hidden' : 'visible' })

for (const width of [380, 999, 1_390, 2_880]) {
  test(
    `the room over the list goes once the pointer rests elsewhere, at ${width} px`,
    withRoom(width, async ({ on, above, top, details, hear }) => {
      hear('document pointermove', { target: details })
      await on.settle(SHORT)
      assert.equal(above(), WENT, 'a press may be on its way')
      await on.settle(LONG)
      assert.deepEqual([above(), top()], [0, 300 - WENT])
    })
  )
  test(
    `the room stays while the pointer rests on the left side, and goes once it left, at ${width} px`,
    withRoom(width, async ({ on, above, row, hear }) => {
      MountedNode.hovered = row
      hear('document pointermove', { target: row })
      await on.settle(LONG)
      assert.equal(above(), WENT)
      MountedNode.hovered = null
      hear('document pointerout', { target: row })
      await on.settle(LONG)
      assert.equal(above(), 0)
    })
  )
}

test(
  'a pointer that keeps moving may be on its way to a row: the room waits for it to rest',
  withRoom(1_390, async ({ on, above, details, hear }) => {
    for (let moves = 0; moves < 8; moves++) {
      hear('document pointermove', { target: details })
      await new Promise((next) => setTimeout(next, 200))
      assert.equal(above(), WENT)
    }
    await on.settle(LONG)
    assert.equal(above(), 0)
  })
)

test(
  'no room goes while a button is held, wherever that is',
  withRoom(1_390, async ({ on, above, details, hear }) => {
    hear('document pointerdown', { target: details, buttons: 1 })
    await on.settle(LONG)
    assert.equal(above(), WENT)
    hear('document pointerup', { target: details })
    await on.settle(LONG)
    assert.equal(above(), 0)
  })
)

/** A field on the left side, as the one for the name of a thread, with the keyboard in it. */
const typesIn = (row: MountedNode) => {
  const field = new MountedNode('input')
  row.appendChild(field)
  Object.assign(document, { activeElement: field })
}

test(
  'no room goes while words are typed on the left side, until the keyboard goes elsewhere',
  withRoom(1_390, async ({ on, above, row, details, hear }) => {
    typesIn(row)
    hear('document pointermove', { target: details })
    await on.settle(LONG)
    assert.equal(above(), WENT)
    Object.assign(document, { activeElement: null })
    hear('document keyup', { target: details, key: 'Tab' })
    await on.settle(LONG)
    assert.equal(above(), 0)
  })
)

test(
  'a field of the left side holds no room while the keyboard is in another window',
  withRoom(1_390, async ({ on, above, row, details, hear }) => {
    typesIn(row)
    Object.assign(document, { hasFocus: () => false })
    hear('document pointermove', { target: details })
    await on.settle(LONG)
    assert.equal(above(), 0)
  })
)

for (const width of [380, 999, 1_390, 2_880])
  test(
    `the room stays while a card is open, whatever the hand does, and goes once it is folded, at ${width} px`,
    withRoom(
      width,
      async ({ on, above, top, row, details, hear }) => {
        const was = top()
        const acts = [
          ['pointermove', {}],
          ['pointerout', {}],
          ['pointerdown', { buttons: 1 }],
          ['pointerup', {}],
          ['wheel', {}],
          ['keydown', { key: 'Shift' }],
          ['keyup', { key: 'Shift' }]
        ] as const
        for (const [event, fields] of acts) hear(`document ${event}`, { target: details, ...fields })
        await on.settle(LONG)
        assert.deepEqual([above(), top()], [WENT, was])
        Object.assign(document, { hasFocus: () => false })
        await on.change([ask(1), ask(2, { title: 'Moved up again' })])
        hear('document pointermove', { target: details })
        await on.settle(LONG)
        assert.deepEqual([above(), top()], [WENT, was], 'nor while the keyboard is in the chat beside it')
        row.all('button.item')[0]!.press()
        await on.settle(LONG)
        assert.equal(on.root.all('li.expanded').length, 0)
        assert.equal(above(), 0)
      },
      { open: true }
    )
  )

test(
  'once the open card is gone by itself the room goes too',
  withRoom(
    1_390,
    async ({ on, above }) => {
      await on.change([ask(1)])
      assert.equal(on.root.all('li.expanded').length, 0)
      await on.settle(LONG)
      assert.equal(above(), 0)
    },
    { open: true }
  )
)

test(
  'a hidden panel has no room left as it is seen again',
  withRoom(1_390, async ({ on, above, row, hear }) => {
    // no browser says that the pointer left a panel that was hidden
    MountedNode.hovered = row
    isHidden(true)
    hear('document visibilitychange')
    assert.equal(above(), 0)
    await on.settle()
  })
)

test(
  'an open card of a hidden panel stands where it stood as it is seen again',
  withRoom(
    1_390,
    async ({ on, above, hear }) => {
      isHidden(true)
      hear('document visibilitychange')
      await on.settle(LONG)
      assert.equal(above(), WENT)
    },
    { open: true }
  )
)

test(
  'what of the room was out of sight goes without a move of the rest',
  withRoom(
    1_390,
    async ({ on, above, top, page, details, hear }) => {
      page.scrollTop = 20
      const was = top()
      hear('document pointermove', { target: details })
      await on.settle(LONG)
      assert.deepEqual([above(), page.scrollTop, was - top()], [0, 0, WENT - 20 - 10])
    },
    { scrolled: 10 }
  )
)

/** The room goes as the pointer rests elsewhere; `press` is one of the mouse on that element, and says whether it acts. */
const once = (check: (room: Room & { press: (on: MountedNode) => { letGo: () => boolean } }) => Promise<void>) =>
  withRoom(1_390, async (room) => {
    const { on, above, details, hear } = room
    await on.rest(details)
    for (let tries = 0; above() && tries < 200; tries++) await new Promise((next) => setTimeout(next, 2))
    const press = (target: MountedNode) => {
      hear('document pointerdown', { target, buttons: 1, clientX: 50, clientY: 50 })
      return {
        letGo: () => {
          let isKept = false
          const keep = () => void (isKept = true)
          const at = { target, detail: 1, clientX: 50, clientY: 50, preventDefault: keep, stopPropagation: keep }
          hear('document pointerup', at)
          hear('document click', at)
          return !isKept
        }
      }
    }
    await check({ ...room, press })
    await on.settle()
  })

test(
  'a press on its way as the room went acts on nothing and shows it; one after that, or by a key, does act',
  once(async ({ on, row, details, hear, press }) => {
    const button = row.all('button.item')[0]!
    // at-hand.ts keeps a press for an aimed one alone as well
    button.removeAttribute('data-aimed')
    const isShown = () => button.getAttribute('data-refused') !== null
    assert.ok(!press(button).letGo())
    assert.ok(isShown(), 'the one it did not act on shows it')
    hear('document pointermove', { target: button, clientX: 52, clientY: 50 })
    assert.ok(isShown(), 'a hand on the mouse trembles')
    hear('document pointermove', { target: button, clientX: 60, clientY: 50 })
    assert.ok(!isShown())
    let isKept = false
    hear('document click', {
      target: button,
      detail: 0,
      preventDefault: () => (isKept = true),
      stopPropagation: () => {}
    })
    assert.ok(!isKept, 'a key acts where the keyboard is')
    assert.ok(press(details).letGo(), 'nothing moved there')
    await on.settle(LONG)
    assert.ok(press(button).letGo())
  })
)

test(
  'a press counts from when the button went down: held until the wait is over it still acts on nothing',
  once(async ({ on, row, press }) => {
    const button = row.all('button.item')[0]!
    button.removeAttribute('data-aimed')
    const held = press(button)
    await on.settle(LONG)
    assert.ok(!held.letGo())
    assert.ok(press(button).letGo(), 'the next one does')
  })
)

for (const width of [380, 1_390]) {
  test(
    `a card that folded as it was answered keeps the room until its answer left, at ${width} px`,
    withRoom(
      width,
      async ({ on, above, row, details, hear }) => {
        row.all('button.reply')[0]!.press()
        await on.settle()
        assert.equal(on.root.all('li.expanded').length, 0)
        assert.equal(undos(on).length, 1)
        const room = above()
        assert.ok(room > 0)
        hear('document pointermove', { target: details })
        await on.settle(LONG)
        assert.equal(above(), room, 'Undo stays where it is')
        for (let tries = 0; above() && tries < 300; tries++) await new Promise((next) => setTimeout(next, 100))
        assert.equal(above(), 0, 'nobody has to move for it: no card is open')
        assert.equal(undos(on).length, 0)
      },
      { open: true }
    )
  )
}
