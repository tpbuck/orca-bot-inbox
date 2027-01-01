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
