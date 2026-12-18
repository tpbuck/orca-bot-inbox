import { assert, test } from 'orca/testing'
import { draw, findAll, textOf } from './drawn'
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
