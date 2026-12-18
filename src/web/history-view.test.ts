import { assert, test } from 'orca/testing'
import { NOW } from '../test-fixtures'
import { draw, findAll, textOf, withClass, type Drawn } from './drawn'
import { HistoryEvent } from './history-view'

test('a history line draws its URLs as links, and says when it was your own', () => {
  const line = draw(
    HistoryEvent({ event: { at: NOW, who: 'owner', text: 'Merged in https://example.com/pull/4.' }, now: NOW })
  )[0] as Drawn
  assert.equal(line.props.title, 'Merged in https://example.com/pull/4.')
  assert.equal(textOf(findAll([line], withClass('clamp2'))), 'Toi · Merged in https://example.com/pull/4.')
  assert.deepEqual(
    findAll([line], (node) => node.type === 'a').map((link) => link.props.href),
    ['https://example.com/pull/4']
  )
})
