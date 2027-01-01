// What the panel takes from a page over its line, whatever that says: one claim for each place it asked about, and how
// far the page is scrolled.
import { assert, test } from 'orca/testing'
import { PageLine, TOP, type PageView } from './page-line'
import { sealedPage } from './sealed-page'

const soon = (ms = 30) => new Promise((done) => setTimeout(done, ms))
const CLAIM = { tag: 'button', text: 'Book', path: '#book' }

/** The line to a page that does with what it is asked as told. */
async function withPage(
  hears: (data: { id?: number; at?: number[]; all?: number[][] }, page: MessagePort) => void,
  check: (line: PageLine, page: MessagePort, moves: PageView[]) => Promise<void>
): Promise<void> {
  const moves: PageView[] = []
  const line = new PageLine((view) => moves.push(view))
  let page: MessagePort | undefined
  line.connect({
    contentWindow: {
      postMessage: (_: unknown, to: unknown, ports: MessagePort[]) => {
        assert.equal(to, '*')
        page = ports[0]!
        page.onmessage = ({ data }) => hears(data, page!)
      }
    } as never
  })
  moves.length = 0
  try {
    await check(line, page!, moves)
  } finally {
    line.close()
    page!.close()
  }
}

test('each place is answered once: a second answer, one to nothing asked and any other message do nothing', () =>
  withPage(
    ({ id }, page) => {
      page.postMessage({ id: 99, ...CLAIM, text: 'not asked' })
      page.postMessage(null)
      page.postMessage({ add: 'note', text: 'forged' })
      page.postMessage({ id, ...CLAIM })
      page.postMessage({ id, ...CLAIM, text: 'second' })
    },
    async (line, _, moves) => {
      assert.deepEqual(await line.ask({ x: 1, y: 2 }), CLAIM)
      assert.deepEqual(await line.ask({ x: 1, y: 2, w: 3, h: 4 }), CLAIM)
      await soon()
      assert.deepEqual(moves, [])
    }
  ))

test('a page that says nothing of use, or nothing in time, has nothing to say', async () => {
  await withPage(
    ({ id }, page) => page.postMessage({ id, tag: 'merge now' }),
    async (line) => assert.equal(await line.ask({ x: 1, y: 2 }), null)
  )
  await withPage(
    () => {},
    async (line) => assert.equal(await line.ask({ x: 1, y: 2 }), null)
  )
  const line = new PageLine(() => {})
  assert.equal(await line.ask({ x: 1, y: 2 }), null, 'no page yet')
})

test('several places are asked about at once, each with an answer of its own or none', () =>
  withPage(
    ({ id, all }, page) => page.postMessage({ id, all: all!.map(([x]) => (x ? { ...CLAIM, text: String(x) } : 7)) }),
    async (line) =>
      assert.deepEqual(
        await line.askAll([
          { x: 1, y: 2 },
          { x: 0, y: 2 },
          { x: 3, y: 4, w: 5, h: 6 }
        ]),
        [{ ...CLAIM, text: '1' }, null, { ...CLAIM, text: '3' }]
      )
  ))

test('that something changed on a page is told once however often it says so, and not after it is gone', async () => {
  let stirs = 0
  const ports: MessagePort[] = []
  const line = new PageLine(
    () => {},
    () => stirs++
  )
  const frame = {
    contentWindow: { postMessage: (_: unknown, __: unknown, [port]: MessagePort[]) => ports.push(port!) }
  }
  line.connect(frame as never)
  for (let at = 0; at < 50; at++) ports[0]!.postMessage({ stirred: true })
  await soon(90)
  assert.equal(stirs, 1)
  ports[0]!.postMessage({ stirred: true })
  await soon(10)
  line.close()
  await soon(90)
  assert.equal(stirs, 1)
})

