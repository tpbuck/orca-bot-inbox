// The panel closed while answers were being sent: what was sent is not taken for something still to send.
import { assert, test } from 'orca/testing'
import { ask, inEnglish, openFirst, panel, partly, pickIn, pin, states, three, THREE, words } from './whole-panel'

const SENT: [string, string][] = [
  ['Snap to the grid?', 'Only by the pond'],
  ['Wide paths?', 'No']
]

test(
  'reopened after a slow send, the card says nothing of answers that were sent, and keeps what was not',
  inEnglish(async () => {
    let decisions: typeof THREE = THREE
    let questionId = 'q1'
    let sent = () => {}
    await panel(
      [three()],
      [pin(1)],
      async (on) => {
        const { root, change, type, press, settle, reopen } = on
        await openFirst(on)
        await type('Only by the pond', root.all('.qb')[0]!.all('.own')[0]!)
        await pickIn(on, 1, 'No')
        await press('Send 2 of 3 answers')
        await settle(4_500)
        await openFirst(on)
        assert.match(words(root, '.send-bar')[0]!, /Sending/)
        // picked while the others were on their way: the only one still to send
        await pickIn(on, 2, 'Beans')
        await change([three(partly(SENT))], false)
        await reopen()
        await openFirst(on)
        assert.deepEqual(states(root), ['Sent', 'Sent', 'Picked, not sent'])
        questionId = 'q2'
        decisions = [{ question: 'Who opens the gate?', replies: [] }]
        await change([
          ask(1, {
            questionId,
            question: 'Who opens the gate?',
            quickReply: null,
            yourAnswer: partly(SENT).yourAnswer
          })
        ])
        await settle()
        assert.match(words(root, '.replaced')[0]!, /0 of your 1 answer/)
        assert.ok(!/What you wrote/.test(words(root, '.replaced')[0]!))
        await press('Show the new questions')
        assert.equal(root.all('.own')[0]!.attributes.value ?? '', '')
        sent()
        await settle(200)
      },
      {},
      {},
      { details: () => ({ questionId, decisions }), answersTake: new Promise<void>((done) => (sent = done)) }
    )
  })
)
