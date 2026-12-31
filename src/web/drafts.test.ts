import { assert, test } from 'orca/testing'
import type { Board, BotItem, ItemDetail } from '../protocol'
import { NOW, item } from '../test-fixtures'
import {
  answersOf,
  asksOn,
  begun,
  carried,
  draftOn,
  draftsFrom,
  lastWins,
  leftAfter,
  looseWords,
  picksOf,
  picksText,
  progressOf,
  repliesIn,
  startDraft,
  stillWanted,
  unsentIn,
  unsentWords,
  within,
  type Draft
} from './drafts'

const asks = (...questions: string[]): ItemDetail['decisions'] =>
  questions.map((question) => ({ question, replies: [{ label: 'Yes', recommended: true }] }))
const draft = (fields: Partial<Draft> = {}): Draft => ({
  ...startDraft('q1', asks('Path?', 'Table?', 'Signs?'), NOW),
  ...fields
})
const asking = (fields: Partial<BotItem> = {}) => item({ number: 7, questionId: 'q1', question: 'Path?', ...fields })
/** A board that says which bots were read: both, unless told otherwise. */
const board = (
  items: BotItem[],
  { failures = [], read = ['Cofounder', 'Lighthouse'] }: Partial<Pick<Board, 'failures'>> & { read?: string[] } = {}
) => ({ items, failures, readAt: Object.fromEntries(read.map((bot) => [bot, NOW])) })

test('the answers held are told in the order they are asked, with how many of how many', () => {
  const some = draft({ held: { 'Signs?': 'Paint', 'Path?': 'Yes' } })
  assert.deepEqual(answersOf(some), [
    { question: 'Path?', reply: 'Yes' },
    { question: 'Signs?', reply: 'Paint' }
  ])
  assert.deepEqual(progressOf(some), { answered: 2, of: 3 })
})

test('a draft is begun by a reply held or words typed, not by blanks or by being opened', () => {
  assert.equal(begun(draft()), false)
  assert.equal(begun(draft({ typed: { 'Path?': '  ' } })), false)
  assert.equal(begun(draft({ typed: { 'Path?': 'May' } })), true)
  assert.equal(begun(draft({ held: { 'Path?': 'Yes' } })), true)
  assert.equal(begun(undefined), false)
})

test('the questions stay the ones begun when the bot asks others, and follow the bot when nothing is begun', () => {
  const now = { questionId: 'q2', decisions: asks('Bench?') }
  const half = draft({ held: { 'Path?': 'Yes' } })
  assert.deepEqual(asksOn(half, now), { asks: half.asks, question: 'q1', replaced: true })
  assert.deepEqual(asksOn(draft(), now), { asks: now.decisions, question: 'q2', replaced: false })
  assert.deepEqual(asksOn(undefined, now), { asks: now.decisions, question: 'q2', replaced: false })
  const same = { questionId: 'q1', decisions: asks('Path?', 'Table?', 'Signs?') }
  assert.deepEqual(asksOn(half, same), { asks: same.decisions, question: 'q1', replaced: false })
})

test('a card draws the draft kept, a fresh one, or the one that lapsed moved to the questions of now', () => {
  const now = { questionId: 'q2', decisions: asks('Path?', 'Bench?') }
  assert.deepEqual(draftOn(undefined, now, NOW).draft, startDraft('q2', now.decisions, NOW))
  assert.deepEqual(draftOn(draft(), now, NOW).draft, startDraft('q2', now.decisions, NOW), 'nothing begun')
  const half = draft({ held: { 'Table?': 'Yes' } })
  assert.equal(draftOn(half, now, NOW).draft, half)
  const both = { ...draft({ held: { 'Path?': 'Yes', 'Table?': 'Yes' } }), question: null }
  assert.deepEqual(draftOn(both, now, NOW).draft, {
    ...startDraft('q2', now.decisions, NOW),
    held: { 'Path?': 'Yes' }
  })
})

test('going on to the new questions keeps what was said to those still asked, word for word', () => {
  const half = draft({
    held: { 'Path?': 'Yes', 'Table?': 'Yes' },
    typed: { 'Signs?': 'Painted, b' },
    reopened: 'Table?',
    changed: ['Path?', 'Table?']
  })
  const next = carried(half, 'q2', asks('Path?', 'Bench?', 'Signs?'), NOW + 5)
  assert.deepEqual(next, {
    question: 'q2',
    asks: asks('Path?', 'Bench?', 'Signs?'),
    held: { 'Path?': 'Yes' },
    typed: { 'Signs?': 'Painted, b' },
    reopened: null,
    changed: ['Path?'],
    at: NOW + 5
  })
})

