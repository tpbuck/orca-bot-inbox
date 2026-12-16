import { assert, test } from 'orca/testing'
import { parseBrief } from '../brief'
import { inLanguage } from '../test-fixtures'
import { BriefScope, BriefSections, BriefWhy } from './brief-view'

// What a component draws, its own components drawn too: no DOM needed for these stateless views.
type Drawn = { type: string; props: Record<string, unknown>; children: (Drawn | string)[] }
type Node = { type: unknown; props: Record<string, unknown> & { children?: unknown } } | string | number | null

function draw(node: unknown): (Drawn | string)[] {
  if (node === null || node === undefined || typeof node === 'boolean') return []
  if (Array.isArray(node)) return node.flatMap(draw)
  if (typeof node === 'string' || typeof node === 'number') return [String(node)]
  const { type, props } = node as Exclude<Node, string | number | null>
  if (typeof type === 'function') return draw(type(props))
  return [{ type: String(type), props, children: draw(props.children) }]
}
const textOf = (nodes: (Drawn | string)[]): string =>
  nodes.map((node) => (typeof node === 'string' ? node : textOf(node.children))).join('')
const findAll = (nodes: (Drawn | string)[], match: (node: Drawn) => boolean): Drawn[] =>
  nodes.flatMap((node) =>
    typeof node === 'string' ? [] : [...(match(node) ? [node] : []), ...findAll(node.children, match)]
  )
const withClass = (name: string) => (node: Drawn) =>
  String(node.props.class ?? '')
    .split(' ')
    .includes(name)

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
    const drawn = draw(BriefSections({ brief }))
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
  const drawn = draw(BriefSections({ brief }))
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
  const drawn = draw(BriefSections({ brief: bare }))
  assert.equal(findAll(drawn, withClass('badge')).length, 0)
  assert.equal(findAll(drawn, withClass('brief-situation')).length, 0)
  assert.equal(findAll(drawn, withClass('brief-evidence')).length, 1)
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
