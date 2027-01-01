// What the script before a sealed page finds at a place: the heading above it, the picture seen there, and the box that
// takes the wheel. It runs as it stands in the page, in a made-up one of boxes with a place each.
import { assert, test } from 'orca/testing'
import { sealedPage } from './sealed-page'

type Rect = [left: number, top: number, width: number, height: number]
/** An element of the made-up page: as much of one as the script asks for. */
class Box {
  parentElement: Box | null = null
  children: Box[] = []
  scrolled: number[] = []
  scrollTop = 0
  id = ''
  src = ''
  overflowY = 'visible'
  takesPress = true
  labels: Box[] = []
  constructor(
    readonly localName: string,
    readonly rect: Rect,
    readonly innerText = '',
    ...inside: Box[]
  ) {
    for (const one of inside) this.children.push(Object.assign(one, { parentElement: this }))
  }
  with(fields: Partial<Box>): this {
    return Object.assign(this, fields)
  }
  get previousElementSibling(): Box | null {
    const all = this.parentElement?.children ?? []
    return all[all.indexOf(this) - 1] ?? null
  }
  /** It and all that is in it, in the order of the page. */
  get all(): Box[] {
    return [this, ...this.children.flatMap((one) => one.all)]
  }
  get clientHeight() {
    return this.rect[3]
  }
  get scrollHeight() {
    return Math.max(this.rect[3], ...this.children.map(({ rect }) => rect[3]))
  }
  getBoundingClientRect() {
    const [left, top, width, height] = this.rect
    return { left, top, width, height, right: left + width, bottom: top + height }
  }
  getAttribute = () => null
  get childNodes() {
    return this.children
  }
  get textContent(): string {
    return this.innerText + this.children.map(({ textContent }) => textContent).join('')
  }
  matches = (names: string) => names.split(',').includes(this.localName)
  closest = (names: string): Box | null => (this.matches(names) ? this : (this.parentElement?.closest(names) ?? null))
  contains = (one: Box) => this.all.includes(one)
  querySelectorAll = (names: string) => this.all.slice(1).filter((one) => one.matches(names))
  compareDocumentPosition(one: Box): number {
    let top: Box = this
    while (top.parentElement) top = top.parentElement
    return top.all.indexOf(one) > top.all.indexOf(this) ? 4 : 2
  }
  scrollBy = ({ top }: { top: number }) => void this.scrolled.push(top)
}

/** The page with the script before it, as the panel hears it: what it answers, and how far it scrolled itself. */
function pageOf(body: Box) {
  const root = new Box('html', [0, 0, 700, 500], '', body)
  const script = [...sealedPage('').matchAll(/<script>([^]*?)<\/script>/g)][1]![1]!
  const isIn = ({ rect: [left, top, width, height] }: Box, x: number, y: number) =>
    x >= left && x <= left + width && y >= top && y <= top + height
  const document = {
    documentElement: Object.assign(root, { clientWidth: 700, scrollWidth: 700 }),
    body,
    images: body.querySelectorAll('img'),
    adoptedStyleSheets: [] as object[],
    createTreeWalker: () => {
      const texts = root.all.filter(({ innerText }) => innerText)
      return { nextNode: () => ((at) => at && { data: at.innerText, parentElement: at })(texts.shift()) }
    },
    elementsFromPoint: (x: number, y: number) =>
      [...root.all]
        .reverse()
        .filter((one) => isIn(one, x, y) && (one.takesPress || document.adoptedStyleSheets.length)),
    elementFromPoint: (x: number, y: number) => document.elementsFromPoint(x, y)[0] ?? null
  }
  const panel = {}
  const hears: Record<string, ((event: object) => void)[]> = {}
  let changes = () => {}
  const scrolled: number[] = []
  const world = {
    addEventListener: (type: string, hear: (event: object) => void) => void (hears[type] ??= []).push(hear),
    document,
    parent: panel,
    scrollX: 0,
    scrollY: 0,
    scrollBy: ({ top }: { top: number }) => void scrolled.push(top),
    getComputedStyle: ({ overflowY }: Box) => ({ overflowY, backgroundImage: 'none' }),
    MutationObserver: class {
      constructor(heard: () => void) {
        changes = heard
      }
      observe(on: unknown, { subtree, childList, attributes, characterData }: Record<string, boolean>) {
        assert.ok(on === root && subtree && childList && attributes && characterData, 'it hears of all there is')
      }
    },
    CSSStyleSheet: class {
      replaceSync() {}
    }
  }
  new Function(...Object.keys(world), script)(...Object.values(world))
  const told: Record<string, unknown>[] = []
  const line = { postMessage: (data: Record<string, unknown>) => void told.push(data), onmessage: (_: object) => {} }
  hears.message![0]!({ source: panel, ports: [line], stopImmediatePropagation: () => {} })
  const ask = (data: object) => {
    line.onmessage({ data })
    return told.at(-1)!
  }
  return {
    at: (...place: number[]) => ask({ id: 1, at: [...place, 0, 0].slice(0, 4) }),
    turn: (x: number, y: number, by: number) => void ask({ turn: [x, y, 0, by] }),
    scrolled,
    document,
    told,
    changes: () => changes(),
    happens: (type: string) => hears[type]!.forEach((hear) => hear({}))
  }
}

