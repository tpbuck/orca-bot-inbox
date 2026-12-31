import { assert, test } from 'orca/testing'
import type { Board, BotItem, Thread } from './protocol'
import {
  changeThreads,
  MAX_THREADS,
  missingItems,
  needsYouNow,
  PILES,
  countOf,
  pilesOf,
  restOf,
  threadsFrom,
  threadView,
  withClosed,
  withItems,
  itemOnCard,
  isYourTurn,
  openByItself,
  stillYours,
  turnsOf
} from './focus'
import { itemKey } from './items'
import { DAY, item, NOW } from './test-fixtures'

const board = (items: BotItem[], threads: Thread[] = [], fields: Partial<Board> = {}): Board => ({
  items,
  closed: [],
  failures: [],
  unreached: [],
  loadedAt: NOW,
  groups: [],
  avatars: {},
  snoozedHere: [],
  areas: {},
  colors: {},
  watchdogs: [],
  codeHealth: [],
  quality: {},
  threads,
  ...fields
})
const BOT = 'Garden Builder'
const garden = (number: number, fields: Partial<BotItem> = {}) =>
  item({ number, bot: BOT, title: `Item ${number}`, uid: `uid-${number}`, ...fields })
const working = { status: 'in_progress' as const }
/** Threads pinned one after the other, each with one item, ids t1, t2... */
const pinned = (...items: BotItem[]): Thread[] =>
  items.reduce<Thread[]>(
    (threads, one, at) =>
      changeThreads(threads, { do: 'pin', bot: one.bot, number: one.number }, items, NOW, `t${at + 1}`),
    []
  )
const numbers = (thread: Thread) => thread.items.map((one) => one.number)
const change = (threads: Thread[], what: Parameters<typeof changeThreads>[1], items: BotItem[]) =>
  changeThreads(threads, what, items, NOW, 'new')

test('pinning an item starts a thread with it; pinning it again, or an item not on the board, changes nothing', () => {
  const items = [garden(42)]
  const threads = pinned(items[0]!)
  assert.deepEqual(threads, [
    {
      id: 't1',
      name: null,
      items: [{ bot: BOT, number: 42, uid: 'uid-42', title: 'Item 42', addedAt: NOW, closed: null }],
      out: []
    }
  ])
  assert.equal(change(threads, { do: 'pin', bot: BOT, number: 42 }, items), threads)
  assert.equal(change(threads, { do: 'pin', bot: BOT, number: 9 }, items), threads)
})

test('a fourth pin waits for the thread it replaces, takes its place, and gives its items back to the list', () => {
  const items = [1, 2, 3, 4].map((number) => garden(number))
  const three = pinned(...items.slice(0, 3))
  assert.equal(three.length, MAX_THREADS)
  assert.equal(change(three, { do: 'pin', bot: BOT, number: 4 }, items), three)
  assert.equal(change(three, { do: 'pin', bot: BOT, number: 4, replace: 'gone' }, items), three)
  const next = change(three, { do: 'pin', bot: BOT, number: 4, replace: 't2' }, items)
  assert.deepEqual(next.map(numbers), [[1], [4], [3]])
  assert.deepEqual(
    restOf(board(items, next)).items.map((one) => one.number),
    [2]
  )
})

test('an item is in one thread only: adding it to another moves it, and a thread left empty goes', () => {
  const items = [garden(1), garden(2)]
  const next = change(pinned(...items), { do: 'add', thread: 't1', bot: BOT, number: 2 }, items)
  assert.deepEqual(next.map(numbers), [[1, 2]])
})

test('an item linked to one of the thread joins by itself, and so does one linked to that one', () => {
  const items = [
    garden(1, { request: { stage: 'agreed', steps: { done: 0, total: 0 } } }),
    garden(3, { partOf: { uid: 'uid-2', title: 'Item 2' } }),
    garden(2, { bot: 'Seed Keeper', partOf: { uid: 'uid-1', title: 'Item 1' } }),
    garden(4)
  ]
  const next = withItems(pinned(items[0]!), items, NOW)
  assert.deepEqual(numbers(next[0]!).sort(), [1, 2, 3])
  assert.equal(withItems(next, items, NOW + 1), next, 'nothing changed, nothing to store')
})