test('going on drops a reply no longer offered, and moves words that lost their question to the next one open', () => {
  const half = draft({
    held: { 'Path?': 'Yes', 'Table?': 'By the shed' },
    typed: { 'Table?': 'By the shed', 'Signs?': 'Painted, b' }
  })
  const now: ItemDetail['decisions'] = [{ question: 'Path?', replies: [{ label: 'Left', recommended: false }] }]
  const next = carried(half, 'q2', now, NOW + 5)
  assert.deepEqual([next.held, next.typed], [{}, { 'Path?': 'By the shed\nPainted, b' }])
  assert.deepEqual(looseWords(half, now), ['By the shed', 'Painted, b'])
  assert.deepEqual(looseWords(draft({ held: { 'Table?': 'Yes' } }), now), [])
})

test('of an answer sent, only words typed to a question left out of it are kept, for whatever the bot asks next', () => {
  const half = draft({ held: { 'Path?': 'Yes' }, typed: { 'Path?': 'No, w', 'Table?': 'Two', 'Signs?': ' ' } })
  const kept = unsentWords(half, answersOf(half), NOW + 5)
  assert.deepEqual(kept, { ...startDraft(null, [], NOW + 5), typed: { 'Table?': 'Two' } })
  assert.equal(unsentWords(undefined, [], NOW), null)
  assert.equal(unsentWords(draft({ typed: { 'Path?': 'x' } }), [{ question: 'Path?', reply: 'x' }], NOW), null)
})

test('a draft goes once its item closed or its answer left, and stays while its bot cannot be read', () => {
  const half = draft({ held: { 'Path?': 'Yes' } })
  const drafts = { 'Cofounder#7': half }
  assert.equal(stillWanted(drafts, board([asking()])), drafts, 'nothing to write again')
  assert.deepEqual(stillWanted(drafts, board([])), {})
  assert.equal(stillWanted(drafts, board([], { failures: [{ bot: 'Cofounder', reason: 'locked' }] })), drafts)
  const sent = {
    at: NOW + 1,
    answers: [{ question: 'Path?', reply: 'Yes' }],
    asked: 'q1',
    noReply: false
  }
  assert.deepEqual(
    stillWanted(drafts, board([asking({ status: 'waiting', answeredAt: NOW + 1, yourAnswer: sent })])),
    {}
  )
  // answered here before the draft was begun: he is changing that answer
  const changing = { 'Cofounder#7': { ...half, at: NOW + 9 } }
  assert.equal(
    stillWanted(changing, board([asking({ status: 'waiting', answeredAt: NOW + 1, yourAnswer: sent })])),
    changing
  )
})

test('a draft stays while its bot is missing from the board, or is listed but was not read', () => {
  const drafts = { 'Cofounder#7': draft({ typed: { 'Path?': 'Wait for May' }, picked: { 'Table?': ['Yes'] } }) }
  const other = asking({ bot: 'Lighthouse', number: 8 })
  // its computer did not answer when the bots were listed: nothing on the board names it
  assert.equal(stillWanted(drafts, board([other], { read: ['Lighthouse'] })), drafts)
  // nothing was read yet, or the board does not say
  assert.equal(stillWanted(drafts, board([], { read: [] })), drafts)
  assert.equal(stillWanted(drafts, { items: [], failures: [] }), drafts)
  // listed, and its first read is under way, also when another bot of its name was read
  for (const read of [['Lighthouse'], ['Cofounder', 'Lighthouse']])
    assert.equal(stillWanted(drafts, { ...board([other], { read }), reading: ['Cofounder'] }), drafts)
  // read once it is back: the item is really gone
  assert.deepEqual(stillWanted(drafts, board([other])), {})
})

test('a bot that stopped asking and asks again later is not given what was begun before', () => {
  const half = draft({ held: { 'Path?': 'Yes' } })
  const drafts = { 'Cofounder#7': half }
  assert.equal(stillWanted(drafts, board([asking({ status: 'in_progress', questionId: null })])), drafts)
  assert.deepEqual(asksOn(half, { questionId: null, decisions: [] }), { asks: [], question: null, replaced: false })
  assert.equal(asksOn(half, { questionId: 'q2', decisions: asks('Bench?') }).replaced, true)
})

test('an item of the same number on another computer keeps its own draft', () => {
  const drafts = {
    'Cofounder#7': draft({ held: { 'Path?': 'Yes' } }),
    'Lighthouse#7': draft({ typed: { 'Path?': 'x' } })
  }
  // both bots were read: the item of one is open, that of the other is gone
  assert.deepEqual(Object.keys(stillWanted(drafts, board([asking({ bot: 'Lighthouse' })]))), ['Lighthouse#7'])
})

