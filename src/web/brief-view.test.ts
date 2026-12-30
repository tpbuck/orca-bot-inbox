import { assert, test } from 'orca/testing'
import { parseBrief } from '../brief'
import { inLanguage } from '../test-fixtures'
import { BriefFirst, BriefLater, BriefScope, BriefWhy } from './brief-view'
import { draw, findAll, textOf, withClass } from './drawn'

const brief = parseBrief(`## Your decision
Scope: Garden app: Planner

Ship the reminder? The beta ends **Friday**, see https://example.com/beta.

## Risk
**High** from waiting
- If you say yes: a reminder could fire twice.
- If you say no or wait: testers keep watering by hand.
- How we'd notice: the reminder log.
- Undo: revert https://github.com/example/garden/pull/12.

## The situation
Testers forget to water.

The reminder fixes that.

## Evidence and links
- [Pull request 12](https://github.com/example/garden/pull/12): adds the reminder.
- Notes: [local copy](file:///tmp/notes.md), \`https://not.a.link\`
- Run \`npm test\` on the laptop.`)!

test('the risk shows a coloured rating and its four lines as a labelled list', async () => {
  await inLanguage('en', () => {
    const drawn = [...draw(BriefFirst({ brief })), ...draw(BriefLater({ brief }))]
    const [badge] = findAll(drawn, withClass('badge'))
    assert.equal(badge!.props.class, 'badge high')
    assert.equal(textOf([badge!]), 'High')
    assert.equal(textOf(findAll(drawn, withClass('risk-note'))), 'from waiting')
    assert.deepEqual(
      findAll(drawn, (node) => node.type === 'dt').map((node) => textOf([node])),
      ['If you say yes', 'If you say no or wait', "How we'd notice", 'Undo']
    )
    assert.equal(
      textOf(findAll(drawn, (node) => node.type === 'dd').slice(3)),
      'revert https://github.com/example/garden/pull/12.'
    )
    assert.deepEqual(
      findAll(drawn, (node) => node.type === 'h3' || node.type === 'h4').map((node) => textOf([node])),
      ['RiskHigh', 'The situation', 'Evidence and links']
    )
  })
})

test('the situation is plain paragraphs, and the evidence opens only web links', () => {
  const drawn = [...draw(BriefFirst({ brief })), ...draw(BriefLater({ brief }))]
  const situation = findAll(drawn, withClass('brief-situation'))
  assert.deepEqual(
    findAll(situation, (node) => node.type === 'p').map((node) => textOf([node])),
    ['Testers forget to water.', 'The reminder fixes that.']
  )
  const links = findAll(drawn, (node) => node.type === 'a')
  assert.deepEqual(
    links.map((link) => [textOf([link]), link.props.href]),
    [
      ['https://github.com/example/garden/pull/12', 'https://github.com/example/garden/pull/12'],
      ['Pull request 12', 'https://github.com/example/garden/pull/12']
    ]
  )
  assert.equal(typeof links[1]!.props.onClick, 'function')
  const evidence = textOf(findAll(drawn, withClass('brief-evidence')))
  assert.match(evidence, /local copy/)
  assert.match(evidence, /https:\/\/not\.a\.link/)
})

test('a rating that is missing draws no badge, and an empty section is left out', () => {
  const bare = parseBrief('## Your decision\nGo?\n## Risk\nUnsure.\n## The situation\n## Evidence and links\n- E')!
  const drawn = draw(BriefFirst({ brief: bare }))
  assert.equal(findAll(drawn, withClass('badge')).length, 0)
  assert.equal(findAll(drawn, withClass('brief-situation')).length, 0)
  assert.equal(findAll(drawn, withClass('brief-evidence')).length, 1)
})

test('what waits is how we would notice, undo and the evidence; all else is read first', async () => {
  await inLanguage('en', () => {
    const heads = (nodes: ReturnType<typeof draw>) =>
      findAll(nodes, (node) => node.type === 'dt' || node.type === 'h3').map((node) => textOf([node]))
    assert.deepEqual(heads(draw(BriefFirst({ brief }))), [
      'RiskHigh',
      'If you say yes',
      'If you say no or wait',
      'The situation'
    ])
    assert.deepEqual(heads(draw(BriefLater({ brief }))), ["How we'd notice", 'Undo', 'Evidence and links'])
  })
})

test('the decision box carries the scope above the question and the why under the replies', async () => {
  await inLanguage('en', () => {
    assert.equal(textOf(draw(BriefScope({ brief }))), 'Scope: Garden app: Planner')
    const why = draw(BriefWhy({ brief }))
    assert.equal(textOf(why), 'Ship the reminder? The beta ends Friday, see https://example.com/beta.')
    assert.equal(findAll(why, (node) => node.type === 'a')[0]!.props.href, 'https://example.com/beta')
    const none = { ...brief, scope: null, decision: '' }
    assert.deepEqual([draw(BriefScope({ brief: none })), draw(BriefWhy({ brief: none }))], [[], []])
  })
})

test('a URL in the scope is a link', () => {
  const scoped = { ...brief, scope: 'Garden app, https://example.com/garden' }
  assert.deepEqual(
    findAll(draw(BriefScope({ brief: scoped })), (node) => node.type === 'a').map((link) => link.props.href),
    ['https://example.com/garden']
  )
})

test('a table in any section of a brief is drawn as one, in the risk too', () => {
  const table = '| Bed | Sun |\n|---|---|\n| North | none |'
  const brief = parseBrief(
    [
      `## Your decision\nWhy now.\n\n${table}`,
      `## Risk\n**Low** overall\n\n${table}\nRead twice.\n- Undo: see\n${table}`,
      `## The situation\n${table}`,
      `## Evidence and links\n**Beds**\n\n${table}`
    ].join('\n')
  )!
  const tables = (nodes: ReturnType<typeof draw>) =>
    findAll(nodes, (node) => node.type === 'table').map((node) => textOf([node]))
  assert.deepEqual(tables(draw(BriefWhy({ brief }))), ['BedSunNorthnone'])
  const drawn = [...draw(BriefFirst({ brief })), ...draw(BriefLater({ brief }))]
  assert.deepEqual(tables(drawn), Array(4).fill('BedSunNorthnone'))
  assert.equal(textOf(findAll(drawn, withClass('risk-note'))), 'overallBedSunNorthnoneRead twice.')
})
