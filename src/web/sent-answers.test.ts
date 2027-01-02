// What counts as sent is what left: every way an answer can be made up, with what is kept of it once it was sent, on
// the same questions and once the bot asks the others again.
import { assert, test } from 'orca/testing'
import type { Board, ItemDetail } from '../protocol'
import { item, NOW } from '../test-fixtures'
import { draftOn, leftAfter, repliesIn, startDraft, stillWanted, unsentIn, type Draft } from './drafts'
import { inEnglish, openBox, openFirst, panel, partly, pickIn, pin, states, three, THREE, words } from './whole-panel'

const choices = (...labels: string[]) => labels.map((label, at) => ({ label, recommended: !at }))
const ALPHA = { question: 'Alpha?', replies: choices('Yes', 'No') }
const SEEDS = { question: 'Seeds?', replies: choices('Beans', 'Kale'), several: true as const }
const BETA = { question: 'Beta?', replies: choices('Green', 'Blue') }
const GAMMA = { question: 'Gamma?', replies: choices('Mon', 'Tue') }

type Row = {
  how: string
  ask: ItemDetail['decisions'][number]
  /** What the box holds, by the question's name. */
  box: Partial<Draft>
  sent: string
  /** The words left in the box, which are no answer; none by default. */
  words?: string
  /** What is still to send there, when it was changed since. */
  unsent?: string
}
const ROWS: Row[] = [
  { how: 'a choice', ask: ALPHA, box: { held: { 'Alpha?': 'No' } }, sent: 'No' },
  { how: 'own words', ask: ALPHA, box: { typed: { 'Alpha?': ' My words ' } }, sent: 'My words' },
  {
    how: 'own words kept as the answer',
    ask: ALPHA,
    box: { held: { 'Alpha?': 'My words' }, typed: { 'Alpha?': 'My words' } },
    sent: 'My words'
  },
  {
    how: 'a choice over words',
    ask: ALPHA,
    box: { held: { 'Alpha?': 'No' }, typed: { 'Alpha?': 'My words' } },
    sent: 'No',
    words: 'My words'
  },
  {
    how: 'a choice over words of an earlier question',
    ask: ALPHA,
    box: { held: { 'Alpha?': 'No' }, typed: { 'Alpha?': 'My words' }, moved: 'Alpha?' },
    sent: 'No',
    words: 'My words'
  },
  { how: 'several picked', ask: SEEDS, box: { picked: { 'Seeds?': ['Kale', 'Beans'] } }, sent: 'Beans, Kale' },
  {
    how: 'several picked and words',
    ask: SEEDS,
    box: { picked: { 'Seeds?': ['Beans'] }, typed: { 'Seeds?': 'and chard' } },
    sent: 'Beans, and chard'
  },
  {
    how: 'several picked beside words of an earlier question',
    ask: SEEDS,
    box: { picked: { 'Seeds?': ['Beans'] }, typed: { 'Seeds?': 'My words' }, moved: 'Seeds?' },
    sent: 'Beans',
    words: 'My words'
  },
  {
    how: 'several kept as one answer',
    ask: SEEDS,
    box: { held: { 'Seeds?': 'Beans, and chard' }, typed: { 'Seeds?': 'and chard' } },
    sent: 'Beans, and chard'
  },
  {
    how: 'words, then a choice made since',
    ask: ALPHA,
    box: { held: { 'Alpha?': 'No' }, typed: { 'Alpha?': 'My words' } },
    sent: 'My words',
    unsent: 'No'
  },
  {
    how: 'several picked, one more since',
    ask: SEEDS,
    box: { picked: { 'Seeds?': ['Beans', 'Kale'] }, typed: { 'Seeds?': 'and chard' } },
    sent: 'Beans, and chard',
    unsent: 'Beans, Kale, and chard'
  }
]

const wordsIn = (draft: Draft | null) => Object.values(draft?.typed ?? {}).filter((one) => one.trim())
for (const { how, ask, box, sent, words: kept, unsent } of ROWS)
  test(`sent: ${how}: nothing of it is still to send${kept ? ', and the unused words stay words' : ''}`, () => {
    const name = ask.question
    const asks = [ask, BETA, GAMMA]
    const draft: Draft = { ...startDraft('q1', asks, NOW), ...box }
    const answers = [{ question: name, reply: sent }]
    if (unsent === undefined) assert.deepEqual(repliesIn(draft, asks), answers, 'what leaves')
    const yourAnswer = { at: NOW, asked: 'q1', answers, noReply: false }
    const on = (questionId: string, fields = {}) =>
      ({ items: [item({ number: 7, questionId, yourAnswer, ...fields })], failures: [] }) as unknown as Board
    const part = { answered: 1, of: 3, open: ['Beta?', 'Gamma?'] }
    const lefts = {
      'as the panel hears it left': leftAfter(draft, answers, NOW),
      'as the board says so': stillWanted({ 'Cofounder#7': draft }, on('q1', { part }))['Cofounder#7'] ?? null,
      'as it opens after the bot went on': stillWanted({ 'Cofounder#7': draft }, on('q2'))['Cofounder#7'] ?? null
    }
    for (const [when, left] of Object.entries(lefts)) {
      const still = unsent === undefined ? [] : [{ question: name, reply: unsent }]
      assert.deepEqual(left ? repliesIn(left, asks) : [], still, when)
      assert.deepEqual(left ? unsentIn(left, asks, answers) : [], still, when)
      if (unsent !== undefined) continue
      assert.deepEqual(wordsIn(left), kept ? [kept] : [], when)
      assert.equal(left?.typed[name], kept, when)
      // the others asked again: nothing holds the old questions, and the words go on unsent
      for (const decisions of [[BETA, GAMMA], [BETA], [GAMMA, ask]]) {
        const next = draftOn(left ?? undefined, { questionId: 'q2', decisions }, NOW)
        assert.equal(next.replaced, false, when)
        assert.deepEqual(repliesIn(next.draft, decisions), [], when)
        assert.deepEqual(wordsIn(next.draft), kept ? [kept] : [], when)
      }
    }
  })