test('what is stored fits what Orca takes, the latest drafts kept, and comes back as it was', () => {
  const long = 'x'.repeat(1000)
  const many = Object.fromEntries(
    Array.from({ length: 300 }, (_, at) => [
      `Cofounder#${at}`,
      draft({ at, typed: { 'Path?': long, 'Table?': long, 'Signs?': long } })
    ])
  )
  const kept = within(many)
  assert.ok(Object.keys(kept).length > 10 && 'Cofounder#299' in kept && !('Cofounder#0' in kept))
  // the panel's message to the store may hold 64 KiB, less than the store itself takes
  assert.ok(Buffer.byteLength(JSON.stringify({ key: 'drafts', value: kept })) < 60 * 1024)
  assert.deepEqual(draftsFrom(JSON.parse(JSON.stringify(kept))), kept)
})

test('a question too long to store keeps its answer, and then follows the bot', () => {
  const huge = draft({ asks: asks('Path?', 'é'.repeat(40_000)), held: { 'Path?': 'Yes' } })
  const { 'Cofounder#7': kept } = within({ 'Cofounder#7': huge })
  assert.deepEqual([kept!.asks, kept!.held], [[], { 'Path?': 'Yes' }])
  assert.equal(asksOn(kept, { questionId: 'q2', decisions: asks('Path?') }).replaced, false)
})

test('a store that holds anything else is read as no draft', () => {
  for (const odd of [null, [], 'x', { 'Cofounder#7': null }, { 'Cofounder#7': { question: 'q1' } }, { 7: draft() }])
    assert.deepEqual(draftsFrom(odd), {})
  assert.deepEqual(draftsFrom({ 'Cofounder#7': { ...draft(), held: { 'Path?': 4 } } }), {})
})

test('writes go one at a time and the last one wins, even after one that failed', async () => {
  const written: number[] = []
  let release: (() => void)[] = []
  const save = lastWins<number>((value) => {
    written.push(value)
    return new Promise((done, fail) => release.push(value === 1 ? () => fail(new Error('locked')) : () => done(null)))
  })
  for (const value of [1, 2, 3]) save(value)
  assert.deepEqual(written, [1])
  release[0]!()
  await new Promise((done) => setTimeout(done))
  assert.deepEqual(written, [1, 3])
  release[1]!()
  await new Promise((done) => setTimeout(done))
  save(4)
  assert.deepEqual(written, [1, 3, 4])
})

const seeds = (...labels: string[]): ItemDetail['decisions'][number] => ({
  question: 'Seeds?',
  replies: labels.map((label) => ({ label, recommended: false })),
  several: true
})
const SEEDS = seeds('Beans', 'Peas', 'Peas, early', 'Kale')

test('several picks are told as Orca tells them: in the order of the bot, then the words added', () => {
  assert.equal(picksText(SEEDS, ['Kale', 'Beans'], ''), 'Beans, Kale')
  assert.equal(picksText(SEEDS, ['Kale', 'Beans'], ' and chard '), 'Beans, Kale, and chard')
  assert.equal(picksText(SEEDS, [], ' only chard '), 'only chard')
  assert.equal(picksText(SEEDS, ['Leeks'], '  '), '', 'a choice not offered is none')
})

test('an answer sent is read back as its picks and the words added', () => {
  for (const [picked, words] of [
    [['Beans', 'Kale'], ''],
    [['Beans', 'Peas, early'], 'and chard'],
    [['Peas'], 'if it is dry'],
    [[], 'only chard'],
    [[], '']
  ] as [string[], string][])
    assert.deepEqual(picksOf(SEEDS, picksText(SEEDS, picked, words)), { picked, words })
  assert.deepEqual(picksOf(SEEDS, 'Peas, early'), { picked: ['Peas, early'], words: '' }, 'the longest that fits')
  assert.deepEqual(picksOf(SEEDS, 'Beansprouts'), { picked: [], words: 'Beansprouts' })
})

