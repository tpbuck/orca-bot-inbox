import { assert, test } from 'orca/testing'
import { questionParts } from './question-parts'
import { toBotItem } from './items'
import { toItemDetail } from './detail'

const COMMENT = `## Your decision
Scope: Garden: open day

The open day is on March 20.

## Question 1: May I close the east path each evening?

### The situation
The path is dark after five.

### Risk
Low. You can lift it at any time.
- If you say yes: the path shuts at dusk.
- If you say no or wait: a dark path.
- How we'd notice: the gate log.
- Undo: press Lift.

### Evidence
Pictures: gate-sign.png, pond-end-sign.png
- [Lamp survey](https://example.com/survey)

## Question 2: Paper signs or painted boards?

### The situation
Four signs are needed.

### Risk
Medium. Boards are made to order.
- If you say yes: 180 euros.
- If you say no or wait: 12 euros.

### Evidence
Files: plan.html
- [Offer](https://example.com/offer)`
const PICTURES = [
  { id: 'e1-0', name: 'gate-sign.png' },
  { id: 'e1-1', name: 'pond-end-sign.png' },
  { id: 'e1-2', name: 'map.png' }
]
const FILES = [{ id: 'e1-f0', name: 'plan.html', type: 'text/html' as const }]
const read = (text: string, count = 2, pictures = PICTURES) => questionParts(text, count, pictures, FILES)
const split = (text: string, pictures = PICTURES) => {
  const found = read(text, 2, pictures)
  assert.ok(found && found !== 'misnumbered')
  return { ...found, parts: found.parts.map((part) => part!) }
}

test('a comment that explains each question is read question by question, each with its own risk', () => {
  const found = split(COMMENT)
  assert.equal(found.scope, 'Garden: open day')
  assert.equal(found.shared, 'The open day is on March 20.')
  assert.deepEqual(
    found.parts.map((part) => [part.situation, part.risk?.rating, part.risk?.lines.map((line) => line.label)]),
    [
      ['The path is dark after five.', 'low', ['If you say yes', 'If you say no or wait', "How we'd notice", 'Undo']],
      ['Four signs are needed.', 'medium', ['If you say yes', 'If you say no or wait']]
    ]
  )
})

test('the pictures and files a question names are its own, and the lines that name them are not read out', () => {
  const [first, second] = split(COMMENT).parts
  assert.deepEqual([first!.pictures, first!.files], [['e1-0', 'e1-1'], []])
  assert.deepEqual([second!.pictures, second!.files], [[], ['e1-f0']])
  assert.equal(first!.evidence, '- [Lamp survey](https://example.com/survey)')
  assert.equal(second!.evidence, '- [Offer](https://example.com/offer)')
})

test('a name no picture has, or two have, stays in the text and gives the question no picture', () => {
  const twice = [...PICTURES, { id: 'e2-0', name: 'gate-sign.png' }]
  const first = split(COMMENT, twice).parts[0]!
  assert.deepEqual(first.pictures, ['e1-1'])
  assert.match(first.evidence, /^Pictures: gate-sign\.png\n/)
  assert.match(split(COMMENT, []).parts[0]!.evidence, /^Pictures: gate-sign\.png, pond-end-sign\.png\n/)
})

test('the number says which question a part explains, in whatever order they are written', () => {
  const swapped = COMMENT.replace('## Question 1:', '## Question X:')
    .replace('## Question 2:', '## Question 1:')
    .replace('## Question X:', '## Question 2:')
  assert.deepEqual(
    split(swapped).parts.map((part) => part.risk?.rating),
    ['medium', 'low']
  )
})

test('a number missing, double or too high: the comment is not split', () => {
  const second = '## Question 2:'
  for (const heading of ['## Question 3:', '## Question 1:', '## Another one:', '## Question 0:'])
    assert.equal(read(COMMENT.replace(second, heading)), 'misnumbered', heading)
  assert.equal(read(COMMENT, 3), 'misnumbered')
  assert.equal(read('## Your decision\nGo?\n## Risk\nLow'), null, 'no question has a heading of its own')
  assert.equal(read(COMMENT, 1), null, 'one question is read as before')
})

