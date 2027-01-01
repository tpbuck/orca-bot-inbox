import { assert, test } from 'orca/testing'
import { changeThreads } from '../focus'
import type { Board, BotItem, PrCheck } from '../protocol'
import { DAY, NOW, inLanguage, item } from '../test-fixtures'
import { NO_FILTER, filterFrom, filterName, isOn, listOf, type Filter, type Listed } from './list'

const one = (number: number, fields: Partial<BotItem> = {}) =>
  item({ number, bot: 'Tool Shed', activityAt: NOW - 2 * DAY, ...fields })
const working = { status: 'in_progress' as const, question: null }
const ITEMS = [
  one(1),
  one(2, { activityAt: NOW - 10_000 }),
  one(3, { bot: 'Seed Keeper', activityAt: NOW - 9 * DAY }),
  one(4, { bot: 'Seed Keeper', ...working }),
  one(5, { ...working, snoozedUntil: NOW + DAY }),
  one(6, { bot: 'Seed Keeper', status: 'planned' })
]
const board = (items = ITEMS, more: Partial<Board> = {}): Board => ({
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
  threads: [],
  ...more
})
const list = (filter: Partial<Filter> = {}, on = board(), open: Parameters<typeof listOf>[3] = null) =>
  listOf(on, { ...NO_FILTER, ...filter }, NOW, open)
const rows = ({ groups }: Listed) => groups.map(({ kind, items }) => [kind, ...items.map((each) => each.number)])
const headings = ({ groups }: Listed) => groups.map(({ kind, count }) => [kind, count])
const kindCounts = (listed: Listed) => listed.kinds.map(({ count }) => count)

test('the list holds every open item not pinned, in its groups, and its count is that of its rows', () => {
  const threads = changeThreads([], { do: 'pin', bot: 'Tool Shed', number: 1 }, ITEMS, NOW, 't1')
  const listed = list({}, board(ITEMS, { threads }))
  assert.deepEqual(rows(listed), [
    ['lastHour', 2],
    ['quiet', 3],
    ['working', 4],
    ['planned', 6],
    ['snoozed', 5]
  ])
  assert.deepEqual([listed.shown, listed.all, listed.pinned], [5, 5, 1])
  assert.equal(listed.groups.flatMap(({ items }) => items).length, listed.shown)
})

test('one of the five, one topic and one bot can be on together, and an item has to fit all', () => {
  assert.deepEqual(rows(list({ kind: 'questions' })), [['questions', 1]])
  assert.deepEqual(rows(list({ bot: 'Seed Keeper' })), [
    ['quiet', 3],
    ['working', 4],
    ['planned', 6]
  ])
  assert.deepEqual(rows(list({ kind: 'questions', bot: 'Seed Keeper' })), [])
  const topical = board([one(1, { scope: 'Paths' }), one(2)])
  assert.deepEqual(rows(list({ topic: 'Paths' }, topical)), [['questions', 1]])
  assert.deepEqual(list({ topic: 'Paths' }, topical).topics, [
    { name: 'Paths', count: 1 },
    { name: 'Tool Shed', count: 1 }
  ])
  const members = ['Seed Keeper']
  const groups = [{ id: 'g1', name: 'Garden Group', members }] as Board['groups']
  assert.equal(list({ group: { id: 'g1', name: 'Garden' } }, board(ITEMS, { groups })).shown, 3)
})

test('each count follows the other filters, never its own', () => {
  assert.deepEqual(kindCounts(list()), [0, 0, 1, 0, 1, 1])
  assert.deepEqual(kindCounts(list({ kind: 'quiet' })), [0, 0, 1, 0, 1, 1])
  assert.deepEqual(kindCounts(list({ bot: 'Tool Shed' })), [0, 0, 1, 0, 0, 1])
  const bots = (listed: Listed) => listed.bots.map(({ name, count }) => [name, count])
  assert.deepEqual(bots(list({ kind: 'quiet', bot: 'Tool Shed' })), [
    ['Seed Keeper', 1],
    ['Tool Shed', 0]
  ])
})