test('an item taken out stays out of every thread, even linked, until it is added by hand', () => {
  const items = [garden(1), garden(2, { partOf: { uid: 'uid-1', title: 'Item 1' } }), garden(7)]
  const joined = withItems(pinned(items[0]!, items[2]!), items, NOW)
  assert.deepEqual(joined.map(numbers), [[1, 2], [7]])
  const out = withItems(change(joined, { do: 'take_out', thread: 't1', bot: BOT, number: 2 }, items), items, NOW)
  assert.deepEqual(out.map(numbers), [[1], [7]])
  // its bot also has an item in the other thread, which must not call it new either
  assert.deepEqual(threadView(out[1]!, board(items, out)).strays, [])
  const back = change(out, { do: 'add', thread: 't1', bot: BOT, number: 2 }, items)
  assert.deepEqual(back.map(numbers), [[1, 2], [7]])
  assert.deepEqual(back[0]!.out, [])
})

test('taking out the last item ends the thread', () => {
  const items = [garden(1)]
  assert.deepEqual(change(pinned(...items), { do: 'take_out', thread: 't1', bot: BOT, number: 1 }, items), [])
})

test('a new item its bot opened and did not link is named, never guessed in; one of another bot is not', () => {
  const later = { createdAt: NOW + 1 }
  const items = [
    garden(1),
    garden(2, later),
    garden(3),
    garden(4, { ...later, bot: 'Seed Keeper' }),
    garden(5, { ...later, snoozedUntil: NOW + DAY })
  ]
  const threads = withItems(pinned(items[0]!), items, NOW + 2)
  assert.deepEqual(numbers(threads[0]!), [1])
  const { strays } = threadView(threads[0]!, board(items, threads))
  assert.deepEqual(
    strays.map((one) => [one.bot, one.items.map((entry) => entry.number)]),
    [[BOT, [2]]]
  )
  const left = change(threads, { do: 'leave_out', thread: 't1', bot: BOT, number: 2 }, items)
  assert.deepEqual(threadView(left[0]!, board(items, left)).strays, [])
  assert.ok(
    restOf(board(items, left)).items.some((one) => one.number === 2),
    'it stays in the folded list'
  )
})

test('a new item of a bot in two threads shows on both cards; added to one, it leaves the other', () => {
  const items = [garden(1), garden(2), garden(3, { createdAt: NOW + 1 })]
  const threads = pinned(items[0]!, items[1]!)
  const strays = (all: Thread[]) => all.map((one) => threadView(one, board(items, all)).strays.length)
  assert.deepEqual(strays(threads), [1, 1])
  assert.deepEqual(strays(change(threads, { do: 'add', thread: 't2', bot: BOT, number: 3 }, items)), [0, 0])
  // left out of one, it may still belong to the other
  assert.deepEqual(strays(change(threads, { do: 'leave_out', thread: 't2', bot: BOT, number: 3 }, items)), [1, 0])
})

test('a card goes by its first item, follows that title, and takes a name only here', () => {
  const items = [garden(1), garden(2)]
  const threads = change(pinned(items[0]!), { do: 'add', thread: 't1', bot: BOT, number: 2 }, items)
  const name = (all: Thread[], now = items) => threadView(all[0]!, board(now, all)).name
  assert.equal(name(threads), 'Item 1')
  const retitled = [garden(1, { title: 'Beds on a map' }), items[1]!]
  assert.equal(name(withItems(threads, retitled, NOW), retitled), 'Beds on a map')
  const renamed = change(threads, { do: 'rename', thread: 't1', name: '  Bed\n map ' }, items)
  assert.equal(name(renamed), 'Bed map')
  assert.equal(threadView(renamed[0]!, board(items, renamed)).botTitle, 'Item 1')
  assert.equal(name(withItems(renamed, retitled, NOW), retitled), 'Bed map')
  for (const back of [null, '   ', 'Item 1'])
    assert.equal(change(renamed, { do: 'rename', thread: 't1', name: back }, items)[0]!.name, null)
  assert.equal(change(threads, { do: 'rename', thread: 't1', name: 'x'.repeat(500) }, items)[0]!.name!.length, 200)
})

