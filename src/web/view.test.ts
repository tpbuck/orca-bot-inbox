import { assert, test } from 'orca/testing'
import type { Board, LinkedPr, MachineStall, MachineWatchdog } from '../protocol'
import { DAY, NOW, inLanguage, item } from '../test-fixtures'
import { askOf, machineStallsOf, moreAsks, moreAsksLabel, prSummary, snoozeChoices, statusView } from './view'

const board = (items: Board['items']): Board => ({
  loadedAt: NOW,
  failures: [],
  unreached: [],
  items,
  groups: [],
  avatars: {},
  snoozedHere: [],
  areas: {},
  colors: {},
  watchdogs: [],
  codeHealth: [],
  quality: {},
  threads: [],
  closed: []
})
test('a pull request reads worst first: failing checks, running, open, draft, unchecked, then done', () => {
  const pr = (fields: Partial<LinkedPr>): LinkedPr => ({
    repo: 'a/b',
    number: 1,
    url: 'u',
    title: null,
    state: 'open',
    checks: null,
    ...fields
  })
  const labels = [
    pr({ state: 'merged' }),
    pr({ state: null }),
    pr({ state: 'draft' }),
    pr({ checks: 'success' }),
    pr({ checks: 'pending' }),
    pr({ checks: 'failure' })
  ]
    .sort((x, y) => prSummary(x).rank - prSummary(y).rank)
    .map((one) => prSummary(one).label)
  assert.deepEqual(labels, ['checks en échec', 'checks en cours', 'checks OK', 'brouillon', '#1', 'mergée'])
})

test('a snooze ends on a later morning at nine: tomorrow, the next Monday, a week out', () => {
  // a Wednesday afternoon
  const now = new Date(2026, 10, 25, 15, 30).getTime()
  assert.deepEqual(
    snoozeChoices(now).map((choice) => [choice.label, new Date(choice.until).toString().slice(0, 21)]),
    [
      ['demain', new Date(2026, 10, 26, 9).toString().slice(0, 21)],
      ['lundi', new Date(2026, 10, 30, 9).toString().slice(0, 21)],
      ['dans une semaine', new Date(2026, 11, 2, 9).toString().slice(0, 21)]
    ]
  )
})

test('on a Sunday Monday is tomorrow, and on a Monday it is a week out: each day is offered once', () => {
  const sunday = new Date(2026, 10, 29, 15).getTime()
  const monday = new Date(2026, 10, 30, 15).getTime()
  assert.deepEqual(
    snoozeChoices(sunday).map((choice) => choice.label),
    ['demain', 'dans une semaine']
  )
  assert.deepEqual(
    snoozeChoices(monday).map((choice) => choice.label),
    ['demain', 'lundi']
  )
  assert.match(snoozeChoices(sunday)[0]!.name, /^Reporter à lundi 30 novembre, 9 h$/)
})

/** An item answered from this panel that its bot has not read: the worker turns it Waiting on its bot. */
const answeredItem = (number: number, fields: Partial<Parameters<typeof item>[0]> = {}) =>
  item({
    number,
    status: 'waiting',
    answeredAt: Date.parse('2026-11-25T11:20:00'),
    yourAnswer: {
      at: Date.parse('2026-11-25T11:20:00'),
      answers: [{ question: 'Arroser les semis ?', reply: 'Oui, ce soir' }],
      asked: 'q1',
      noReply: false
    },
    ...fields
  })

test('an answer unread for 2 hours leads the status line, red, unless its item is snoozed', () => {
  const unread = (number: number, fields: Partial<Parameters<typeof item>[0]> = {}) =>
    answeredItem(number, {
      stalled: { kind: 'no_reply', at: NOW - 3 * 3_600_000, nudgedAt: null, autoNudged: false, yours: true },
      ...fields
    })
  const status = statusView(board([unread(2), unread(3, { snoozedUntil: NOW + DAY })]))
  assert.equal(status.tone, 'bad')
  assert.equal(status.summary, '1 réponse non lue · 1 bot muet')
  assert.deepEqual(
    status.checks[0]!.items?.map((row) => row.number),
    [2]
  )
  const stalled = { kind: 'no_reply' as const, at: NOW - 3 * 3_600_000, nudgedAt: NOW - DAY, autoNudged: false }
  const reminded = statusView(board([unread(2, { stalled })]))
  assert.deepEqual(
    [reminded.summary, reminded.tone],
    ['1 au point mort', 'warn'],
    'reminded a moment ago: the bot is next'
  )
  assert.equal(
    statusView(board([unread(2, { snoozedUntil: NOW + DAY })])).checks.some((c) => c.key === 'unread'),
    false
  )
})

test('an answered row says what you answered and when, in place of the question', async () => {
  const row = answeredItem(2, { question: 'Arroser les semis ?' })
  assert.equal(askOf(row, NOW), 'Tu as répondu à 11:20 : Oui, ce soir')
  const several = answeredItem(3, {
    yourAnswer: {
      at: Date.parse('2026-11-25T11:20:00'),
      answers: [
        { question: 'Arroser ?', reply: 'Oui' },
        { question: 'Quand ?', reply: 'Ce soir' }
      ],
      asked: 'q1',
      noReply: false
    }
  })
  assert.equal(askOf(several, NOW), 'Tu as répondu à 11:20 : Oui · Ce soir')
  // the bot asked again: the row shows its new question
  assert.equal(askOf(item({ number: 4, question: 'Et demain ?', yourAnswer: row.yourAnswer }), NOW), 'Et demain ?')
  await inLanguage('en', () => {
    assert.equal(askOf(row, NOW), 'You answered at 11:20 AM: Oui, ce soir')
  })
})

