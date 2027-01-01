import { assert, test } from 'orca/testing'
import { MAX_PAGE_BYTES, MAX_TEXT_BYTES, fileType, maxFileBytes, questionFiles, filesIn, withFilesNamed } from './files'

const ID = '11111111-2222-4333-8444-555555555555'
const nas = (file: string) => `/home/gardener/.config/orca/agent-session-attachments/${ID}/${file}`
const mac = (file: string) => `/Users/gardener/Library/Application Support/orca/agent-session-attachments/${ID}/${file}`

test('a file a bot attached is named in the text, not given by its path', () => {
  for (const [text, named] of [
    [`Read @${nas('plan.md')} first.`, 'Read plan.md first.'],
    [`Read "@${mac('the plan.md')}", either way.`, 'Read "the plan.md", either way.'],
    [`@${nas('plan.md')}\n@${nas('beds.tar.gz')}`, 'plan.md\nbeds.tar.gz'],
    [`Both:\n\n@"${mac('the plan.md')}"\n@"${mac('beds.tar.gz')}" now`, 'Both:\n\nthe plan.md\nbeds.tar.gz now'],
    [`See C:\\orca\\agent-session-attachments\\${ID}\\plan.md.`, 'See plan.md.'],
    [`In \`${nas('plan')}\``, 'In `plan`'],
    ['Read /home/gardener/plan.md and a/b.', 'Read /home/gardener/plan.md and a/b.']
  ] as const)
    assert.equal(withFilesNamed(text), named)
})

test('every text of an item is so named, but not where its pictures are', () => {
  const images = [{ path: nas('beds.png'), name: 'beds.png' }]
  assert.deepEqual(
    withFilesNamed({ question: { text: `See @${nas('plan.md')}` }, events: [{ data: { images } }], n: 1 }),
    {
      question: { text: 'See plan.md' },
      events: [{ data: { images } }],
      n: 1
    }
  )
})

test('the files told of are those attached that are no picture, each once, with nothing hidden in the name', () => {
  assert.deepEqual(
    filesIn([`@${nas('plan.md')} @${nas('beds.png')}`, null, `@${nas('plan.md')} @${nas('no\u202etes.txt')}`]),
    ['plan.md', 'notes.txt']
  )
})

test('a long line that looks like the start of a path costs no time', () => {
  const started = Date.now()
  withFilesNamed(`@${nas(`${'a b'.repeat(400)}\u0000`)}`.repeat(40))
  withFilesNamed(
    `${'/a '.repeat(50_000)}${'/agent-session-attachments/'.repeat(5_000)}${'/Library/Application Support'.repeat(5_000)}`
  )
  assert.ok(Date.now() - started < 1_000)
})

const T0 = 1_700_000_000_000
const said = (id: string, seconds: number, text: string, data: Record<string, unknown> = {}, who = 'bot') => ({
  id,
  kind: 'commented',
  at: T0 + seconds * 1000,
  actor: { kind: who },
  data: { text, ...data }
})
const asked = (events: unknown[], status = 'needs_you') =>
  questionFiles({ item: { status, question: { eventId: 'e5' } }, events } as never)

test('the files of a question are those Orca wrote into its comment, quoted or not, each with its type', () => {
  const text = `Which plan?\n\n@"${mac('the plan.md')}"\n@${nas('notes.TXT')}\n@${nas('pages.html')}\n@${nas('beds.pdf')}\n@${nas('beds.png')}`
  assert.deepEqual(asked([said('e5', 0, text, { ask: {} })]), [
    { id: 'e5-f0', name: 'the plan.md', type: 'text/markdown', at: T0, path: mac('the plan.md') },
    { id: 'e5-f1', name: 'notes.TXT', type: 'text/plain', at: T0, path: nas('notes.TXT') },
    { id: 'e5-f2', name: 'pages.html', type: 'text/html', at: T0, path: nas('pages.html') }
  ])
})

test("only the current question's files count, and those of the last one once it is answered", () => {
  const events = [
    said('e1', 0, `Which beds? @${nas('old.md')}`, { ask: {} }),
    said('e2', 200, `@${nas('just-before.md')}`),
    said('e5', 201, 'Which plan?', { ask: {} }),
    said('e6', 202, `@${nas('mine.md')}`, {}, 'owner'),
    said('e7', 400, `@${nas('since.md')}`)
  ]
  assert.deepEqual(
    asked(events).map((file) => file.name),
    ['just-before.md', 'since.md']
  )
  const names = (all: unknown[]) => asked(all, 'in_progress').map((file) => file.name)
  assert.deepEqual(names(events), ['just-before.md', 'since.md'], 'and of the last comment, which the card shows')
  const later = said('e8', 500, 'Planted.')
  assert.deepEqual(names([...events, later]), ['just-before.md'], 'not of one posted after it was over')
  assert.deepEqual(names([said('e1', 0, `@${nas('news.md')}`), later]), [], 'nor of an earlier one that asked nothing')
})

test('a path that is no attachment is no file to open, whatever its text says', () => {
  for (const path of [
    '/etc/hosts.txt',
    '/home/gardener/plan.md',
    `/home/gardener/agent-session-attachments/${ID}/../../plan.md`,
    `/home/gardener/agent-session-attachments/not-an-id/plan.md`,
    `/home/gardener/other-folder/${ID}/plan.md`,
    `agent-session-attachments/${ID}/plan.md`
  ])
    assert.deepEqual(asked([said('e5', 0, `See @"${path}" or @${path}`, { ask: {} })]), [], path)
  assert.deepEqual(asked([said('e5', 0, `See ${nas('plan.md')}`, { ask: {} })]), [], 'only named, not attached')
  assert.deepEqual(asked([{ ...said('e5', 0, ''), data: null }]), [])
})

test('a file attached twice is one to open, and its name hides nothing', () => {
  const text = `@${nas('no\u202etes.txt')} @${nas('no\u202etes.txt')}`
  assert.deepEqual(
    asked([said('e5', 0, text, { ask: {} })]).map((file) => file.name),
    ['notes.txt']
  )
})

test('only Markdown, plain text and web pages open, each to its own size', () => {
  assert.equal(fileType('plan.MD'), 'text/markdown')
  assert.equal(fileType('plan.txt'), 'text/plain')
  assert.equal(fileType('plan.html'), 'text/html')
  for (const name of ['plan.pdf', 'plan.svg', 'plan.html.exe', 'md', 'plan', 'plan.constructor'])
    assert.equal(fileType(name), null, name)
  assert.equal(maxFileBytes('text/markdown'), MAX_TEXT_BYTES)
  assert.equal(maxFileBytes('text/plain'), MAX_TEXT_BYTES)
  assert.equal(maxFileBytes('text/html'), MAX_PAGE_BYTES)
  assert.deepEqual([MAX_TEXT_BYTES, MAX_PAGE_BYTES], [1024 * 1024, 25 * 1024 * 1024])
})

test('a long text of attachment signs costs no time', () => {
  const started = Date.now()
  asked([
    said('e5', 0, `${'@"'.repeat(50_000)}${'@/agent-session-attachments/'.repeat(5_000)}${'@"/a\\"'.repeat(20_000)}`)
  ])
  assert.ok(Date.now() - started < 1_000)
})