const threadOf = (items: BotItem[]): Thread[] =>
  items
    .slice(1)
    .reduce(
      (threads, one) => change(threads, { do: 'add', thread: 't1', bot: one.bot, number: one.number }, items),
      pinned(items[0]!)
    )
const look = (items: BotItem[], held: string[] = []) => {
  const threads = threadOf(items)
  return threadView(threads[0]!, board(items, threads), held)
}
const answered = { at: NOW - 60_000, answers: [{ question: 'Q?', reply: 'Yes' }], noReply: false }

test('a card shows the oldest question for you first and counts the others, whatever else goes on', () => {
  const view = look([
    garden(1, working),
    garden(2, { createdAt: NOW - DAY }),
    garden(3, { createdAt: NOW - 2 * DAY }),
    garden(4, { ...working, stalled: { kind: 'quiet', at: NOW - DAY, nudgedAt: null, autoNudged: false } })
  ])
  assert.deepEqual([view.state, view.shown?.number, view.needsYou], ['you', 3, 2])
})

test('with no question left a card says whose turn it is', () => {
  const states = (...items: BotItem[]) => look(items).state
  const stalled = { stalled: { kind: 'quiet' as const, at: NOW - DAY, nudgedAt: null, autoNudged: false } }
  const sent = garden(1, { status: 'waiting', answeredAt: answered.at, yourAnswer: answered })
  assert.equal(states(sent, garden(2, working)), 'sent')
  assert.equal(states(garden(1, working), garden(2, { status: 'waiting', waitsOn: 'a delivery' })), 'working')
  assert.equal(states(garden(2, { ...working, ...stalled }), sent), 'stalled')
  assert.equal(states(garden(1, { status: 'waiting', waitsOn: 'a delivery' })), 'waiting')
  assert.equal(states(garden(1, { status: 'planned' })), 'planned')
  // the bot has read the answer and not asked again: the worker leaves it waiting on nothing
  assert.equal(states(garden(1, { status: 'waiting', waitsOn: null, yourAnswer: answered })), 'working')
})

test('an answer sent leaves the card to the next question at once; one still leaving keeps it', () => {
  const sent = garden(1, { status: 'waiting', answeredAt: answered.at, yourAnswer: answered })
  const view = look([sent, garden(2)], [itemKey(sent)])
  assert.deepEqual([view.state, view.shown?.number, view.needsYou], ['you', 2, 1])
})

const PR = { repo: 'example/garden-app', number: 42 }
const linked = (state: 'open' | 'merged' = 'open') => [
  { ...PR, url: 'https://github.com/example/garden-app/pull/42', title: 'Map', state, checks: 'success' as const }
]
/** The board's read of that pull request, ready to merge, for each item given. */
const readyFor = (...items: BotItem[]): Partial<Board> => ({
  quality: Object.fromEntries(
    items.map((one) => [
      itemKey(one),
      [
        {
          ...PR,
          state: 'none' as const,
          checks: [],
          merge: { base: 'main', head: 'a1', mergeable: 'MERGEABLE' as const, changesRequested: false }
        }
      ]
    ])
  )
})

/** Its bot says that the pull request can be merged, in the question it asks. */
const said = { prs: linked(), saidReady: ['example/garden-app#42'] }

test('a pull request ready to merge is counted on the item whose question says so, which is your turn as any question', () => {
  const [question, ready] = [garden(1), garden(2, said)]
  const items = [question, ready, garden(3, working)]
  const threads = threadOf(items)
  const all = threadView(threads[0]!, board(items, threads, readyFor(ready)))
  assert.deepEqual([all.state, all.shown?.number, all.questions, all.ready], ['you', 1, 2, 1])
  const rest = items.slice(1)
  const later = threadView(threads[0]!, board(rest, threads, readyFor(ready)))
  assert.deepEqual([later.state, later.shown?.number, later.questions, later.ready], ['you', 2, 1, 1])
  assert.deepEqual(
    all.entries.map((one) => one.ready),
    [0, 1, 0]
  )
  assert.equal(isYourTurn(later) && isYourTurn(all), true)
  // merged from the panel a moment ago, set aside, or not said by its bot; at work on something else, it is not yours
  for (const [fields, yours] of [
    [{ merged: ['example/garden-app#42'] }, true],
    [{ saidReady: [] }, true],
    [{ snoozedUntil: NOW + DAY }, false],
    [working, false],
    [{ status: 'waiting' }, false]
  ] as [Partial<BotItem>, boolean][]) {
    const one = { ...ready, ...fields }
    const view = threadView(threads[0]!, board([one], threads, readyFor(one)))
    assert.equal(isYourTurn(view), yours)
    assert.equal(view.ready, 0)
  }
})

