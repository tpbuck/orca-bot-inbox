// The pages of an item's history read as one, and never half of them as if they were all.
import { assert, test } from 'orca/testing'
import type { Runner } from './bot-reads'
import { HistoryCut, readWhole } from './item-history'
import { inLanguage } from '../test-fixtures'

const event = (at: number) => ({ id: `e${at}`, kind: 'commented', at })
const events = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, at) => event(from + at))
const item = (fields: object = {}) => ({ uid: 'uid-7', status: 'needs_you', question: { eventId: 'e1' }, ...fields })

type Page = { item?: unknown; events?: unknown[]; nextCursor?: unknown }
/** An `orca` that gives the page after each event, '' for the first; a page that is an error fails with it. */
function pages(of: Record<string, Page | Error>) {
  const calls: { args: string; timeoutMs?: number }[] = []
  const runner: Runner = async (args, timeoutMs) => {
    calls.push({ args: args.join(' '), timeoutMs })
    const after = args.includes('--after') ? args[args.indexOf('--after') + 1]! : ''
    const page = of[after]
    if (!page) throw new Error(`no page after ${after}`)
    if (page instanceof Error) throw page
    return JSON.stringify({ ok: true, result: page })
  }
  return { runner, calls }
}

test('an item with a history of one page is read once, with exactly 50 events too', async () => {
  for (const count of [0, 1, 50]) {
    const { runner, calls } = pages({ '': { item: item(), events: events(1, count) } })
    const whole = await readWhole(runner, 7, null)
    assert.equal(whole.events!.length, count)
    assert.deepEqual(
      calls.map(({ args }) => args),
      ['bot item show 7 --environment local --json']
    )
  }
})

test('the pages of a long history are joined in their order, each asked on the server of the item', async () => {
  const { runner, calls } = pages({
    '': { item: item(), events: events(1, 50), nextCursor: 'e50' },
    e50: { item: item(), events: events(51, 100), nextCursor: 'e100' },
    e100: { item: item(), events: events(101, 120) }
  })
  const whole = await readWhole(runner, 7, 'NAS')
  assert.deepEqual(whole.events, events(1, 120))
  assert.deepEqual(
    calls.map(({ args }) => args),
    ['', '--after e50 ', '--after e100 '].map((after) => `bot item show 7 ${after}--environment NAS --json`)
  )
})

test('the item is the one of the last page: a question asked while the pages were read stands with its own event', async () => {
  const { runner } = pages({
    '': { item: item(), events: events(1, 50), nextCursor: 'e50' },
    e50: { item: item({ question: { eventId: 'e52' } }), events: events(51, 52) }
  })
  const whole = await readWhole(runner, 7, null)
  assert.equal(whole.item!.question!.eventId, 'e52')
  assert.equal(whole.events!.at(-1)!.id, 'e52')
})

test('a cursor that leads to no more events ends the history', async () => {
  for (const nextCursor of [undefined, null]) {
    const { runner } = pages({
      '': { item: item(), events: events(1, 50), nextCursor: 'e50' },
      e50: { item: item(), events: [], nextCursor }
    })
    assert.equal((await readWhole(runner, 7, null)).events!.length, 50)
  }
})

test('half a history is never given as a whole one: it is said why the rest is missing', () =>
  inLanguage('en', async () => {
    const first = { item: item(), events: events(1, 50), nextCursor: 'e50' }
    const cases: [string, Record<string, Page | Error>, RegExp, number][] = [
      ['a page fails', { '': first, e50: new Error('timed out after 8 s') }, /timed out after 8 s/, 2],
      ['a page has no item', { '': first, e50: { events: events(51, 52) } }, /another item/, 2],
      [
        'a page is of another item',
        { '': first, e50: { item: item({ uid: 'uid-8' }), events: [] } },
        /another item/,
        2
      ],
      ['the same page again', { '': first, e50: first }, /same page/, 2],
      [
        'two pages in turn',
        { '': first, e50: { item: item(), events: events(51, 60), nextCursor: 'e60' }, e60: first },
        /same page/,
        3
      ]
    ]
    for (const [what, of, reason, asked] of cases) {
      const { runner, calls } = pages(of)
      await assert.rejects(readWhole(runner, 7, null), (error) => {
        const { message } = error as Error
        assert.match(message, /^only the older part of its history could be read/, what)
        assert.match(message, reason, what)
        return true
      })
      assert.equal(calls.length, asked, what)
    }
  }))

