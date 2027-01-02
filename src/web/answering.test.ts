import { assert, test } from 'orca/testing'
import { afterAnswer, foldsOnAnswer } from './answering'

test('an answer given on a card folds that card, and no other', () => {
  assert.equal(foldsOnAnswer('Cofounder#7', 'Cofounder#7', 'narrow'), true)
  assert.equal(foldsOnAnswer('Cofounder#9', 'Cofounder#7', 'narrow'), false)
  assert.equal(foldsOnAnswer(null, 'Cofounder#7', 'narrow'), false)
  assert.equal(foldsOnAnswer('Cofounder#7', 'Cofounder#7', 'wide'), false, 'at the right it stays')
})

test('an answer given on a card reads the board again once it left, also when the card is open again', () => {
  assert.deepEqual(afterAnswer(null, 'Cofounder#7', true), { readBoard: true })
  assert.deepEqual(afterAnswer('Cofounder#7', 'Cofounder#7', true), { readBoard: true })
  assert.deepEqual(afterAnswer('Cofounder#7', 'Cofounder#7', false), { readBoard: true })
  assert.deepEqual(afterAnswer('Cofounder#9', 'Cofounder#7', true), { readBoard: false }, 'not over another card')
})

test('one sent from a folded row leaves the list and the card open elsewhere as they are', () => {
  assert.deepEqual(afterAnswer('Cofounder#9', 'Cofounder#7', false), { readBoard: false })
  assert.deepEqual(afterAnswer(null, 'Cofounder#7', false), { readBoard: false })
})

test('an answer sent on one computer leaves the card of the same number on the other open', () => {
  assert.equal(foldsOnAnswer('Greenhouse#7', 'Cofounder#7', 'narrow'), false)
  assert.deepEqual(afterAnswer('Greenhouse#7', 'Cofounder#7', true), { readBoard: false })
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
