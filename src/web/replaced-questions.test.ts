// The bot asks something else while an answer to its earlier questions is begun: those stay on the card, each with
// what explains it, or with nothing.
import { assert, test } from 'orca/testing'
import type { ItemDetail } from '../protocol'
import { ask, choice, inEnglish, openBox, openFirst, panel, part, pickIn, pin, REPLIES, words } from './whole-panel'

const ALPHA = { question: 'Alpha?', replies: REPLIES }
const BETA = { question: 'Beta?', replies: REPLIES }
const GAMMA = { question: 'Gamma?', replies: REPLIES }
const DELTA = { question: 'Delta?', replies: REPLIES }
const NEW_GAMMA = { question: 'Gamma, which weeks?', replies: REPLIES }
const picture = (name: string) => ({ id: `p-${name}`, name: `${name}.png` })
/** Each question explained by itself, with a picture of its own. */
const explained = (questionId: string, decisions: (typeof ALPHA)[]): Partial<ItemDetail> => ({
  questionId,
  decisions,
  pictures: decisions.map(({ question }) => picture(question)),
  parts: {
    scope: 'Garden',
    shared: `For all of ${questionId}.`,
    brief: null,
    parts: decisions.map(({ question }) =>
      part({
        situation: `Situation of ${question}`,
        evidence: `Evidence of ${question}`,
        pictures: [picture(question).id]
      })
    )
  }
})
const asking = (questionId: string, decisions: (typeof ALPHA)[]) =>
  ask(1, {
    questionId,
    question: decisions[0]!.question,
    moreQuestions: decisions.length - 1,
    asks: decisions.length > 1 ? decisions.map(({ question }) => question) : [],
    quickReply: null
  })

for (const width of [380, 1585])
  test(
    `an old question keeps its own explanation, pictures and number, or shows none, at ${width} px`,
    inEnglish(async () => {
      let now = explained('q1', [ALPHA, BETA, GAMMA])
      await panel(
        [asking('q1', [ALPHA, BETA, GAMMA])],
        [pin(1)],
        async (on) => {
          const { root, change, press, settle } = on
          await openFirst(on)
          await pickIn(on, 1, 'No')
          await pickIn(on, 2, 'Yes')
          now = explained('q2', [DELTA, ALPHA, NEW_GAMMA, BETA])
          await change([asking('q2', [DELTA, ALPHA, NEW_GAMMA, BETA])])
          await settle()
          assert.match(words(root, '.replaced')[0]!, /asks something else now/)
          const boxAt = (at: number) => words(root, '.qb')[at]!
          assert.match(boxAt(0), /^1 ?Alpha\?.*Situation of Alpha\?/)
          await openBox(on, 1)
          assert.match(boxAt(1), /Beta\?.*Situation of Beta\?/)
          await openBox(on, 2)
          assert.ok(!/Situation|Risk|did not explain|gave no risk/.test(boxAt(2)))
          assert.ok(!/Delta|weeks|For all of q2/.test(words(root, '.detail')[0]!))
          if (width > 1000) {
            const side = words(root, '.of-question')
            assert.match(side[0]!, /^1 ?Alpha\?.*Evidence of Alpha\?/)
            assert.match(side[1]!, /^2 ?Beta\?.*Evidence of Beta\?/)
            assert.ok(!/Delta|weeks/.test(words(root, '.side')[0]!))
          }
          assert.ok(choice(root, 0, 'No'))
          await press('Show the new questions')
          assert.match(words(root, '.qb')[0]!, /Delta\?.*Situation of Delta\?/)
          assert.match(words(root, '.shared')[0]!, /For all of q2/)
        },
        {},
        {},
        { width, details: () => now }
      )
    })
  )

test(
  'an old question is not explained by the one text of the new ones, nor by that of one with the same words twice',
  inEnglish(async () => {
    const twice = [ALPHA, { ...ALPHA, question: 'Alpha? (2)' }, GAMMA]
    for (const [before, next] of [
      [
        [ALPHA, BETA, GAMMA],
        { questionId: 'q2', decisions: [DELTA, ALPHA], explanation: 'Why Delta matters.', pictures: [picture('new')] }
      ],
      [twice, explained('q2', [ALPHA, DELTA])]
    ] as [(typeof ALPHA)[], Partial<ItemDetail>][]) {
      let now = explained('q1', before)
      await panel(
        [asking('q1', before)],
        [pin(1)],
        async (on) => {
          await openFirst(on)
          await pickIn(on, 2, 'Yes')
          now = next
          await on.change([asking('q2', next.decisions!)])
          await on.settle()
          assert.match(words(on.root, '.replaced')[0]!, /asks something else now/)
          assert.ok(!/Why Delta|Situation of/.test(on.root.all('.detail')[0]!.text))
          assert.ok(!/Why Delta|Evidence of|new\.png/.test(words(on.root, '.side')[0]!))
        },
        {},
        {},
        { width: 1585, details: () => now }
      )
    }
  })
)
