import { assert, test } from 'orca/testing'
import type { Board, BotItem, MergeFacts, PrQuality, Stalled, Thread } from '../protocol'
import { changeThreads, mergesOf, threadView } from '../focus'
import { itemKey } from '../items'
import { DAY, NOW, inLanguage, item } from '../test-fixtures'
import { startDraft } from './drafts'
import { itemLabel, threadLabel, type Held } from './turn-label'

const HOUR = 3_600_000
const at = (hours: number, minutes = 0) => new Date(new Date(NOW).setHours(hours, minutes, 0, 0)).getTime()
/** The afternoon, so that every time of a test is of one day. */
const now = at(16)
const BOT = 'Garden Builder'
const garden = (number: number, fields: Partial<BotItem> = {}) =>
  item({ number, bot: BOT, title: `Item ${number}`, uid: `uid-${number}`, activityAt: now, ...fields })
const quiet = { status: 'waiting', question: null, questionId: null } as const
const stalled = (fields: Partial<Stalled> & Pick<Stalled, 'kind' | 'at'>) => ({
  ...quiet,
  stalled: { nudgedAt: null, autoNudged: false, ...fields }
})
const answered = (fields: Partial<BotItem> = {}) => ({
  ...quiet,
  answeredAt: at(15, 34),
  yourAnswer: { at: at(15, 34), answers: [{ question: 'Q', reply: 'Yes' }], asked: 'q1', noReply: false },
  ...fields
})

const PR = { repo: 'example/garden-app', url: 'https://github.com/example/garden-app/pull/42', title: 'Beds' }
/** An item whose question says that its pull request is ready to merge. */
const merge = (number: number, fields: Partial<BotItem> = {}) =>
  garden(number, {
    prs: [{ ...PR, number, state: 'open', checks: 'success' }],
    saidReady: [`example/garden-app#${number}`],
    ...fields
  })
const facts: MergeFacts = { base: 'main', head: 'a1', mergeable: 'MERGEABLE', changesRequested: false }
const says = (number: number, fields: Partial<PrQuality> = {}) =>
  ({ repo: PR.repo, number, state: 'none', checks: [], merge: facts, ...fields }) as PrQuality
const checking = (number: number) => says(number, { merge: { ...facts, mergeable: 'UNKNOWN' }, checking: true })
const conflict = (number: number) => says(number, { merge: { ...facts, mergeable: 'CONFLICTING' } })
const unread = (number: number) => ({ repo: PR.repo, number, state: 'failed', reason: 'offline' }) as PrQuality

const boardOf = (items: BotItem[], quality: PrQuality[] = []): Board => ({
  items,
  closed: [],
  failures: [],
  unreached: [],
  loadedAt: now,
  groups: [],
  avatars: {},
  snoozedHere: [],
  areas: {},
  colors: {},
  watchdogs: [],
  codeHealth: [],
  quality: Object.fromEntries(
    items.map((one) => [itemKey(one), quality.filter(({ number }) => number === one.number)] as const)
  ),
  threads: []
})
const held = (one: BotItem, board: Board, fields: Partial<Held> = {}): Held => ({
  leaving: false,
  unsent: null,
  draft: undefined,
  notes: { unsent: 0, unknown: 0 },
  fresh: false,
  merges: mergesOf([one], board),
  readAt: null,
  nudge: undefined,
  ...fields
})
const labelOf = (one: BotItem, fields: Partial<Held> = {}, quality: PrQuality[] = []) =>
  itemLabel(one, held(one, boardOf([one], quality), fields), now)
const textOf = (...of: Parameters<typeof labelOf>) => labelOf(...of).text

/** The label of the thread with those items. */
const thread = (items: BotItem[], quality: PrQuality[] = [], of: (item: BotItem) => Partial<Held> = () => ({})) => {
  const board = boardOf(items, quality)
  const [first, ...rest] = items
  const pinned = rest.reduce<Thread[]>(
    (all, { bot, number }) => changeThreads(all, { do: 'add', thread: 't', bot, number }, items, now, ''),
    changeThreads([], { do: 'pin', bot: first!.bot, number: first!.number }, items, now, 't')
  )
  return threadLabel(threadView(pinned[0]!, { ...board, threads: pinned }), (one) => held(one, board, of(one)), now)
}