test('a filter says what it hides that waits on you, and what it fits among the pinned', () => {
  const threads = changeThreads([], { do: 'pin', bot: 'Tool Shed', number: 1 }, ITEMS, NOW, 't1')
  const listed = list({ kind: 'questions' }, board([...ITEMS, one(7)], { threads }))
  assert.deepEqual(rows(listed), [['questions', 7]])
  assert.deepEqual(
    listed.hidden.map((each) => each.number),
    [2, 3],
    'not the pinned one, which is in sight'
  )
  assert.equal(listed.pinnedToo, 1)
  assert.deepEqual(list().hidden, [])
})

test('a filter whose bot, group or topic is gone stays on, matches nothing, and stays in its menu', () => {
  for (const filter of [{ bot: 'Gone' }, { topic: 'Gone' }, { group: { id: 'g9', name: 'Gone' } }]) {
    const listed = list(filter)
    assert.equal(listed.shown, 0)
    assert.equal(listed.hidden.length, 3)
    assert.equal(filterName({ ...NO_FILTER, ...filter }, board()), 'Gone')
  }
  assert.deepEqual(
    list({ bot: 'Gone' }).bots.find(({ name }) => name === 'Gone'),
    { name: 'Gone', count: 0 }
  )
  assert.deepEqual(
    list({ topic: 'Gone' }).topics.find(({ name }) => name === 'Gone'),
    { name: 'Gone', count: 0 }
  )
  assert.deepEqual(list({ group: { id: 'g9', name: 'Gone' } }).teams, [{ id: 'g9', name: 'Gone', count: 0 }])
})

test('the open item keeps its row, whatever became of it, and is counted where it belongs now', () => {
  const answered = one(1, { status: 'waiting', answeredAt: NOW })
  const items = [answered, ...ITEMS.slice(1)]
  const open = { key: 'Tool Shed#1', spot: { kind: 'questions' as const, at: NOW } }
  assert.deepEqual(rows(list({ kind: 'questions' }, board(items), open)), [['questions', 1]])
  const without = list({}, board(items))
  for (const filter of [{}, { kind: 'questions' as const }])
    assert.deepEqual(kindCounts(list(filter, board(items), open)), kindCounts(without))
  assert.deepEqual(kindCounts(without), [0, 0, 1, 0, 1, 0])
  assert.deepEqual(headings(list({ kind: 'questions' }, board(items), open)), [['questions', 0]])
  assert.equal(list({ kind: 'questions' }, board(items), open).shown, 0)
  assert.deepEqual(rows(list({ kind: 'questions' }, board(items))), [], 'folded, it goes where it belongs')
  // what moves it since does not take it to the top of its group either
  const later = [answered, one(7, { activityAt: NOW - 2 * DAY })].map((each) => ({
    ...each,
    status: 'needs_you' as const
  }))
  const at = { kind: 'questions' as const, at: NOW - 3 * DAY }
  const kept = { key: 'Tool Shed#1', spot: at }
  assert.deepEqual(rows(list({ kind: 'questions' }, board([{ ...later[0]!, activityAt: NOW }, later[1]!]), kept)), [
    ['questions', 7, 1]
  ])
  // opened by a link while a filter hides it, it shows all the same, and the filter counts what it fits
  const linked = list({ kind: 'quiet' }, board(), { key: 'Tool Shed#1', spot: null })
  assert.deepEqual(rows(linked), [
    ['quiet', 3],
    ['questions', 1]
  ])
  assert.equal(linked.shown, 1)
})

test('the ages go by the time it is now, not when the board was read', () => {
  assert.deepEqual(rows(listOf(board([one(2, { activityAt: NOW })]), NO_FILTER, NOW + 6 * DAY, null)), [['quiet', 2]])
})

test('a filter is named by all that is on, and a group by its name today', async () => {
  await inLanguage('en', () => {
    const groups = [{ id: 'g1', name: 'Garden Group', members: [] }] as unknown as Board['groups']
    const filter: Filter = { kind: 'lastHour', topic: 'Paths', bot: null, group: { id: 'g1', name: 'Old' } }
    assert.equal(filterName(filter, board([], { groups })), 'Last hour, Paths, Garden Group')
    assert.ok(isOn(filter) && !isOn(NO_FILTER))
  })
})