test('a history that ends before the last event of its item is not whole, however its end came', () =>
  inLanguage('en', async () => {
    const now = item({ lastEventId: 'e120' })
    const first = { item: now, events: events(1, 50) }
    const second = { item: now, events: events(51, 100) }
    const cases: [string, Record<string, Page>][] = [
      ['an event Orca does not know', { '': { ...first, nextCursor: 'gone' }, gone: { item: now, events: [] } }],
      ['no cursor on the first page', { '': first }],
      ['no cursor on the second', { '': { ...first, nextCursor: 'e50' }, e50: second }],
      ['a page of nothing', { '': { ...first, nextCursor: 'e50' }, e50: { item: now } }],
      ['a number as cursor', { '': { ...first, nextCursor: 50 }, 50: { item: now, events: [] } }]
    ]
    for (const [what, of] of cases)
      await assert.rejects(readWhole(pages(of).runner, 7, null), (error) => {
        assert.ok(error instanceof HistoryCut, what)
        const said = 'only the older part of its history could be read (Orca left out its newest events)'
        assert.equal(error.message, said, what)
        return true
      })
  }))

test('a history is whole with the last event of its item, and with more that came since', async () => {
  const first = { item: item({ lastEventId: 'e60' }), events: events(1, 50), nextCursor: 'e50' }
  // an event came between the two pages, and one after Orca looked up the item
  for (const lastEventId of ['e61', 'e60']) {
    const { runner } = pages({ '': first, e50: { item: item({ lastEventId }), events: events(51, 61) } })
    assert.equal((await readWhole(runner, 7, null)).events!.length, 61)
  }
  const { runner } = pages({ '': { item: item({ lastEventId: 'e3' }), events: events(1, 3) } })
  assert.equal((await readWhole(runner, 7, null)).events!.length, 3)
})

test('of an item that does not name its last event, the end of the pages is the end of the history', async () => {
  for (const lastEventId of [undefined, null, '', 7]) {
    const { runner } = pages({ '': { item: item({ lastEventId }), events: events(1, 50) } })
    assert.equal((await readWhole(runner, 7, null)).events!.length, 50)
  }
})

test('a history whose pages never end, or come slowly, is given up within the time the panel waits', () =>
  inLanguage('en', async () => {
    let now = 0
    const { now: realNow } = performance
    performance.now = () => now
    const limits: (number | undefined)[] = []
    let at = 0
    const read = readWhole(
      async (_, timeoutMs) => {
        limits.push(timeoutMs)
        now += 4_000
        at += 50
        return JSON.stringify({ ok: true, result: { item: item(), events: events(at - 49, at), nextCursor: `e${at}` } })
      },
      7,
      null
    )
    await assert.rejects(read, /older part of its history.*25 s/).finally(() => (performance.now = realNow))
    // the first has the time of any command, each other what is left
    assert.deepEqual(limits, [20_000, 21_000, 17_000, 13_000, 9_000, 5_000, 1_000])
  }))

test('it is said in each language', async () => {
  for (const [language, said] of [
    ['fr', /^seule la partie ancienne de son historique/],
    ['ko', /^이전 기록 일부만 읽었습니다/]
  ] as const)
    await inLanguage(language, async () => {
      const { runner } = pages({ '': { item: item(), events: events(1, 50), nextCursor: 'e50' }, e50: new Error('x') })
      await assert.rejects(readWhole(runner, 7, null), (error) => said.test((error as Error).message))
    })
})
