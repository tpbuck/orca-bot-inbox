// How long a bot had to react, over sleeps of this computer, times a server is away and restarts of Orca: the reads and
// the rules of the worker on a clock that is moved by hand, one read every 45 seconds as in Orca.
import { assert, test } from 'orca/testing'
import type { Board } from './protocol'
import { itemKey, isSilent } from './items'
import { botReads } from './server/bot-reads'
import { waitedSince } from './stall'
import { autoNudge, withAnswers, withStalls, type Nudges } from './worker'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const EVERY = 45_000
const START = Date.UTC(2026, 11, 7, 9)

test('the time a computer was away is left out once, however it lies, and what was waited before it is kept', () => {
  const gap = (from: number, to: number) => ({ from, to })
  assert.equal(waitedSince(0, 50), 50)
  assert.equal(waitedSince(0, 50, [gap(20, 30)]), 40, '20 before and 20 after make 40')
  assert.equal(waitedSince(0, 50, [gap(20, 30), gap(35, 45)]), 30)
  assert.equal(waitedSince(25, 50, [gap(20, 30)]), 20, 'it began while away')
  assert.equal(waitedSince(25, 50, [gap(0, 20)]), 25, 'away before it began')
  assert.equal(waitedSince(0, 50, [gap(40, 60)]), 40, 'away now')
  assert.equal(waitedSince(0, 50, [gap(20, 30), gap(10, 25)]), 30, 'two that overlap')
})

/** On for the first minutes, off for the next, again and again. */
const turns = (on: number, off: number) => (at: number) => (at / MINUTE) % (on + off) < on
const always = () => true

type Pattern = {
  name: string
  /** Whether this computer is awake, and the server up, that long after the start. */
  awake?: (at: number) => boolean
  up?: (at: number) => boolean
  hours: number
  /** The same with Orca started anew after each sleep. */
  restarts?: boolean
}
type Seen = { reminded: number | null; unread: number | null; missed: number | null; lost: string[]; mails: number }

/** When each bot of both computers was reminded and counted, in minutes its computer had been running. */
async function run({ awake = always, up = always, hours, restarts = false }: Pattern): Promise<Record<string, Seen>> {
  let now = START
  const row = (number: number, fields: object = {}) => ({
    number,
    uid: `u${number}`,
    title: `Item ${number}`,
    status: 'waiting',
    createdAt: START - HOUR,
    lastActivityAt: START - MINUTE,
    links: [],
    ...fields
  })
  // one left your answer unread, one misses its wake-up
  const items = [row(1), row(2, { links: [{ kind: 'automation', ref: 'a', active: true, wakesAt: START }] })]
  const BOTS = { here: 'Garden Builder', nas: 'Weeder' }
  const runner = async (args: string[]) => {
    if (args[1] === 'list')
      return JSON.stringify({
        ok: true,
        result: { bots: [{ name: BOTS.here }, { name: BOTS.nas, server: { name: 'NAS', on: 'NAS' } }] }
      })
    if (!args.includes('local') && !up(now - START)) throw new Error('NAS is not answering')
    return JSON.stringify({ ok: true, result: { items } })
  }
  const make = () => botReads(runner, { now: () => now, retryAfterMs: 0 })
  let reads = make()
  const answers = Object.fromEntries(
    Object.values(BOTS).map((bot) => [
      itemKey({ bot, number: 1 }),
      { question: 'q', at: START, bot, answers: [{ question: 'Green?', reply: 'Yes' }] }
    ])
  )
  let nudges: Nudges = {}
  const ran = { here: 0, nas: 0 }
  const none = (): Seen => ({ reminded: null, unread: null, missed: null, lost: [], mails: 0 })
  const seen: Record<keyof typeof BOTS, Seen> = { here: none(), nas: none() }
  const mail = async (args: string[]) => (args.includes('send') ? '{"ok":true,"result":{}}' : runner(args))
  let slept = false
  let lastRan = START
  for (let at = 0; at < hours * HOUR; at += EVERY, now = START + at) {
    if (up(at)) ran.nas += EVERY / MINUTE
    if (!awake(at)) {
      slept = true
      continue
    }
    ran.here += EVERY / MINUTE
    if (slept && restarts) {
      const before = reads
      reads = make()
      await reads.restore(before.copies(), lastRan, before.gaps())
    }
    slept = false
    await reads.read()
    await reads.rest()
    lastRan = now
    const board: Board = withStalls(withAnswers(reads.board(), answers, now), nudges, now, new Set(), reads.awayOf)
    const sent = await autoNudge(
      mail,
      board,
      nudges,
      now,
      async (item) => item.server,
      assert.fail,
      assert.fail,
      reads.awayOf
    )
    nudges = { ...nudges, ...sent }
    for (const where of ['here', 'nas'] as const) {
      const one = seen[where]
      if (itemKey({ bot: BOTS[where], number: 1 }) in sent) {
        one.mails++
        one.reminded ??= ran[where]
      }
      for (const [number, what] of [
        [1, 'unread'],
        [2, 'missed']
      ] as const) {
        const item = board.items.find((each) => each.bot === BOTS[where] && each.number === number)!
        if (isSilent(item)) one[what] ??= ran[where]
        else if (one[what] !== null) one.lost.push(`${what} at ${at / MINUTE}`)
      }
    }
  }
  return seen
}

