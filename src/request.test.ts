import { assert, test } from 'orca/testing'
import type { Board, ClosedItem } from './protocol'
import { DAY, NOW, inLanguage, item } from './test-fixtures'
import {
  buildRequests,
  checklistSteps,
  partOfLine,
  partOfRequest,
  requestStageOf,
  stageStep,
  taskLine
} from './request'

const PLANNER = '00000000-0000-4000-8000-00000000000a'
const SWAP = '00000000-0000-4000-8000-00000000000b'

/** A request at a stage, its description without a checklist. */
const requestAt = (stage: string) => ({ stage, steps: { done: 0, total: 0 } })

const board = (items: Board['items'], closed: ClosedItem[] = []): Board => ({
  loadedAt: NOW,
  failures: [],
  unreached: [],
  items,
  closed,
  groups: [],
  avatars: {},
  snoozedHere: [],
  areas: {},
  colors: {},
  watchdogs: [],
  codeHealth: [],
  quality: {},
  threads: []
})

const closed = (fields: Partial<ClosedItem> & Pick<ClosedItem, 'number'>): ClosedItem => ({
  bot: 'Cofounder',
  uid: `closed-${fields.number}`,
  title: `Carte ${fields.number}`,
  status: 'done',
  closedAt: NOW - DAY,
  activityAt: fields.closedAt ?? NOW - DAY,
  request: null,
  partOf: null,
  ...fields
})

test('a request names its stage on a line of its description', () => {
  assert.equal(requestStageOf('Plant beds in rows.\n\nRequest stage: designed\n'), 'designed')
  assert.equal(requestStageOf('- **Request stage:** Built'), 'Built')
  assert.equal(requestStageOf('Request stage: `merged`.'), 'merged')
  assert.equal(requestStageOf('No stage here.'), null)
  assert.equal(requestStageOf(null), null)
  assert.equal(requestStageOf('Request stage:   '), null)
})

test('a smaller item names its request by title and uid, and the uid is what counts', () => {
  assert.deepEqual(partOfRequest(`Weed the beds.\nPart of request: Garden planner (${PLANNER})`), {
    title: 'Garden planner',
    uid: PLANNER
  })
  // a title may hold brackets of its own: the last ones hold the uid
  assert.deepEqual(partOfRequest(`**Part of request:** Seed swap (spring) (${SWAP})`), {
    title: 'Seed swap (spring)',
    uid: SWAP
  })
  assert.equal(partOfRequest('Part of request: Garden planner'), null)
  assert.equal(partOfRequest(null), null)
})

test('a task list line is a step, ticked or not, with any bullet, indent or case of x', () => {
  assert.deepEqual(taskLine('- [ ] **1. Dig the beds.** Turn the soil.'), {
    state: 'todo',
    text: '**1. Dig the beds.** Turn the soil.'
  })
  assert.deepEqual(taskLine('- [x] Sow the peas'), { state: 'done', text: 'Sow the peas' })
  assert.deepEqual(taskLine('    * [X] Water them'), { state: 'done', text: 'Water them' })
  assert.deepEqual(taskLine('\t+ [ ] Label the rows'), { state: 'todo', text: 'Label the rows' })
  assert.deepEqual(taskLine('- [~] Build the shed'), { state: 'doing', text: 'Build the shed' })
  assert.equal(taskLine('- plain bullet'), null)
  assert.equal(taskLine('[ ] no bullet'), null)
  assert.equal(taskLine('- [y] not a tick'), null)
  assert.equal(taskLine('-[ ] no space after the bullet'), null)
})

test("a description's checklist counts its steps and those ticked, one partly done not; lines in a code block are not steps", () => {
  const plan = [
    'Request stage: agreed',
    '',
    '## Plan',
    '- [x] **1. Dig the beds.** Turn the soil.',
    '- [ ] **2. Sow the peas.**',
    '  - [X] Soak the seeds',
    '    * [ ] Buy more seeds',
    '- [~] **3. Build the shed.**',
    '- a plain bullet, not a step',
    '1. a numbered line, not a step',
    '```',
    '- [ ] an example inside code',
    '```'
  ].join('\n')
  assert.deepEqual(checklistSteps(plan), { done: 2, total: 5 })
  assert.deepEqual(checklistSteps('Request stage: agreed\n\n- one\n- two'), { done: 0, total: 0 })
  assert.deepEqual(checklistSteps(null), { done: 0, total: 0 })
})

