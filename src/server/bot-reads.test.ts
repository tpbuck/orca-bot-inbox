// How the bots of a paired server that is slow, silent or gone for a moment are read, on a stand-in
// `orca` whose seconds pass a hundred times faster than the clock's.
import { assert, test } from 'orca/testing'
import { wasRead } from '../items'
import { startDraft, stillWanted } from '../web/drafts'
import { botReads } from './bot-reads'

const FASTER = 100
const LAPTOP = 'Garden Builder'
const NAS = ['Seed Keeper', 'Weeder', 'Composter', 'Pruner', 'Lighthouse']

/** Reads against a NAS that takes `answers` seconds per command; null when it never answers. */
function setup(nas: { answers: number | null; listed?: boolean }) {
  const start = Date.now()
  const now = () => start + (Date.now() - start) * FASTER
  const state = { ...nas, laptopItems: 1 }
  const asked: { bot: string; at: number }[] = []
  let running = 0
  let most = 0
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms / FASTER))
  const reply = (result: unknown) => JSON.stringify({ ok: true, result })
  async function onNas(timeoutMs = 20_000): Promise<void> {
    running++
    most = Math.max(most, running)
    const takes = state.answers === null ? Infinity : state.answers * 1_000
    await wait(Math.min(takes, timeoutMs))
    running--
    if (takes > timeoutMs) throw new Error(`timed out after ${timeoutMs / 1_000} s`)
  }
  const runner = async (args: string[], timeoutMs?: number): Promise<string> => {
    const far = !args.includes('local')
    if (args[1] === 'list') {
      if (far) {
        await onNas(timeoutMs)
        return reply({ bots: NAS.map((name) => ({ name })) })
      }
      const listed = state.listed ?? true
      const server = { name: 'NAS', on: 'NAS' }
      return reply({
        bots: [{ name: LAPTOP }, ...(listed ? NAS.map((name) => ({ name, server })) : [])],
        unreachable: listed ? [] : [{ name: 'NAS' }]
      })
    }
    const bot = args[args.indexOf('--bot') + 1]!
    asked.push({ bot, at: now() })
    if (far) await onNas(timeoutMs)
    const items = Array.from({ length: far ? 1 : state.laptopItems }, (_, at) => ({
      number: at + 1,
      status: 'needs_you',
      title: `${bot} ${at + 1}`,
      createdAt: 1
    }))
    return reply({ items })
  }
  /** What was said of computers not answering, each time the board changed. */
  const said: string[][] = []
  const reads = botReads(runner, {
    now,
    retryAfterMs: 5_000 / FASTER,
    onChange: () => said.push(reads.board().unreached.map(({ server }) => server ?? 'here'))
  })
  /** Every bot read within the time given, as the clock of the stand-in has it. */
  const freshSince = (since: number) => {
    const readAt = reads.board().readAt!
    return [LAPTOP, ...NAS].every((bot) => (readAt[bot] ?? 0) >= since)
  }
  return { reads, state, asked, said, now, wait, freshSince, atOnce: () => most }
}

for (const answers of [1, 5, 9, 15])
  for (const listed of [true, false])
    test(`a server that takes ${answers} s per answer${listed ? '' : ', called unreachable by the bot list,'} becomes fresh in one read`, async () => {
      const { reads, state, now, freshSince } = setup({ answers: 1 })
      await reads.read()
      await reads.rest()
      Object.assign(state, { answers, listed })
      const since = now()
      await reads.read()
      await reads.rest()
      assert.ok(freshSince(since))
      assert.deepEqual(reads.board().unreached, [])
      // the next read knows its pace: nothing runs out of time
      const again = now()
      await reads.read()
      await reads.rest()
      assert.ok(freshSince(again))
    })

test('this computer is read again while a slow try is under way, and the server is tried once at a time', async () => {
  const { reads, state, asked, said, now, wait } = setup({ answers: 1 })
  await reads.read()
  await reads.rest()
  state.answers = null
  await reads.read()
  await wait(10_000)
  const before = asked.length
  for (const items of [2, 3, 4]) {
    state.laptopItems = items
    const began = now()
    await reads.read()
    assert.equal(reads.board().items.filter((item) => item.bot === LAPTOP).length, items)
    assert.ok(now() - began < 5_000, `after ${now() - began} ms`)
  }
  assert.deepEqual(
    asked.slice(before).map(({ bot }) => bot),
    [LAPTOP, LAPTOP, LAPTOP]
  )
  await reads.rest()
  assert.deepEqual(said.at(-1), ['NAS'])
  // silent, it is asked by one bot each read, never by two at once
  const later = asked.length
  await Promise.all([reads.read(), reads.read()])
  await reads.rest()
  assert.equal(asked.slice(later).filter(({ bot }) => bot !== LAPTOP).length, 1)
})