test('a pull request several items link is ready once: on the one whose question says so', () => {
  const items = [
    garden(1, { prs: linked() }),
    garden(2, said),
    garden(3, { ...working, prs: linked() }),
    // its bot asked before, and works on: the line it wrote then counts no more
    garden(4, { ...said, status: 'waiting' })
  ]
  const piles = pilesOf(board(items, [], readyFor(...items)), NOW)
  assert.deepEqual(
    piles.ready.map((one) => one.number),
    [2]
  )
})

test('a card counts every question its items ask, not only the first of each', () => {
  assert.equal(look([garden(1, { moreQuestions: 3 }), garden(2), garden(3, working)]).questions, 5)
})

test('the threads are yours or the bots’, each in the order pinned; an open one keeps its place', () => {
  const items = [garden(1, working), garden(2), garden(3)]
  const threads = pinned(...items)
  const all = board(items, threads)
  const { yours, bots } = turnsOf(threads.map((thread) => threadView(thread, all)))
  assert.deepEqual([yours.map((one) => one.id), bots.map((one) => one.id)], [['t2', 't3'], ['t1']])
})

test('the card open by itself is the first of yours, and stays while it is yours, whoever asks before it', () => {
  const items = [garden(1, working), garden(2), garden(3)]
  const threads = pinned(...items)
  const yours = (now: BotItem[]) => {
    const all = board(now, threads)
    return turnsOf(threads.map((thread) => threadView(thread, all))).yours
  }
  assert.equal(openByItself(yours(items)), itemKey(items[1]!))
  const earlier = [garden(1), garden(2), garden(3)]
  assert.equal(stillYours(yours(earlier), itemKey(items[1]!)), itemKey(items[1]!), 'never swapped')
  const answeredNow = [garden(1), garden(2, working), garden(3)]
  assert.equal(stillYours(yours(answeredNow), itemKey(items[1]!)), null)
  assert.equal(openByItself(yours(answeredNow)), itemKey(items[0]!))
  assert.equal(openByItself([]), null)
})

test('a snoozed item does not ask, and says so only when nothing else goes on', () => {
  const asleep = garden(1, { snoozedUntil: NOW + DAY })
  assert.deepEqual([look([asleep]).state, look([asleep]).needsYou], ['snoozed', 0])
  assert.equal(look([asleep]).shown?.number, 1, 'its card can still be opened, to bring it back')
  assert.equal(look([asleep, garden(2, working)]).state, 'working')
  assert.equal(look([asleep, garden(2)]).shown?.number, 2)
})

test('an item that is not listed is never taken for closed: only what Orca said of it closes it', () => {
  const items = [garden(1), garden(2)]
  const threads = threadOf(items)
  const gone = withItems(threads, [items[1]!], NOW)
  assert.equal(gone, threads)
  const view = threadView(gone[0]!, board([items[1]!], gone))
  assert.deepEqual([view.entries[0]!.state, view.unread, view.done], ['unread', 1, false])
  assert.equal(threadView(gone[0]!, board([], gone)).state, 'unread')
  // the worker asks Orca about it, unless its bot is the one that can't be read
  assert.deepEqual(
    missingItems(gone, board([items[1]!], gone)).map((one) => one.number),
    [1]
  )
  assert.deepEqual(missingItems(gone, board([], gone, { failures: [{ bot: BOT, reason: 'busy' }] })), [])
})

