// Words left in the field of a question whose answer was a choice picked over them: asked again alone, they are marked
// as written earlier until the person uses, changes or clears them.
import { assert, test } from 'orca/testing'
import { inEnglish, openFirst, panel, pickIn, pin, repliesSent, THREE, three, TWO } from './whole-panel'

test(
  'words a choice was picked over stand marked when their question alone is asked again, until they are changed',
  inEnglish(() => {
    let decisions: typeof THREE | typeof TWO = THREE
    return panel(
      [three()],
      [pin(1)],
      async (on) => {
        await openFirst(on)
        await on.type('Only by the pond')
        await pickIn(on, 0, 'Yes')
        await on.press('Send 1 of 3 answers')
        await on.settle(5_000)
        await openFirst(on)
        assert.deepEqual(repliesSent(on.asked), [['Yes']])
        decisions = TWO.slice(0, 1)
        await on.change([three({ questionId: 'q2', asks: ['Snap to the grid?'], moreQuestions: 0 })])
        await on.settle()
        assert.equal(on.root.all('.qb').length, 0, 'it is the card of one question')
        const field = () => on.root.all('.own')[0]!
        assert.equal(field().attributes.value, 'Only by the pond')
        assert.match(on.root.all('.moved')[0]?.text ?? '', /wrote this for an earlier question/)
        await on.type('Only by the pond, twice', field())
        assert.equal(on.root.all('.moved').length, 0, 'what is changed is theirs again')
      },
      {},
      {},
      { details: () => ({ decisions }) }
    )
  })
)