test('a filter is read back from the store, less what is not in its shape', () => {
  const filter: Filter = { kind: 'quiet', topic: 'Paths', bot: 'Tool Shed', group: null }
  assert.deepEqual(filterFrom(JSON.parse(JSON.stringify(filter))), filter)
  const team: Filter = { ...NO_FILTER, group: { id: 'g1', name: 'Garden' } }
  assert.deepEqual(filterFrom(JSON.parse(JSON.stringify(team))), team)
  for (const odd of [null, 3, [], { kind: 'stalled', topic: 4, bot: {}, group: { id: 1 } }])
    assert.deepEqual(filterFrom(odd), NO_FILTER)
})

test('an item answered in the list keeps its place there, also under a filter it does not fit any more', () => {
  const answered = one(1, { ...working, activityAt: NOW })
  const on = board([one(7, { activityAt: NOW - DAY }), answered, one(8, { activityAt: NOW - 3 * DAY })])
  const held = new Map([['Tool Shed#1', { kind: 'questions' as const, at: NOW - 2 * DAY }]])
  const before = board([one(7, { activityAt: NOW - DAY }), one(1), one(8, { activityAt: NOW - 3 * DAY })])
  for (const filter of [NO_FILTER, { ...NO_FILTER, kind: 'questions' as const }])
    assert.deepEqual(rows(listOf(on, filter, NOW, null, held)), rows(listOf(before, filter, NOW, null)))
  assert.notDeepEqual(rows(listOf(on, NO_FILTER, NOW, null)), rows(listOf(before, NO_FILTER, NOW, null)))
})

test('the ready group, its count and its filter hold only what asks you for its merge, and each item once', () => {
  const pr = { repo: 'example/garden-app', number: 42 }
  const url = 'https://github.com/example/garden-app/pull/42'
  const merge = { base: 'main', head: 'a1', mergeable: 'MERGEABLE' as const, changesRequested: false }
  const linked = { prs: [{ ...pr, url, title: null, state: 'open' as const, checks: null }] }
  const said = { ...linked, saidReady: ['example/garden-app#42'] }
  const items = [
    one(1, said),
    one(2, linked),
    one(3, { ...said, ...working }),
    one(4, { ...linked, ...working }),
    one(5, { ...said, snoozedUntil: NOW + DAY }),
    one(6, said)
  ]
  const found = (...checks: PrCheck[]) => [{ ...pr, state: 'none' as const, checks, merge }]
  const quality = {
    ...Object.fromEntries(items.map((each) => [`Tool Shed#${each.number}`, found()])),
    'Tool Shed#6': found({ name: 'test', state: 'fail' })
  }
  const on = board(items, { quality })
  assert.deepEqual(rows(list({}, on)), [
    ['ready', 1],
    ['questions', 6, 2],
    ['working', 4, 3],
    ['snoozed', 5]
  ])
  assert.deepEqual(rows(list({ kind: 'ready' }, on)), [['ready', 1]])
  assert.deepEqual(kindCounts(list({}, on)), [1, 0, 0, 0, 0, 2])
  assert.equal(list({}, on).waiting, 3)
})

