// From 1,000 px the left side and the details each have a scroll of their own, and the page has none: what the panel
// does with a scroll on the side that has it, in the whole panel on made-up boards.
import { assert, test } from 'orca/testing'
import { MountedNode } from './mounted'
import { focused, on as onItem, but, five, working } from './on-rows'
import { ask, BOT, cardOf, inEnglish, NOW, openRow, panel, pin, TWO, type Panel } from './whole-panel'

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
      for (const target of [row(on, 5), details(on), on.root.all('.own')[0]!])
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

test(
  'an item opens where it was left, another one at its top, wherever the head over it ends',
  walked(
    1390,
    async (on) => {
      const open = async (number: number) => {
        await on.pressAt(row(on, number))
        await on.settle()
      }
      details(on).scrollTop = 300
      details(on).send('scroll')
      await open(5)
      assert.equal(details(on).scrollTop, 0)
      await open(1)
      assert.equal(details(on).scrollTop, 300)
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
    const opened = () => on.root.all('.open-item').length
    await on.rest(row(on, 5))
    Object.assign(document, { elementFromPoint: () => row(on, 6) })
    void on.fire('document wheel', { target: row(on, 5) })
    await on.scrolls('scroll', on.root.all('.side')[0]!)
    await on.pressAt(row(on, 6), { slid: true })
    assert.equal(opened(), 0, 'the details scrolled: the row came there by itself')
    await on.rest(row(on, 5))
    Object.assign(document, { elementFromPoint: () => row(on, 6) })
    void on.fire('document wheel', { target: row(on, 5) })
    await on.scrolls()
    await on.pressAt(row(on, 6), { slid: true })
    assert.equal(opened(), 1)
  })
)