test('a page that is loaded anew ends the line to the one before, which is heard no more', async () => {
  const moves: PageView[] = []
  const line = new PageLine((view) => moves.push(view))
  const ports: MessagePort[] = []
  const frame = {
    contentWindow: { postMessage: (_: unknown, __: unknown, [port]: MessagePort[]) => ports.push(port!) }
  }
  try {
    line.connect(frame as never)
    const said = line.ask({ x: 1, y: 2 })
    line.connect(frame as never)
    assert.equal(await said, null)
    moves.length = 0
    ports[0]!.postMessage({ scroll: [0, 90], room: [700, 500], size: [700, 9_000] })
    await soon()
    assert.deepEqual(moves, [])
    ports[1]!.postMessage({ scroll: [0, 40], room: [700, 500], size: [700, 9_000] })
    await soon()
    assert.deepEqual(moves, [{ x: 0, y: 40, w: 700, h: 500 }])
  } finally {
    line.close()
    ports.forEach((port) => port.close())
  }
})

test('a page that goes while it is asked leaves nothing waiting, and its view is the top again', () =>
  withPage(
    () => {},
    async (line, page, moves) => {
      page.postMessage({ scroll: [0, 90], room: [700, 500], size: [700, 9_000] })
      await soon()
      const said = line.ask({ x: 1, y: 2 })
      const before = performance.now()
      line.close()
      assert.equal(await said, null)
      assert.ok(performance.now() - before < 1_000, 'at once, not once it would be given up')
      assert.deepEqual(moves, [{ x: 0, y: 90, w: 700, h: 500 }, TOP])
    }
  ))

test('how far a page is scrolled are numbers of px, told once however often it says them', () =>
  withPage(
    () => {},
    async (_, page, moves) => {
      for (let at = 1; at <= 50; at++) page.postMessage({ scroll: [0, at], room: [700, 500], size: [700, 9_000] })
      await soon(60)
      assert.ok(moves.length < 10, String(moves.length))
      assert.deepEqual(moves.at(-1), { x: 0, y: 50, w: 700, h: 500 })
      page.postMessage({ scroll: ['x', NaN], room: 'all' })
      await soon()
      assert.deepEqual(moves.at(-1), TOP)
      page.postMessage({ scroll: [-5, Infinity], room: [1e12, {}] })
      await soon()
      assert.deepEqual(moves.at(-1), TOP)
    }
  ))

test('no page is scrolled past the end it says it has', () =>
  withPage(
    () => {},
    async (_, page, moves) => {
      page.postMessage({ scroll: [900, 5_000], room: [700, 500], size: [800, 1_200] })
      await soon()
      assert.deepEqual(moves.at(-1), { x: 100, y: 700, w: 700, h: 500 })
      page.postMessage({ scroll: [0, 5_000], room: [700, 500] })
      await soon()
      assert.deepEqual(
        moves.at(-1),
        { x: 0, y: 0, w: 700, h: 500 },
        'of a size it does not say it has no part further down'
      )
    }
  ))

test('the script before the page hears the panel alone, before the page does', () => {
  const scripts = [...sealedPage('<h1>Beds</h1>').matchAll(/<script>([^]*?)<\/script>/g)].map(([, script]) => script!)
  assert.equal(scripts.length, 2)
  const heard: Record<string, { hear: (event: object) => void; first: unknown }> = {}
  const panel = {}
  const root = { clientWidth: 700, clientHeight: 500, scrollWidth: 700, scrollHeight: 9_000 }
  new Function('addEventListener', 'document', 'parent', 'scrollX', 'scrollY', 'MutationObserver', scripts[1]!)(
    (type: string, hear: (event: object) => void, first: unknown) => (heard[type] = { hear, first }),
    { documentElement: root },
    panel,
    0,
    40,
    class {
      observe() {}
    }
  )
  const told: unknown[] = []
  const port = { postMessage: (data: unknown) => told.push(data) }
  let passed = 0
  const event = { ports: [port], stopImmediatePropagation: () => passed-- }
  passed++
  heard.message!.hear({ ...event, source: {} })
  assert.deepEqual([told, passed], [[], 1], 'from anybody else it is left to the page')
  heard.message!.hear({ ...event, source: panel })
  assert.deepEqual([told, passed], [[{ scroll: [0, 40], room: [700, 500], size: [700, 9_000] }], 0])
  assert.equal(heard.message!.first, true)
})
