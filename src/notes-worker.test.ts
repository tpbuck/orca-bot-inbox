// Notes on pictures through the whole worker, on a stand-in `orca` CLI (src/stand-in-worker.ts): what reaches the bot,
// how often, and what becomes of the question, the answer and the merge beside them.
import { afterEach, assert, test, type TestWorker } from 'orca/testing'
import type { Board, NoteRequest, NoteSending } from './protocol'
import type { Note } from './notes'
import {
  answersAs,
  listBots,
  listItems,
  readPrs,
  readThrough,
  sentMail,
  showsItem,
  startWorker,
  stopWorker
} from './stand-in-worker'

const BOT = 'Garden Builder'
const REPO = 'example/garden-app'
const START = Date.now()
const ASK = 'Which path?'
const PR = `https://github.com/${REPO}/pull/42`

const row = (event: string | null, fields: Record<string, unknown> = {}) => ({
  number: 7,
  uid: 'uid-7',
  status: 'needs_you',
  title: 'Bed map',
  createdAt: START - 60_000,
  lastActivityAt: START - 60_000,
  question: event && { eventId: event, text: ASK, decisions: [{ question: ASK, replies: [{ label: 'Left' }] }] },
  links: [],
  owner: { name: BOT },
  ...fields
})
const picture = (id: string, at: number, name = 'beds.png') => ({
  id,
  kind: 'commented',
  at,
  actor: { kind: 'bot' },
  data: { text: ASK, ask: true, images: [{ path: `/somewhere/${name}`, name }] }
})
const EVENTS = [picture('ask-1', START - 60_000)]
function asksNow(item: ReturnType<typeof row>, events: unknown[] = EVENTS): void {
  listBots([{ name: BOT }])
  listItems(BOT, [item])
  showsItem(7, item, 'here', events)
}

let worker: TestWorker | undefined
afterEach(async () => {
  await stopWorker(worker)
  worker = undefined
})
async function start(host: Parameters<typeof startWorker>[0] = {}): Promise<Board> {
  worker = await startWorker({ settings: { language: 'en' }, soonLeft: true, ...host })
  return readThrough(worker)
}
/** The plugin stopped as it stands, and started again on what it stored. */
async function restart(): Promise<void> {
  const { storage } = JSON.parse(JSON.stringify(worker!.host.data())) as { storage: Record<string, never> }
  const mail = sentMail()
  await stopWorker(worker)
  assert.ok(mail.length <= 1)
  await start({ storage })
}

const note = (id: string, text: string, fields: Partial<Note> = {}): Note => ({
  id,
  question: { id: 'ask-1', text: ASK },
  file: { id: 'ask-1-0', name: 'beds.png' },
  place: { x: 120, y: 80 },
  size: { w: 800, h: 600 },
  text,
  ...fields
})
const TWO = [note('a', 'Wider here'), note('b', 'No fence', { place: { x: 10, y: 20.4, w: 100.6, h: 50 } })]
const send = (notes: Note[] = TWO, more: Partial<NoteRequest> = {}) =>
  worker!.request('item.notes', {
    id: 's1',
    number: 7,
    bot: BOT,
    server: null,
    question: { id: 'ask-1', text: ASK },
    notes,
    ...more
  })
const sendings = async (): Promise<NoteSending[]> => (await worker!.request('board.latest')).sendings ?? []
/** Waits until what was sent first is in that state, as a busy computer may take a while. */
async function until(state: NoteSending['state'], id = 's1'): Promise<NoteSending> {
  for (let tries = 0; tries < 400; tries++) {
    const one = (await sendings()).find((each) => each.id === id)
    if (one?.state === state) return one
    await new Promise((done) => setTimeout(done, 25))
  }
  throw new Error(`never ${state}: ${JSON.stringify(await sendings())}`)
}
const answer = (notes?: Note[]) =>
  worker!.request('item.answer', {
    number: 7,
    bot: BOT,
    server: null,
    asked: 'ask-1',
    answers: [{ question: ASK, reply: 'Left' }],
    ...(notes ? { notes } : {})
  })