test(
  'a pinned thread that the wheel brought there takes a press at once, where the threads scroll in their half',
  walked(1390, async (on) => {
    await on.rest(row(on, 1))
    Object.assign(document, { elementFromPoint: () => row(on, 2) })
    void on.fire('document wheel', { target: row(on, 1) })
    await on.scrolls('scroll', on.root.all('.standing')[0]!)
    await on.rest(row(on, 2))
    await on.pressAt(row(on, 2), { slid: true })
    assert.match(on.root.all('.open-item')[0]?.attributes['data-key'] ?? '', /#2$/)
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
      await on.scrolls('scrollend')
      const was = top(6) - below()
      const other = scroller()
      await on.widen(to)
      other.scrollTop = 0
      assert.notEqual(scroller(), other)
      assert.equal(top(6) - below(), was)
    })
  )

for (const [from, to] of [
  [999, 1_000],
  [1_000, 999]
] as const)
  test(
    `the row the keyboard is on stays where it is as the panel goes from ${from} to ${to} px, however high the rows over it become`,
    walked(from, async (on) => {
      const isNarrow = () => globalThis.innerWidth < 1_000
      const scroller = () => (isNarrow() ? page() : side(on))
      // else it stands lower the later it is measured
      on.root.all('.header')[0]!.getBoundingClientRect = () => ({ top: 0, bottom: 90, left: 0, right: 100 }) as never
      const edge = () => (isNarrow() ? on.root.all('.header')[0]!.getBoundingClientRect().bottom : 50)
      for (const number of [6, 7, 8, 9])
        row(on, number).getBoundingClientRect = () => {
          const top = 2_000 + (number - 6) * (isNarrow() ? 72 : 52) - scroller().scrollTop
          return { left: 0, right: 100, width: 100, height: 40, top, bottom: top + 40 }
        }
      scroller().scrollTop = 1_900
      await on.scrolls('scrollend')
      // a key goes there, which scrolls and draws nothing
      row(on, 9).focus()
      await on.fire('document focusin', {})
      const was = row(on, 9).getBoundingClientRect().top - edge()
      await on.widen(to)
      assert.equal(row(on, 9).getBoundingClientRect().top - edge(), was)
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
  'what is read at the right keeps its place by room under it, not under the page or the list, until another item comes',
  inEnglish(() =>
    panel(
      [ask(1), ask(2)],
      [],
      async (on) => {
        const left = on.root.all('.item-body')[0]!
        const room = () => parseFloat(left.style.paddingBottom || '0')
        const ends = () => 700 + room()
        let scrolled = 0
        Object.defineProperties(details(on), {
          clientHeight: { value: 1_000 },
          scrollHeight: { get: () => Math.max(1_000, ends()) },
          scrollTop: {
            get: () => scrolled,
            set: (to: number) => void (scrolled = Math.min(to, Math.max(1_000, ends()) - 1_000))
          }
        })
        const at = (top: number) => ({ left: 0, top, width: 100, height: 10, right: 100, bottom: top + 10 })
        details(on).getBoundingClientRect = () => at(50)
        left.getBoundingClientRect = () => ({ ...at(50 - scrolled), bottom: 50 + ends() - scrolled })
        // that it was closed is said over it
        const isClosed = () => on.root.all('.closed-note').length > 0
        const top = () => 300 + (isClosed() ? 46 : 0) - scrolled
        on.root.all('.side .detail')[0]!.getBoundingClientRect = () => at(top())
        await on.finish(1)
        assert.ok(isClosed())
        assert.deepEqual([top(), room(), document.body?.style?.paddingBottom], [300, 346, undefined])
        assert.equal(on.root.all('.left')[0]!.style.paddingBottom, undefined)
        scrolled = 0
        await on.scrolls('scrollend', details(on))
        assert.equal(room(), 300, 'what of it is out of sight goes: the end of the list may be seen with the rest')
        await on.fire('document pointermove', { target: details(on), buttons: 0 })
        await on.settle(1_500)
        assert.equal(room(), 300, 'the rest stays while it is open')
        row(on, 2).press()
        await on.settle(1_500)
        assert.equal(on.root.all('.item-body')[0]!.style.paddingBottom, undefined, 'and goes with it')
      },
      {},
      {},
      { width: 1390, opened: 1 }
    )
  )
)

const WIDTHS = [
  [999, 1_390],
  [1_390, 999]
] as const
/** What an open card says, in each form its text can have. */
const SAID =
  '- Peas\n- Beans\n\n| Bed | Plant |\n|---|---|\n| 1 | Kale |\n\n```\nrow 1\n```\n\n> Water early\n\nA long tale.'
type Box = { top: number; height: number }
/**
 * The open card of item 1 with only those of its parts in sight, each where it says, less what was scrolled: under a
 * header of 60 px on a narrow panel, in the item at the right 50 px down on a wide one, where it is drawn anew. `stuck`
 * are on screen however far it is scrolled.
 */
const reading = (
  width: number,
  check: (
    on: Panel,
    places: { put: (part: string, box: () => Box) => () => MountedNode; stuck: (part: string) => void }
  ) => Promise<void>,
  world: Parameters<typeof panel>[5] = {}
) =>
  inEnglish(async () => {
    const measure = MountedNode.prototype.getBoundingClientRect
    const boxes: { one: () => MountedNode | undefined; box: () => Box; isHeld: boolean }[] = []
    MountedNode.prototype.getBoundingClientRect = function () {
      const at = (top: number, height: number) => ({
        left: 0,
        right: 100,
        width: 100,
        height,
        top,
        bottom: top + height
      })
      if (this.matches('.header')) return at(0, 60)
      if (this.matches('.left-side, .ev-body')) return at(50, 800)
      const own = boxes.find(({ one }) => one() === this)
      if (!own) return at(-1_000_000, 10)
      const { top, height } = own.box()
      const scroller = this.closest('.wide .left-side, .ev-body') ?? page()
      return at(top - (own.isHeld ? 0 : scroller.scrollTop), height)
    }
    try {
      await panel(
        many,
        [],
        async (on) => {
          globalThis.innerHeight = 900
          const put = (part: string, box: () => Box, isHeld = false) => {
            const one = () => cardOf(on)?.all(part)[0]
            assert.ok(one(), `no ${part} in the card`)
            boxes.push({ one, box, isHeld })
            return () => one()!
          }
          await check(on, { put, stuck: (part) => void put(part, () => ({ top: 700, height: 40 }), true) })
        },
        {},
        {},
        { width, opened: 1, details: () => ({ explanation: SAID }), ...world }
      )
    } finally {
      MountedNode.prototype.getBoundingClientRect = measure
    }
  })
const scrollerOf = (on: Panel) => (globalThis.innerWidth < 1_000 ? page() : details(on))
const edgeOf = () => (globalThis.innerWidth < 1_000 ? 60 : 50)
async function scrollTo(on: Panel, to: number): Promise<void> {
  scrollerOf(on).scrollTop = to
  await on.scrolls('scrollend', globalThis.innerWidth < 1_000 ? undefined : details(on))
}
/** The same page at another width, the other scroll of which was never used. */
async function crosses(on: Panel, to: number): Promise<number> {
  await on.widen(to)
  return scrollerOf(on).scrollTop
}

/** Where the body of the card stands at each width, and how far that is scrolled to have as much of it over the edge. */
const inCard = () => ({ top: globalThis.innerWidth < 1_000 ? 400 : 100, height: 9_000 })
const asFar = (from: number, to: number) => {
  const over = (width: number) => (width < 1_000 ? 400 - 60 : 100 - 50)
  return 1_700 - over(from) + over(to)
}

for (const [from, to] of WIDTHS) {
  for (const [what, part] of [
    ['a bullet', '.md li'],
    ['a row of a table', '.md tr'],
    ['code', '.md pre'],
    ['a quote', '.md blockquote']
  ] as const)
    test(
      `${what} alone in view stays there as the panel goes from ${from} to ${to} px`,
      reading(from, async (on, { put }) => {
        const shown = put(part, () => ({ top: 2_000, height: 20 }))
        await scrollTo(on, 1_700)
        const was = shown().getBoundingClientRect().top - edgeOf()
        await crosses(on, to)
        assert.equal(shown().getBoundingClientRect().top - edgeOf(), was)
      })
    )

  for (const part of ['.md pre', '.md p'])
    test(
      `the same words of a ${part.slice(4)} longer than the view are at its edge as the panel goes from ${from} to ${to} px`,
      reading(from, async (on, { put }) => {
        put(part, () => ({ top: 1_000, height: globalThis.innerWidth < 1_000 ? 6_000 : 4_000 }))
        const at = (share: number) => 1_000 + share * (globalThis.innerWidth < 1_000 ? 6_000 : 4_000) - edgeOf()
        await scrollTo(on, at(0.5))
        assert.equal(await crosses(on, to), at(0.5))
      })
    )

  test(
    `a place that is not known is as far down in the card as it was, never the top, as the panel goes from ${from} to ${to} px`,
    reading(from, async (on, { put }) => {
      put('.detail', inCard)
      await scrollTo(on, 1_700)
      assert.equal(await crosses(on, to), asFar(from, to))
    })
  )

  test(
    `so is one of which the words are gone, from ${from} to ${to} px`,
    reading(from, async (on, { put }) => {
      put('.detail', inCard)
      const shown = put('.md li', () => ({ top: 2_000, height: 20 }))
      // drawn anew it has other words
      shown().childNodes.forEach((one) => Object.assign(one, { data: 'Roots' }))
      await scrollTo(on, 1_700)
      assert.equal(await crosses(on, to), asFar(from, to))
    })
  )

  test(
    `the top stays the top, from ${from} to ${to} px`,
    reading(from, async (on, { put }) => {
      put('.md li', () => ({ top: 100, height: 20 }))
      await scrollTo(on, 300)
      await scrollTo(on, 0)
      assert.equal(await crosses(on, to), 0)
    })
  )

  test(
    `the bar with what is to send is always in view, and no place is known by it, from ${from} to ${to} px`,
    reading(
      from,
      async (on, { put, stuck }) => {
        put('.detail', inCard)
        stuck('.send-bar button')
        await scrollTo(on, 1_700)
        assert.equal(await crosses(on, to), asFar(from, to))
      },
      { details: () => ({ decisions: TWO }) }
    )
  )

  test(
    `what the browser scrolled for the new width, before the panel was drawn for it, is no place: from ${from} to ${to} px`,
    reading(from, async (on, { put }) => {
      const shown = put('.md li', () => ({ top: 2_000, height: 20 }))
      await scrollTo(on, 1_700)
      const was = shown().getBoundingClientRect().top - edgeOf()
      const old = scrollerOf(on)
      Object.assign(globalThis, { innerWidth: to })
      old.scrollTop = 0
      await on.scrolls('scrollend', from < 1_000 ? (document as unknown as MountedNode) : side(on))
      await crosses(on, to)
      assert.equal(shown().getBoundingClientRect().top - edgeOf(), was)
    })
  )

  test(
    `the room added under everything at ${from} px goes at ${to} px, where something else scrolls`,
    reading(from, async (on, { put }) => {
      const left = on.root.all('.left')[0]!
      const ofItem = () => on.root.all('.item-body')[0]
      const body = on.root.all('body')[0]!
      Object.assign(document, { body })
      const room = (one: MountedNode) => parseFloat(one.style.paddingBottom || '0')
      const own = from < 1_000 ? body : ofItem()!
      for (const one of [page(), scrollerOf(on)]) Object.assign(one, { clientHeight: 1_000, scrollHeight: 1_000 })
      own.getBoundingClientRect = () => {
        const bottom = 700 + room(own) - scrollerOf(on).scrollTop
        return { left: 0, right: 100, width: 100, height: bottom, top: 0, bottom }
      }
      const rows = () => on.root.all('.pile-rows li').length
      const before = rows()
      // a row that comes pushes it down
      put('.detail', () => ({ top: rows() === before ? 300 : 346, height: 200 }))
      await on.change([...many, ask(40)])
      assert.notEqual(rows(), before)
      assert.ok(room(own) > 0, 'there is room to take away')
      await on.widen(to)
      assert.deepEqual([room(body), room(left), ofItem() ? room(ofItem()!) : 0], [0, 0, 0])
    })
  )
}

test(
  'the details can be reached by the keyboard, which scrolls them there',
  walked(1390, async (on) => assert.equal(details(on).attributes.tabindex, '0'), 1)
)

const NOTES = { id: 'e1-f0', name: 'notes.md', type: 'text/markdown' } as const
const PAGE = { id: 'e1-f1', name: 'plan.html', type: 'text/html' } as const
/** Item 1 with that file of it open, at the right; how far that was scrolled, each time it was. */
const filed = (
  file: typeof NOTES | typeof PAGE,
  check: (on: Panel, opened: { dialog: MountedNode; gone: () => Promise<number> }) => Promise<void>,
  { width = 1_390, ...world }: NonNullable<Parameters<typeof panel>[5]> = {}
) =>
  inEnglish(async () => {
    let line: MessagePort | undefined
    try {
      await panel(
        [ask(1), ask(2)],
        [],
        async (on) => {
          Object.assign(side(on), { clientHeight: 800, scrollHeight: 100_000 })
          on.root.all('.file-open button')[0]!.press()
          await on.settle()
          await on.settle()
          const dialog = on.root.all('.open-file, dialog.large')[0]!
          let scrolled = 0
          if (file === PAGE) {
            const frame = dialog.all('iframe')[0]!
            Object.assign(frame, {
              clientHeight: 400,
              contentWindow: {
                postMessage: (_: unknown, __: string, [port]: MessagePort[]) => {
                  line = port!
                  line.onmessage = ({ data }) => {
                    if (data.by) scrolled = Math.max(0, Math.min(4_600, scrolled + data.by[1]))
                  }
                }
              }
            })
            frame.send('load')
            await on.settle()
          } else Object.assign(dialog.all('.large-stage')[0] ?? {}, { clientHeight: 400, scrollHeight: 5_000 })
          await check(on, {
            dialog,
            gone: async () => {
              await on.settle()
              return file === PAGE ? scrolled : dialog.all('.large-stage')[0]!.scrollTop
            }
          })
        },
        {},
        {},
        {
          width,
          opened: 1,
          details: () => ({ pictures: [], files: { attached: [file], names: [], on: null } }),
          files: () => ({
            state: 'read',
            type: file.type,
            data: Buffer.from('<p>Beds</p>').toString('base64'),
            parts: 1
          }),
          ...world
        }
      )
    } finally {
      line?.close()
    }
  })
const pressOn = (on: Panel, target: MountedNode) => on.fire('document pointerdown', { target, clientX: 0, clientY: 0 })
const nothing = ({ root }: Panel) => root.all('body')[0]!

for (const [file, world] of [
  [NOTES, {}],
  [PAGE, {}],
  // one no question is asked about, which can't be marked
  [PAGE, { details: () => ({ decisions: [], pictures: [], files: { attached: [PAGE], names: [], on: null } }) }]
] as const) {
  const what = `${file.name}${'details' in world ? ', which no question is about,' : ''}`
  test(
    `the keys that scroll a page scroll ${what} as it opens, and after a press on its head`,
    filed(
      file,
      async (on, { dialog, gone }) => {
        for (const target of [dialog, dialog.all('.large-button').at(-1)!]) {
          await on.key('PageDown', target)
          assert.equal(await gone(), 360)
          await on.key('ArrowDown', target)
          assert.equal(await gone(), 400)
          await on.key('ArrowUp', target)
          await on.key('PageUp', target)
          assert.equal(await gone(), 0)
          await on.key('End', target)
          assert.ok((await gone()) >= 4_600)
          await on.key('Home', target)
          assert.equal(await gone(), 0)
        }
        await on.key(' ', dialog)
        assert.equal(await gone(), 360)
        await on.key(' ', dialog.all('.large-button').at(-1)!)
        assert.equal(await gone(), 360, 'on a button it is a press')
        await pressOn(on, dialog.all('.large-head')[0]!)
        await on.key('PageDown', nothing(on))
        assert.equal(await gone(), 720, 'the keyboard is on nothing')
        assert.deepEqual([side(on).scrollTop, details(on).scrollTop], [0, 0])
      },
      world
    )
  )
}

test(
  'with a file open, a press at the left gives the keys to the left side, and no other key reaches the panel',
  filed(NOTES, async (on, { dialog, gone }) => {
    await pressOn(on, dialog)
    await pressOn(on, on.root.all('.left')[0]!)
    await on.key('PageDown', nothing(on))
    assert.deepEqual([side(on).scrollTop, await gone()], [760, 0])
    for (const key of ['1', 'j', 'r', '?']) await on.key(key, nothing(on))
    assert.ok(!on.asked.some(({ name }) => name === 'item.answer' || name === 'item.snooze'))
    assert.equal(openRow(on), `${BOT}#1`)
  })
)

test(
  'a file that is not there yet has nothing to scroll: the left side takes the keys',
  filed(
    NOTES,
    async (on, { dialog }) => {
      await on.key('End', dialog)
      assert.equal(side(on).scrollTop, 100_000)
    },
    { files: () => ({ state: 'waiting' }) }
  )
)

test(
  'a file over a narrow panel is scrolled by the browser, as before',
  filed(
    NOTES,
    async (on, { dialog, gone }) => {
      for (const key of ['PageDown', 'End', ' ']) await on.key(key, dialog)
      assert.deepEqual([await gone(), page().scrollTop], [0, 0])
    },
    { width: 999 }
  )
)

for (const key of ['ArrowDown', 'ArrowUp'])
  test(
    `${key} in the details scrolls them, also once the row of their card went to another place`,
    inEnglish(() =>
      panel(
        five(),
        [pin(1), pin(2), pin(3)],
        async (on) => {
          const order = () =>
            on.root.all('.threads button.item').map((one) => one.attributes['data-key']!.split('#')[1])
          await on.fire('window pointerdown', { target: details(on) })
          details(on).focus()
          await on.change(but(five(), { 2: working }))
          assert.deepEqual(order(), ['1', '3', '2'], 'the thread of the open card went down')
          assert.ok(!(await takes(on, key, details(on))), 'the browser scrolls what the keyboard is in')
          assert.equal(focused(), details(on))
          // J still goes on from where the row stood
          await on.key('j', details(on))
          assert.equal(onItem(), 3)
        },
        {},
        {},
        { width: 1585, opened: 2 }
      )
    )
  )