test('the five stages are steps in order, whatever their case; any other word is none', () => {
  assert.deepEqual(['agreed', 'Designed', 'BUILT', 'merged', 'released', 'shipped'].map(stageStep), [
    0,
    1,
    2,
    3,
    4,
    null
  ])
})

test('each open request lists its items on either computer, open and closed, and counts the done ones', () => {
  const view = buildRequests(
    board(
      [
        item({ number: 1, bot: 'Seed Keeper', uid: PLANNER, title: 'Garden planner', request: requestAt('built') }),
        item({ number: 2, bot: 'Weeder', status: 'in_progress', partOf: { uid: PLANNER, title: 'Garden planner' } }),
        item({ number: 3, bot: 'Seed Keeper', status: 'planned', partOf: { uid: PLANNER, title: 'Old name' } })
      ],
      [
        closed({ number: 4, bot: 'Weeder', partOf: { uid: PLANNER, title: 'Garden planner' } }),
        closed({ number: 5, bot: 'Weeder', status: 'canceled', partOf: { uid: PLANNER, title: 'Garden planner' } })
      ]
    ),
    NOW
  )
  assert.equal(view.open.length, 1)
  const [row] = view.open
  assert.equal(row!.title, 'Garden planner')
  assert.equal(row!.bot, 'Seed Keeper')
  assert.equal(row!.stage, 'built')
  assert.equal(row!.step, 2)
  assert.deepEqual(
    row!.children.map((child) => [child.number, child.bot, child.status, child.open]),
    [
      [2, 'Weeder', 'in_progress', true],
      [3, 'Seed Keeper', 'planned', true],
      [4, 'Weeder', 'done', false],
      [5, 'Weeder', 'canceled', false]
    ]
  )
  // a canceled item is shown, but is not work the request still counts on
  assert.deepEqual([row!.done, row!.total], [1, 3])
})

test('a request with no items still shows its stage', () => {
  const view = buildRequests(
    board([item({ number: 1, uid: PLANNER, title: 'Garden planner', request: requestAt('agreed') })]),
    NOW
  )
  assert.deepEqual(
    view.open.map((row) => [row.stage, row.step, row.children.length, row.done, row.total]),
    [['agreed', 0, 0, 0, 0]]
  )
})

test("a request carries the steps of its own description's checklist, beside its items", () => {
  const view = buildRequests(
    board([
      item({
        number: 1,
        uid: PLANNER,
        title: 'Garden planner',
        status: 'planned',
        request: { stage: 'agreed', steps: { done: 12, total: 41 } }
      }),
      item({ number: 2, status: 'in_progress', partOf: { uid: PLANNER, title: 'Garden planner' } })
    ]),
    NOW
  )
  assert.deepEqual(
    view.open.map((row) => [row.steps, row.done, row.total]),
    [[{ done: 12, total: 41 }, 0, 1]]
  )
})

test('a stage word outside the five is kept as written, with no step', () => {
  const view = buildRequests(board([item({ number: 1, uid: PLANNER, request: requestAt('Half-built') })]), NOW)
  assert.deepEqual([view.open[0]!.stage, view.open[0]!.step], ['Half-built', null])
})

test('a request names what waits on you in it: itself or one of its items, the oldest first', () => {
  const view = buildRequests(
    board([
      item({ number: 1, status: 'in_progress', uid: PLANNER, request: requestAt('designed') }),
      item({ number: 2, createdAt: NOW - DAY, partOf: { uid: PLANNER, title: 'x' } }),
      item({ number: 3, createdAt: NOW - 3 * DAY, partOf: { uid: PLANNER, title: 'x' } }),
      item({ number: 4, createdAt: NOW - 9 * DAY, snoozedUntil: NOW + DAY, partOf: { uid: PLANNER, title: 'x' } })
    ]),
    NOW
  )
  assert.equal(view.open[0]!.waiting?.number, 3)
  assert.equal(view.open[0]!.moreWaiting, 1)
})