test('notes alone reach their item in one mail, which names the question, the picture as it was attached and each place', async () => {
  asksNow(row('ask-1'))
  await start()
  assert.equal((await send()).taken, true)
  await until('sent')
  const [mail, ...more] = sentMail()
  assert.deepEqual(more, [])
  assert.match(mail!, /--to bot:Garden Builder --type status --item 7 --subject Notes on item 7/)
  assert.match(mail!, /They are no answer, no approval and no merge\. Your question is still open: Which path\?/)
  assert.match(mail!, /On beds\.png \(800 x 600 px, attached .*\d:\d\d [AP]M\), places in px/)
  assert.match(mail!, /1\. at 120, 80\n {3}Wider here\n2\. box at 10, 20, 101 wide, 50 high\n {3}No fence/)
  assert.match(mail!, /stays in Needs you\. Never take the notes as a yes/)
})

test('notes alone are no answer, no snooze and no nudge: the item asks what it asked', async () => {
  asksNow(row('ask-1'))
  const before = await start()
  await send()
  await until('sent')
  const board = await worker!.request('board.latest')
  assert.deepEqual(board.items, before.items)
  assert.deepEqual(board.items[0]!.status, 'needs_you')
  const { storage } = worker!.host.data()
  for (const key of ['answers', 'nudges', 'merges', 'snoozes'])
    assert.ok(!JSON.stringify(storage[key] ?? null).includes('#7'), key)
})

const SINCE: [string, () => void, RegExp][] = [
  [
    'the bot asked something else',
    () => asksNow(row('ask-2')),
    /earlier question of yours: Which path\?\nYou have asked something else since\..*still open/
  ],
  [
    'the picture was attached anew',
    () => asksNow(row('ask-2'), [...EVENTS, picture('ask-2', START - 1_000)]),
    /On the earlier beds\.png \(800 x 600 px, attached .*; a newer one was attached .*M\)/
  ],
  [
    'the item went on without a question',
    () => asksNow(row(null, { status: 'in_progress' })),
    /your question: Which path\?\nThe item no longer asks it\. They are no answer and no approval/
  ]
]
for (const [what, change, says] of SINCE)
  test(`notes pressed before ${what} still go, once, and say so`, async () => {
    asksNow(row('ask-1'))
    await start()
    await send()
    change()
    await until('sent')
    assert.equal(sentMail().length, 1)
    assert.match(sentMail()[0]!, says)
  })

for (const [what, fields] of [
  ['closed', { status: 'done', question: null }],
  ['another bot has', { owner: { name: 'Seed Keeper' } }]
] as const)
  test(`notes on an item ${what} by then do not go, and it is said why`, async () => {
    asksNow(row('ask-1'))
    await start()
    await send()
    asksNow(row('ask-1', fields))
    assert.match(
      (await until('refused')).reason!,
      /item is closed, or no longer one of Garden Builder\. The notes stay/
    )
    assert.deepEqual(sentMail(), [])
  })

test('notes taken back do not go', async () => {
  asksNow(row('ask-1'))
  await start()
  await send()
  assert.deepEqual(await worker!.request('item.notes.undo', { id: 's1' }), { undone: true })
  await new Promise((done) => setTimeout(done, 900))
  assert.deepEqual([sentMail(), await sendings()], [[], []])
})

test('notes that waited as the plugin stopped go once it starts again, once', async () => {
  asksNow(row('ask-1'))
  await start()
  await send()
  await restart()
  await until('sent')
  assert.equal(sentMail().length, 1)
})

/** The mail is taken, and the command that sent it never comes to its end before the plugin stops. */
const HANGS = `case "$*" in 'orchestration send'*) printf '%s\\0' "$*" >> sent.log; exec sleep 3 ;; esac`
/** It is taken, and the command fails all the same. */
const FAILS = `case "$*" in 'orchestration send'*) printf '%s\\0' "$*" >> sent.log; echo 'connection lost' >&2; exit 1 ;; esac`

test('of notes on their way as the plugin stopped it is not known whether they arrived: they do not go again', async () => {
  asksNow(row('ask-1'))
  await start()
  answersAs(HANGS)
  await send()
  await until('sending')
  await restart()
  await until('unknown')
  await new Promise((done) => setTimeout(done, 900))
  assert.deepEqual(sentMail(), [])
  assert.equal((await send(TWO, { id: 's2' })).taken, false)
  assert.equal((await send(TWO, { id: 's3', again: true })).taken, true)
  await until('sent', 's3')
  assert.equal(sentMail().length, 1)
})