// the first six and the two of the NAS are the table of the review
const PATTERNS: (Pattern & { off?: number })[] = [
  ...[
    [20, 10],
    [45, 6],
    [85, 6],
    [115, 6],
    [130, 6],
    [60, 4]
  ].map(([on, off]) => ({
    name: `this computer awake ${on} min and asleep ${off}`,
    awake: turns(on!, off!),
    hours: 14
  })),
  ...[
    [14, 6],
    [7, 3],
    [90, 6]
  ].map(([on, off]) => ({
    name: `the NAS up ${on} min and away ${off}`,
    up: turns(on!, off!),
    hours: 9
  })),
  {
    name: 'the NAS up 14 min and away 6 while this computer sleeps 10 min of 30',
    awake: turns(20, 10),
    up: turns(14, 6),
    hours: 14
  }
]
for (const pattern of PATTERNS)
  for (const restarts of [false, true]) {
    // no more than a turn of either computer
    const slack = 36
    test(`every silent bot is reminded once, counted once it had its time, and stays so: ${pattern.name}${restarts ? ', Orca started anew each time' : ''}`, async () => {
      for (const [where, one] of Object.entries(await run({ ...pattern, restarts }))) {
        const about = `${where} ${JSON.stringify(one)}`
        assert.equal(one.mails, 1, about)
        assert.deepEqual(one.lost, [], about)
        for (const [at, limit] of [
          [one.reminded, 30],
          [one.missed, 30],
          [one.unread, 120]
        ] as const) {
          assert.ok(at !== null, about)
          assert.ok(
            at >= limit * (pattern.name.includes('7 min') || pattern.name.includes('asleep 4') ? 0.7 : 0.94),
            `too early: ${about}`
          )
          assert.ok(at <= limit + slack, `too late: ${about}`)
        }
      }
    })
  }

test('while this computer only wakes for a minute now and then, its bots wait as long as Orca read then, and those of the NAS all along', async () => {
  const seen = await run({ name: '', awake: turns(1, 19), hours: 60 })
  assert.ok(seen.here!.reminded! >= 30 && seen.here!.unread === null, JSON.stringify(seen.here))
  assert.deepEqual([seen.here!.lost, seen.nas!.lost], [[], []])
  assert.ok(seen.nas!.reminded! <= 50 && seen.nas!.missed! <= 50 && seen.nas!.unread! <= 141, JSON.stringify(seen.nas))
})