test('requests with something waiting on you come first, then the latest activity', () => {
  const view = buildRequests(
    board([
      item({ number: 1, status: 'planned', uid: 'a', request: requestAt('agreed'), activityAt: NOW - DAY }),
      item({ number: 2, status: 'planned', uid: 'b', request: requestAt('agreed'), activityAt: NOW - 5 * DAY }),
      item({ number: 3, status: 'planned', uid: 'c', request: requestAt('agreed'), activityAt: NOW - 3 * DAY }),
      // an item's activity is its request's too
      item({ number: 4, status: 'in_progress', activityAt: NOW - 60_000, partOf: { uid: 'c', title: 'c' } }),
      item({ number: 5, status: 'needs_you', activityAt: NOW - 9 * DAY, partOf: { uid: 'b', title: 'b' } })
    ]),
    NOW
  )
  assert.deepEqual(
    view.open.map((row) => row.number),
    [2, 3, 1]
  )
})

test('a request released in the last seven days sits in Released, newest first; an older or canceled one is gone', () => {
  const view = buildRequests(
    board(
      [item({ number: 9, partOf: { uid: SWAP, title: 'Seed swap' } })],
      [
        closed({ number: 1, uid: PLANNER, request: requestAt('released'), closedAt: NOW - 2 * DAY }),
        closed({ number: 2, uid: SWAP, request: requestAt('released'), closedAt: NOW - DAY }),
        closed({ number: 3, uid: 'old', request: requestAt('released'), closedAt: NOW - 8 * DAY }),
        closed({ number: 4, uid: 'dropped', status: 'canceled', request: requestAt('built'), closedAt: NOW - DAY })
      ]
    ),
    NOW
  )
  assert.deepEqual(view.open, [])
  assert.deepEqual(
    view.released.map((row) => [row.number, row.children.map((child) => child.number)]),
    [
      [2, [9]],
      [1, []]
    ]
  )
})

test('an item names the request it belongs to by that request’s own title, open or released', () => {
  const requests = board(
    [
      item({ number: 1, uid: PLANNER, title: 'Garden planner', request: requestAt('built') }),
      item({ number: 2, partOf: { uid: PLANNER, title: 'Planner' } }),
      item({ number: 3, partOf: { uid: SWAP, title: 'Swap' } }),
      item({ number: 4 })
    ],
    [closed({ number: 5, uid: SWAP, title: 'Seed swap', request: requestAt('released') })]
  )
  const [, two, three, four] = requests.items
  assert.deepEqual(partOfLine(two!, requests), { title: 'Garden planner', found: true })
  assert.deepEqual(partOfLine(three!, requests), { title: 'Seed swap', found: true })
  assert.equal(partOfLine(four!, requests), null)
})

test('an item whose request Bot Inbox cannot see keeps the title it gives, marked not found', () => {
  const requests = board([item({ number: 2, partOf: { uid: 'gone', title: 'Compost rota' } })])
  assert.deepEqual(partOfLine(requests.items[0]!, requests), { title: 'Compost rota', found: false })
  assert.deepEqual(buildRequests(requests, NOW), { open: [], released: [] })
})

test('a request rolls up what its items’ pull requests failed or made worse, by item and pull request', async () => {
  const prOf = (number: number, checks: 'failure' | 'success' | null = null) => ({
    repo: 'example/garden-app',
    number,
    url: `https://github.com/example/garden-app/pull/${number}`,
    title: null,
    state: 'open' as const,
    checks
  })
  const request = item({ number: 1, uid: PLANNER, request: requestAt('built'), title: 'Garden planner' })
  const part = (number: number, prs: ReturnType<typeof prOf>[]) =>
    item({ number, partOf: { uid: PLANNER, title: 'Garden planner' }, prs })
  const shown = {
    ...board([request, part(2, [prOf(20, 'failure')]), part(3, [prOf(30)]), part(4, [prOf(40, 'success')])]),
    quality: {
      'Cofounder#3': [
        {
          repo: 'example/garden-app',
          number: 30,
          state: 'measured' as const,
          head: 'a1b2c3d',
          metrics: [{ key: 'design:errors', base: 10, current: 12, worse: true }]
        }
      ]
    }
  }
  await inLanguage('en', () => {
    const [row] = buildRequests(shown, NOW).open
    assert.deepEqual(row!.factory.summary, ['checks failed', 'design errors up 2'])
    assert.deepEqual(
      row!.factory.items.map((one) => [one.number, one.prs.map((pr) => `#${pr.number} ${pr.words}`)]),
      [
        [2, ['#20 checks failed']],
        [3, ['#30 design errors up 2']]
      ]
    )
    // a request whose items' pull requests are all fine says nothing
    const calm = buildRequests(board([request, part(4, [prOf(40, 'success')])]), NOW).open[0]!
    assert.deepEqual(calm.factory, { summary: [], items: [] })
  })
})
