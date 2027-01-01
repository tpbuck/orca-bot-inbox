// Attached files through the whole worker, on a stand-in `orca` CLI and `ssh` (src/stand-in-worker.ts): one of this
// computer from Orca's folder, one of the NAS from its copies, and nothing a question did not attach.
import { afterEach, assert, test, type TestWorker } from 'orca/testing'
import type { ItemDetail } from './protocol'
import type { PicturePart } from './pictures'
import { attach, listBots, listItems, readThrough, showsItem, startWorker, stopWorker } from './stand-in-worker'

const ID = '11111111-2222-4333-8444-555555555555'
const HERE = 'Gardener'
const THERE = 'Weeder'
const row = (number: number) => ({
  number,
  uid: `uid-${number}`,
  title: 'Bed map',
  createdAt: 1_700_000_000_000,
  lastActivityAt: 1_700_000_000_000,
  links: [],
  status: 'needs_you',
  question: { eventId: 'e1', text: 'Which plan?' }
})
const attaches = (path: string) => [
  { id: 'e1', kind: 'commented', at: 1, actor: { kind: 'bot' }, data: { ask: {}, text: `Which plan?\n\n@"${path}"` } }
]

let worker: TestWorker | undefined
afterEach(async () => {
  await stopWorker(worker)
  worker = undefined
})

test('a file attached here or on the NAS is named with its item and read on its own, by its id alone', async () => {
  listBots([{ name: HERE }, { name: THERE, server: 'NAS' }])
  listItems(HERE, [row(1)])
  listItems(THERE, [row(2)])
  showsItem(1, row(1), 'here', attaches(attach(ID, 'the plan.md', '# Here')))
  showsItem(2, row(2), 'NAS', attaches(`/home/gardener/agent-session-attachments/${ID}/pages.html`))
  // the remote command is the last argument: what is asked for is the answer
  worker = await startWorker({ settings: { language: 'en' }, ssh: 'for last; do :; done; printf %s "$last"' })
  await readThrough(worker)
  for (const [number, bot, server, name, type, text] of [
    [1, HERE, null, 'the plan.md', 'text/markdown', /^# Here$/],
    [
      2,
      THERE,
      'NAS',
      'pages.html',
      'text/html',
      /head -c \d+ '\/volume1\/appdata\/orca-devbox\/question-pictures\/1{8}-.*\/pages\.html'$/
    ]
  ] as const) {
    const at = { number, bot, server }
    const { files }: ItemDetail = await worker.request('item.show', at)
    assert.deepEqual(files, { attached: [{ id: 'e1-f0', name, type, at: 1 }], names: [], on: server })
    const read: PicturePart = await worker.request('item.file', { ...at, id: 'e1-f0', part: 0 })
    assert.equal(read.state, 'read')
    if (read.state === 'read') assert.match(Buffer.from(read.data, 'base64').toString(), text)
    assert.deepEqual(await worker.request('item.file', { ...at, id: 'e2-f0', part: 0 }), {
      state: 'unshown',
      reason: 'missing'
    })
  }
})

test('a page of 25 MB comes whole from the NAS and from here, one byte more is too large', async () => {
  const LIMIT = 25 * 1024 * 1024
  listBots([{ name: HERE }, { name: THERE, server: 'NAS' }])
  listItems(HERE, [row(1), row(3)])
  listItems(THERE, [row(2), row(4)])
  const nas = `/home/gardener/agent-session-attachments/${ID}`
  const more = ID.replace('1', '2')
  showsItem(1, row(1), 'here', attaches(attach(ID, 'fits.html', ' '.repeat(LIMIT))))
  showsItem(3, row(3), 'here', attaches(attach(more, 'over.html', ' '.repeat(LIMIT + 1))))
  showsItem(2, row(2), 'NAS', attaches(`${nas}/fits.html`))
  showsItem(4, row(4), 'NAS', attaches(`${nas}/over.html`))
  worker = await startWorker({
    settings: { language: 'en' },
    ssh: `for last; do :; done; case "$last" in *fits*) head -c ${LIMIT} /dev/zero;; *) head -c ${LIMIT + 1} /dev/zero;; esac`
  })
  await readThrough(worker)
  const read = (number: number, server: string | null, part: number): Promise<PicturePart> =>
    worker!.request('item.file', { number, bot: server ? THERE : HERE, server, id: 'e1-f0', part })
  for (const [fits, over, server] of [
    [1, 3, null],
    [2, 4, 'NAS']
  ] as const) {
    let bytes = 0
    for (let part = 0, parts = 1; part < parts; part++) {
      const one = await read(fits, server, part)
      assert.equal(one.state, 'read', String(server))
      if (one.state !== 'read') return
      parts = one.parts
      bytes += Buffer.from(one.data, 'base64').length
    }
    assert.equal(bytes, LIMIT)
    assert.deepEqual(await read(over, server, 0), { state: 'unshown', reason: 'size' })
  }
})