test('what a question lacks is told as missing, never taken from another', () => {
  const bare = COMMENT.replace(/### The situation\nFour signs are needed\.\n\n### Risk\nMedium[^]*?12 euros\.\n/, '')
  const second = split(bare).parts[1]!
  assert.deepEqual([second.situation, second.risk], ['', null])
  assert.match(second.evidence, /Offer/)
})

test('headings may be bold lines, "Evidence and links" too, and words under none of them are kept', () => {
  const bold = `Shared.

**Question 1: Path?**
Because of the crew.
**The situation**
Dark.
**Risk:** Low
**Evidence and links**
- A log
### If nobody answers
It stays open.

**Question 2: Signs?**
**The situation**
Wet.
\`\`\`
## Question 3: not a heading
\`\`\`
**Risk:** High`
  const { shared, parts } = split(bold)
  assert.equal(shared, 'Shared.')
  assert.deepEqual(
    [parts[0]!.intro, parts[0]!.situation, parts[0]!.risk?.rating, parts[0]!.evidence],
    ['Because of the crew.', 'Dark.\n### If nobody answers\nIt stays open.', 'low', '- A log']
  )
  assert.match(parts[1]!.situation, /Question 3: not a heading/)
  assert.equal(parts[1]!.risk?.rating, 'high')
})

const decisions = [
  { question: 'May I close the east path each evening?', replies: [{ label: 'Yes', recommended: true }] },
  { question: 'Paper signs or painted boards?', replies: [{ label: 'Paper' }] }
]
const shown = (text: string, asks: unknown[] = decisions) =>
  toItemDetail({
    item: { status: 'needs_you', question: { eventId: 'e1', text, decisions: asks as never } },
    events: [
      {
        id: 'e1',
        kind: 'commented',
        at: 1,
        actor: { kind: 'bot' },
        data: { ask: {}, text, images: [{ path: '/x/gate-sign.png', name: 'gate-sign.png' }] }
      }
    ]
  })

test('the card gets a part for each question, or the whole comment as written when they cannot be told apart', () => {
  const detail = shown(COMMENT)
  assert.equal(detail.brief, null)
  assert.deepEqual(
    detail.parts?.parts.map((part) => part?.pictures),
    [['e1-0'], []]
  )
  const wrong = shown(COMMENT.replaceAll('### Evidence', '### Evidence and links').replace('Question 2', 'Question 4'))
  assert.deepEqual([wrong.brief, wrong.parts], [null, null])
  assert.match(wrong.explanation!, /Question 4/)
  const single = shown(COMMENT, [decisions[0]])
  assert.equal(single.parts, null)
})

test('the topic is read off the scope line of such a comment too', () => {
  const row = (text: string) =>
    toBotItem('Garden Builder', {
      number: 1,
      status: 'needs_you',
      title: 'Open day',
      question: { eventId: 'e1', text, decisions }
    })?.scope
  assert.equal(row(COMMENT), 'Garden: open day')
  assert.equal(row(COMMENT.replace('Question 2', 'Question 4')), 'Garden: open day')
})

const FOR_ALL = `## Risk
High. The open day is near.
- If you say yes: all of it starts today.
- If you say no or wait: nothing starts.
- Undo: stop the crew.

## The situation
The crew waits for both answers.

## Evidence and links
- [Plan](https://example.com/plan)`

test('one risk, situation and evidence after the questions hold for all of them, and are read once', () => {
  for (const heading of [
    (text: string) => `**${text}**`,
    (text: string) => `### ${text}`,
    (text: string) => `## ${text}`
  ]) {
    const { scope, shared, brief, parts } = split(
      `## Your decision\nScope: Garden\n\nBy Friday.\n\n${heading('Question 1: Path?')}\nWhy the path.\n\n` +
        `${heading('Question 2: Signs?')}\nWhy the signs.\n\n${FOR_ALL}`
    )
    assert.deepEqual([scope, shared, brief?.scope, brief?.decision], ['Garden', '', null, 'By Friday.'])
    assert.deepEqual([brief?.risk.rating, brief?.situation], ['high', 'The crew waits for both answers.'])
    assert.deepEqual(
      parts.map((part) => [part.intro, part.situation, part.risk, part.evidence]),
      [
        ['Why the path.', '', null, ''],
        ['Why the signs.', '', null, '']
      ]
    )
  }
})

test('a part for all after questions explained one by one is no part of the last one', () => {
  const both = split(`${COMMENT}\n\n${FOR_ALL}`)
  assert.deepEqual([both.parts[1]!.risk?.rating, both.brief?.risk.rating], ['medium', 'high'])
  assert.ok(!/crew waits|example\.com\/plan/.test(JSON.stringify(both.parts[1])))
  const some = split(`${COMMENT}\n\n## Risk\nHigh. For all.\n\n## What I did\nPainted.`)
  assert.equal(some.brief, null)
  assert.match(some.shared, /^The open day is on March 20\.\n\n## Risk\nHigh\. For all\.\n\n## What I did\nPainted\.$/)
  assert.equal(some.parts[1]!.risk?.rating, 'medium')
})

test('sections as high as the headings of the questions stay with each, up to one the last question has already', () => {
  const flat = COMMENT.replaceAll('### ', '## ')
  assert.deepEqual(split(flat), split(COMMENT))
  const more = split(`${flat}\n\n${FOR_ALL}`)
  assert.deepEqual([more.parts[1]!.risk?.rating, more.brief?.risk.rating], ['medium', 'high'])
})
