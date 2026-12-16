import { assert, test } from 'orca/testing'
import { parseBrief } from './brief'

// Invented asks in the four-section shape bots write, with the variations seen in practice.
const hashes = `## Your decision
Scope: Garden app: Planner

Ship the watering reminder to the beta group (https://github.com/example/garden/pull/12)? I recommend shipping. The beta ends Friday.

## Risk
Medium.
- If you say yes: a reminder could fire twice. Unlikely.
- If you say no or wait: the beta ends without it.
  Testers keep watering by hand.
- How we'd notice: the reminder log shows doubles within a day.
- Undo: revert the pull request.

## The situation
Testers forget to water.
The reminder fixes that.

## Evidence and links
- https://github.com/example/garden/pull/12 adds the reminder.
- Test run: all green.`

const bold = `**Your decision**

Do you approve the new seed list?

- **Approve, order seeds** (recommended)
- **Wait a week**

Seeds sell out in spring.

**Risk**

**Low.**

- *If you say yes:* we spend 40 dollars.
- *If you say no:* the beds stay empty.
- *How we'd notice:* nothing sprouts.
- *Undo:* return the seeds within 30 days.

**The situation**

The old seeds are three years old.

**Evidence & links:**

- [Seed list](https://example.com/seeds)`

test('a brief with markdown headings splits into its four sections', () => {
  const brief = parseBrief(hashes)!
  assert.equal(brief.scope, 'Garden app: Planner')
  assert.equal(
    brief.decision,
    'Ship the watering reminder to the beta group (https://github.com/example/garden/pull/12)? I recommend shipping. The beta ends Friday.'
  )
  assert.equal(brief.situation, 'Testers forget to water.\nThe reminder fixes that.')
  assert.equal(brief.evidence, '- https://github.com/example/garden/pull/12 adds the reminder.\n- Test run: all green.')
})

test('the risk keeps its rating and its four labelled lines, continuation lines included', () => {
  assert.deepEqual(parseBrief(hashes)!.risk, {
    rating: 'medium',
    note: '',
    lines: [
      { label: 'If you say yes', text: 'a reminder could fire twice. Unlikely.' },
      { label: 'If you say no or wait', text: 'the beta ends without it. Testers keep watering by hand.' },
      { label: "How we'd notice", text: 'the reminder log shows doubles within a day.' },
      { label: 'Undo', text: 'revert the pull request.' }
    ]
  })
})

test('bold headings, a bold rating, italic labels and "&" are read the same way', () => {
  const brief = parseBrief(bold)!
  assert.equal(brief.scope, null)
  assert.equal(brief.risk.rating, 'low')
  assert.deepEqual(
    brief.risk.lines.map((line) => line.label),
    ['If you say yes', 'If you say no', "How we'd notice", 'Undo']
  )
  assert.equal(brief.risk.lines[3]!.text, 'return the seeds within 30 days.')
  assert.equal(brief.situation, 'The old seeds are three years old.')
  assert.equal(brief.evidence, '- [Seed list](https://example.com/seeds)')
})

test('the decision drops the replies and the question it repeats when the ask is known', () => {
  const brief = parseBrief(bold, {
    question: 'Do you approve the new seed list?',
    replies: ['Approve, order seeds', 'Wait a week']
  })!
  assert.equal(brief.decision, 'Seeds sell out in spring.')
  // without the ask, nothing is dropped
  assert.equal(
    parseBrief(bold)!.decision,
    'Do you approve the new seed list?\n\n- **Approve, order seeds** (recommended)\n- **Wait a week**\n\nSeeds sell out in spring.'
  )
})

test('ratings in other spellings, a note after the rating, and the rating on the heading', () => {
  const brief = (risk: string) =>
    parseBrief(`# Your decision\nGo?\n${risk}\n- Undo: none.\n# The situation\nS.\n# Evidence and links\n- E.`)!
  assert.equal(brief('## Risk\n**High** from waiting; running the check is very low risk').risk.rating, 'high')
  assert.equal(
    brief('## Risk\n**High** from waiting; running the check is very low risk').risk.note,
    'from waiting; running the check is very low risk'
  )
  assert.equal(brief('### RISK: medium').risk.rating, 'medium')
  assert.equal(brief('**Risk:** Low').risk.rating, 'low')
  assert.equal(brief('## Risk\nNot rated yet.').risk.rating, null)
  assert.equal(brief('## Risk\nNot rated yet.').risk.note, 'Not rated yet.')
  assert.deepEqual(brief('## risk\n- **Undo**: nothing to undo').risk.lines, [
    { label: 'Undo', text: 'nothing to undo' },
    { label: 'Undo', text: 'none.' }
  ])
})

test('text before the first section stays with the decision; a heading may carry the decision', () => {
  const brief = parseBrief(
    'Quick one.\n\n**Your decision:** Rename the shed?\n\n## Risk\nLow.\n\n## The situation\nS.\n\n## Evidence and links\nNone.'
  )!
  assert.equal(brief.decision, 'Quick one.\n\nRename the shed?')
})

test('text without the four sections is not a brief', () => {
  assert.equal(parseBrief('Just a note about the garden.'), null)
  assert.equal(parseBrief('## Your decision\nGo?\n\n## Risk\nLow.\n\n## The situation\nS.'), null)
  assert.equal(parseBrief(''), null)
  // a bold line that only starts like a section is not one
  assert.equal(
    parseBrief('**Your decision is due** soon\n## Risk\nLow\n## The situation\nS\n## Evidence and links\nE'),
    null
  )
})

test('long runs of spaces, marks or blank lines are read in linear time', () => {
  const long = 50_000
  const started = performance.now()
  for (const filler of [' ', '*', '_', '\n', '#']) {
    const run = filler.repeat(long)
    parseBrief(
      `## Your decision\nScope:${run}x\n${run}?\n## Risk\nIf you say no${run}\n**${run}\n${run}low${run}\n## The situation\n${run}\n## Evidence and links\n# ${run}x`
    )
  }
  assert.ok(performance.now() - started < 1000, `took ${Math.round(performance.now() - started)} ms`)
})
