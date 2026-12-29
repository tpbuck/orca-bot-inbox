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
