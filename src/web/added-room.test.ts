// The room that kept a row in its place goes once nobody needs it: height at the top of the list is scarce. While the
// pointer, a button or words hold the left side, nothing there moves by itself.
import { assert, test } from 'orca/testing'
import { MountedNode } from './mounted'
import { ask, inEnglish, panel, scrollerAt, type Panel } from './whole-panel'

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
          const went = () => root.all('li.expanded')[0]!.text.includes('Moved up')
          const row = root.all('li.expanded')[0]!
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
          const hear = (event: string, fields: object = {}) =>
            void on.fire(event, { buttons: 0, target: root, ...fields })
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
    hear('document focusout', { target: row })
    await on.settle(LONG)
    assert.equal(above(), 0)
  })
)

test(
  'a field of the left side holds no room while the person is in another window',
  withRoom(1_390, async ({ on, above, row, hear }) => {
    row.all('.own')[0]!.focus()
    Object.assign(document, { hasFocus: () => false })
    hear('window blur')
    await on.settle(LONG)
    assert.equal(above(), 0)
  })
)

test(
  'with the person in another window the room goes by itself after what was drawn',
  withRoom(1_390, async ({ on, above }) => {
    Object.assign(document, { hasFocus: () => false })
    await on.change([ask(1), ask(2, { title: 'Moved up again' })])
    await on.settle(LONG)
    assert.equal(above(), 0)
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

test(
  'a press on its way as the room went acts on nothing; one after that, or by a key, does',
  withRoom(1_390, async ({ on, above, row, details, hear }) => {
    // no button for an aimed press alone: those are kept from it by at-hand.ts too
    const target = row.all('.detail')[0]!
    const acts = (fields: object = {}, to = target) => {
      let isKept = false
      const keep = () => void (isKept = true)
      hear('document click', { target: to, detail: 1, preventDefault: keep, stopPropagation: keep, ...fields })
      return !isKept
    }
    await on.rest(target)
    await on.rest(details)
    for (let tries = 0; above() && tries < 200; tries++) await new Promise((next) => setTimeout(next, 2))
    assert.ok(!acts(), 'it was aimed at what stood there')
    assert.ok(acts({ detail: 0 }), 'a key acts where the keyboard is')
    assert.ok(acts({}, details), 'nothing moved there')
    await on.settle(LONG)
    await on.rest(target)
    assert.ok(acts())
    await on.settle()
  })
)