test('every label starts with who has to act, and only yours are said to be yours', () =>
  inLanguage('en', () => {
    const draft = startDraft('q1', [{ question: 'Q', replies: [] }], now)
    const all: [string, ReturnType<typeof labelOf>][] = [
      ['You: question', labelOf(garden(1))],
      ['You: new question', labelOf(garden(1), { fresh: true })],
      ['You: 3 questions', labelOf(garden(1, { moreQuestions: 2 }))],
      ['You: 3 new questions', labelOf(garden(1, { moreQuestions: 2 }), { fresh: true })],
      ['You: answer begun, not sent', labelOf(garden(1), { draft: { ...draft, typed: { Q: 'May' } } })],
      // on the question before it: what it asks now is new all the same
      ['You: new question', labelOf(garden(1), { fresh: true, draft: { ...draft, typed: { Q: 'May' } } })],
      ['You: answer not sent', labelOf(garden(1), { unsent: 'Not sent: no network' })],
      ['Bot: gets your answer in a few seconds', labelOf(garden(1), { leaving: true })],
      ['Bot: to read your 3:34 PM answer', labelOf(garden(1, answered()))],
      ['Bot: goes on, you merged #42', labelOf(garden(1, answered({ merged: ['example/garden-app#42'] })))],
      ['Bot: no reply yet to your 3:10 PM answer', labelOf(garden(1, stalled({ kind: 'no_reply', at: at(15, 10) })))],
      [
        'Bot: nudged at 3:40 PM',
        labelOf(garden(1, stalled({ kind: 'no_reply', at: at(15, 10), nudgedAt: at(15, 40), autoNudged: true })))
      ],
      [
        'You: bot silent since 1:10 PM',
        labelOf(garden(1, stalled({ kind: 'no_reply', at: at(13, 10), nudgedAt: at(13, 40), yours: true })))
      ],
      ['You: nudge it, missed 2:00 PM', labelOf(garden(1, stalled({ kind: 'missed_wake', at: at(14), yours: true })))],
      ['Bot: nudged at 3:00 PM', labelOf(garden(1, stalled({ kind: 'missed_wake', at: at(14), nudgedAt: at(15) })))],
      [
        'You: bot silent since 11:00 AM',
        labelOf(garden(1, stalled({ kind: 'missed_wake', at: at(9), nudgedAt: at(11), yours: true })))
      ],
      ['Not known: quiet for 3 hours', labelOf(garden(1, stalled({ kind: 'quiet', at: at(13) })))],
      ['Bot: working', labelOf(garden(1, { ...quiet, status: 'in_progress' }))],
      ['Waits for: the seed delivery', labelOf(garden(1, { ...quiet, waitsOn: 'the seed delivery' }))],
      ['Not known: no reason given', labelOf(garden(1, { ...quiet, waitsOn: null }))],
      ['Nobody: not started', labelOf(garden(1, { ...quiet, status: 'planned' }))],
      [
        'Not known: not read since 3:00 PM',
        labelOf(garden(1, { ...quiet, status: 'in_progress' }), { readAt: at(15) })
      ],
      ['You: question, as read at 3:00 PM', labelOf(garden(1), { readAt: at(15) })]
    ]
    assert.deepEqual(
      all.map(([, label]) => label.text),
      all.map(([text]) => text)
    )
    for (const [text, { who }] of all) assert.equal(who === 'you', text.startsWith('You: '), text)
    assert.match(textOf(garden(1, { snoozedUntil: now + DAY })), /^Nobody: snoozed to /)
  }))

test('a silent bot is yours by the word of the worker alone, whatever the clock says here', () =>
  inLanguage('en', () => {
    const old = { kind: 'no_reply', at: at(9), nudgedAt: at(9, 30), autoNudged: true } as const
    assert.equal(textOf(garden(1, stalled(old))), 'Bot: nudged at 9:30 AM')
    assert.equal(textOf(garden(1, stalled({ ...old, yours: true }))), 'You: bot silent since 9:00 AM')
  }))

test('a nudge that did not leave is said, with why under the pointer, and the item stays yours', () =>
  inLanguage('en', () => {
    const silent = garden(1, stalled({ kind: 'missed_wake', at: at(14), yours: true }))
    const label = labelOf(silent, { nudge: { error: 'the NAS did not answer' } })
    assert.deepEqual([label.who, label.text], ['you', 'You: the nudge was not sent'])
    assert.match(label.tip, /the NAS did not answer/)
    assert.equal(textOf(silent, { nudge: 'sending' }), 'You: nudge it, missed 2:00 PM')
  }))

