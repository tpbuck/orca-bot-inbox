// The pinned threads in the whole worker, on a stand-in `orca` CLI (src/stand-in-worker.ts): stored,
// brought back after a restart, kept up to date with the items, and never told to Orca.
import { afterEach, assert, test, type TestWorker } from 'orca/testing'
import type { Board } from './protocol'
import { listBots, listItems, sentMail, showsItem, startWorker, stopWorker } from './stand-in-worker'

const BOT = 'Garden Builder'
const NAS_BOT = 'Lighthouse'
const START = Date.now()
const row = (number: number, fields: Record<string, unknown> = {}) => ({
  number,
  uid: `uid-${number}`,
  status: 'needs_you',
  title: `Item ${number}`,
  createdAt: START - 60_000,
  lastActivityAt: START - 60_000,
  question: { eventId: `ask-${number}`, decisions: [{ question: `Ask ${number}?`, replies: [{ label: 'Yes' }] }] },
  owner: { name: BOT },
  ...fields
})
const nasRow = (number: number, fields: Record<string, unknown> = {}) =>
  row(number, { uid: `nas-${number}`, title: `NAS item ${number}`, owner: { name: NAS_BOT }, ...fields })

const realNow = Date.now
let worker: TestWorker | undefined
afterEach(async () => {
  await stopWorker(worker)
  worker = undefined
  Date.now = realNow
})

async function start(host: Parameters<typeof startWorker>[0] = {}): Promise<Board> {
  listBots([{ name: BOT }, { name: NAS_BOT, server: 'NAS' }])
  worker = await startWorker(host)
  return worker.request('board.load')
}
/** The board read again: the clock moves past the time a read stays fresh. */
function readAgain(): Promise<Board> {
  const at = Date.now() + 20_000
  Date.now = () => at
  return worker!.request('board.load')
}
const titles = (board: Board) => board.threads.map((thread) => thread.items.map((one) => one.title))
const pin = (bot: string, number: number) => worker!.request('thread.change', { do: 'pin', bot, number })

test('threads, their names and what was left out survive a restart, and the other stored things are untouched', async () => {
  listItems(BOT, [row(42), row(43), row(44)])
  listItems(NAS_BOT, [nasRow(42)])
  const kept = {
    snoozes: { [`${NAS_BOT}#42`]: START + 86_400_000 },
    seen: { [`${BOT}#42`]: 'ask-42' },
    answers: { [`${BOT}#43`]: { question: 'ask-43', at: START, bot: BOT, answers: [{ question: 'Q', reply: 'Yes' }] } }
  }
  await start({ storage: kept })
  const { threads } = await pin(BOT, 42)
  const thread = threads[0]!.id
  await worker!.request('thread.change', { do: 'add', thread, bot: BOT, number: 43 })
  await worker!.request('thread.change', { do: 'leave_out', thread, bot: BOT, number: 44 })
  const before = await worker!.request('thread.change', { do: 'rename', thread, name: 'Bed map' })
  assert.equal(before.threads[0]!.name, 'Bed map')

  const { storage } = worker!.host.data()
  for (const [key, value] of Object.entries(kept)) assert.deepEqual(storage[key], value, key)
  await stopWorker(worker)
  const after = await start({ storage: JSON.parse(JSON.stringify(storage)) })
  assert.deepEqual(after.threads, before.threads)
  assert.deepEqual(after.snoozedHere, [`${NAS_BOT}#42`])
  // pinning, naming and leaving out are the panel's own: no bot is told
  assert.deepEqual(sentMail(), [])
})

test('two changes at once both hold', async () => {
  listItems(BOT, [row(1), row(2)])
  listItems(NAS_BOT, [nasRow(1)])
  await start()
  await Promise.all([pin(BOT, 1), pin(NAS_BOT, 1), pin(BOT, 2)])
  assert.deepEqual(titles(await worker!.request('board.latest')), [['Item 1'], ['NAS item 1'], ['Item 2']])
})

test('an item its bot links to the thread joins at the next read', async () => {
  listItems(BOT, [row(42)])
  listItems(NAS_BOT, [])
  await start()
  await pin(BOT, 42)
  listItems(NAS_BOT, [nasRow(7, { description: 'Part of request: Item 42 (uid-42)' })])
  assert.deepEqual(titles(await readAgain()), [['Item 42', 'NAS item 7']])
})

test('an item no longer listed closes only once Orca says so, and the thread then remembers it', async () => {
  listItems(BOT, [row(42)])
  listItems(NAS_BOT, [nasRow(42), nasRow(9)])
  await start()
  await pin(NAS_BOT, 42)
  const closed = async (board: Promise<Board>) => (await board).threads[0]!.items[0]!.closed
  // gone from the list, and Orca can't say why: this computer's own item 42, closed, is another one
  listItems(NAS_BOT, [nasRow(9)])
  showsItem(42, row(42, { status: 'done', closedAt: 5 }))
  assert.equal(await closed(readAgain()), null)
  // still open there: only the list missed it
  showsItem(42, nasRow(42), 'NAS')
  assert.equal(await closed(readAgain()), null)
  showsItem(42, nasRow(42, { status: 'done', closedAt: 1234 }), 'NAS')
  assert.deepEqual(await closed(readAgain()), { status: 'done', at: 1234 })
  // from then on the thread needs nothing of Orca to know it, a restart included
  showsItem(42, null, 'NAS')
  const { storage } = worker!.host.data()
  await stopWorker(worker)
  const after = await start({ storage: JSON.parse(JSON.stringify(storage)) })
  assert.deepEqual(after.threads[0]!.items[0]!.closed, { status: 'done', at: 1234 })
})

