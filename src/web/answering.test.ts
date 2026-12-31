import { assert, test } from 'orca/testing'
import { afterAnswer } from './answering'

test('a sent answer reads the board again when its card was open, so the list goes back to its rows', () => {
  assert.deepEqual(afterAnswer(['Cofounder#7'], 'Cofounder#7'), { readBoard: true })
  assert.deepEqual(afterAnswer(['Cofounder#9', 'Cofounder#7'], 'Cofounder#7'), { readBoard: true })
})

test('one sent from a folded row leaves the list and the cards open elsewhere as they are', () => {
  assert.deepEqual(afterAnswer(['Cofounder#9'], 'Cofounder#7'), { readBoard: false })
  assert.deepEqual(afterAnswer([], 'Cofounder#7'), { readBoard: false })
})

test('an answer sent on one computer leaves the card of the same number on the other open', () => {
  assert.deepEqual(afterAnswer(['Greenhouse#7'], 'Cofounder#7'), { readBoard: false })
})

test('a sent answer is announced as staying in the list until its bot reads it', async () => {
  const { t } = await import('../i18n')
  const { inLanguage } = await import('../test-fixtures')
  assert.equal(
    t().told.sent('Pas encore', '42, Trier les graines', 'Seed Keeper'),
    "« Pas encore » pour 42, Trier les graines, envoyé à Seed Keeper. La carte reste dans la liste jusqu'à ce qu'il la lise."
  )
  await inLanguage('en', () =>
    assert.equal(
      t().told.sent('Not yet', '42, Sort the seeds', 'Seed Keeper'),
      '"Not yet" to 42, Sort the seeds, was sent to Seed Keeper. It stays in the list until Seed Keeper reads it.'
    )
  )
})