test('while a card is open or was just answered, the ready heading, count and filter go by the rule, its row stays', () => {
  const pr = { repo: 'example/garden-app', number: 42 }
  const link = { ...pr, url: 'https://github.com/example/garden-app/pull/42', title: null, state: null, checks: null }
  const merge = { base: 'main', head: 'a1', mergeable: 'MERGEABLE' as const, changesRequested: false }
  const passed: PrCheck[] = [{ name: 'test', state: 'pass' }]
  const asking = (number: number, fields: Partial<BotItem> = {}) =>
    one(number, { prs: [link], saidReady: ['example/garden-app#42'], ...fields })
  const read = { ...pr, state: 'none' as const, checks: passed, merge }
  const quality = (failed: number[]) =>
    Object.fromEntries(
      [1, 2, 3].map((n) => [
        `Tool Shed#${n}`,
        [{ ...read, checks: failed.includes(n) ? [{ name: 'test', state: 'fail' as const }] : passed }]
      ])
    )
  const spot = (kind: 'ready' | 'questions') => ({ kind, at: NOW - 2 * DAY })
  const three = [asking(1), asking(2), asking(3)]
  for (const [what, items, failed] of [
    ['a check fails', three, [1]],
    ['its bot goes back to work', [asking(1, working), asking(2), asking(3)], []],
    ['it is merged, with a question left', [asking(1, { merged: ['example/garden-app#42'] }), asking(2), asking(3)], []]
  ] as const) {
    const on = board([...items], { quality: quality([...failed]) })
    const key = 'Tool Shed#1'
    for (const filter of [NO_FILTER, { ...NO_FILTER, kind: 'ready' as const }])
      for (const listed of [
        listOf(on, filter, NOW, { key, spot: spot('ready') }),
        listOf(on, filter, NOW, null, new Map([[key, spot('ready')]]))
      ]) {
        assert.equal(kindCounts(listed)[0], 2, what)
        assert.deepEqual(headings(listed)[0], ['ready', 2], what)
        assert.equal(rows(listed)[0]!.length, 4, `${what}: its row stays`)
        assert.equal(listed.shown, filter.kind ? 2 : 3, what)
      }
  }
  // the other way round: one that becomes ready while it is open is counted there at once
  const came = listOf(board(three, { quality: quality([]) }), NO_FILTER, NOW, {
    key: 'Tool Shed#1',
    spot: spot('questions')
  })
  assert.equal(kindCounts(came)[0], 3)
  assert.deepEqual(headings(came), [
    ['ready', 3],
    ['questions', 0]
  ])
  assert.deepEqual(rows(came)[1], ['questions', 1])
})

test('what is not known yet to be ready is said by the ready filter as each other filter leaves it, and by no other', () => {
  const repo = 'example/garden-app'
  const asking = (number: number, bot: string, fields: Partial<BotItem> = {}) => {
    const url = `https://github.com/${repo}/pull/${number}`
    const prs = [{ repo, number, url, title: null, state: null, checks: null }]
    return one(number, { bot, prs, saidReady: [`${repo}#${number}`], ...fields })
  }
  const items = [
    asking(1, 'Tool Shed'),
    asking(2, 'Seed Keeper'),
    asking(3, 'Seed Keeper'),
    asking(4, 'Tool Shed'),
    asking(5, 'Tool Shed', { snoozedUntil: NOW + DAY }),
    asking(6, 'Tool Shed', working),
    one(7)
  ]
  const threads = changeThreads([], { do: 'pin', bot: 'Tool Shed', number: 4 }, items, NOW, 't1')
  const merge = { base: 'main', head: 'a1', mergeable: 'MERGEABLE' as const, changesRequested: false }
  const quality = {
    'Seed Keeper#2': [{ repo, number: 2, state: 'none' as const, checks: [], merge }],
    'Seed Keeper#3': [{ repo, number: 3, state: 'failed' as const, reason: 'offline' }]
  }
  const on = board(items, { threads, quality })
  const ready = (listed: Listed) => listed.kinds[0]
  assert.deepEqual(ready(list({}, on)), { kind: 'ready', count: 1, checking: 1, unread: 1 })
  assert.deepEqual(list({}, on).groups[0], { ...list({}, on).groups[0], kind: 'ready', checking: 1, unread: 1 })
  assert.deepEqual(ready(list({ bot: 'Tool Shed' }, on)), { kind: 'ready', count: 0, checking: 1 })
  assert.deepEqual(ready(list({ bot: 'Seed Keeper' }, on)), { kind: 'ready', count: 1, unread: 1 })
  // with the filter on, so do the choices beside it, and what it fits among the pinned
  const filtered = list({ kind: 'ready' }, on)
  assert.deepEqual(filtered.unsettled, { checking: 1, unread: 1 })
  assert.deepEqual(filtered.pinnedUnsettled, { checking: 1 })
  assert.deepEqual(filtered.bots, [
    { name: 'Seed Keeper', count: 1, unread: 1 },
    { name: 'Tool Shed', count: 0, checking: 1 }
  ])
  assert.deepEqual(list({}, on).unsettled, {})
  // GitHub did not decide in time
  const undecided = { ...merge, mergeable: 'UNKNOWN' as const }
  const late = { 'Seed Keeper#2': [{ ...quality['Seed Keeper#2'][0]!, merge: undecided }] }
  assert.deepEqual(ready(list({ bot: 'Seed Keeper' }, board([items[1]!], { quality: late }))), {
    kind: 'ready',
    count: 0,
    unread: 1
  })
  assert.deepEqual(list({ kind: 'questions' }, on).groups[0]!.kind, 'questions')
})

