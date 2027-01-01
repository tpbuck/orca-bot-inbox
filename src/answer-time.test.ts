// An answer on a slow computer: it leaves while the panel still waits for it, or not at all.
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, assert, test, type TestWorker } from 'orca/testing'
import { inLanguage } from './test-fixtures'
import { ANSWER_LEAVES_MS, ANSWER_WAIT_MS, COMMAND_MS } from './time-limits'
import type { Note } from './notes'
import { answerItem } from './worker'
import {
  answersAs,
  listBots,
  listItems,
  readThrough,
  sentMail,
  showsItem,
  startWorker,
  stopWorker
} from './stand-in-worker'

const BOT = 'Garden Builder'
const ASK = 'Which path?'
const START = Date.now() - 86_400_000
const row = {
  number: 7,
  uid: 'uid-7',
  status: 'needs_you',
  title: 'Bed map',
  createdAt: START,
  lastActivityAt: START,
  question: { eventId: 'e1', text: ASK, decisions: [{ question: ASK, replies: [{ label: 'Left' }] }] },
  links: [],
  owner: { name: BOT }
}
const note: Note = {
  id: 'a',
  number: 1,
  question: { id: 'e1', text: ASK },
  file: { id: 'e1-0', name: 'beds.png' },
  place: { x: 120, y: 80 },
  size: { w: 800, h: 600 },
  text: 'Wider here'
}
const event = (at: number) => ({ id: `e${at}`, kind: 'commented', at: START + at })
const LEFT = [{ question: ASK, reply: 'Left' }]

/** An `orca` whose every command takes that long, for an item of so many events; each is stopped at its limit. */
async function onSlow(
  commandMs: number,
  count: number,
  run: (orca: Parameters<typeof answerItem>[0]) => Promise<void>
) {
  const { now: realNow } = performance
  let now = 0
  performance.now = () => now
  try {
    await inLanguage('en', () =>
      run(async (args, timeoutMs = COMMAND_MS) => {
        commands++
        now += Math.min(commandMs, timeoutMs)
        if (commandMs > timeoutMs) throw new Error(`timed out after ${Math.round(timeoutMs / 1000)} s`)
        if (args[0] === 'orchestration') {
          mailedAt.push(now)
          return JSON.stringify({ ok: true, result: {} })
        }
        const from = args.includes('--after') ? Number(args[args.indexOf('--after') + 1]!.slice(1)) : 0
        const events = Array.from({ length: Math.min(50, count - from) }, (_, at) => event(from + at + 1))
        const nextCursor = from + 50 < count ? `e${from + 50}` : undefined
        return JSON.stringify({ ok: true, result: { item: row, events, nextCursor } })
      })
    )
  } finally {
    performance.now = realNow
    endedAt = now
  }
}
let mailedAt: number[] = []
let endedAt = 0
let commands = 0
let worker: TestWorker | undefined
afterEach(async () => {
  mailedAt = []
  await stopWorker(worker)
  worker = undefined
})
const marks = { notes: [note], begin: async () => true }
const give = (orca: Parameters<typeof answerItem>[0], leaveBy?: number) =>
  answerItem(orca, 7, LEFT, null, null, 'e1', BOT, marks, leaveBy)

test('the panel waits longer than an answer may take to leave, its mail too', () => {
  assert.ok(ANSWER_WAIT_MS > ANSWER_LEAVES_MS + COMMAND_MS)
})

test('an answer with notes on a long history leaves on a slow computer, while the panel waits', () =>
  onSlow(8_000, 150, async (orca) => {
    assert.equal((await give(orca)).sent, true)
    assert.deepEqual(mailedAt, [32_000])
  }))

test('an answer that waited for its turn leaves only while the panel waits, however fast each command is', async () => {
  // the time left when its turn comes, and what becomes of it
  for (const [left, goes] of [
    [33_000, true],
    [24_000, false],
    [20_000, false],
    [5_000, false],
    [0, false],
    [-10_000, false]
  ] as const)
    await onSlow(8_000, 150, async (orca) => {
      mailedAt = []
      commands = 0
      const answer = await give(orca, left).catch((error: Error) => ({ sent: false as const, reason: error.message }))
      assert.equal(answer.sent, goes, `${left} ms left`)
      assert.equal(mailedAt.length, goes ? 1 : 0, `${left} ms left`)
      if (!answer.sent) assert.match(answer.reason, /timed out after|took longer than/)
      if (left <= 0) assert.equal(commands, 0, 'nothing is read for an answer that is too late')
    }).then(() => {
      const most = goes ? left + COMMAND_MS : Math.max(0, left)
      assert.ok(endedAt <= most, `${left} ms left: over at ${endedAt}`)
    })
})

test('an answer held up by notes that leave before it is given up before the panel does, and never leaves after', async () => {
  listBots([{ name: BOT }])
  listItems(BOT, [row])
  showsItem(7, row, 'here', [event(1)])
  worker = await startWorker({ settings: { language: 'en' }, soonLeft: true })
  await readThrough(worker)
  const { setTimeout: wait } = globalThis
  // the time an answer has is over at once
  globalThis.setTimeout = ((run: () => void, ms?: number) =>
    wait(run, ms === ANSWER_LEAVES_MS ? 50 : ms)) as typeof setTimeout
  const pause = (ms: number) => new Promise((done) => wait(done, ms))
  const at = { number: 7, bot: BOT, server: null }
  const hold = join(process.env.HOME!, 'hold')
  writeFileSync(hold, '')
  answersAs('case "$*" in "orchestration send"*) while [ -f hold ]; do sleep 0.05; done ;; esac')
  await worker.request('item.notes', { ...at, id: 's1', question: note.question, notes: [note] })
  const stateNow = async () => (await worker!.request('board.latest')).sendings?.[0]?.state
  for (let tries = 0; tries < 400 && (await stateNow()) !== 'sending'; tries++) await pause(25)
  const answer = (reply: string) =>
    worker!.request('item.answer', { ...at, asked: 'e1', answers: [{ question: ASK, reply }] })
  assert.deepEqual(await answer('Left'), {
    sent: false,
    reason: `Nothing was sent to ${BOT}: it took longer than ${ANSWER_LEAVES_MS / 1000} s. Try again`
  })
  assert.equal(await stateNow(), 'sending', 'it did not wait for the notes')
  globalThis.setTimeout = wait
  // the mail of the notes goes on; the next answer leaves after whatever was to leave before it
  rmSync(hold)
  assert.equal((await answer('Right')).sent, true)
  const mails = sentMail()
  assert.equal(mails.length, 2)
  assert.match(mails[0]!, /Wider here/)
  assert.match(mails[1]!, /Right/)
  assert.ok(!mails[1]!.includes('Left'))
})