test('a thread remembers its closed items, is done once all are, and an item opened again is open again', () => {
  const items = [garden(1), garden(2)]
  const threads = threadOf(items)
  const one = withClosed(threads, new Map([[itemKey(items[0]!), { status: 'done' as const, at: NOW - 9 }]]))
  assert.equal(threadView(one[0]!, board([items[1]!], one)).done, false)
  const both = withClosed(one, new Map([[itemKey(items[1]!), { status: 'canceled' as const, at: NOW - 5 }]]))
  const view = threadView(both[0]!, board([], both))
  assert.deepEqual([view.done, view.state, view.closedAt, view.shown], [true, 'closed', NOW - 5, null])
  assert.deepEqual(missingItems(both, board([], both)), [])
  // it stays until it is cleared
  assert.equal(withItems(both, [], NOW + DAY), both)
  assert.deepEqual(change(both, { do: 'unpin', thread: 't1' }, []), [])
  const reopened = withItems(both, [items[0]!], NOW)
  assert.equal(reopened[0]!.items[0]!.closed, null)
  assert.equal(threadView(reopened[0]!, board([items[0]!], reopened)).state, 'you')
})

test('items of the same number on two computers are told apart by their bot', () => {
  const [here, there] = [garden(42), item({ number: 42, bot: 'Lighthouse', uid: 'uid-nas' })]
  const items = [here, there]
  const threads = pinned(here)
  assert.deepEqual(restOf(board(items, threads)).items, [there])
  const closed = withClosed(threads, new Map([[itemKey(there), { status: 'done' as const, at: NOW }]]))
  assert.equal(closed, threads)
})

test('no open item is ever missing from both Focus and the folded list', () => {
  // every status, set aside, answered, stuck, unread bots: whatever is pinned, added, taken or left out
  const items = [
    garden(1),
    garden(2, { partOf: { uid: 'uid-1', title: 'Item 1' } }),
    garden(3, working),
    garden(4, { status: 'planned' }),
    garden(5, { status: 'waiting', waitsOn: 'rain' }),
    garden(6, { snoozedUntil: NOW + DAY }),
    garden(7, { status: 'waiting', answeredAt: NOW, yourAnswer: answered }),
    garden(8, { createdAt: NOW + 5 }),
    item({ number: 1, bot: 'Lighthouse' }),
    item({ number: 3, bot: 'Lighthouse', ...working })
  ]
  let threads: Thread[] = []
  const steps: Parameters<typeof changeThreads>[1][] = [
    { do: 'pin', bot: BOT, number: 1 },
    { do: 'pin', bot: 'Lighthouse', number: 1 },
    { do: 'add', thread: 's0', bot: BOT, number: 6 },
    { do: 'take_out', thread: 's0', bot: BOT, number: 2 },
    { do: 'leave_out', thread: 's0', bot: BOT, number: 8 },
    { do: 'pin', bot: BOT, number: 5 },
    { do: 'pin', bot: BOT, number: 7, replace: 's1' },
    { do: 'rename', thread: 's0', name: 'Beds' },
    { do: 'unpin', thread: 's5' }
  ]
  steps.forEach((step, at) => {
    threads = withItems(changeThreads(threads, step, items, NOW, `s${at}`), items, NOW)
    const all = board(items, threads)
    const inFocus = threads.flatMap((one) => threadView(one, all).entries.flatMap((entry) => entry.item ?? []))
    const shown = [...inFocus, ...restOf(all).items].map(itemKey).sort()
    assert.deepEqual(shown, items.map(itemKey).sort(), `after ${step.do}`)
  })
})

const MINUTE = 60_000
/** Thirty minutes past a local midnight. */
const JUST_AFTER_MIDNIGHT = new Date(new Date(NOW).toDateString()).getTime() + 30 * MINUTE
/** The pile of an item that last moved then: a part of the recent one says which. */
const pileAt = (activityAt: number, now: number, fields: Partial<BotItem> = {}) => {
  const one = garden(2, { activityAt, ...fields })
  const piles = pilesOf(board([garden(1), one], pinned(garden(1)), fields.prs ? readyFor(one) : {}), now)
  const found = PILES.filter((kind) => piles[kind].length)
  assert.ok(found.length <= 1 && countOf(piles) === found.length, 'in one pile at most')
  if (found[0] === 'recent') return piles.lastHour ? 'last hour' : 'earlier today'
  return found[0] ?? null
}

