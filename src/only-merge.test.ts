import { assert, test } from 'orca/testing'
import { parseBrief } from './brief'
import { asksOnlyToMerge } from './only-merge'
import type { ItemDetail, LinkedPr } from './protocol'

const pr = (number = 42, fields: Partial<LinkedPr> = {}): LinkedPr => ({
  repo: 'example/garden-app',
  number,
  url: `https://github.com/example/garden-app/pull/${number}`,
  title: 'Keep the seed trays damp',
  state: 'open',
  checks: 'success',
  ...fields
})
const ITEM = { title: 'Garden planner: seeds dry out', prs: [pr()] }
const ASK = 'Merge the repair of the seed trays (Garden planner 1.4.2)?'
const SAYS =
  'Please press Merge on this card. It repairs the trays, which so often dried out with the line "No water". I recommend merging now: it is finished, and the watering calendar (item 12) comes right after it.'
const MERGED = ['I merged it', 'Not yet: I write why']

const brief = (decision: string) =>
  parseBrief(
    `## Your decision\nScope: Garden planner\n\n${decision}\n\n## Risk\n**Low**\n- If you say yes: damp.\n- If you say no: dry.\n\n## The situation\nSeeds dry out.\n\n## Evidence and links\n- The log.`
  )
function onlyMerge(
  {
    ask = ASK,
    says = SAYS,
    replies = MERGED,
    ...detail
  }: Partial<ItemDetail> & { ask?: string; says?: string; replies?: string[] } = {},
  item: Partial<typeof ITEM> = {}
): boolean {
  return asksOnlyToMerge(
    { ...ITEM, ...item },
    {
      decisions: [{ question: ask, replies: replies.map((label) => ({ label, recommended: false })) }],
      moreDecisions: 0,
      brief: brief(says),
      uncounted: [],
      ...detail
    }
  )
}

test('a question that only asks for the merge, over a text that only says why, asks only to merge', () => {
  assert.ok(onlyMerge())
  for (const ask of [
    'Merge it?',
    'Merge notes on pictures (Garden planner 0.4.17)?',
    'Will you merge pull request 42?',
    'Will you merge pull request 42 now?',
    'Should I merge example/garden-app#42?',
    'Please merge the new watering rule.',
    'Merge the fix for the squeezed labels in opened trays (version 2.0)?'
  ])
    assert.ok(onlyMerge({ ask }), ask)
  for (const says of [
    '',
    'Will you merge this change? I recommend yes. Press Merge on this card, or "Squash and merge" on GitHub.',
    '**Will you merge the damp trays?** I recommend yes. Press Merge on this card: https://github.com/example/garden-app/pull/42. Two changes wait for it.',
    'Press Merge on this card. It is [pull request 42](https://github.com/example/garden-app/pull/42/files).',
    "Please press Merge on this card. I recommend merging now, because until it is installed a tray with a long label can't be read when opened."
  ])
    assert.ok(onlyMerge({ says }), says)
})

test('a question that says more than the merge never does', () => {
  for (const ask of [
    'Merge the trays and delete the old photos?',
    'Merge the trays, then empty the shed?',
    'Merge the trays or wait for spring?',
    'Merge the trays before the tour?',
    'Merge the trays although a test is missing?',
    'Merge the trays without the review?',
    'Merge only the first half?',
    'Merge the trays (this deletes the old photos)?',
    'Merge the trays: which colour?',
    'Merge the trays? Which colour?',
    'Merge the trays - and the shed?',
    'Merge the trays\nand the shed?',
    'Merge the trays with `npm run wipe`?',
    'Merge [the trays](https://garden.example/plan)?',
    'Merge https://github.com/example/garden-app/pull/42?',
    'Merge pull request 43?',
    'May the trays go live?',
    'Which colour do you want?',
    'Fusionner les bacs et vider la remise ?'
  ])
    assert.equal(onlyMerge({ ask }), false, ask)
})

test('words that join are no more than the merge where a title on the card says them too', () => {
  const ask = 'Merge the repair of trays and labels?'
  assert.equal(onlyMerge({ ask }), false)
  assert.ok(onlyMerge({ ask }, { title: 'Garden planner: trays and labels dry out' }))
  assert.ok(onlyMerge({ ask }, { prs: [pr(42, { title: 'Repair trays and labels' })] }))
  assert.equal(onlyMerge({ ask: 'Merge trays and delete labels?' }, { title: 'Trays and labels' }), false)
})

test('a text that holds a list, steps, a command, another link or a question is never left out', () => {
  for (const says of [
    'Please press Merge on this card.\n\n- It empties the shed.',
    'Please press Merge on this card.\n\n1. Press Merge.\n2. Water the trays.',
    'Please press Merge on this card.\n\n• It empties the shed.',
    'Please press Merge on this card. Then water the trays.',
    'Please press Merge on this card, then water the trays.',
    'Press Merge and water the trays.',
    'Press Merge on this card. After that, water the trays.',
    'Press Merge on this card. Restart the pump.',
    'Press Merge on this card. I recommend merging now: restart the pump.',
    'Press Merge on this card. Please tell me the colour.',
    'Press Merge on this card. You need to water the trays.',
    "Press Merge on this card. You'll have to water the trays.",
    'Press Merge on this card. Step 2 is the pump.',
    'Press Merge on this card. Run `npm run water`.',
    'Press Merge on this card.\n\n```\nnpm run water\n```',
    'Press Merge on this card.\n\n    npm run water',
    'Press Merge on this card. The plan: https://garden.example/plan',
    'Press Merge on this card. It follows [the plan](plan.html).',
    'Press Merge on this card. It follows https://github.com/example/garden-app/pull/43.',
    'Press Merge on this card. It follows #43.',
    'Press Merge on this card. Which colour do you want?',
    'I recommend waiting for spring.',
    '| Tray | Damp |\n| --- | --- |\n| 1 | yes |',
    '> Press Merge on this card.',
    '### Warning\nIt empties the shed.',
    'Press Merge on this card. Important: it empties the shed.'
  ])
    assert.equal(onlyMerge({ says }), false, says)
})

test('another pull request, question or reply, or no brief, keeps both', () => {
  assert.equal(onlyMerge({}, { prs: [pr(), pr(43)] }), false)
  assert.equal(onlyMerge({}, { prs: [pr(), pr(43, { state: 'merged' })] }), false)
  assert.equal(onlyMerge({}, { prs: [] }), false)
  const [one] = [{ question: ASK, replies: MERGED.map((label) => ({ label, recommended: false })) }]
  assert.equal(onlyMerge({ decisions: [one!, { ...one!, question: 'Wide paths?' }] }), false)
  assert.equal(onlyMerge({ decisions: [] }), false)
  assert.equal(onlyMerge({ decisions: [{ ...one!, several: true }] }), false)
  assert.equal(onlyMerge({ moreDecisions: 1 }), false)
  assert.equal(onlyMerge({ uncounted: [{ number: 43, why: 'form' }] }), false)
  assert.equal(onlyMerge({ brief: null }), false)
  // by the rule for "I merged it": no reply says just that, or two do
  assert.equal(onlyMerge({ replies: ['Green', 'Red'] }), false)
  assert.equal(onlyMerge({ replies: [] }), false)
  assert.equal(onlyMerge({ replies: ['I merged it', 'I just merged it'] }), false)
})
