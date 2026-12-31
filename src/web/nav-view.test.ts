import { assert, test } from 'orca/testing'
import { inLanguage } from '../test-fixtures'
import { draw, findAll, textOf, withClass } from './drawn'
import { ViewSwitch } from './nav-view'

test('Inbox and Requests are one two-part switch, each with its count', async () => {
  await inLanguage('en', () => {
    const picked: string[] = []
    const drawn = draw(ViewSwitch({ tab: 'inbox', inbox: 18, requests: 1, onPick: (tab) => picked.push(tab) }))
    const parts = findAll(drawn, (node) => node.type === 'button')
    assert.deepEqual(
      parts.map((part) => [textOf([part]), part.props['aria-selected']]),
      [
        ['Inbox18', true],
        ['Requests1', false]
      ]
    )
    ;(parts[1]!.props.onClick as () => void)()
    assert.deepEqual(picked, ['requests'])
    // the number says how it adds up: with nothing pinned there is nothing to add
    const says = (pinned: number | null) =>
      findAll(
        draw(ViewSwitch({ tab: 'inbox', inbox: 1, pinned, requests: 1, onPick: () => undefined })),
        withClass('view')
      ).map((part) => [part.props.title, part.props['aria-label']])
    assert.deepEqual(says(0), [
      ['1 needs you: 0 pinned, 1 not pinned', 'Inbox, 1 needs you: 0 pinned, 1 not pinned'],
      [undefined, undefined]
    ])
    assert.equal(says(null)[0]![0], '1 needs you')
    // no count when nothing is there
    const empty = draw(ViewSwitch({ tab: 'requests', inbox: 0, requests: 0, onPick: () => undefined }))
    assert.equal(findAll(empty, withClass('n')).length, 0)
  })
})