test('a question with a merge names the merge that is ready, being checked, not checked or not ready, and stays yours', () =>
  inLanguage('en', () => {
    const one = merge(1)
    assert.deepEqual(
      [[says(1)], [checking(1)], [], [unread(1)], [conflict(1)]].map((quality) => textOf(one, {}, quality)),
      [
        'You: ready to merge',
        'You: question, checking merge',
        'You: question, checking merge',
        'You: question, merge not checked',
        'You: question, merge not ready'
      ]
    )
    assert.equal(textOf(one, { fresh: true }, [conflict(1)]), 'You: new question, merge not ready')
    assert.equal(textOf(merge(1, { moreQuestions: 2 }), {}, [says(1)]), 'You: 3 questions, 1 to merge')
  }))

test('a label with a merge keeps the room of all its words may become, also once GitHub says it was merged already', () =>
  inLanguage('en', () => {
    const room = (quality: PrQuality[], fields: Partial<BotItem> = {}) => labelOf(merge(1, fields), {}, quality).room
    const rooms = [[says(1)], [checking(1)], [unread(1)], [conflict(1)]].map((quality) => room(quality))
    assert.equal(new Set(rooms).size, 1, 'the same whatever is known')
    assert.ok(rooms[0]!.split('\n').includes('You: question, checking merge'))
    const over = { prs: [{ ...PR, number: 1, state: 'merged', checks: 'success' }] } as Partial<BotItem>
    assert.equal(textOf(merge(1, over), {}, []), 'You: question')
    assert.equal(room([], over), rooms[0])
    assert.equal(labelOf(garden(1)).room, undefined, 'a question without a merge has no more room than it takes')
  }))

test('a thread counts the questions of all its items, the new and those to merge among them', () =>
  inLanguage('en', () => {
    const items = [garden(1, { moreQuestions: 1 }), garden(2), merge(3)]
    assert.equal(thread(items, [says(3)]).text, 'You: 4 questions, 1 to merge')
    assert.equal(
      thread(items, [says(3)], ({ number }) => ({ fresh: number === 2 })).text,
      'You: 4 questions, 1 new, 1 to merge'
    )
    assert.equal(thread(items, [checking(3)]).text, 'You: 4 questions, checking merge')
    assert.equal(thread([merge(1), merge(2)], [says(1), checking(2)]).text, 'You: 2 questions, 1… to merge')
    assert.equal(thread([merge(1), merge(2)], [says(1), unread(2)]).text, 'You: 2 questions, 1? to merge')
    const rooms = [says(2), checking(2), conflict(2)].map((two) => thread([merge(1), merge(2)], [says(1), two]).room)
    assert.equal(new Set(rooms).size, 1)
  }))

test('a merge not ready never covers a question of another item, and the tip says each item by itself', () =>
  inLanguage('en', () => {
    const label = thread([garden(1), merge(2), garden(3, { ...quiet, status: 'in_progress' })], [conflict(2)])
    assert.deepEqual([label.who, label.text], ['you', 'You: 2 questions, merge not ready'])
    assert.deepEqual(label.tip.split('\n'), ['1 You: question', '2 You: question, merge not ready', '3 Bot: working'])
    assert.match(thread([merge(1), merge(2)], [says(1), checking(2)]).tip, /\n1, checking 1 more$/)
  }))

test('what is answered of several questions is said, with what the others of the thread ask', () =>
  inLanguage('en', () => {
    const asks = ['A', 'B', 'C']
    const several = garden(1, {
      asks,
      questionId: 'q1',
      moreQuestions: 2,
      createdAt: 1,
      part: { answered: 1, of: 3, open: ['B', 'C'] },
      yourAnswer: { at: at(15), answers: [{ question: 'A', reply: 'Yes' }], asked: 'q1', noReply: false }
    })
    assert.equal(textOf(several), 'You: 1 of 3 answered')
    assert.equal(thread([several, garden(2)]).text, 'You: 1 of 3 answered, 1 more question')
    assert.equal(
      thread([several, garden(2)], [], ({ number }) => ({ fresh: number === 2 })).text,
      'You: 1 of 3 answered, new question'
    )
  }))

test('a silent bot counts beside the questions of its thread, and leads one that asks nothing', () =>
  inLanguage('en', () => {
    const silent = (number: number) => garden(number, stalled({ kind: 'missed_wake', at: at(14), yours: true }))
    const working = garden(9, { ...quiet, status: 'in_progress' })
    assert.equal(thread([working, silent(1)]).text, 'You: nudge it, missed 2:00 PM')
    assert.equal(thread([silent(1), silent(2)]).text, 'You: 2 to nudge')
    assert.equal(thread([silent(1), garden(2)]).text, 'You: question, 1 to nudge')
  }))