test('picks make a draft, are kept in the store, and go once the bot asks something else', () => {
  const picking = draft({ asks: [SEEDS], picked: { 'Seeds?': ['Beans'] } })
  assert.equal(begun(picking), true)
  assert.equal(begun(draft({ asks: [SEEDS], picked: { 'Seeds?': [] } })), false)
  assert.deepEqual(draftsFrom(JSON.parse(JSON.stringify(within({ 'B#1': picking })))), { 'B#1': picking })
  assert.deepEqual(draftsFrom({ 'B#1': { ...picking, picked: { 'Seeds?': 'Beans' } } }), {})
  // read again, the same question keeps them
  assert.deepEqual(draftOn(picking, { questionId: 'q1', decisions: [SEEDS] }, NOW).draft, picking)
  // asked anew, even in the same words, it starts with none
  const now = { questionId: 'q2', decisions: [SEEDS] }
  assert.deepEqual(draftOn(picking, now, NOW), {
    draft: startDraft('q2', [SEEDS], NOW),
    asks: [SEEDS],
    replaced: false
  })
})

test('several picks do not go on to other questions, nor their labels as words; words typed do, and asked again both stay', () => {
  const bed = asks('Bed?')[0]!
  const half = draft({
    asks: [SEEDS, bed],
    held: { 'Seeds?': 'Beans, Kale, and chard' },
    picked: { 'Seeds?': ['Beans', 'Kale'] },
    typed: { 'Seeds?': 'and chard' }
  })
  assert.equal(asksOn(half, { questionId: 'q2', decisions: asks('Tray?') }).replaced, true)
  assert.deepEqual(looseWords(half, asks('Tray?')), ['and chard'])
  const next = carried(half, 'q2', asks('Tray?'), NOW)
  assert.deepEqual([next.held, next.typed, next.picked], [{}, { 'Tray?': 'and chard' }, undefined])
  const again = carried(half, 'q2', [SEEDS, bed], NOW)
  assert.deepEqual(
    [again.held, again.typed, again.picked],
    [half.held, { 'Seeds?': 'and chard' }, { 'Seeds?': ['Beans', 'Kale'] }]
  )
})

const YES_NO = [
  { label: 'Yes', recommended: true },
  { label: 'No', recommended: false }
]
const PATH = { question: 'Path?', replies: YES_NO }
const SIGNS = { question: 'Signs?', replies: YES_NO }
const several = (fields: Partial<Draft> = {}): Draft => ({ ...startDraft('q1', [PATH, SIGNS, SEEDS], NOW), ...fields })

test('of several questions, what is picked, ticked or written is the reply, in the order they are asked', () => {
  const draft = several({ typed: { 'Path?': ' in May ' }, picked: { 'Seeds?': ['Kale', 'Beans'] } })
  assert.deepEqual(repliesIn(draft, draft.asks), [
    { question: 'Path?', reply: 'in May' },
    { question: 'Seeds?', reply: 'Beans, Kale' }
  ])
  // a choice picked over words of one's own is the reply, and the words stay
  assert.deepEqual(repliesIn(several({ held: { 'Path?': 'No' }, typed: { 'Path?': 'in May' } }), [PATH]), [
    { question: 'Path?', reply: 'No' }
  ])
  // words written for another question are no reply until they are used
  assert.deepEqual(repliesIn(several({ typed: { 'Path?': 'x' }, moved: 'Path?' }), [PATH]), [])
  assert.deepEqual(repliesIn(several({ picked: { 'Seeds?': [] }, typed: { 'Path?': ' ' } }), draft.asks), [])
  // ticks kept as one answer by a card that asked one question at a time
  assert.deepEqual(repliesIn(several({ held: { 'Seeds?': 'Beans' } }), [SEEDS]), [
    { question: 'Seeds?', reply: 'Beans' }
  ])
})

test('what is still to send is what differs from the answer sent before', () => {
  const draft = several({ held: { 'Path?': 'Yes', 'Signs?': 'No' } })
  assert.deepEqual(
    unsentIn(draft, draft.asks, [
      { question: 'Path?', reply: 'Yes' },
      { question: 'Signs?', reply: 'Yes' }
    ]),
    [{ question: 'Signs?', reply: 'No' }]
  )
})

test('the questions left open, asked again in the same words with the same choices, keep every pick and word', () => {
  const draft = several({ held: { 'Signs?': 'No' }, picked: { 'Seeds?': ['Beans'] }, typed: { 'Seeds?': 'and chard' } })
  const now = { questionId: 'q2', decisions: [SIGNS, SEEDS] }
  const next = draftOn(draft, now, NOW + 5)
  assert.equal(next.replaced, false, 'nothing is lost, so nothing is asked')
  assert.deepEqual(next.draft, {
    ...startDraft('q2', now.decisions, NOW + 5),
    held: { 'Signs?': 'No' },
    picked: { 'Seeds?': ['Beans'] },
    typed: { 'Seeds?': 'and chard' }
  })
  // also when one alone is left
  const one = draftOn(several({ picked: { 'Seeds?': ['Beans'] } }), { questionId: 'q3', decisions: [SEEDS] }, NOW)
  assert.deepEqual([one.replaced, one.draft.picked], [false, { 'Seeds?': ['Beans'] }])
})

