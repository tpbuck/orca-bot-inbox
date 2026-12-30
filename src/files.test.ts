import { assert, test } from 'orca/testing'
import { filesIn, withFilesNamed } from './files'

const ID = '11111111-2222-4333-8444-555555555555'
const nas = (file: string) => `/home/gardener/.config/orca/agent-session-attachments/${ID}/${file}`
const mac = (file: string) => `/Users/gardener/Library/Application Support/orca/agent-session-attachments/${ID}/${file}`

test('a file a bot attached is named in the text, not given by its path', () => {
  for (const [text, named] of [
    [`Read @${nas('plan.md')} first.`, 'Read plan.md first.'],
    [`Read "@${mac('the plan.md')}", either way.`, 'Read "the plan.md", either way.'],
    [`@${nas('plan.md')}\n@${nas('beds.tar.gz')}`, 'plan.md\nbeds.tar.gz'],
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