test('what is new, no longer asked or unread is said quietly beside the label, never as yours', () =>
  inLanguage('en', () => {
    const working = { ...quiet, status: 'in_progress' } as const
    const items = [garden(1, { ...working, noLongerAsked: ['Blue or green?'] }), garden(2, working)]
    const board = boardOf([items[0]!, garden(4, { createdAt: now + 1 }), garden(5, { createdAt: now + 1 })])
    const [pinned] = changeThreads(
      changeThreads([], { do: 'pin', bot: BOT, number: 1 }, items, now, 't'),
      { do: 'add', thread: 't', bot: BOT, number: 2 },
      items,
      now,
      ''
    )
    const label = threadLabel(threadView(pinned!, { ...board, threads: [pinned!] }), (one) => held(one, board), now)
    assert.deepEqual([label.who, label.text], ['bot', 'Bot: working'])
    assert.deepEqual(label.more, ['1 question is no longer asked', '2 new items', "1 can't be read"])
    for (const words of label.more!) assert.ok(label.tip.includes(words), words)
  }))

test('a thread with nothing open says so, or that it can not be read', () =>
  inLanguage('en', () => {
    const [one, two] = [garden(1), garden(2)]
    const [pinned] = changeThreads([], { do: 'pin', bot: BOT, number: 1 }, [one, two], now, 't')
    const look = (closed: Thread['items'][0]['closed']) =>
      threadLabel(
        threadView({ ...pinned!, items: pinned!.items.map((each) => ({ ...each, closed })) }, boardOf([])),
        () => assert.fail('nothing is held of it'),
        now
      )
    assert.deepEqual([look(null).who, look(null).text], ['unknown', "Not known: can't be read"])
    assert.equal(look({ status: 'done', at: at(14, 15) }).text, 'Nobody: item done at 2:15 PM')
    assert.equal(look({ status: 'canceled', at: at(14, 15) }).text, 'Nobody: item canceled at 2:15 PM')
  }))

test('the labels are in French and Korean too, and say who acts first', async () => {
  const silent = garden(1, stalled({ kind: 'missed_wake', at: at(14), yours: true }))
  await inLanguage('fr', () => {
    assert.equal(textOf(garden(1)), 'À toi : question')
    assert.equal(textOf(merge(1), {}, [conflict(1)]), 'À toi : question, fusion pas prête')
    assert.equal(textOf(silent), 'À toi : relance-le, raté à 14:00')
    assert.equal(textOf(garden(1, { ...quiet, status: 'in_progress' })), 'Bot : travaille')
  })
  await inLanguage('ko', () => {
    assert.match(textOf(garden(1)), /^내 차례: 질문$/)
    assert.match(textOf(garden(1, { ...quiet, status: 'in_progress' })), /^봇: 작업 중$/)
  })
})

test('a merge made here is said until its bot says what comes next: its own note, or that it has not started', () =>
  inLanguage('en', () => {
    const merged = { ...quiet, merged: ['example/garden-app#42'] }
    const note = 'the nightly deploy, then a look at the logs of both machines'
    assert.equal(textOf(garden(1, { ...merged, waitsOn: note })), `Waits for: ${note}`, 'in full')
    assert.equal(textOf(garden(1, { ...merged, status: 'planned' })), 'Nobody: not started')
    assert.equal(textOf(garden(1, { ...merged, waitsOn: null })), 'Bot: goes on, you merged #42')
    assert.equal(textOf(garden(1, { ...merged, status: 'in_progress' })), 'Bot: goes on, you merged #42')
  }))

test('a time of another day is its weekday, past a week its date, and whole under the pointer', () =>
  inLanguage('en', () => {
    const since = (ago: number) => labelOf(garden(1, stalled({ kind: 'missed_wake', at: now - ago, yours: true })))
    const day = (ago: number, options: Intl.DateTimeFormatOptions) =>
      new Date(now - ago).toLocaleDateString('en-US', options)
    assert.equal(since(2 * DAY).text, `You: nudge it, missed ${day(2 * DAY, { weekday: 'short' })}`)
    assert.equal(since(9 * DAY).text, `You: nudge it, missed ${day(9 * DAY, { month: 'short', day: 'numeric' })}`)
    assert.ok(since(2 * DAY).tip.includes(day(2 * DAY, { month: 'short', day: 'numeric' })))
    assert.match(since(2 * DAY).tip, /\d:\d\d [AP]M/)
  }))