test('a server gone for a few seconds is never said not to answer', async () => {
  const { reads, state, said, wait } = setup({ answers: 0.5 })
  await reads.read()
  await reads.rest()
  state.answers = null
  const reading = reads.read()
  await wait(7_000)
  state.answers = 0.5
  await reading
  await reads.rest()
  assert.ok(said.every((servers) => !servers.length))
  assert.deepEqual(reads.board().unreached, [])
})

test('the line goes with the first bot that reads, before the others have', async () => {
  const { reads, state, said } = setup({ answers: 1 })
  await reads.read()
  await reads.rest()
  state.answers = null
  await reads.read()
  await reads.rest()
  assert.deepEqual(said.at(-1), ['NAS'])
  state.answers = 6
  let due = 0
  said.push = (servers) => {
    if (!servers.length && !due) due = reads.board().due!.length
    return 0
  }
  await reads.read()
  await reads.rest()
  assert.equal(due, NAS.length - 1)
  assert.deepEqual(reads.board().unreached, [])
})

test('a server slow from the start, whose bots were never read, is asked for them directly', async () => {
  const { reads, freshSince } = setup({ answers: 9, listed: false })
  await reads.read()
  await reads.rest()
  assert.ok(freshSince(1))
})

test('a long run of bots read one after another is no gap, and a server that was away is one for its bots alone', async () => {
  const { reads, state, now, wait } = setup({ answers: 1 })
  await reads.read()
  await reads.rest()
  state.answers = 15
  // the same bot is read again only once all the others were
  for (let round = 0; round < 8; round++) {
    await reads.read()
    await reads.rest()
  }
  assert.deepEqual(reads.gaps(), [])
  state.answers = null
  for (const end = now() + 6 * 60_000; now() < end; await wait(20_000)) await reads.read()
  await reads.rest()
  state.answers = 1
  const began = now()
  await reads.read()
  await reads.rest()
  const [[, [gap]], ...others] = reads.gaps() as [[string, [{ from: number; to: number }]]]
  assert.equal(others.length, 0, 'none for this computer, which ran on')
  assert.ok(gap.to >= began && gap.to - gap.from > 5 * 60_000)
  assert.deepEqual([reads.awayOf('Weeder'), reads.awayOf(LAPTOP)], [[gap], []])
  // what was away is kept with what was read, for the next start
  const again = setup({ answers: 1 })
  await again.reads.restore(reads.copies(), now(), reads.gaps())
  assert.deepEqual(again.reads.gaps(), reads.gaps())
})

test('an item that changes between two pages of its bot is in neither for one read, and the words typed on it stay', async () => {
  // Orca lists the latest change first: the last item of 101 is changed once the first hundred were given
  const order = Array.from({ length: 101 }, (_, at) => at + 1)
  let changes = false
  const runner = async (args: string[]): Promise<string> => {
    if (args[1] === 'list') return JSON.stringify({ ok: true, result: { bots: [{ name: LAPTOP }], unreachable: [] } })
    const from = args.includes('--cursor') ? Number(args[args.indexOf('--cursor') + 1]) : 0
    const items = order
      .slice(from, from + 100)
      .map((number) => ({ number, status: 'needs_you', title: `Bed ${number}`, createdAt: 1 }))
    const nextCursor = from + 100 < order.length ? String(from + 100) : null
    if (changes && from === 0) order.unshift(order.pop()!)
    return JSON.stringify({ ok: true, result: { items, nextCursor } })
  }
  const reads = botReads(runner)
  const numbers = async () => {
    await reads.read()
    await reads.rest()
    const board = reads.board()
    assert.ok(wasRead(board, LAPTOP))
    return new Set(board.items.map(({ number }) => number))
  }
  const begun = { [`${LAPTOP}#101`]: { ...startDraft('q1', [], 1), typed: { 'Path?': 'Only by the pond' } } }
  assert.ok((await numbers()).has(101))
  changes = true
  const during = await numbers()
  assert.equal(during.has(101), false, 'on the board it looks closed')
  const meanwhile = stillWanted(begun, reads.board())
  changes = false
  assert.ok((await numbers()).has(101))
  assert.deepEqual(stillWanted(meanwhile, reads.board()), begun)
})