test('a bot not read leaves what is ready open for the filters that take it in, and for no other', () => {
  const groups = [
    { id: 'g1', name: 'Shed Group', members: ['Tool Shed'] },
    { id: 'g2', name: 'Seed Group', members: ['Seed Keeper'] }
  ]
  const ready = (filter: Partial<Filter>, on: Board) => list(filter, on).kinds[0]
  const reading = board(ITEMS, { groups, reading: ['Seed Keeper'] })
  assert.deepEqual(ready({}, reading), { kind: 'ready', count: 0, reading: true })
  assert.deepEqual(ready({ bot: 'Tool Shed' }, reading), { kind: 'ready', count: 0 })
  assert.deepEqual(ready({ bot: 'Seed Keeper' }, reading), { kind: 'ready', count: 0, reading: true })
  assert.deepEqual(ready({ group: groups[0]! }, reading), { kind: 'ready', count: 0 })
  assert.deepEqual(ready({ group: groups[1]! }, reading), { kind: 'ready', count: 0, reading: true })
  const away = board(ITEMS, { groups, failures: [{ bot: 'Seed Keeper', reason: 'offline' }] })
  assert.deepEqual(ready({}, away), { kind: 'ready', count: 0, away: true })
  assert.deepEqual(ready({ bot: 'Tool Shed' }, away), { kind: 'ready', count: 0 })
  // a computer that does not answer, whose bots are not known
  const unreached = [{ server: 'Greenhouse', bots: [], whole: true, at: null, reason: 'offline' }]
  assert.deepEqual(ready({}, board(ITEMS, { groups, unreached })), { kind: 'ready', count: 0, away: true })
  assert.deepEqual(ready({ bot: 'Tool Shed' }, board(ITEMS, { groups, unreached })), { kind: 'ready', count: 0 })
  assert.ok(
    list({}, reading)
      .kinds.slice(1)
      .every((one) => !('reading' in one))
  )
})

test('a silent bot has a group and a filter of its own after what is ready to merge, and a snoozed one is in neither', () => {
  const stalled = {
    kind: 'missed_wake' as const,
    at: NOW - DAY,
    nudgedAt: null,
    autoNudged: false,
    yours: true as const
  }
  const silent = { status: 'waiting' as const, question: null, questionId: null, stalled }
  const items = [one(1), one(2, silent), one(3, { ...silent, snoozedUntil: NOW + DAY })]
  const listed = list({}, board(items))
  assert.deepEqual(rows(listed), [
    ['silent', 2],
    ['questions', 1],
    ['snoozed', 3]
  ])
  assert.equal(listed.waiting, 2, 'it counts as waiting on the person')
  assert.deepEqual(rows(list({ kind: 'silent' }, board(items))), [['silent', 2]])
  assert.deepEqual(
    list({ kind: 'questions' }, board(items)).hidden.map((each) => each.number),
    [2]
  )
})

test('bots still being read leave open what of the list is ready to merge, never what of the pinned threads is', () => {
  const threads = changeThreads([], { do: 'pin', bot: 'Tool Shed', number: 1 }, ITEMS, NOW, 't1')
  const listed = list(
    { kind: 'ready' },
    board(ITEMS, { threads, reading: ['Tool Shed'], failures: [{ bot: 'Weeder', reason: 'away' }] })
  )
  assert.deepEqual(listed.unsettled, { reading: true, away: true })
  assert.deepEqual(listed.pinnedUnsettled, {}, 'its items are in sight, read or not')
})