test('another choice offered drops the pick, never the words, and the person is told first', () => {
  const other = { ...SIGNS, replies: [...YES_NO, { label: 'Later', recommended: false }] }
  const draft = several({ held: { 'Signs?': 'No' }, typed: { 'Signs?': 'ask the painter' } })
  const now = { questionId: 'q2', decisions: [other, SEEDS] }
  assert.equal(draftOn(draft, now, NOW).replaced, true)
  const next = carried(draft, 'q2', now.decisions, NOW)
  assert.deepEqual([next.held, next.typed], [{}, { 'Signs?': 'ask the painter' }])
  // an answer in one's own words is no choice: it stays with its question
  assert.deepEqual(carried(several({ held: { 'Signs?': 'Ask May' } }), 'q2', now.decisions, NOW).held, {
    'Signs?': 'Ask May'
  })
})

test('once some answers are sent, the others stay picked and written, and so do words a choice was picked over', () => {
  const draft = several({
    held: { 'Path?': 'Yes', 'Signs?': 'No' },
    typed: { 'Path?': 'in May' },
    picked: { 'Seeds?': ['Beans'] }
  })
  const left = leftAfter(draft, [{ question: 'Signs?', reply: 'No' }], NOW + 5)!
  assert.deepEqual(
    [left.held, left.typed, left.picked],
    [{ 'Path?': 'Yes' }, { 'Path?': 'in May' }, { 'Seeds?': ['Beans'] }]
  )
  assert.deepEqual([left.question, left.at], ['q1', NOW + 5])
  const sent = [{ question: 'Path?', reply: 'Yes' }]
  const kept = leftAfter(draft, sent, NOW)!
  assert.equal(kept.typed['Path?'], 'in May')
  assert.deepEqual(
    unsentIn(kept, kept.asks, sent).map((one) => one.question),
    ['Signs?', 'Seeds?']
  )
  assert.equal(leftAfter(several({ held: { 'Path?': 'Yes' } }), sent, NOW), null)
})

test('a reply changed while the one before it was leaving is still to send', () => {
  const draft = several({ held: { 'Path?': 'No' }, typed: { 'Signs?': 'boards, painted' } })
  const left = leftAfter(
    draft,
    [
      { question: 'Path?', reply: 'Yes' },
      { question: 'Signs?', reply: 'boards' }
    ],
    NOW
  )!
  assert.deepEqual([left.held, left.typed], [{ 'Path?': 'No' }, { 'Signs?': 'boards, painted' }])
})

test('a draft stays while the item is answered in part', () => {
  const drafts = { 'Cofounder#7': several({ held: { 'Path?': 'Yes' } }) }
  const sent = { at: NOW + 1, answers: [{ question: 'Signs?', reply: 'No' }], asked: 'q1', noReply: false }
  assert.equal(
    stillWanted(drafts, board([asking({ part: { answered: 1, of: 3, open: ['B', 'C'] }, yourAnswer: sent })])),
    drafts
  )
})

test('what was sent goes from the draft, question by question, whatever the bot asks by now', () => {
  const sent = {
    at: NOW - 1,
    asked: 'q1',
    answers: [
      { question: 'Path?', reply: 'in May' },
      { question: 'Signs?', reply: 'No' }
    ],
    noReply: false
  }
  const draft = several({ typed: { 'Path?': 'in May' }, held: { 'Signs?': 'Yes' }, picked: { 'Seeds?': ['Beans'] } })
  for (const questionId of ['q1', 'q2']) {
    const left = stillWanted({ 'Cofounder#7': draft }, board([asking({ questionId, yourAnswer: sent })]))[
      'Cofounder#7'
    ]!
    assert.deepEqual([left.typed, left.held, left.picked], [{}, { 'Signs?': 'Yes' }, { 'Seeds?': ['Beans'] }])
    assert.equal(left.at, draft.at)
  }
  const all = several({ typed: { 'Path?': 'in May' }, held: { 'Signs?': 'No' } })
  assert.deepEqual(stillWanted({ 'Cofounder#7': all }, board([asking({ questionId: 'q2', yourAnswer: sent })])), {})
  // the same said again to a later question is a new answer
  const again = { 'Cofounder#7': { ...all, question: 'q2' } }
  assert.equal(stillWanted(again, board([asking({ questionId: 'q2', yourAnswer: sent })])), again)
})