test('unused words go to a question nothing was said to, and take no answer from another', () => {
  const asks = [ALPHA, BETA, GAMMA]
  const draft: Draft = {
    ...startDraft('q1', asks, NOW),
    held: { 'Alpha?': 'No' },
    typed: { 'Alpha?': 'My words', 'Beta?': 'Teal' }
  }
  const left = leftAfter(draft, [{ question: 'Alpha?', reply: 'No' }], NOW)!
  const next = draftOn(left, { questionId: 'q2', decisions: [BETA, GAMMA] }, NOW)
  assert.equal(next.replaced, false)
  assert.deepEqual(repliesIn(next.draft, next.asks), [{ question: 'Beta?', reply: 'Teal' }])
  assert.equal(next.draft.typed['Gamma?'], 'My words')
  // those that came to a question before stay unused too, when others follow
  const both: Draft = { ...left, typed: { 'Alpha?': 'My words', 'Beta?': 'Older' }, moved: 'Beta?' }
  const after = draftOn(both, { questionId: 'q2', decisions: [BETA, GAMMA] }, NOW)
  assert.deepEqual(repliesIn(after.draft, after.asks), [])
  assert.deepEqual(after.draft.typed, { 'Beta?': 'Older', 'Gamma?': 'My words' })
})

const [, PATHS, WHICH] = THREE
const NO: [string, string][] = [['Snap to the grid?', 'No']]
for (const width of [380, 1585])
  test(
    `a choice sent over typed words stays sent, whatever the bot asks next, at ${width} px`,
    inEnglish(async () => {
      for (const reworded of [false, true]) {
        let now: Partial<ItemDetail> = { decisions: THREE }
        await panel(
          [three()],
          [pin(1)],
          async (on) => {
            const { root, type, press, settle, change } = on
            await openFirst(on)
            await type('My words', root.all('.qb')[0]!.all('.own')[0]!)
            await pickIn(on, 0, 'No')
            await press('Send 1 of 3 answers')
            await change([three(partly(NO))], false)
            await settle(5_000)
            await openFirst(on)
            assert.deepEqual(states(root), ['Sent', 'Open', 'Open'])
            await openBox(on, 0)
            assert.match(words(root, '.qb')[0]!, /What you wrote is not sent: your choice is/)
            if (reworded) await pickIn(on, 1, 'Yes')
            const paths = reworded ? { ...PATHS!, question: 'How wide?' } : PATHS!
            now = { questionId: 'q2', decisions: [paths, WHICH!] }
            await change([
              three({
                questionId: 'q2',
                question: paths.question,
                moreQuestions: 1,
                asks: [paths.question, WHICH!.question],
                yourAnswer: partly(NO).yourAnswer
              })
            ])
            await settle()
            assert.ok(!root.text.includes('Nothing was sent'))
            if (!reworded) {
              // at the right the ones before stay until the new ones are asked for
              if (width > 1_000) await press('Show the new questions')
              assert.equal(root.all('.replaced').length, 0)
              assert.deepEqual(states(root), ['Open', 'Open'])
              assert.match(words(root, '.qb')[0]!, /You wrote this for an earlier question/)
              assert.match(words(root, '.send-bar')[0]!, /Nothing picked yet/)
              return
            }
            // held on the old questions by the pick that lost its own: the one sent is still said to be
            assert.match(words(root, '.replaced')[0]!, /0 of your 1 answer/)
            assert.deepEqual(states(root), ['Sent', 'Picked, not sent', 'Open'])
          },
          {},
          {},
          { width, details: () => now }
        )
      }
    })
  )

test(
  'words left beside a choice that was sent outlast another pick, and are the answer to a later question once used',
  inEnglish(async () => {
    let now: Partial<ItemDetail> = { decisions: THREE }
    await panel(
      [three()],
      [pin(1)],
      async (on) => {
        const { root, type, press, settle, change } = on
        const field = (at: number) => root.all('.qb')[at]!.all('.own')[0]!.attributes.value
        await openFirst(on)
        await type('My words', root.all('.qb')[0]!.all('.own')[0]!)
        await pickIn(on, 0, 'No')
        await press('Send 1 of 3 answers')
        await change([three(partly(NO))], false)
        await settle(5_000)
        await openFirst(on)
        await openBox(on, 0)
        await pickIn(on, 0, 'Yes')
        assert.deepEqual(states(root), ['Changed, not sent', 'Open', 'Open'])
        await openBox(on, 0)
        await press('Keep my answer')
        assert.deepEqual(states(root), ['Sent', 'Open', 'Open'])
        assert.equal(field(0), 'My words')
        now = { questionId: 'q2', decisions: [PATHS!, WHICH!] }
        await change([
          three({
            questionId: 'q2',
            question: PATHS!.question,
            moreQuestions: 1,
            asks: [PATHS!.question, WHICH!.question],
            yourAnswer: partly(NO).yourAnswer
          })
        ])
        await settle()
        await press('Show the new questions')
        assert.equal(field(0), 'My words')
        await press('Done')
        assert.deepEqual(states(root), ['Picked, not sent', 'Open'])
        assert.match(words(root, '.qb')[0]!, /Your pick: ?My words/)
      },
      {},
      {},
      { width: 1585, details: () => now }
    )
  })
)
