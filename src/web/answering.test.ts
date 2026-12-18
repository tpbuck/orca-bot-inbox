import { assert, test } from 'orca/testing'
import { afterAnswer } from './answering'

test('a sent answer folds its card and reads the board again, so the list goes back to its rows', () => {
  assert.deepEqual(afterAnswer('Cofounder#7', 'Cofounder#7', 'sent'), { expanded: null, readBoard: true })
})

test('a refused answer keeps its card open with the error, to send it again', () => {
  assert.deepEqual(afterAnswer('Cofounder#7', 'Cofounder#7', 'refused'), { expanded: 'Cofounder#7', readBoard: false })
})

test('an answer taken back within its undo delay keeps its card open, to change it', () => {
  assert.deepEqual(afterAnswer('Cofounder#7', 'Cofounder#7', 'undone'), { expanded: 'Cofounder#7', readBoard: false })
})

test('Send now with questions still open folds the card once sent, as the last pick does', () => {
  // Send now and the last pick end the same way: what the card held leaves, and the card folds once sent
  assert.deepEqual(afterAnswer('Cofounder#4', 'Cofounder#4', 'sent'), { expanded: null, readBoard: true })
  assert.deepEqual(afterAnswer('Cofounder#4', 'Cofounder#4', 'refused'), { expanded: 'Cofounder#4', readBoard: false })
})

test('an answer sent from a folded row leaves the card unfolded elsewhere open', () => {
  assert.deepEqual(afterAnswer('Cofounder#9', 'Cofounder#7', 'sent'), { expanded: 'Cofounder#9', readBoard: false })
  assert.deepEqual(afterAnswer(null, 'Cofounder#7', 'sent'), { expanded: null, readBoard: false })
})

test('an answer sent on one computer leaves the card of the same number on the other unfolded', () => {
  assert.deepEqual(afterAnswer('Greenhouse#7', 'Cofounder#7', 'sent'), { expanded: 'Greenhouse#7', readBoard: false })
})

test('a sent answer is announced as staying in the list until its bot reads it', async () => {
  const { t } = await import('../i18n')
  const { inLanguage } = await import('../test-fixtures')
  assert.equal(
    t().panel.quickSent('Pas encore', 'Seed Keeper', 42),
    "« Pas encore » envoyé à Seed Keeper. La carte 42 reste dans la liste jusqu'à ce qu'il la lise."
  )
  await inLanguage('en', () =>
    assert.equal(
      t().panel.quickSent('Not yet', 'Seed Keeper', 42),
      '"Not yet" sent to Seed Keeper. Item 42 stays in the list until Seed Keeper reads it.'
    )
  )
})