test('an item is in the pile of its age: the last hour, earlier today, quiet for 5 days, or the other questions', () => {
  const midday = new Date(new Date(NOW).toDateString()).getTime() + 12 * 60 * MINUTE
  const ages: [number, string][] = [
    [0, 'last hour'],
    [59, 'last hour'],
    [60, 'last hour'],
    [61, 'earlier today'],
    [12 * 60, 'earlier today'],
    [12 * 60 + 1, 'questions'],
    [5 * 24 * 60 - 1, 'questions'],
    [5 * 24 * 60, 'quiet'],
    [90 * 24 * 60, 'quiet']
  ]
  for (const [minutes, pile] of ages) assert.equal(pileAt(midday - minutes * MINUTE, midday), pile, `${minutes} min`)
  // a computer whose clock is ahead
  assert.equal(pileAt(midday + MINUTE, midday), 'last hour')
})

test('just after midnight the last hour reaches into yesterday, and earlier today does not', () => {
  assert.equal(pileAt(JUST_AFTER_MIDNIGHT - 59 * MINUTE, JUST_AFTER_MIDNIGHT), 'last hour')
  assert.equal(pileAt(JUST_AFTER_MIDNIGHT - 61 * MINUTE, JUST_AFTER_MIDNIGHT), 'questions')
})

test('ready to merge comes before any age', () => {
  const withPr = said
  for (const age of [MINUTE, 2 * DAY, 6 * DAY]) assert.equal(pileAt(NOW - age, NOW, withPr), 'ready')
  assert.equal(pileAt(NOW - 2 * DAY, NOW), 'questions')
  assert.equal(pileAt(NOW - 6 * DAY, NOW, working), null)
  assert.equal(pileAt(NOW - 6 * DAY, NOW, { ...said, ...working }), null)
  assert.equal(pileAt(NOW - 2 * DAY, NOW, { prs: linked() }), 'questions', 'its bot does not say so')
  for (const age of [MINUTE, 2 * DAY, 6 * DAY])
    assert.equal(pileAt(NOW - age, NOW, { snoozedUntil: NOW + DAY }), null, 'set aside')
})

test('each item not pinned that waits on you is counted once, the latest first but the quiet ones oldest first', () => {
  const withPr = said
  const items = [
    garden(1),
    garden(2, { activityAt: NOW - 6 * DAY }),
    garden(3, { activityAt: NOW - 9 * DAY }),
    garden(4, { activityAt: NOW - 2 * MINUTE }),
    garden(5, { activityAt: NOW - MINUTE }),
    garden(6, { activityAt: NOW - 3 * DAY }),
    garden(7, { activityAt: NOW - 2 * DAY }),
    garden(8, { ...withPr, activityAt: NOW - 8 * DAY }),
    garden(9, { ...withPr, activityAt: NOW }),
    garden(10, { ...working, activityAt: NOW }),
    garden(11, { activityAt: NOW, snoozedUntil: NOW + DAY })
  ]
  const all = board(items, pinned(items[0]!), readyFor(items[7]!, items[8]!))
  const piles = pilesOf(all, NOW)
  const numbers = PILES.map((kind) => [kind, ...piles[kind].map((one) => one.number)])
  assert.deepEqual(numbers, [
    ['ready', 9, 8],
    ['recent', 5, 4],
    ['quiet', 3, 2],
    ['questions', 7, 6]
  ])
  assert.deepEqual([piles.lastHour, piles.earlier], [2, 0])
  assert.equal(countOf(piles), restOf(all).items.filter((one) => needsYouNow(one, all)).length)
})

test('a board read long ago is counted by the time it is now, snoozes included', () => {
  const asks = garden(2, { activityAt: NOW - MINUTE })
  const snoozed = garden(3, { activityAt: NOW - MINUTE, snoozedUntil: NOW + DAY })
  const old = board([garden(1), asks, snoozed], pinned(garden(1)))
  assert.deepEqual(
    pilesOf(old, NOW).recent.map((one) => one.number),
    [2]
  )
  const later = pilesOf(old, NOW + 6 * DAY)
  assert.deepEqual(later.quiet.map((one) => one.number).sort(), [2, 3])
  assert.equal(countOf(later), 2)
})

