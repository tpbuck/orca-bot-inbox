// Items with more events than `orca bot item show` gives at once, through the whole worker on a stand-in `orca` CLI
// (src/stand-in-worker.ts): what is shown of them, what their bots are told, and what is refused.
import type { PluginRequests } from 'orca'
import { afterEach, assert, test, type TestWorker } from 'orca/testing'
import type { ItemDetail, NoteRequest, NoteSending } from './protocol'
import type { Note } from './notes'
import {
  answersAs,
  attach,
  listBots,
  listItems,
  readPrs,
  readThrough,
  sentMail,
  showCalls,
  showsItem,
  showsPage,
  startWorker,
  stopWorker
} from './stand-in-worker'

const BOT = 'Garden Builder'
const ASK = 'Which path?'
const START = Date.now() - 86_400_000
const REPO = 'example/garden-app'
const PR = `https://github.com/${REPO}/pull/42`
const idOf = (part: number) => `11111111-2222-4333-8444-${String(part).padStart(12, '0')}`

const row = (asked: string | null, fields: Record<string, unknown> = {}) => ({
  number: 7,
  uid: 'uid-7',
  status: 'needs_you',
  title: 'Bed map',
  createdAt: START,
  lastActivityAt: START,
  question: asked && { eventId: asked, text: ASK, decisions: [{ question: ASK, replies: [{ label: 'Left' }] }] },
  links: [],
  owner: { name: BOT },
  ...fields
})
const said = (at: number, text = `Step ${at}`, data: object = {}) => ({
  id: `e${at}`,
  kind: 'commented',
  at: START + at * 60_000,
  actor: { kind: 'bot' },
  data: { text, ...data }
})
/** A question with a picture and a page, each a file of its own. */
function asks(at: number, server?: string) {
  const path = server
    ? `/home/gardener/agent-session-attachments/${idOf(at)}/plan.html`
    : attach(idOf(at), 'plan.html', `<p>Plan ${at}</p>`)
  return said(at, `${ASK}\n\n@"${path}"`, {
    ask: true,
    images: [{ path: `/x/agent-session-attachments/${idOf(at)}/beds.png`, name: 'beds.png', bytes: 4 }]
  })
}
const steps = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, at) => said(from + at))
/** A history of so many events that asked once at its start, and asks again with its last one. */
const history = (count: number, server?: string) => [
  asks(1, server),
  { ...said(2), kind: 'answered', actor: { kind: 'owner' } },
  ...steps(3, count - 1),
  asks(count, server)
]
const COUNTS = [50, 51, 100, 120]
const pagesOf = (count: number) => Math.ceil(count / 50)

let worker: TestWorker | undefined
afterEach(async () => {
  await stopWorker(worker)
  worker = undefined
})
async function start(item: object, host: Parameters<typeof startWorker>[0] = {}, server?: string): Promise<void> {
  listBots([server ? { name: BOT, server } : { name: BOT }])
  listItems(BOT, [item])
  worker = await startWorker({ settings: { language: 'en' }, soonLeft: true, ...host })
  await readThrough(worker)
}
const AT = { number: 7, bot: BOT, server: null }
const show = (): Promise<ItemDetail> => worker!.request('item.show', AT)
/** How often the item was asked for since `before` of those calls. */
const callsSince = (before: number) => showCalls().length - before

/** A question that another one followed between the first page and the rest: the first page has the older one. */
function asksAnewBetween(fields: Record<string, unknown> = {}): void {
  const events = [...history(60), asks(61)]
  showsItem(7, row('e61', fields), 'here', events)
  showsPage(7, null, { item: row('e60'), events: events.slice(0, 50), nextCursor: 'e50' })
}
const FAILS = 'case "$*" in *--after*) echo "Orca is busy" >&2; exit 1 ;; esac'

