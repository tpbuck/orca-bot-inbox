import { assert, test } from 'orca/testing'
import { NOW, item } from '../test-fixtures'
import type { BotCopy } from './bot-reads'
import { savedBoard } from './saved-board'

/** The plugin's store, with every write counted and held to what Orca takes for one value. */
function store() {
  const held = new Map<string, unknown>()
  const written: string[] = []
  return {
    held,
    written,
    get: async (key: string) => held.get(key) ?? null,
    set: async (key: string, value: unknown) => {
      const text = JSON.stringify(value)
      assert.ok(Buffer.byteLength(text) <= 256 * 1024, `${key} is too long`)
      written.push(key)
      held.set(key, JSON.parse(text))
    },
    delete: async (key: string) => held.delete(key)
  }
}
const copy = (name: string, fields: Partial<BotCopy> = {}): BotCopy => ({
  id: name,
  name,
  environment: null,
  server: null,
  items: [item({ number: 1, bot: name })],
  cut: false,
  at: NOW,
  ...fields
})
const board = (copies: BotCopy[], at = NOW) => ({ at, copies, gaps: [], closed: [], watchdogs: [] })

test('a saved board comes back as it was, bots of the same name on two computers apart', async () => {
  const kept = store()
  const nas = copy('Weeder', {
    environment: 'NAS',
    server: 'NAS',
    items: [item({ number: 9, bot: 'Weeder', server: 'NAS' })]
  })
  // one never read has nothing to come back with
  await savedBoard(kept).save(board([copy('Weeder'), nas, copy('Pruner', { at: null, items: [] })]))
  assert.deepEqual(await savedBoard(kept).load(), board([copy('Weeder'), nas]))
})

test('only what changed is stored again, the times once a minute, and a bot that is gone leaves', async () => {
  const kept = store()
  let now = NOW
  const saved = savedBoard(kept, () => now)
  await saved.save(board([copy('Weeder'), copy('Pruner')]))
  kept.written.length = 0
  await saved.save(board([copy('Weeder', { at: NOW + 1 }), copy('Pruner')]))
  assert.deepEqual(kept.written, [])
  await saved.save(board([copy('Weeder', { items: [] }), copy('Pruner')]))
  assert.equal(kept.written.length, 1)
  now += 60_000
  await saved.save(board([copy('Weeder', { items: [] }), copy('Pruner')], now))
  assert.deepEqual(kept.written.slice(1), ['board'])
  const keys = kept.held.size
  await saved.save(board([copy('Pruner')], now))
  assert.equal(kept.held.size, keys - 1)
  assert.deepEqual((await savedBoard(kept).load())!.copies, [copy('Pruner')])
})

test('a bot with more than one value can hold keeps what waits on the person, then the latest', async () => {
  const kept = store()
  const long = 'é'.repeat(1_000)
  const items = Array.from({ length: 200 }, (_, at) =>
    item({ number: at, title: long, status: at < 5 ? 'needs_you' : 'waiting', activityAt: NOW + at })
  )
  await savedBoard(kept).save(board([copy('Weeder', { items })]))
  const numbers = (await savedBoard(kept).load())!.copies[0]!.items.map((one) => one.number)
  assert.ok(numbers.length > 50 && numbers.length < 200)
  assert.deepEqual(numbers.slice(0, 7), [4, 3, 2, 1, 0, 199, 198])
})

test('nothing saved, or saved in another shape, is no board', async () => {
  const kept = store()
  assert.equal(await savedBoard(kept).load(), null)
  await kept.set('board', { format: 0, at: NOW, bots: [copy('Weeder')] })
  assert.equal(await savedBoard(kept).load(), null)
  // format 2 offered a one-press reply to questions that take several
  await savedBoard(kept).save(board([copy('Weeder')]))
  await kept.set('board', { ...((await kept.get('board')) as object), format: 2 })
  assert.equal(await savedBoard(kept).load(), null)
})

test('a saved list with a damaged part is no board: an item, a closed item, or a part of one', async () => {
  const closed = {
    bot: 'Weeder',
    number: 3,
    title: 'Beds',
    status: 'done' as const,
    activityAt: NOW,
    closedAt: NOW,
    uid: 'u3',
    request: null,
    partOf: null
  }
  const whole = { ...board([copy('Weeder')]), closed: [closed] }
  for (const [part, value] of [
    [/^board-[0-9a-f]{16}$/, [null]],
    [/^board-[0-9a-f]{16}$/, [{ ...item({ number: 1 }), progress: null }]],
    [/^board-[0-9a-f]{16}$/, [{ ...item({ number: 1 }), saidReady: null }]],
    [/^board-closed$/, [{ ...closed, uid: null }]]
  ] as const) {
    const kept = store()
    await savedBoard(kept).save(whole)
    assert.deepEqual(await savedBoard(kept).load(), whole)
    await kept.set(
      [...kept.held.keys()].find((key) => part.test(key))!,
      value
    )
    assert.equal(await savedBoard(kept).load(), null)
  }
})

test('the times a computer was away come back, and a save told to be exact does not wait for its minute', async () => {
  const kept = store()
  const saved = savedBoard(kept, () => NOW)
  const away = {
    ...board([copy('Weeder')]),
    gaps: [[null, [{ from: 1, to: 2 }]] as [null, { from: number; to: number }[]]]
  }
  await saved.save(board([copy('Weeder')]))
  await saved.save(away)
  assert.deepEqual(await savedBoard(kept).load(), away)
  await saved.save({ ...away, at: NOW + 5 })
  assert.equal((await savedBoard(kept).load())!.at, NOW)
  await saved.save({ ...away, at: NOW + 5 }, true)
  assert.equal((await savedBoard(kept).load())!.at, NOW + 5)
})
