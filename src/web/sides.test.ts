// From 1,000 px the left side and the details each have a scroll of their own, and the page has none: what the panel
// does with a scroll on the side that has it, in the whole panel on made-up boards.
import { assert, test } from 'orca/testing'
import { MountedNode } from './mounted'
import { ask, BOT, inEnglish, NOW, panel, pin, type Panel } from './whole-panel'

type Change = Parameters<typeof panel>[2]

const many = Array.from({ length: 12 }, (_, at) => ask(at + 1, { createdAt: NOW - at * 1_000 }))
const side = ({ root }: Panel) => root.all('.left-side')[0]!
const details = ({ root }: Panel) => root.all('.ev-body')[0]!
const row = ({ root }: Panel, number: number) => root.querySelector(`button.item[data-key="${BOT}#${number}"]`)!
const page = () => document.documentElement

/** Every element stands where its line says, less what the page or its own side is scrolled; the sides start 50 px down. */
const scrolling = (check: Change, gone = { above: 0 }) =>
  inEnglish(async () => {
    const measure = MountedNode.prototype.getBoundingClientRect
    MountedNode.prototype.getBoundingClientRect = function () {
      const own = measure.call(this)
      const left = this.closest('.left-side')
      // the header stays at the top
      if (!left) return own
      const top = left === this ? 50 + gone.above : 0
      if (left === this) return { ...own, top, bottom: top + 800 }
      const by = left.closest('.wide') ? left.scrollTop - gone.above : page().scrollTop
      return { ...own, top: own.top - by, bottom: own.bottom - by }
    }
    try {
      await check(undefined as never)
    } finally {
      MountedNode.prototype.getBoundingClientRect = measure
    }
  })
const walked = (width: number, check: (on: Panel) => Promise<void>, opened?: number, gone = { above: 0 }) =>
  scrolling(
    () =>
      panel(
        many,
        [pin(1), pin(2)],
        async (on) => {
          Object.assign(side(on), { clientHeight: 800, scrollHeight: 100_000 })
          await check(on)
        },
        {},
        {},
        { width, ...(opened === undefined ? {} : { opened }) }
      ),
    gone
  )
/** A key pressed there; whether the panel took it, instead of leaving it to the browser. */
async function takes(on: Panel, key: string, target: MountedNode, shiftKey = false): Promise<boolean> {
  let taken = false
  const event = { key, target, shiftKey, metaKey: false, ctrlKey: false, altKey: false, defaultPrevented: false }
  await on.fire('document keydown', {
    ...event,
    get defaultPrevented() {
      return taken
    },
    preventDefault: () => void (taken = true),
    stopPropagation: () => {}
  })
  return taken
}

test(
  'with the keyboard on nothing the keys that scroll a page scroll the left side, as far as it goes',
  walked(1390, async (on) => {
    const body = on.root.all('body')[0]!
    const at = async (key: string, shift = false) => {
      assert.ok(await takes(on, key, body, shift), key)
      return side(on).scrollTop
    }
    assert.equal(await at('PageDown'), 760)
    assert.equal(await at(' '), 1_520)
    assert.equal(await at(' ', true), 760)
    assert.equal(await at('ArrowDown'), 800)
    assert.equal(await at('ArrowUp'), 760)
    assert.equal(await at('PageUp'), 0)
    assert.equal(await at('End'), 100_000)
    assert.equal(await at('Home'), 0)
    assert.equal(page().scrollTop, 0, 'the page stands still')
  })
)

test(
  'from a button over both sides they scroll the left one too, and Space stays a press',
  walked(1390, async (on) => {
    const button = on.root.all('.header .icon-button')[0]!
    assert.ok(await takes(on, 'PageDown', button))
    assert.equal(side(on).scrollTop, 760)
    assert.ok(!(await takes(on, ' ', button)))
    assert.equal(side(on).scrollTop, 760)
  })
)

test(
  'a key pressed inside a side scrolls that one, by the browser, and never the other',
  walked(
    1390,
    async (on) => {
      for (const target of [row(on, 2), details(on), on.root.all('.own')[0]!])
        for (const key of ['PageDown', 'End', ' ']) assert.ok(!(await takes(on, key, target)), key)
      assert.deepEqual([side(on).scrollTop, details(on).scrollTop], [0, 0])
    },
    1
  )
)

test(
  'after a press on the head of the details, on no button, the keys scroll the details',
  walked(
    1390,
    async (on) => {
      Object.assign(details(on), { clientHeight: 400, scrollHeight: 5_000 })
      const head = on.root.all('.ev-head')[0]!
      await on.fire('document pointerdown', { target: head, clientX: 0, clientY: 0 })
      assert.ok(await takes(on, 'PageDown', on.root.all('body')[0]!))
      assert.deepEqual([side(on).scrollTop, details(on).scrollTop], [0, 360])
    },
    1
  )
)