test('a mail that fails once Orca took it is not sent again, and "They arrived" sends nothing', async () => {
  asksNow(row('ask-1'))
  await start()
  answersAs(FAILS)
  await send()
  await until('unknown')
  answersAs('')
  assert.deepEqual(await worker!.request('item.notes.arrived', { id: 's1' }), { settled: true })
  await until('sent')
  assert.equal(sentMail().length, 1)
})

test('notes go in the mail of the answer, and not a second time by themselves', async () => {
  asksNow(row('ask-1'))
  await start()
  assert.deepEqual(await answer(TWO), { sent: true })
  const [mail, ...more] = sentMail()
  assert.deepEqual(more, [])
  assert.match(mail!, /Question: Which path\?\nAnswer: Left\n\nYour owner's notes on the pictures.*:\nOn beds\.png/)
  assert.match(mail!, /2\. box at 10, 20, 101 wide, 50 high\n {3}No fence/)
  const [went] = await sendings()
  assert.deepEqual([went!.state, went!.notes, went!.answer], ['sent', ['a', 'b'], true])
  assert.equal((await send()).taken, false)
})

test('notes sent after the answer say that they do not change it', async () => {
  asksNow(row('ask-1'))
  await start()
  await answer()
  await send()
  await until('sent')
  assert.equal(sentMail().length, 2)
  assert.match(sentMail()[1]!, /Your owner has sent its answer already, and these notes do not change it/)
})

test('an answer that is refused leaves its notes as they were, and one of which nobody knows leaves them in doubt', async () => {
  asksNow(row('ask-1'))
  await start()
  asksNow(row('ask-2'))
  assert.equal((await answer(TWO)).sent, false)
  assert.deepEqual(await sendings(), [])
  asksNow(row('ask-1'))
  answersAs(FAILS)
  await assert.rejects(answer(TWO))
  assert.deepEqual(
    (await sendings()).map(({ state }) => state),
    ['unknown']
  )
})

const gh = (view = '') => `case "$1 $2" in
'pr view') ${view} echo '{"baseRefName":"main","headRefOid":"a1b2c3d","isDraft":false,"mergeable":"MERGEABLE","reviewDecision":"","state":"OPEN","statusCheckRollup":[]}' ;;
'run list') echo '[]' ;;
'repo view') echo '{"squashMergeAllowed":true}' ;;
'pr merge') echo "$*" >> "$HOME/gh.log" ;;
*) exit 1 ;;
esac`
const mergeable = () =>
  row('ask-1', {
    question: { eventId: 'ask-1', text: `Ready to merge: ${PR}`, decisions: [{ question: ASK, replies: [] }] },
    links: [{ kind: 'pr', ref: `${REPO}#42`, pr: { url: PR, title: 'Map', state: 'open' } }]
  })
const merge = () =>
  worker!.request('pr.merge', {
    number: 7,
    bot: BOT,
    server: null,
    asked: 'ask-1',
    repo: REPO,
    pr: 42,
    head: 'a1b2c3d',
    base: 'main'
  })

test('notes that wait, or go while a merge is made ready, stop it, and it says that they did', async () => {
  asksNow(mergeable())
  await start({ gh: gh() })
  await readPrs(worker!)
  await send()
  const stopped = { merged: false, reason: /your notes to Garden Builder were sent, or are on their way/ }
  const first = await merge()
  assert.ok(!first.merged)
  assert.match(first.reason, stopped.reason)
  await until('sent')
  // once they left, a merge pressed after them is made
  assert.equal((await merge()).merged, true)
})

test('notes pressed and gone while GitHub is asked about a merge stop it too', async () => {
  asksNow(mergeable())
  await start({ gh: gh(`[ -f "$HOME/slow" ] && sleep 2;`) })
  await readPrs(worker!)
  const { writeFileSync, rmSync } = await import('node:fs')
  writeFileSync(`${process.env.HOME}/slow`, '')
  const merging = merge()
  await new Promise((done) => setTimeout(done, 300))
  await send()
  await until('sent')
  const result = await merging
  rmSync(`${process.env.HOME}/slow`)
  assert.ok(!result.merged)
  assert.match(result.reason, /Nothing was merged: your notes/)
})
