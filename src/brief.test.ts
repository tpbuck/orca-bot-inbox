import { assert, test } from 'orca/testing'
import { briefParts, parseBrief } from './brief'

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

test('a decision with nothing but its scope line says so, and one that only repeats the ask does not', () => {
  const ask = { question: 'Merge the trays?', replies: ['I merged it'] }
  const read = (decision: string) =>
    parseBrief(
      `## Your decision\n${decision}\n## Risk\nLow\n## The situation\nDry.\n## Evidence and links\n- A log`,
      ask
    )!
  for (const nothing of ['', 'Scope: Garden', '\n  \n**Scope:** Garden\n\n'])
    assert.equal(read(nothing).saysNothing, true)
  for (const said of [ask.question, '- I merged it', 'No.', '---', 'Scope: Garden\nScope: Shed'])
    assert.equal(read(said).saysNothing, undefined, said)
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

const withRisk = (risk: string, rest = '# The situation\nDry beds.\n# Evidence and links\n- A log.') =>
  parseBrief(`# Your decision\nGo?\n# Risk\n${risk}\n${rest}`)!

test('a word in the middle of a sentence is no rating, and a sentence that rates keeps its words', () => {
  for (const sentence of [
    'High water could flood the low beds.',
    'It could be a very low harvest.',
    'Low-lying beds flood.'
  ])
    assert.deepEqual(withRisk(sentence).risk, { rating: null, note: sentence, lines: [] })
  assert.deepEqual(withRisk('The risk is low, since the tap has a valve.').risk, {
    rating: 'low',
    note: 'The risk is low, since the tap has a valve.',
    lines: []
  })
  assert.equal(withRisk('Rating: **Medium**').risk.rating, 'medium')
})

test('a line under a label of the bot’s own stands by itself, never in the text of the line before it', () => {
  const { lines } = withRisk(
    'Low.\n- Undo: turn it off.\n- **If nobody decides:** the beds dry out.\n  By Friday.'
  ).risk
  assert.deepEqual(lines, [
    { label: 'Undo', text: 'turn it off.' },
    { label: 'If nobody decides', text: 'the beds dry out. By Friday.' }
  ])
})

const ALL =
  '**Low**\n- If you say yes: it waters.\n- If you say no or wait: it does not.\n- How we’d notice: wet soil.\n- Undo: turn it off.'
const labels = (lines: { label: string }[]) => lines.map((line) => line.label)

test('what is read before deciding comes first: the rating, yes and no, the situation; the rest can wait', () => {
  const parts = briefParts(withRisk(ALL))
  assert.deepEqual(labels(parts.first.lines), ['If you say yes', 'If you say no or wait'])
  assert.deepEqual([parts.first.rating, parts.first.situation, parts.first.evidence], ['low', 'Dry beds.', ''])
  assert.deepEqual(labels(parts.later.lines), ['How we’d notice', 'Undo'])
  assert.equal(parts.later.evidence, '- A log.')
})

test('a line the format does not know is read first too', () => {
  const parts = briefParts(withRisk(`${ALL}\n- **If nobody decides:** they dry out.`))
  assert.deepEqual(labels(parts.first.lines), ['If you say yes', 'If you say no or wait', 'If nobody decides'])
})

test('with the rating, yes, no or the situation missing or worded otherwise, the whole brief is read first', () => {
  const odd = [
    withRisk(ALL.replace('**Low**', 'Hard to say.')),
    withRisk(ALL.replace('If you say yes', 'Should you agree')),
    withRisk(ALL.replace('If you say no or wait', 'Otherwise')),
    withRisk(ALL, '# The situation\n# Evidence and links\n- A log.')
  ]
  for (const brief of odd) {
    const { first, later } = briefParts(brief)
    assert.deepEqual(first.lines, brief.risk.lines)
    assert.equal(first.evidence, '- A log.')
    assert.deepEqual(later, { lines: [], evidence: '' })
  }
})

test('nothing a brief says is lost between the parts', () => {
  const text = `${ALL}\nBeside that:\n## Costs\nTwo dollars a day.`
  const { first, later } = briefParts(withRisk(text))
  const said = JSON.stringify([first, later])
  for (const word of [
    'waters',
    'does not',
    'wet soil',
    'turn it off',
    'Beside that',
    'Costs',
    'Two dollars',
    'Dry beds',
    'A log'
  ])
    assert.ok(said.includes(word), word)
})

const RISKY = '**Low**\n- If you say yes: it waters.\n- If you say no: it does not.\n- Undo: one press.'
const inFull = (risk: string, evidence = '- E.') =>
  briefParts(
    parseBrief(`# Your decision\nGo?\n# Risk\n${risk}\n# The situation\nS.\n# Evidence and links\n${evidence}`)!
  )

test('a line of the bot’s own after what can wait is read first, not hidden with it', () => {
  for (const own of [
    'If you wait: the beds dry out.',
    '- If you wait: the beds dry out.',
    '\nThis deletes the old rows.',
    '- This deletes the old rows.'
  ]) {
    const { first, later } = inFull(`${RISKY}\n${own}`)
    assert.match(first.lines.map((line) => `${line.label} ${line.text}`).join('\n'), /dry out|deletes/, own)
    assert.deepEqual(later.lines, [{ label: 'Undo', text: 'one press.' }], own)
  }
  const { later } = inFull(`${RISKY}\n  Then wait a minute.\n  - And look.`)
  assert.deepEqual(later.lines, [{ label: 'Undo', text: 'one press. Then wait a minute. And look.' }])
})

test('a section of the bot’s own after the evidence is read first, a part of the evidence is not', () => {
  const { first, later } = inFull(RISKY, '- E.\n## Logs\nL.\n# If nobody answers\nIt closes on Friday.')
  assert.match(first.situation, /S\.\n+# If nobody answers\nIt closes on Friday\./)
  assert.equal(later.evidence, '- E.\n## Logs\nL.')
})

test('the question said again is dropped only when it adds nothing', () => {
  const said = (line: string) =>
    parseBrief(`# Your decision\n${line}\n\nW.\n# Risk\nLow\n# The situation\nS.\n# Evidence and links\nE.`, {
      question: 'Merge the planner PR?',
      replies: []
    })!.decision
  assert.equal(said('Do you want me to merge the planner PR now?'), 'W.')
  assert.match(said('Should we merge the planner PR today, even though it deletes all old rows?'), /deletes/)
})

test('the evidence stays the evidence, whether its heading is bare words or has text after it on its line', () => {
  for (const [heading, first] of [
    ['Evidence and links', ''],
    ['**Evidence and links** the log', 'the log\n'],
    ['**Evidence and links:** the log', 'the log\n']
  ] as const) {
    const brief = parseBrief(
      `Your decision\nGo?\n\nRisk\nLow\n\nThe situation\nDry beds.\n\n${heading}\n- A log.\n\nIt has two pages.\n\n**Next steps**\nPlant.`
    )!
    assert.equal(brief.evidence, `${first}- A log.\n\nIt has two pages.`, heading)
    assert.equal(brief.situation, 'Dry beds.\n\n**Next steps**\nPlant.', heading)
  }
})
