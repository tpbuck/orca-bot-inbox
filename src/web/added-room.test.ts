// The room that kept a row in its place goes once nobody needs it: height at the top of the list is scarce. While the
// pointer, a button or words hold the left side, nothing there moves by itself.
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
/** Item 2 is open, and what stood over it went by itself: the card kept its place by room over the list. */
const withRoom = (width: number, check: (room: Room) => Promise<void>, { scrolled = 0 } = {}) =>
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
          for (const part of [row, ...row.all('.detail')]) part.getBoundingClientRect = at(top) as never
          const was = top()
          await on.change([ask(1), ask(2, { title: 'Moved up' })])
          assert.equal(top(), was, 'it stands where it stood')
          assert.equal(above(), WENT - scrolled)
          // a hand that moves is elsewhere each time
          let moves = 0
          const hear = (event: string, fields: object = {}) =>
            void on.fire(event, { buttons: 0, target: root, clientX: ++moves, clientY: 0, ...fields })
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
      await on.settle(LONG)
      assert.equal(above(), WENT, 'nobody did anything: what is read stays where it is')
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

test(
  'no room goes while words are typed on the left side, until the keyboard goes elsewhere',
  withRoom(1_390, async ({ on, above, row, details, hear }) => {
    row.all('.own')[0]!.focus()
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
    row.all('.own')[0]!.focus()
    Object.assign(document, { hasFocus: () => false })
    hear('document pointermove', { target: details })
    await on.settle(LONG)
    assert.equal(above(), 0)
  })
)

test(
  'an open card stays where it is read while the keyboard is outside the panel, as in the chat beside it',
  withRoom(1_390, async ({ on, above }) => {
    Object.assign(document, { hasFocus: () => false })
    await on.change([ask(1), ask(2, { title: 'Moved up again' })])
    await on.settle(LONG)
    assert.equal(above(), WENT)
  })
)

for (const [what, event, fields] of [
  ['a row with the keyboard goes', 'focusout', {}],
  ['the keyboard is given to another row', 'focusin', {}],
  ['something else comes under a resting pointer', 'pointermove', { clientX: 5, clientY: 5 }],
  ['what the pointer rests on goes', 'pointerout', { clientX: 5, clientY: 5 }]
] as const)
  test(
    `an open card stays where it is read as ${what} by itself: that is nothing the person did`,
    withRoom(1_390, async ({ on, above, row, details, hear }) => {
      // where the pointer came to rest, which the room stood for
      MountedNode.hovered = row
      hear('document pointermove', { target: details, clientX: 5, clientY: 5 })
      await on.settle(LONG)
      MountedNode.hovered = null
      hear(`document ${event}`, { target: details, ...fields })
      await on.settle(LONG)
      assert.equal(above(), WENT)
      hear('document pointermove', { target: details, clientX: 6, clientY: 5 })
      await on.settle(LONG)
      assert.equal(above(), 0)
    })
  )

test(
  'what was done before a change does not take the room that came with it',
  withRoom(1_390, async ({ on, above, top, row, details, hear }) => {
    MountedNode.hovered = row
    hear('document pointermove', { target: details })
    await on.settle(LONG)
    hear('document pointermove', { target: details })
    MountedNode.hovered = null
    const was = top()
    const title = 'Moved up twice'
    const further = () => was - (row.text.includes(title) ? WENT : 0) + above() - WENT
    const at = () => ({ top: further(), bottom: further() + 10, left: 0, right: 9, width: 9, height: 10 })
    for (const part of [row, ...row.all('.detail')]) part.getBoundingClientRect = at
    await on.change([ask(1), ask(2, { title })])
    await on.settle(LONG)
    assert.equal(above(), 2 * WENT)
  })
)

test(
  'once no card is open the room goes by itself',
  withRoom(1_390, async ({ on, above }) => {
    await on.change([ask(1)])
    assert.equal(on.root.all('li.expanded').length, 0)
    await on.settle(LONG)
    assert.equal(above(), 0)
  })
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
    // no button for an aimed press alone: those are kept from it by at-hand.ts too
    const target = row.all('.detail')[0]!
    const button = row.all('.detail button')[0]!
    button.removeAttribute('data-aimed')
    const isShown = () => button.getAttribute('data-too-soon') !== null
    assert.ok(!press(target).letGo(), 'it was aimed at what stood there')
    assert.ok(!press(button).letGo())
    assert.ok(isShown(), 'the one it did not act on shows it')
    hear('document pointermove', { target: button, clientX: 52, clientY: 50 })
    assert.ok(isShown(), 'a hand on the mouse trembles')
    hear('document pointermove', { target: button, clientX: 60, clientY: 50 })
    assert.ok(!isShown())
    let isKept = false
    hear('document click', { target, detail: 0, preventDefault: () => (isKept = true), stopPropagation: () => {} })
    assert.ok(!isKept, 'a key acts where the keyboard is')
    assert.ok(press(details).letGo(), 'nothing moved there')
    await on.settle(LONG)
    assert.ok(press(target).letGo())
  })
)

test(
  'a press counts from when the button went down: held until the wait is over it still acts on nothing',
  once(async ({ on, row, press }) => {
    const held = press(row.all('.detail')[0]!)
    await on.settle(LONG)
    assert.ok(!held.letGo())
    assert.ok(press(row.all('.detail')[0]!).letGo(), 'the next one does')
  })
)

test(
  'an answer can be taken back at any time: no room goes while Undo shows, and a press on Undo always acts',
  once(async ({ row, hear, press }) => {
    const undo = row.all('.detail button')[0]!
    undo.setAttribute('data-aimed', 'undo')
    // the pointer was moved on it
    Object.assign(document, { elementFromPoint: () => undo })
    hear('document pointermove', { target: undo, clientX: 50, clientY: 50 })
    assert.ok(press(undo).letGo())
  })
)

test(
  'the room stays while an answer can be taken back, so that Undo stays where it is',
  withRoom(1_390, async ({ on, above, row, details, hear }) => {
    const undo = row.all('.detail button')[0]!
    const was = undo.attributes['data-aimed']!
    undo.setAttribute('data-aimed', 'undo')
    hear('document pointermove', { target: details })
    await on.settle(LONG)
    assert.equal(above(), WENT)
    undo.setAttribute('data-aimed', was)
    hear('document pointermove', { target: details })
    await on.settle(LONG)
    assert.equal(above(), 0)
  })
)

test(
  'the Undo of a removed note holds the room as well, one whose time is over does not',
  withRoom(1_390, async ({ on, above, row, details, hear }) => {
    const undo = row.all('.detail button')[0]!
    undo.setAttribute('data-aimed', 'restore 1')
    hear('document pointermove', { target: details })
    await on.settle(LONG)
    assert.equal(above(), WENT)
    // it keeps its place, so that nothing under it moves
    undo.setAttribute('data-aimed', 'undo notes')
    undo.setAttribute('disabled', '')
    hear('document pointermove', { target: details })
    await on.settle(LONG)
    assert.equal(above(), 0)
  })
)

for (const width of [380, 1_390]) {
  test(
    `a card that folded as it was answered keeps the room until its answer left, at ${width} px`,
    withRoom(width, async ({ on, above, row, details, hear }) => {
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
      assert.equal(above(), 0, 'nobody has to move for it: no card is read')
      assert.equal(undos(on).length, 0)
    })
  )
}