test('threads read back from storage keep only well-formed ones', () => {
  const [thread] = pinned(garden(1))
  assert.deepEqual(threadsFrom(JSON.parse(JSON.stringify([thread]))), [thread])
  for (const nothing of [null, undefined, 'x', {}, [null], [{ ...thread, id: 3 }], [{ ...thread, items: [] }]])
    assert.deepEqual(threadsFrom(nothing), [])
  const odd = { ...thread, name: 4, out: 'x', items: [...thread!.items, { bot: 'B' }, null] }
  assert.deepEqual(threadsFrom([odd]), [thread])
})

test('threads pinned before the update keep their names, their order and their items', () => {
  // as version 0.3.1 wrote them
  const stored = [
    {
      id: 'b2',
      name: 'Bed map',
      out: ['Garden#7'],
      items: [
        { bot: 'Garden', number: 1, uid: 'u1', title: 'Arrange beds', addedAt: NOW - 2 * DAY, closed: null },
        {
          bot: 'Garden',
          number: 2,
          uid: 'u2',
          title: 'Label the paths',
          addedAt: NOW - 2 * DAY,
          closed: { at: NOW - DAY, status: 'done' }
        }
      ]
    },
    {
      id: 'a1',
      name: null,
      out: [],
      items: [{ bot: 'Kitchen', number: 1, uid: 'k1', title: 'Plan meals', addedAt: NOW - 2 * DAY, closed: null }]
    }
  ]
  const threads = threadsFrom(JSON.parse(JSON.stringify(stored)))
  assert.deepEqual(threads, stored)
  const views = threads.map((thread) => threadView(thread, board([], threads)))
  assert.deepEqual(
    views.map((view) => [view.name, view.entries.length]),
    [
      ['Bed map', 2],
      ['Plan meals', 1]
    ]
  )
})

test('an item being answered keeps its card while its answer can be taken back, then while it leaves', () => {
  const older = item({ number: 1, createdAt: NOW - 2 * DAY })
  const other = item({ number: 2, createdAt: NOW - DAY })
  assert.equal(look([older, other]).shown?.number, 1)
  assert.equal(look([older, other], [itemKey(other)]).shown?.number, 2)
})

test('an item given to another bot stays in its thread, under its new bot and number', () => {
  const threads = threadOf([garden(1), garden(2)])
  const given = item({ number: 7, bot: 'Seed Keeper', uid: 'uid-1', title: 'Item 1' })
  const next = withItems(threads, [given, garden(2)], NOW)
  assert.deepEqual(next[0]!.items.map(itemKey), ['Seed Keeper#7', itemKey(garden(2))])
  assert.deepEqual(restOf(board([given, garden(2)], next)).items, [])
})

test('an item of another request is not offered as new to a thread; one of the same request is', () => {
  const part = (uid: string) => ({ partOf: { uid, title: 'A request' } })
  const child = garden(1, part('r1'))
  const threads = threadOf([child])
  const strays = (other: BotItem) => threadView(threads[0]!, board([child, other], threads)).strays.length
  assert.equal(strays(garden(8, { createdAt: NOW + 1, ...part('r2') })), 0)
  assert.equal(strays(garden(8, { createdAt: NOW + 1, ...part('r1') })), 1)
  assert.equal(strays(garden(8, { createdAt: NOW + 1 })), 1)
})

test('a card shows the item whose answer can be taken back before the one unfolded in it', () => {
  const items = [garden(1), garden(2)]
  const threads = threadOf(items)
  const view = threadView(threads[0]!, board(items, threads))
  const shown = (leaving: number, expanded: string | null) =>
    itemOnCard(view, (one) => one.number === leaving, expanded)?.number
  assert.deepEqual(
    [shown(2, itemKey(items[0]!)), shown(0, itemKey(items[1]!)), shown(0, null)],
    [2, 2, view.shown!.number]
  )
})