const machineStall = (fields: Partial<MachineStall> = {}): MachineStall => ({
  session: 'sess-1',
  kind: 'stalled',
  since: NOW - 40 * 60_000,
  detail: 'The agent stopped after writing "Running the tests now".',
  repo: 'example-app',
  branch: 'feature/login',
  ...fields
})
const nasWith = (stalls: MachineStall[]): MachineWatchdog => ({
  machine: 'nas',
  state: 'reporting',
  checkedAt: NOW - 5 * 60_000,
  lastRunAt: NOW - 3 * 60_000,
  stalls,
  error: null
})

test('the status line is always there: what is stalled, and each watchdog, even when all is fine', async () => {
  const quiet = { ...board([]), watchdogs: [{ machine: 'laptop' as const, state: 'missing' as const }, nasWith([])] }
  await inLanguage('en', () => {
    const status = statusView(quiet)
    assert.deepEqual(
      status.checks.map((check) => [check.name, check.tone]),
      [
        ['None stalled', 'ok'],
        ['Laptop watchdog', 'bad'],
        ['NAS watchdog', 'ok']
      ]
    )
    assert.equal(status.tone, 'bad')
    assert.equal(status.summary, 'Laptop watchdog not reporting')
    const fine = statusView({ ...board([]), watchdogs: [nasWith([])] })
    assert.equal(
      fine.summary,
      `All checks OK · ${new Date(NOW - 5 * 60_000).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`
    )
  })
})

test("a watchdog's stalls are rows of their own, no items, and count by themselves", async () => {
  const stuck = item({
    number: 3,
    status: 'in_progress',
    stalled: { kind: 'quiet', at: NOW - DAY, nudgedAt: null, autoNudged: false }
  })
  const shown = {
    ...board([stuck]),
    watchdogs: [
      nasWith([
        machineStall(),
        machineStall({ kind: 'tool_call', repo: 'other-app', branch: 'main', since: NOW - 2 * 3_600_000 })
      ])
    ]
  }
  await inLanguage('en', () => {
    const status = statusView(shown)
    assert.deepEqual(
      status.checks.slice(0, 2).map(({ name }) => name),
      ['1 stalled', '2 stuck agents']
    )
    assert.equal(status.summary, '1 stalled · 2 stuck agents')
    assert.deepEqual(machineStallsOf(shown), [
      {
        key: 'nas:sess-1:example-app/feature/login',
        label: 'Stopped mid-work · example-app/feature/login · 40m',
        machine: 'NAS',
        detail: 'The agent stopped after writing "Running the tests now".'
      },
      {
        key: 'nas:sess-1:other-app/main',
        label: 'Tool call stuck · other-app/main · 2h',
        machine: 'NAS',
        detail: 'The agent stopped after writing "Running the tests now".'
      }
    ])
  })
})

test('each code health repo is a project of the status panel, in the setting’s order', () => {
  const shown = {
    ...board([item({ number: 9, bot: 'Planner' })]),
    codeHealth: [
      { name: 'Garden', repo: 'example/garden-app', state: 'missing' as const },
      { name: 'Seeds', repo: 'example/seed-shelf', state: 'reading' as const }
    ]
  }
  assert.deepEqual(
    statusView(shown).projects.map((project) => [project.name, project.detail]),
    [
      ['Garden', 'pas de quality-baseline.json sur main'],
      ['Seeds', 'lecture…']
    ]
  )
})

test('with no code health repo listed, the panel keeps one plain line on where the setting is and how to fill it', async () => {
  await inLanguage('en', () => {
    assert.equal(
      statusView(board([])).hint,
      'Code health: list projects in the "Code health repos" setting (Settings, Plugins, Bot Inbox), as "Name = owner/repo" pairs split by semicolons.'
    )
  })
  // Orca's menus are in English whatever the panel speaks: every language names them as they read
  for (const language of ['fr', 'ko'] as const)
    await inLanguage(language, () => {
      assert.ok(statusView(board([])).hint!.includes('(Settings, Plugins, Bot Inbox)'))
    })
  const listed = {
    ...board([]),
    codeHealth: [{ name: 'Garden', repo: 'example/garden-app', state: 'reading' as const }]
  }
  assert.equal(statusView(listed).hint, null)
})

test('a row asking several questions shows the first and how many more; your answer shows alone', async () => {
  const several = item({ number: 5, question: 'Je fusionne la PR 70 ?', moreQuestions: 2 })
  assert.equal(askOf(several, NOW), 'Je fusionne la PR 70 ?')
  assert.equal(moreAsks(several), 2)
  assert.equal(moreAsks(item({ number: 6, question: 'Une ?' })), 0)
  assert.equal(moreAsks(answeredItem(7, { moreQuestions: 1 })), 0)
  await inLanguage('en', () => {
    assert.equal(moreAsksLabel(1), '+1 more question')
    assert.equal(moreAsksLabel(2), '+2 more questions')
  })
})
