import { assert, test } from 'orca/testing'
import '../test-fixtures'
import { draw, findAll, textOf, withClass } from './drawn'
import { LinkedText, Markdown } from './markdown-view'

const linksIn = (nodes: ReturnType<typeof draw>) =>
  findAll(nodes, (node) => node.type === 'a').map((link) => [textOf([link]), link.props.href])

test('a bot text draws its URLs as links, its closing punctuation left outside', () => {
  const drawn = draw(
    Markdown({ source: 'Mockup: https://example.com/mockup.\n\n- see [the plan](https://example.com/plan)' })
  )
  assert.deepEqual(linksIn(drawn), [
    ['https://example.com/mockup', 'https://example.com/mockup'],
    ['the plan', 'https://example.com/plan']
  ])
  assert.equal(textOf(drawn), 'Mockup: https://example.com/mockup.see the plan')
})

test('a plain line draws its URLs as links and keeps the rest as written', () => {
  const drawn = draw(LinkedText({ text: 'Moved to *review* in https://example.com/pull/3)' }))
  assert.deepEqual(linksIn(drawn), [['https://example.com/pull/3', 'https://example.com/pull/3']])
  assert.equal(textOf(drawn), 'Moved to *review* in https://example.com/pull/3)')
})

test('a click on a link opens it in the browser, never inside the panel', async () => {
  const opened: string[] = []
  const host = globalThis as { orca?: unknown }
  const before = host.orca
  host.orca = { shell: { openExternal: async (url: string) => (opened.push(url), { opened: true }) } }
  try {
    const [link] = findAll(draw(LinkedText({ text: 'See https://example.com/a.' })), (node) => node.type === 'a')
    let prevented = false
    ;(link!.props.onClick as (event: { preventDefault: () => void }) => void)({
      preventDefault: () => (prevented = true)
    })
    assert.deepEqual([opened, prevented], [['https://example.com/a'], true])
  } finally {
    host.orca = before
  }
})

test('a checklist draws a read-only box per step, ticked or not, and the rest of the text as before', () => {
  const drawn = draw(Markdown({ source: 'Plan:\n\n- [x] **Dig.** Turn it.\n- [ ] Sow\n- plain' }))
  const [list] = findAll(drawn, withClass('tasks'))
  assert.equal(list!.type, 'ul')
  const boxes = findAll([list!], (node) => node.type === 'input')
  assert.deepEqual(
    boxes.map((box) => [box.props.type, box.props.checked, box.props.disabled]),
    [
      ['checkbox', true, true],
      ['checkbox', false, true]
    ]
  )
  assert.deepEqual(
    findAll([list!], (node) => node.type === 'li').map((step) => [String(step.props.class), textOf([step])]),
    [
      ['task done', 'Dig. Turn it.'],
      ['task', 'Sow']
    ]
  )
  assert.equal(findAll([list!], (node) => node.type === 'strong').length, 1)
  assert.equal(textOf(drawn), 'Plan:Dig. Turn it.Sowplain')
  assert.equal(findAll(drawn, (node) => node.type === 'ul').length, 2)
})

test('a step partly done is a half-filled box named in progress in words, neither ticked nor plain', () => {
  const drawn = draw(Markdown({ source: '- [~] Build the shed\n- [ ] Sow' }))
  const [doing, todo] = findAll(drawn, (node) => node.type === 'li')
  assert.equal(doing!.props.class, 'task doing')
  assert.equal(textOf([doing!]), 'Build the shed En cours')
  const [box] = findAll([doing!], (node) => node.type === 'input')
  assert.deepEqual([box!.props.checked, box!.props.indeterminate, box!.props.disabled], [false, true, true])
  assert.equal(findAll([todo!], (node) => node.type === 'input')[0]!.props.indeterminate, false)
  assert.equal(textOf([todo!]), 'Sow')
})