test('an item whose bot cannot be read is never asked about, nor taken for closed', async () => {
  listItems(BOT, [row(42)])
  listItems(NAS_BOT, [])
  await start()
  await pin(BOT, 42)
  listItems(BOT, null)
  showsItem(42, row(42, { status: 'done', closedAt: 5 }))
  const board = await readAgain()
  assert.deepEqual(
    board.failures.map((failure) => failure.bot),
    [BOT]
  )
  assert.equal(board.items.length, 1, 'it stays as last read')
  assert.equal(board.threads[0]!.items[0]!.closed, null)
})

test('threads that cannot be read from the store are never written over', async () => {
  listItems(BOT, [row(42), row(43)])
  listItems(NAS_BOT, [])
  let broken = true
  const stored = [
    {
      id: 'kept',
      name: 'Kept',
      items: [{ bot: BOT, number: 42, uid: 'uid-42', title: 'Item 42', addedAt: 1, closed: null }],
      out: []
    }
  ]
  const written: unknown[] = []
  const board = await start({
    results: {
      'storage.get': ({ key }: { key: string }) => {
        if (key === 'threads' && broken) throw new Error('store busy')
        return { value: key === 'threads' ? stored : null }
      },
      'storage.set': ({ key, value }: { key: string; value: unknown }) => {
        if (key === 'threads') written.push(value)
        return { ok: true }
      }
    }
  })
  assert.deepEqual(board.threads, [])
  assert.equal(board.items.length, 2, 'every item is still listed')
  await assert.rejects(pin(BOT, 43))
  assert.deepEqual(written, [])
  broken = false
  assert.deepEqual(
    (await pin(BOT, 43)).threads.map((thread) => thread.name),
    ['Kept', null]
  )
})

test('answering and snoozing an item of a thread work as in the list, on the right computer', async () => {
  listItems(BOT, [row(42)])
  listItems(NAS_BOT, [nasRow(42)])
  showsItem(42, nasRow(42), 'NAS')
  await start()
  await pin(NAS_BOT, 42)
  const input = { number: 42, bot: NAS_BOT, answers: [{ question: 'Ask 42?', reply: 'Yes' }] }
  assert.deepEqual(await worker!.request('item.answer', input), { sent: true })
  const [mail, ...more] = sentMail()
  assert.match(mail!, /--to bot:Lighthouse .*--item 42 [^]*--environment NAS/)
  assert.deepEqual(more, [])
  const board = await worker!.request('item.snooze', { number: 42, bot: BOT, until: Date.now() + 86_400_000 })
  const at = (bot: string) => board.items.find((one) => one.bot === bot)!
  assert.ok(at(NAS_BOT).answeredAt && !at(NAS_BOT).snoozedUntil)
  assert.ok(!at(BOT).answeredAt && at(BOT).snoozedUntil)
  assert.deepEqual(titles(board), [['NAS item 42']])
})

test('a closed item of the same bot and number but another uid is another item', async () => {
  listItems(BOT, [row(42)])
  listItems(NAS_BOT, [])
  await start()
  await pin(BOT, 42)
  listItems(BOT, [])
  showsItem(42, row(42, { uid: 'uid-other', status: 'done', closedAt: 5 }))
  assert.equal((await readAgain()).threads[0]!.items[0]!.closed, null)
})

test('a slow change on an older read does not reopen what closed since', async () => {
  listItems(BOT, [row(42), row(43)])
  listItems(NAS_BOT, [])
  const stored = new Map<string, unknown>()
  let hold: Promise<void> | null = null
  await start({
    results: {
      'storage.get': async ({ key }: { key: string }) => {
        const wait = key === 'nudges' ? hold : null
        hold = wait ? null : hold
        await wait
        return { value: stored.get(key) ?? null }
      },
      'storage.set': ({ key, value }: { key: string; value: unknown }) => {
        stored.set(key, value)
        return { ok: true }
      }
    }
  })
  await pin(BOT, 42)
  let release = () => undefined as void
  hold = new Promise((done) => (release = done))
  const slow = worker!.request('item.snooze', { bot: BOT, number: 43, until: Date.now() + 86_400_000 })
  while (hold) await new Promise((done) => setTimeout(done, 5))
  listItems(BOT, [row(43)])
  showsItem(42, row(42, { status: 'done', closedAt: 5 }))
  const next = readAgain()
  while (!JSON.stringify(stored.get('threads')).includes('done')) await new Promise((done) => setTimeout(done, 5))
  release()
  await slow
  await next
  const [thread] = stored.get('threads') as Board['threads']
  assert.deepEqual(thread!.items[0]!.closed, { status: 'done', at: 5 })
})

test('Orca takes every answer the worker gives, a refusal and what it could not find included', async () => {
  listItems(BOT, [row(42)])
  listItems(NAS_BOT, [])
  showsItem(42, row(42))
  await start()
  const ask = worker!.request
  const at = { number: 42, bot: BOT }
  assert.equal((await ask('item.show', at)).decisions.length, 1)
  assert.equal((await ask('item.picture', { ...at, id: 'none', part: 0 })).state, 'unshown')
  assert.equal((await ask('item.nudge', at)).sent, false)
  assert.equal(
    (await ask('pr.merge', { ...at, asked: 'ask-42', repo: 'example/garden', pr: 5, head: 'a1b2c3d', base: 'main' }))
      .merged,
    false
  )
  assert.equal((await ask('chat.open', { chatId: 'none', bot: BOT })).opened, false)
  showsItem(42, row(42, { status: 'done' }))
  assert.equal((await ask('item.answer', { ...at, answers: [{ question: 'Ask 42?', reply: 'Yes' }] })).sent, false)
  assert.deepEqual(await ask('item.focus', at), { posted: true })
  assert.deepEqual(sentMail(), [])
})