for (const width of [380, 999])
  test(
    `the page scrolls by itself, as before, at ${width} px`,
    walked(width, async (on) => {
      for (const key of ['PageDown', ' ', 'End', 'ArrowDown'])
        assert.ok(!(await takes(on, key, on.root.all('body')[0]!)), key)
      assert.equal(side(on).scrollTop, 0)
    })
  )

test(
  'what the wheel brought under the pointer on the left side takes a press, and what a scroll elsewhere brought does not',
  walked(1390, async (on) => {
    const opened = () => on.root.all('li.expanded').length
    await on.rest(row(on, 5))
    Object.assign(document, { elementFromPoint: () => row(on, 6) })
    void on.fire('document wheel', {})
    await on.fire('document scroll', { target: on.root.all('.side')[0]! })
    await on.pressAt(row(on, 6), { slid: true })
    assert.equal(opened(), 0, 'the details scrolled: the row came there by itself')
    await on.rest(row(on, 5))
    Object.assign(document, { elementFromPoint: () => row(on, 6) })
    void on.fire('document wheel', {})
    await on.fire('document scroll', { target: side(on) })
    await on.pressAt(row(on, 6), { slid: true })
    assert.equal(opened(), 1)
  })
)

for (const [from, to] of [
  [999, 1_000],
  [1_000, 999]
] as const)
  test(
    `the first row in view stays there as the panel goes from ${from} to ${to} px, with no card open`,
    walked(from, async (on) => {
      const scroller = () => (globalThis.innerWidth < 1_000 ? page() : side(on))
      const top = (number: number) => row(on, number).getBoundingClientRect().top
      const edge = () => (globalThis.innerWidth < 1_000 ? on.root.all('.header')[0]! : side(on)).getBoundingClientRect()
      const below = () => (globalThis.innerWidth < 1_000 ? edge().bottom : edge().top)
      scroller().scrollTop = row(on, 6).getBoundingClientRect().top - below() - 3
      await on.fire('document scrollend', { target: scroller() })
      const was = top(6) - below()
      const other = scroller()
      await on.widen(to)
      other.scrollTop = 0
      assert.notEqual(scroller(), other)
      assert.equal(top(6) - below(), was)
    })
  )

const gone = { above: 0 }
test(
  'a notice that comes over both sides leaves the rows where they are on a list that is scrolled',
  walked(
    1390,
    async (on) => {
      side(on).scrollTop = 300
      const was = row(on, 8).getBoundingClientRect().top
      // drawn with the next change, and measured after it
      const before = on.root.all('.above')[0]!
      Object.defineProperty(gone, 'above', { get: () => (before.childNodes.length ? 90 : 0), configurable: true })
      await on.press('Keyboard shortcuts')
      assert.equal(gone.above, 90)
      assert.equal(row(on, 8).getBoundingClientRect().top, was)
      await on.press('Keyboard shortcuts')
      assert.deepEqual([side(on).scrollTop, row(on, 8).getBoundingClientRect().top], [300, was])
    },
    undefined,
    gone
  )
)

test(
  'an open card at the end of a short list keeps its place: the room for that is under the left side, not under the page',
  inEnglish(() =>
    panel(
      [ask(1), ask(2, { status: 'in_progress', question: null, questionId: null, quickReply: null })],
      [pin(1), { do: 'add', thread: 't0-0', bot: BOT, number: 2 }],
      async (on) => {
        const left = on.root.all('.left')[0]!
        const room = () => parseFloat(left.style.paddingBottom || '0')
        const ends = () => 700 + room()
        let scrolled = 0
        Object.defineProperties(side(on), {
          clientHeight: { value: 1_000 },
          scrollHeight: { get: () => Math.max(1_000, ends()) },
          scrollTop: {
            get: () => scrolled,
            set: (to: number) => void (scrolled = Math.min(to, Math.max(1_000, ends()) - 1_000))
          }
        })
        const at = (top: number) => ({ left: 0, top, width: 100, height: 10, right: 100, bottom: top + 10 })
        side(on).getBoundingClientRect = () => at(50)
        left.getBoundingClientRect = () => ({ ...at(50 - scrolled), bottom: 50 + ends() - scrolled })
        const label = () => on.root.all('.thread-head .whose')[0]!.text
        const short = label()
        const top = () => 300 + (label() === short ? 0 : 46) - scrolled
        on.root.all('li.expanded .detail')[0]!.getBoundingClientRect = () => at(top())
        await on.change([ask(1), ask(2)])
        assert.notEqual(label(), short)
        assert.deepEqual([top(), room(), document.body?.style?.paddingBottom], [300, 346, undefined])
        scrolled = 0
        await on.fire('document scrollend', { target: side(on) })
        assert.equal(room(), 300, 'what of it is out of sight goes: the end of the list may be seen with the rest')
      },
      {},
      {},
      { width: 1390, opened: 1 }
    )
  )
)