const note = (asked: number, id: string, file: Note['file']): Note => ({
  id,
  number: id.charCodeAt(0) - 96,
  question: { id: `e${asked}`, text: ASK },
  file,
  place: { x: 120, y: 80 },
  size: { w: 800, h: 600 },
  text: `Words ${id}`
})
const notesOn = (asked: number) => [
  note(asked, 'a', { id: `e${asked}-0`, name: 'beds.png' }),
  note(asked, 'b', { id: `e${asked}-f0`, name: 'plan.html', page: true })
]
const send = (asked: number, server: string | null = null) =>
  worker!.request('item.notes', {
    ...AT,
    server,
    id: 's1',
    question: { id: `e${asked}`, text: ASK },
    notes: notesOn(asked)
  } satisfies NoteRequest)
const answer = (asked: number, notes?: Note[]): Promise<PluginRequests['item.answer']['output']> =>
  worker!.request('item.answer', {
    ...AT,
    asked: `e${asked}`,
    answers: [{ question: ASK, reply: 'Left' }],
    ...(notes ? { notes } : {})
  })
const sendings = async (): Promise<NoteSending[]> => (await worker!.request('board.latest')).sendings ?? []
async function over(): Promise<NoteSending> {
  for (let tries = 0; tries < 400; tries++) {
    const [one] = await sendings()
    if (one && one.state !== 'waiting' && one.state !== 'sending') return one
    await new Promise((done) => setTimeout(done, 25))
  }
  throw new Error(`never over: ${JSON.stringify(await sendings())}`)
}
const clock = (at: number) =>
  new Date(START + at * 60_000).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })

test('the picture and the page of the newest question are there however long the history is', async () => {
  for (const count of COUNTS) {
    showsItem(7, row(`e${count}`), 'here', history(count))
    await start(row(`e${count}`))
    const before = showCalls().length
    const detail = await show()
    assert.equal(callsSince(before), pagesOf(count), `${count} events`)
    const at = START + count * 60_000
    assert.deepEqual(detail.pictures, [{ id: `e${count}-0`, name: 'beds.png', at }])
    assert.deepEqual(detail.files.attached, [{ id: `e${count}-f0`, name: 'plan.html', type: 'text/html', at }])
    assert.deepEqual(detail.files.names, [])
    assert.equal(detail.history[0]!.text, `Step ${count - 1}`)
    const file = await worker!.request('item.file', { ...AT, id: `e${count}-f0`, part: 0 })
    assert.equal(file.state === 'read' && Buffer.from(file.data, 'base64').toString(), `<p>Plan ${count}</p>`)
    await stopWorker(worker)
    worker = undefined
  }
})

test('a page is found by a worker that started since its card opened', async () => {
  showsItem(7, row('e120'), 'here', history(120))
  await start(row('e120'))
  const file = await worker!.request('item.file', { ...AT, id: 'e120-f0', part: 0 })
  assert.equal(file.state, 'read')
})

test('a question asked while the pages are read is shown with its own files, not with those of the one before', async () => {
  asksAnewBetween()
  await start(row('e60'))
  const detail = await show()
  assert.equal(detail.questionId, 'e61')
  assert.deepEqual(
    detail.files.attached.map(({ id }) => id),
    ['e61-f0']
  )
})

test('an item whose history breaks off is not shown with half of it: the card says why, and the next try reads it', async () => {
  showsItem(7, row('e120'), 'here', history(120))
  await start(row('e120'))
  answersAs('case "$*" in *"--after e100"*) echo "Orca is busy" >&2; exit 1 ;; esac')
  await assert.rejects(show(), /only the older part of its history could be read \(Orca is busy\)/)
  answersAs('')
  assert.equal((await show()).files.attached.length, 1)
})