test('the heading told of a place is the one over it, not the one of the column beside it or below', () => {
  const column = (left: number, name: string) =>
    new Box(
      'div',
      [left, 50, 300, 200],
      '',
      new Box('h2', [left, 50, 300, 30], name),
      new Box('p', [left, 90, 300, 100], 'Beds')
    )
  const last = new Box('h2', [0, 300, 700, 30], 'Below')
  const title = new Box('h1', [0, 0, 700, 40], 'Two gardens')
  const page = pageOf(
    new Box('body', [0, 0, 700, 500], '', title, column(0, 'Option A'), column(350, 'Option B'), last)
  )
  assert.equal(page.at(20, 120).under, 'Option A')
  assert.equal(page.at(400, 120).under, 'Option B')
  assert.equal(page.at(20, 60).under, '', 'a heading needs none')
  // between the columns, on the page itself
  assert.equal(page.at(325, 280).under, 'Two gardens')
})

test('a field is told by its label', () => {
  const label = new Box('label', [0, 50, 100, 20], 'Name of the plot')
  const field = new Box('input', [0, 80, 200, 30]).with({ labels: [label] })
  const page = pageOf(new Box('body', [0, 0, 700, 500], '', new Box('h1', [0, 0, 700, 40], 'Garden'), label, field))
  assert.equal(page.at(20, 90).under, 'Name of the plot')
})

test('a picture that lets the presses through is found all the same, and another one there has another mark', () => {
  const picture = new Box('img', [50, 50, 300, 200]).with({ takesPress: false, src: 'data:image/png;base64,AAAA' })
  const page = pageOf(new Box('body', [0, 0, 700, 500], '', new Box('div', [0, 40, 700, 400], '', picture)))
  const before = page.at(60, 80)
  assert.equal(before.tag, 'img')
  assert.match(before.spot as string, /^10,30,[0-9a-z]+$/)
  picture.src = 'data:image/png;base64,AAAB'
  const after = page.at(60, 80)
  assert.notEqual(after.spot, before.spot)
  assert.deepEqual(page.document.adoptedStyleSheets, [], 'the page has its own style again')
  assert.equal(page.at(600, 80).tag, 'div')
})

test('the wheel turns the box inside the page that it is over, until that is at its end, then the page', () => {
  const list = new Box(
    'div',
    [0, 50, 300, 100],
    '',
    new Box('ul', [0, 50, 300, 400], '', new Box('li', [0, 50, 300, 500]))
  ).with({ overflowY: 'auto' })
  const page = pageOf(new Box('body', [0, 0, 700, 500], '', list))
  page.turn(20, 80, 40)
  assert.deepEqual([list.scrolled, page.scrolled], [[40], []])
  page.turn(500, 80, 40)
  assert.deepEqual([list.scrolled, page.scrolled], [[40], [40]])
  list.scrollTop = 300
  page.turn(20, 80, 40)
  assert.deepEqual([list.scrolled, page.scrolled], [[40], [40, 40]])
  page.turn(20, 80, -40)
  assert.deepEqual(
    [list.scrolled, page.scrolled],
    [
      [40, -40],
      [40, 40]
    ]
  )
})

test('the number of a picture among several is told of it: the one around it, not one of another part of the page', () => {
  const part = (top: number, count: string, ...more: Box[]) =>
    new Box(
      'section',
      [0, top, 700, 200],
      '',
      new Box('b', [0, 0, 0, 0], '1 / 99'),
      new Box('span', [600, top, 60, 20], count),
      new Box('img', [0, top + 30, 300, 150]),
      ...more
    )
  const page = pageOf(
    new Box(
      'body',
      [0, 0, 700, 500],
      '',
      new Box('p', [0, 0, 0, 0], '9 / 9'),
      part(0, '4 / 15', new Box('p', [400, 50, 200, 20], '3 of 15 reviewed'), new Box('b', [0, 0, 0, 0], '5 / 15')),
      part(250, 'Slide 2 of 4')
    )
  )
  assert.equal(page.at(20, 60).count, '4 / 15')
  assert.equal(page.at(20, 300).count, 'Slide 2 of 4')
  assert.equal(
    pageOf(new Box('body', [0, 0, 700, 500], '', new Box('p', [0, 0, 700, 20], '3 of 15 reviewed'))).at(9, 9).count,
    ''
  )
})

test('the page says how large it is with how far it is scrolled, as it begins and with each scroll', () => {
  const body = new Box('body', [0, 0, 700, 500], '', new Box('p', [0, 0, 700, 1_800]))
  const page = pageOf(body)
  const said = { scroll: [0, 0], room: [700, 500], size: [700, 500] }
  assert.deepEqual(page.told, [said])
  Object.assign(page.document.documentElement, { rect: [0, 0, 700, 1_800] })
  page.happens('resize')
  page.happens('scroll')
  assert.deepEqual(
    page.told.slice(1),
    [1, 2].map(() => ({ ...said, room: [700, 1_800], size: [700, 1_800] }))
  )
})

for (const [what, happens] of [
  ['something on it is changed', (page: ReturnType<typeof pageOf>) => page.changes()],
  ['a box inside it scrolls', (page) => page.happens('scroll')],
  ['a picture in it is there', (page) => page.happens('load')]
] as [string, (page: ReturnType<typeof pageOf>) => void][])
  test(`the page says once that its marks may be about something else as ${what}`, async () => {
    const page = pageOf(new Box('body', [0, 0, 700, 500]))
    const stirs = () => page.told.filter(({ stirred }) => stirred).length
    for (let times = 0; times < 20; times++) happens(page)
    assert.equal(stirs(), 0)
    await new Promise((done) => setTimeout(done, 250))
    assert.equal(stirs(), 1)
  })