test('while one answer of a thread leaves, what else it needs from you stays said', () =>
  inLanguage('en', () => {
    const leaves = (item: BotItem) => ({ leaving: item.number === 1 })
    const silent = garden(2, stalled({ kind: 'missed_wake', at: at(14), yours: true }))
    assert.equal(thread([garden(1), garden(2)], [], leaves).text, 'You: question')
    assert.equal(thread([garden(1), silent], [], leaves).text, 'You: nudge it, missed 2:00 PM')
    assert.equal(
      thread([garden(1), garden(2, { ...quiet, status: 'in_progress' })], [], leaves).text,
      'Bot: gets your answer in a few seconds'
    )
  }))

test('an answer that did not leave is said on its thread, whichever of its questions is on show', () =>
  inLanguage('en', () => {
    for (const number of [1, 2]) {
      const label = thread([garden(1), garden(2)], [], (item) => ({
        unsent: item.number === number ? 'Not sent: no network' : null
      }))
      assert.equal(label.text, 'You: answer not sent, 1 more question')
    }
    const draft = { ...startDraft('q1', [{ question: 'Q', replies: [] }], now), held: { Q: 'May' } }
    assert.equal(
      textOf(garden(1, { questionId: 'q1' }), { draft }),
      'You: answer not sent',
      'picked and let go, as the panel closed'
    )
  }))

test('the pointer on a thread has every item in full, a silent bot too', () =>
  inLanguage('en', () => {
    const silent = garden(2, stalled({ kind: 'missed_wake', at: now - 2 * DAY, yours: true }))
    const { text, tip } = thread([garden(1), silent])
    assert.equal(text, 'You: question, 1 to nudge')
    assert.match(tip, /^2 You: nudge it, missed \w+, \w+ \d+ \d+:\d\d [AP]M$/m)
  }))

test('notes not sent stand beside the question, which is said first and never left out', () =>
  inLanguage('en', () => {
    const notes = { unsent: 2, unknown: 0 }
    assert.equal(textOf(garden(1), { notes }), 'You: question, 2 notes not sent')
    assert.equal(textOf(garden(1), { notes: { unsent: 0, unknown: 1 } }), 'You: question, 1 note may not have arrived')
    assert.equal(textOf(garden(1), { notes, fresh: true }), 'You: new question, 2 notes not sent')
    assert.equal(textOf(garden(1, { moreQuestions: 2 }), { notes }), 'You: 3 questions, 2 notes not sent')
    assert.equal(textOf(garden(1)), 'You: question')
  }))

test('notes left where somebody else has to act are yours, and the tip tells the two apart', () =>
  inLanguage('en', () => {
    const notes = { unsent: 2, unknown: 0 }
    const of = (item: BotItem, more: Parameters<typeof textOf>[1] = {}) => {
      const { who, text, tip } = itemLabel(item, held(item, boardOf([item]), { notes, ...more }), now)
      return [who, text, tip]
    }
    const WAIT = 'Your notes wait for you: 2 notes not sent'
    assert.deepEqual(of(garden(1, { ...quiet, status: 'in_progress' })), [
      'you',
      'You: 2 notes not sent',
      `${WAIT}\nBot: working`
    ])
    assert.deepEqual(of(garden(1, { ...quiet, status: 'waiting', waitsOn: 'the print shop' })), [
      'you',
      'You: 2 notes not sent',
      `${WAIT}\nWaits for: the print shop`
    ])
    const [who, text, tip] = of(garden(1, { snoozedUntil: now + 3 * 86_400_000 }))
    assert.equal(who, 'nobody')
    assert.match(text!, /^Nobody: snoozed to .*, 2 notes not sent$/)
    assert.match(tip!, /^Your notes wait for you: 2 notes not sent\nNobody: snoozed to .*$/)
    assert.match(of(garden(1), { leaving: true })[1]!, /^Bot: .*, 2 notes not sent$/)
  }))

test('a thread sums the notes of all its items, and its tip has those of each', () =>
  inLanguage('en', () => {
    const asks = garden(1)
    const works = garden(2, { ...quiet, status: 'in_progress' })
    const label = (items: BotItem[]) => thread(items, [], () => ({ notes: { unsent: 1, unknown: 0 } }))
    assert.equal(label([garden(1), garden(2)]).text, 'You: 2 questions, 2 notes not sent')
    const both = label([asks, works])
    assert.equal(both.text, 'You: question, 2 notes not sent')
    assert.deepEqual(both.tip.split('\n'), [
      '1 You: question, 1 note not sent',
      '2 Bot: working. Your notes wait for you: 1 note not sent'
    ])
    const none = label([works, garden(3, { ...quiet, status: 'in_progress' })])
    assert.deepEqual([none.who, none.text], ['you', 'You: 2 notes not sent'])
  }))