test('notes tell when the picture and the page were attached, of a question far down the history', async () => {
  for (const [server, settled] of [
    [undefined, null],
    ['NAS', 'NAS']
  ] as const) {
    showsItem(7, row('e120'), server ?? 'here', history(120, server))
    await start(row('e120'), {}, server)
    assert.equal((await send(120, settled)).taken, true)
    assert.equal((await over()).state, 'sent')
    const [mail, ...more] = sentMail()
    assert.deepEqual(more, [])
    assert.match(mail!, /On "beds\.png" \(800 x 600 px, attached /)
    assert.ok(mail!.includes(clock(120)), mail)
    assert.match(mail!, /On "plan\.html" \(page shown 800 px wide, attached /)
    await stopWorker(worker)
    worker = undefined
  }
})

test('notes on the picture of an earlier question say that a newer one came since, pages later', async () => {
  showsItem(7, row('e120'), 'here', history(120))
  await start(row('e120'))
  await send(1)
  await over()
  assert.match(sentMail()[0]!, /On the earlier "beds\.png" \(.*; a newer one was attached /)
  assert.match(sentMail()[0]!, /On the earlier "plan\.html" \(.*; a newer one was attached /)
})

test('notes say how their question stands by the last page, not by the first', async () => {
  asksAnewBetween()
  await start(row('e60'))
  await send(60)
  assert.equal((await over()).state, 'sent')
  assert.ok(!sentMail()[0]!.includes('which is still open'))
})

test('notes whose item closes, or whose history breaks off, while it is read do not go, and may be sent again', async () => {
  asksAnewBetween({ status: 'done', question: null })
  await start(row('e60'))
  await send(60)
  assert.equal((await over()).state, 'refused')
  await stopWorker(worker)
  showsItem(7, row('e60'), 'here', history(60))
  await start(row('e60'))
  answersAs(FAILS)
  await send(60)
  const refused = await over()
  assert.equal(refused.state, 'refused')
  assert.match(
    refused.reason!,
    /^Nothing was sent to Garden Builder: only the older part of its history could be read \(Orca is busy\)\. Try again$/
  )
  assert.deepEqual(sentMail(), [])
})

test('an answer takes its notes along with what the whole history says of their files', async () => {
  showsItem(7, row('e120'), 'here', history(120))
  await start(row('e120'))
  const sent = await answer(120, notesOn(120))
  assert.ok(sent.sent)
  assert.deepEqual(sent.notes!.went, ['a', 'b'])
  assert.equal(sentMail().length, 1)
  assert.match(sentMail()[0]!, /On "beds\.png" \(800 x 600 px, attached /)
})

test('an answer with notes is refused when its item asks something else, closes or changes hands between two pages', async () => {
  for (const [item, reason] of [
    [row('e61'), /asks something else now: nothing was sent/],
    [
      row('e60', {
        question: { eventId: 'e60', decisions: [{ question: ASK }, { question: 'And the fence?' }] }
      }),
      /asks something else now: nothing was sent/
    ],
    [row('e60', { status: 'working' }), /no longer/],
    [row('e60', { owner: { name: 'Weeder' } }), /no longer/]
  ] as const) {
    const events = history(60)
    showsItem(7, item, 'here', events)
    showsPage(7, null, { item: row('e60'), events: events.slice(0, 50), nextCursor: 'e50' })
    await start(row('e60'))
    const refused = await answer(60, notesOn(60))
    assert.ok(!refused.sent)
    assert.match(refused.reason!, reason)
    assert.deepEqual(sentMail(), [])
    assert.deepEqual(await sendings(), [], 'its notes stay as they were')
    await stopWorker(worker)
    worker = undefined
  }
})

test('an answer whose notes need a history that breaks off is not sent, and its notes stay', async () => {
  showsItem(7, row('e120'), 'here', history(120))
  await start(row('e120'))
  answersAs(FAILS)
  const refused = await answer(120, notesOn(120))
  assert.ok(!refused.sent)
  assert.match(refused.reason!, /^Nothing was sent to Garden Builder: only the older part .*Orca is busy.*Try again$/)
  assert.deepEqual(sentMail(), [])
  assert.deepEqual(await sendings(), [])
})

test('a history that Orca ends too soon is not shown, nor told of with notes', async () => {
  showsItem(7, row('e120'), 'here', history(120))
  showsPage(7, null, { item: row('e120', { lastEventId: 'e120' }), events: history(120).slice(0, 50) })
  await start(row('e120'))
  await assert.rejects(show(), /only the older part of its history could be read \(Orca left out its newest events\)/)
  const refused = await answer(120, notesOn(120))
  assert.ok(!refused.sent)
  assert.match(refused.reason!, /^Nothing was sent to Garden Builder: only the older part /)
  assert.deepEqual(sentMail(), [])
})

test('answers to one or all of several questions are not sent, nor kept, when their notes need a history that breaks off', async () => {
  const TWO = [ASK, 'Which fence?']
  const asksTwo = row('e120', {
    question: {
      eventId: 'e120',
      text: TWO.join(' '),
      decisions: TWO.map((question) => ({ question, replies: [{ label: 'Left' }] }))
    }
  })
  showsItem(7, asksTwo, 'here', history(120))
  for (const asked of [TWO.slice(0, 1), TWO]) {
    await start(asksTwo)
    answersAs(FAILS)
    const press = () =>
      worker!.request('item.answer', {
        ...AT,
        asked: 'e120',
        answers: asked.map((question) => ({ question, reply: 'Left' })),
        notes: notesOn(120)
      })
    const refused = await press()
    assert.ok(!refused.sent)
    assert.match(refused.reason!, /^Nothing was sent to Garden Builder: only the older part .*Orca is busy.*Try again$/)
    assert.deepEqual(sentMail(), [])
    assert.deepEqual(await sendings(), [], 'its notes stay as they were')
    const [shown] = (await worker!.request('board.latest')).items
    assert.equal(shown!.yourAnswer, null)
    // it was not taken for given: the same answers go once the history can be read
    answersAs('')
    assert.equal((await press()).sent, true)
    assert.equal(sentMail().length, 1)
    await stopWorker(worker)
    worker = undefined
  }
})

test('an answer without notes, and all that is refused, asks for one page however long the history is', async () => {
  const events = history(120)
  showsItem(7, row('e120'), 'here', events)
  await start(row('e120'))
  const calls = async (press: () => Promise<unknown>) => {
    const before = showCalls().length
    await press()
    return callsSince(before)
  }
  // of another question than the item asks
  assert.equal(await calls(() => answer(1, notesOn(1))), 1)
  assert.equal(await calls(() => answer(120)), 1)
  // the same answer once more
  assert.equal(await calls(() => answer(120, notesOn(120))), 1)
  assert.equal(sentMail().length, 1)
  showsItem(7, row('e120', { status: 'done' }), 'here', events)
  assert.equal(await calls(() => answer(120, notesOn(120))), 1)
  assert.equal(
    await calls(async () => {
      await send(120)
      assert.equal((await over()).state, 'refused')
    }),
    1
  )
  assert.equal(sentMail().length, 1)
})

test('a merge reads no more of its item than its first page', async () => {
  const item = row('e120', {
    question: { eventId: 'e120', text: `Ready to merge: ${PR}`, decisions: [{ question: ASK, replies: [] }] },
    links: [{ kind: 'pr', ref: `${REPO}#42`, pr: { url: PR, title: 'Map', state: 'open' } }]
  })
  showsItem(7, item, 'here', history(120))
  await start(item, {
    gh: `case "$1 $2" in
'pr view') echo '{"baseRefName":"main","headRefOid":"a1b2c3d","isDraft":false,"mergeable":"MERGEABLE","reviewDecision":"","state":"OPEN","statusCheckRollup":[]}' ;;
'run list') echo '[]' ;;
'repo view') echo '{"squashMergeAllowed":true}' ;;
'pr merge') ;;
*) exit 1 ;;
esac`
  })
  await readPrs(worker!)
  answersAs(FAILS)
  const press = { ...AT, asked: 'e120', repo: REPO, pr: 42, head: 'a1b2c3d', base: 'main' }
  assert.equal((await worker!.request('pr.merge', press)).merged, true)
  assert.ok(showCalls().length > 0)
  assert.ok(!showCalls().some((call) => call.includes('--after')))
})
