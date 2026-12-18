import { assert, test } from 'orca/testing'
import type { Board } from '../protocol'
import { inLanguage } from '../test-fixtures'
import { readNotice } from './read-notice'

const read = (failures: Board['failures'], unreached: Board['unreached'] = []) => ({ failures, unreached })

test('a board read in full shows no notice', () => {
  assert.equal(readNotice(read([])), null)
})

test('a computer none of whose bots could be read is one plain line, with the reason', async () => {
  const board = read(
    [
      { bot: 'Lighthouse', reason: 'Orca server NAS is busy.' },
      { bot: 'Tidewatch', reason: 'Orca server NAS is busy.' }
    ],
    [{ server: 'NAS', bots: ['Lighthouse', 'Tidewatch'], reason: 'Orca server NAS is busy.' }]
  )
  await inLanguage('en', () =>
    assert.deepEqual(readNotice(board), {
      heading: null,
      lines: [
        "Couldn't reach NAS: Orca server NAS is busy. Showing what was read before; trying again at the next refresh."
      ]
    })
  )
  assert.deepEqual(readNotice(read(board.failures, [{ ...board.unreached[0]!, server: null }]))?.lines, [
    'Impossible de joindre cet ordinateur : Orca server NAS is busy. Affichage de la dernière lecture ; nouvel essai au prochain rafraîchissement.'
  ])
})

test('a bot that fails alone keeps its own line, with its reason, under the heading', async () => {
  const board = read(
    [
      { bot: 'Lighthouse', reason: 'busy' },
      { bot: 'Tidewatch', reason: 'busy' },
      { bot: 'Gardener', reason: 'timed out after 20 s' }
    ],
    [{ server: 'NAS', bots: ['Lighthouse', 'Tidewatch'], reason: 'busy' }]
  )
  await inLanguage('en', () =>
    assert.deepEqual(readNotice(board), {
      heading: 'Some bots could not be read',
      lines: [
        "Couldn't reach NAS: busy. Showing what was read before; trying again at the next refresh.",
        'Gardener: timed out after 20 s'
      ]
    })
  )
})
