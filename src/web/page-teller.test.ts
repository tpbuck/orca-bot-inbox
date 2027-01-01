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
    elementsFromPoint: (x: number, y: number) =>
      [...root.all]
        .reverse()
        .filter((one) => isIn(one, x, y) && (one.takesPress || document.adoptedStyleSheets.length)),
    elementFromPoint: (x: number, y: number) => document.elementsFromPoint(x, y)[0] ?? null
  }
  const panel = {}
  const hears: Record<string, (event: object) => void> = {}
  const scrolled: number[] = []
  const world = {
    addEventListener: (type: string, hear: (event: object) => void) => void (hears[type] = hear),
    document,
    parent: panel,
    scrollX: 0,
    scrollY: 0,
    scrollBy: ({ top }: { top: number }) => void scrolled.push(top),
    getComputedStyle: ({ overflowY }: Box) => ({ overflowY, backgroundImage: 'none' }),
    MutationObserver: class {
      observe() {}
    },
    CSSStyleSheet: class {
      replaceSync() {}
    }
  }
  new Function(...Object.keys(world), script)(...Object.values(world))
  const told: Record<string, unknown>[] = []
  const line = { postMessage: (data: Record<string, unknown>) => void told.push(data), onmessage: (_: object) => {} }
  hears.message!({ source: panel, ports: [line], stopImmediatePropagation: () => {} })
  const ask = (data: object) => {
    line.onmessage({ data })
    return told.at(-1)!
  }
  return {
    at: (...place: number[]) => ask({ id: 1, at: [...place, 0, 0].slice(0, 4) }),
    turn: (x: number, y: number, by: number) => void ask({ turn: [x, y, 0, by] }),
    scrolled,
    document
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
