import { assert, test } from 'orca/testing'
import type { Board } from '../protocol'
import { inLanguage } from '../test-fixtures'
import { readNotice } from './read-notice'

const at = (hours: number, minutes: number, day = 25) => new Date(2026, 10, day, hours, minutes).getTime()
const NOW = at(17, 10)
const read = (fields: Partial<Board> = {}) => ({ failures: [], unreached: [], loadedAt: NOW, ...fields })
const nas = (fields: Partial<Board['unreached'][number]> = {}) => ({
  server: 'NAS',
  bots: ['Lighthouse', 'Tidewatch'],
  whole: true,
  at: at(17, 3),
  reason: 'timed out after 8 s',
  ...fields
})
const failuresOf = (...away: Board['unreached']) =>
  away.flatMap(({ bots, reason }) => bots.map((bot) => ({ bot, reason })))
const lines = (board: ReturnType<typeof read>) => readNotice(board, NOW)?.lines.map((line) => line.text)

test('a board read in full shows no notice', () => {
  assert.equal(readNotice(read(), NOW), null)
})

test('a computer that does not answer is one quiet line, with the time of what is shown', async () => {
  const board = read({ failures: failuresOf(nas()), unreached: [nas()] })
  await inLanguage('en', () => {
    assert.deepEqual(readNotice(board, NOW), {
      heading: null,
      lines: [{ text: 'NAS not answering, showing 5:03 PM', why: 'timed out after 8 s' }]
    })
    // the day too, once it is another one; nothing when nothing of it was ever read
    assert.deepEqual(lines(read({ unreached: [nas({ at: at(17, 3, 24) })] })), [
      'NAS not answering, showing Tue, Nov 24 5:03 PM'
    ])
    assert.deepEqual(lines(read({ unreached: [nas({ at: null })] })), ['NAS not answering'])
    assert.deepEqual(lines(read({ unreached: [nas({ server: null })] })), [
      'This computer not answering, showing 5:03 PM'
    ])
  })
  assert.deepEqual(lines(board), ['NAS ne répond pas, affichage de 17:03'])
})

test('when only some of its bots do not answer, they share the one line of their computer', async () => {
  const some = nas({ whole: false })
  const one = nas({ whole: false, bots: ['Lighthouse'] })
  await inLanguage('en', () => {
    assert.deepEqual(lines(read({ failures: failuresOf(some), unreached: [some] })), [
      '2 bots on NAS not answering, showing 5:03 PM'
    ])
    assert.deepEqual(lines(read({ failures: failuresOf(one), unreached: [one] })), [
      'Lighthouse not answering, showing 5:03 PM'
    ])
  })
})

test('while bots are read, the board says how old the oldest items still to be read are, or that none were saved', () =>
  inLanguage('en', () => {
    const readAt = { Lighthouse: at(16, 40), Weeder: at(9, 0, 22), Pruner: at(8, 0, 21) }
    assert.deepEqual(lines(read({ reading: ['Lighthouse'], readAt })), ['Saved at 4:40 PM, reading the bots…'])
    assert.deepEqual(lines(read({ reading: ['Lighthouse', 'Weeder'], readAt })), [
      'Saved at Sun, Nov 22 9:00 AM, reading the bots…'
    ])
    assert.deepEqual(lines(read({ reading: ['Lighthouse'] })), ['Reading the items…'])
  }))

test('a bot read in part keeps its own line, with why, under the heading', async () => {
  const failures = [...failuresOf(nas()), { bot: 'Gardener', reason: 'cut at 500 items' }]
  await inLanguage('en', () => {
    const notice = readNotice(read({ failures, unreached: [nas()] }), NOW)!
    assert.equal(notice.heading, 'Some bots could not be read')
    assert.equal(notice.lines[1]!.text, 'Gardener: cut at 500 items')
  })
})
