import { assert, test } from 'orca/testing'
import { afterAnswer } from './answering'

test('a sent answer folds its card and reads the board again, so the list goes back to its rows', () => {
  assert.deepEqual(afterAnswer(7, 7, 'sent'), { expanded: null, readBoard: true })
})

test('a refused answer keeps its card open with the error, to send it again', () => {
  assert.deepEqual(afterAnswer(7, 7, 'refused'), { expanded: 7, readBoard: false })
})

test('an answer taken back within its undo delay keeps its card open, to change it', () => {
  assert.deepEqual(afterAnswer(7, 7, 'undone'), { expanded: 7, readBoard: false })
})

test('Send now with questions still open folds the card once sent, as the last pick does', () => {
  // Send now and the last pick end the same way: what the card held leaves, and the card folds once sent
  assert.deepEqual(afterAnswer(4, 4, 'sent'), { expanded: null, readBoard: true })
  assert.deepEqual(afterAnswer(4, 4, 'refused'), { expanded: 4, readBoard: false })
})

test('an answer sent from a folded row leaves the card unfolded elsewhere open', () => {
  assert.deepEqual(afterAnswer(9, 7, 'sent'), { expanded: 9, readBoard: false })
  assert.deepEqual(afterAnswer(null, 7, 'sent'), { expanded: null, readBoard: false })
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
