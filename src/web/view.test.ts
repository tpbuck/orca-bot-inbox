import { assert, test } from 'orca/testing'
import type { Board, LinkedPr, MachineStall, MachineWatchdog } from '../protocol'
import { DAY, NOW, inLanguage, item } from '../test-fixtures'
import {
  askOf,
  buildView,
  moreAsks,
  moreAsksLabel,
  moreLabel,
  prSummary,
  ROW_CAP,
  snoozeChoices,
  type View
} from './view'

const board = (items: Board['items'], avatars: Board['avatars'] = {}, groups: Board['groups'] = []): Board => ({
  loadedAt: NOW,
  failures: [],
  unreached: [],
  items,
  groups,
  avatars,
  snoozedHere: [],
  areas: {},
  colors: {},
  watchdogs: [],
  codeHealth: [],
  quality: {},
  threads: [],
  closed: []
})
const chosen = { bot: null, group: null, topic: null, showAll: false, uncapped: [], keep: null, open: null }
/** Each section's rows as numbers, under their day headings. */
const rows = (view: View) =>
  view.sections.map((section) => [
    section.key,
    section.days.map((day) => [day.label, day.rows.map((row) => row.number)])
  ])

const sample = board(
  [
    item({ number: 81, bot: 'Release Manager', createdAt: NOW - 8 * DAY }),
    item({ number: 82, bot: 'Release Manager', createdAt: NOW - DAY }),
    item({ number: 23, bot: 'DevEx Engineer', createdAt: NOW - 2 * DAY }),
    item({ number: 88, bot: 'Bot Father', status: 'waiting' }),
    item({ number: 98, bot: 'Bot Father', status: 'in_progress' })
  ],
  { 'Release Manager': 'data:image/svg+xml;base64,AA' }
)

test('the Inbox switch counts what needs you on the whole board, whatever the filters, and the oldest says since when', () => {
  const view = buildView(sample, chosen)
  assert.equal(view.needsYou, 3)
  assert.equal(buildView(sample, { ...chosen, bot: 'Release Manager', topic: 'Release Manager' }).needsYou, 3)
  assert.equal(view.oldest?.after, ', ouverte depuis le 17/11.')
  assert.equal(buildView(board([item({ number: 1, createdAt: NOW - 3 * DAY })]), chosen).needsYou, 1)
  assert.equal(
    buildView(board([item({ number: 1, createdAt: NOW - 3 * DAY })]), chosen).oldest?.after,
    ', ouverte depuis 3 j.'
  )
})

test('the bot menu puts who waits on you first', () => {
  assert.deepEqual(
    buildView(sample, chosen).bots.map((bot) => [bot.name, bot.needsYou, bot.open]),
    [
      ['Release Manager', 2, 2],
      ['DevEx Engineer', 1, 1],
      ['Bot Father', 0, 2]
    ]
  )
})

test('the list shows only what needs you, newest activity first under Aujourd’hui, Hier and Plus tôt', () => {
  const view = buildView(
    board([
      item({ number: 1, activityAt: NOW - 8 * DAY }),
      item({ number: 2, activityAt: NOW - 2 * 3_600_000 }),
      item({ number: 3, activityAt: NOW - DAY }),
      item({ number: 4, status: 'in_progress', activityAt: NOW }),
      item({ number: 5, activityAt: NOW - 3_600_000 })
    ]),
    chosen
  )
  assert.deepEqual(rows(view), [
    [
      'needs_you',
      [
        ['Aujourd’hui', [5, 2]],
        ['Hier', [3]],
        ['Plus tôt', [1]]
      ]
    ]
  ])
  assert.equal(view.sections[0]!.label, 'Besoin de toi')
})

test('Show all work keeps Needs you on top and puts everything else in one Other work list, newest first', () => {
  const view = buildView(
    board([
      item({ number: 1, activityAt: NOW - 8 * DAY }),
      item({ number: 2, status: 'planned', activityAt: NOW - 3_600_000 }),
      item({ number: 3, status: 'waiting', activityAt: NOW - 8 * DAY }),
      item({ number: 4, status: 'in_progress', activityAt: NOW - 2 * 3_600_000 })
    ]),
    { ...chosen, showAll: true }
  )
  assert.deepEqual(rows(view), [
    ['needs_you', [['Plus tôt', [1]]]],
    [
      'other',
      [
        ['Aujourd’hui', [2, 4]],
        ['Plus tôt', [3]]
      ]
    ]
  ])
  assert.deepEqual(
    view.sections.map((section) => [section.label, section.count]),
    [
      ['Besoin de toi', 1],
      ['Autres travaux', 3]
    ]
  )
  // with nothing that needs you, Other work stands alone
  assert.deepEqual(
    buildView(board([item({ number: 2, status: 'planned' })]), { ...chosen, showAll: true }).sections.map(
      (section) => section.key
    ),
    ['other']
  )
})

test('a long section shows its first rows, then the rest on demand, and can fold back', () => {
  const needs = board(Array.from({ length: ROW_CAP + 3 }, (_, at) => item({ number: at + 1, activityAt: NOW - at })))
  const [capped] = buildView(needs, chosen).sections
  assert.deepEqual([capped!.days[0]!.rows.length, capped!.hidden, capped!.canCollapse], [ROW_CAP, 3, false])
  assert.equal(moreLabel(capped!.hidden), 'Voir les 3 autres')
  assert.equal(moreLabel(1), "Voir l'autre carte")
  const [all] = buildView(needs, { ...chosen, uncapped: ['needs_you'] }).sections
  assert.deepEqual([all!.days[0]!.rows.length, all!.hidden, all!.canCollapse], [ROW_CAP + 3, 0, true])
})

test('an unfolded card answered from here stays in Needs you while it is open, so it does not vanish', () => {
  const answered = board([item({ number: 1 }), item({ number: 2, status: 'waiting' })])
  assert.deepEqual(rows(buildView(answered, { ...chosen, keep: 'Cofounder#2' })), [['needs_you', [['Hier', [2, 1]]]]])
  assert.deepEqual(
    buildView(answered, { ...chosen, keep: 'Cofounder#2', showAll: true }).sections.map((section) => section.count),
    [2]
  )
  // the item of the same number on the other computer is not the card kept open
  const twins = board([
    item({ number: 2, status: 'waiting' }),
    item({ number: 2, bot: 'Greenhouse', status: 'waiting' })
  ])
  assert.deepEqual(
    buildView(twins, { ...chosen, keep: 'Greenhouse#2' }).sections[0]!.days[0]!.rows.map((row) => row.bot),
    ['Greenhouse']
  )
})

test('topic chips count what the list holds, in alphabetical order, and narrow it to one topic', () => {
  const topical = {
    ...board([
      item({ number: 1, bot: 'Seed Keeper', scope: 'Garden app: Planner' }),
      item({ number: 2, bot: 'Seed Keeper' }),
      item({ number: 3, bot: 'Weeder' }),
      item({ number: 4, bot: 'Weeder', status: 'planned' }),
      item({ number: 5, bot: 'Weeder', snoozedUntil: NOW + DAY })
    ]),
    areas: { 'seed keeper': 'Seeds' },
    colors: {}
  }
  const view = buildView(topical, chosen)
  assert.deepEqual(
    view.topics.map((chip) => [chip.name, chip.count]),
    [
      ['Planner', 1],
      ['Seeds', 1],
      ['Weeder', 1]
    ]
  )
  assert.equal(view.total, 3)
  assert.equal(view.topic, null)
  assert.deepEqual(
    buildView(topical, { ...chosen, showAll: true }).topics.map((chip) => [chip.name, chip.count]),
    [
      ['Planner', 1],
      ['Seeds', 1],
      ['Weeder', 2]
    ]
  )
  const narrowed = buildView(topical, { ...chosen, topic: 'Seeds' })
  assert.equal(narrowed.topic, 'Seeds')
  assert.deepEqual(rows(narrowed), [['needs_you', [['Hier', [2]]]]])
  // the bot menu narrows the chips too, and a topic the list no longer holds falls back to all
  assert.deepEqual(
    buildView(topical, { ...chosen, bot: 'Weeder' }).topics.map((chip) => chip.name),
    ['Weeder']
  )
  assert.equal(buildView(topical, { ...chosen, bot: 'Weeder', topic: 'Seeds' }).topic, null)
})

test('filters narrow the list, fall back when their value left, and tell a filtered list from an empty one', () => {
  assert.deepEqual(
    buildView(sample, { ...chosen, bot: 'Bot Father', showAll: true }).sections.map((section) => section.label),
    ['Autres travaux']
  )
  assert.equal(buildView(sample, { ...chosen, bot: 'Bot Father' }).empty, 'filtered')
  assert.equal(buildView(sample, { ...chosen, bot: 'Release Manager' }).sections[0]!.count, 2)
  assert.equal(buildView(sample, { ...chosen, bot: 'Gone' }).bot, null)
  assert.equal(
    buildView(board(sample.items.filter((row) => row.bot !== 'DevEx Engineer')), { ...chosen, bot: 'DevEx Engineer' })
      .bot,
    null
  )
  assert.equal(buildView(board([]), chosen).empty, 'none')
})

test('a group in the bot menu names its members in order and narrows the list to their items', () => {
  const devGroup = { id: 'g1', name: 'Dev Group', members: ['Security Officer', 'Release Manager', 'DevEx Engineer'] }
  const idle = { id: 'g2', name: 'Idle', members: ['Daily Reporter'] }
  const grouped = board(sample.items, { 'Release Manager': 'data:image/svg+xml;base64,AA' }, [devGroup, idle])
  const all = buildView(grouped, chosen)
  assert.deepEqual(
    all.teams.map((team) => [team.name, team.members, team.needsYou, team.open]),
    [['Dev Group', ['Security Officer', 'Release Manager', 'DevEx Engineer'], 3, 3]]
  )
  const narrowed = buildView(grouped, { ...chosen, group: 'g1' })
  assert.equal(narrowed.team, 'g1')
  assert.deepEqual(
    narrowed.sections.flatMap((section) => section.days.flatMap((day) => day.rows.map((row) => row.bot))).sort(),
    ['DevEx Engineer', 'Release Manager', 'Release Manager']
  )
  assert.equal(narrowed.sections[0]!.count, 3)
  assert.equal(buildView(grouped, { ...chosen, bot: 'Bot Father', group: 'g1' }).team, null)
  assert.equal(buildView(grouped, { ...chosen, group: 'g2' }).team, null)
})

test('a snoozed item leaves the list and the count for the snoozed list under it, soonest first', () => {
  const view = buildView(
    board([
      item({ number: 1 }),
      item({ number: 2, snoozedUntil: NOW + 3 * DAY }),
      item({ number: 3, status: 'in_progress', snoozedUntil: NOW + DAY })
    ]),
    chosen
  )
  assert.equal(view.needsYou, 1)
  assert.deepEqual(rows(view), [['needs_you', [['Hier', [1]]]]])
  assert.deepEqual(
    view.snoozed.map((row) => row.number),
    [3, 2]
  )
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

test('the English list reads in English: and the folds and snoozes read in English', async () => {
  await inLanguage('en', () => {
    const view = buildView(sample, chosen)
    assert.equal(view.oldest?.after, ', open since Nov 17.')
    assert.deepEqual(
      buildView(sample, { ...chosen, showAll: true }).sections.map((section) => section.label),
      ['Needs you', 'Other work']
    )
    assert.deepEqual(
      view.sections[0]!.days.map((day) => day.label),
      ['Yesterday', 'Earlier']
    )
    assert.equal(moreLabel(1), 'Show 1 more')
    assert.equal(moreLabel(3), 'Show 3 more')
    assert.equal(
      prSummary({ repo: 'a/b', number: 1, url: 'u', title: null, state: 'open', checks: 'failure' }).label,
      'checks failing'
    )
    const sunday = new Date(2026, 10, 29, 15).getTime()
    assert.deepEqual(
      snoozeChoices(sunday).map((choice) => [choice.label, choice.name, choice.when]),
      [
        ['tomorrow', 'Snooze until Monday, November 30, 9 AM', 'Mon, Nov 30, 9 AM'],
        ['in a week', 'Snooze until Sunday, December 6, 9 AM', 'Sun, Dec 6, 9 AM']
      ]
    )
  })
})

test('stalled items sit in their own group under Needs you, even with Show all work off, and are not counted as yours', () => {
  const stalled = (
    number: number,
    bot: string,
    status: 'waiting' | 'in_progress' | 'planned',
    kind: 'no_reply' | 'quiet' | null
  ) =>
    item({
      number,
      bot,
      status,
      activityAt: NOW - DAY,
      stalled: kind === null ? null : { kind, at: NOW - DAY, nudgedAt: null, autoNudged: false }
    })
  const items = [
    item({ number: 1, bot: 'Weeder' }),
    stalled(2, 'Seed Keeper', 'waiting', 'no_reply'),
    stalled(3, 'Planner', 'in_progress', 'quiet'),
    stalled(4, 'Planner', 'planned', null)
  ]
  const view = buildView(board(items), chosen)
  assert.deepEqual(rows(view), [
    ['needs_you', [['Hier', [1]]]],
    ['stalled', [['Hier', [3, 2]]]]
  ])
  assert.deepEqual(
    view.sections.map((section) => section.label),
    ['Besoin de toi', 'Au point mort']
  )
  assert.equal(view.needsYou, 1)
  assert.deepEqual(
    view.bots.map((bot) => [bot.name, bot.needsYou]),
    [
      ['Weeder', 1],
      ['Planner', 0],
      ['Seed Keeper', 0]
    ]
  )
  // an item is in one group only: Other work leaves the stalled ones out
  assert.deepEqual(rows(buildView(board(items), { ...chosen, showAll: true })), [
    ['needs_you', [['Hier', [1]]]],
    ['stalled', [['Hier', [3, 2]]]],
    ['other', [['Hier', [4]]]]
  ])
  // nothing stalled, no Stalled group
  assert.deepEqual(rows(buildView(board([items[0]!, items[3]!]), chosen)), [['needs_you', [['Hier', [1]]]]])
  // a snoozed stalled item goes to the snoozed list
  const snoozed = buildView(board([{ ...items[2]!, snoozedUntil: NOW + DAY }]), chosen)
  assert.deepEqual([rows(snoozed), snoozed.snoozed.map((row) => row.number)], [[], [3]])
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
      noReply: false
    },
    ...fields
  })

test('an answered ask keeps its place in Needs you, but is not counted as waiting on you', () => {
  const items = [
    item({ number: 1, bot: 'Weeder', activityAt: NOW - 3 * 3_600_000 }),
    answeredItem(2, { bot: 'Seed Keeper', activityAt: NOW - 2 * 3_600_000 }),
    answeredItem(3, { bot: 'Planner', activityAt: NOW - 3_600_000 })
  ]
  const view = buildView(board(items), chosen)
  assert.deepEqual(rows(view), [['needs_you', [['Aujourd’hui', [3, 2, 1]]]]])
  assert.equal(view.needsYou, 1)
  assert.equal(view.answered, '2 ont ta réponse, pas encore lue.')
  assert.equal(view.sections[0]!.count, 1)
  assert.deepEqual(
    view.bots.map((bot) => [bot.name, bot.needsYou]),
    [
      ['Weeder', 1],
      ['Planner', 0],
      ['Seed Keeper', 0]
    ]
  )
  assert.equal(buildView(board([items[0]!]), chosen).answered, null)
})

test('an answer with no reply yet stays in Needs you with its flag, still not counted', () => {
  const late = answeredItem(2, { stalled: { kind: 'no_reply', at: NOW - DAY, nudgedAt: null, autoNudged: false } })
  const view = buildView(board([item({ number: 1 }), late]), chosen)
  assert.deepEqual(
    view.sections.map((section) => [section.key, section.count]),
    [['needs_you', 1]]
  )
  assert.deepEqual(rows(view), [['needs_you', [['Hier', [2, 1]]]]])
  assert.equal(view.needsYou, 1)
  assert.equal(view.answered, '1 a ta réponse, pas encore lue.')
})

test('an answer unread for 2 hours leads the status line, red, unless its item is snoozed', () => {
  const unread = (number: number, fields: Partial<Parameters<typeof item>[0]> = {}) =>
    answeredItem(number, {
      stalled: { kind: 'no_reply', at: NOW - 3 * 3_600_000, nudgedAt: null, autoNudged: false },
      ...fields
    })
  const view = buildView(board([unread(2), unread(3, { snoozedUntil: NOW + DAY })]), chosen)
  assert.equal(view.status.tone, 'bad')
  assert.equal(view.status.summary, '1 réponse non lue · 1 au point mort')
  assert.deepEqual(
    view.status.checks[0]!.items?.map((row) => row.number),
    [2]
  )
  assert.equal(
    buildView(board([unread(2, { snoozedUntil: NOW + DAY })]), chosen).status.checks.some((c) => c.key === 'unread'),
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
      noReply: false
    }
  })
  assert.equal(askOf(several, NOW), 'Tu as répondu à 11:20 : Oui · Ce soir')
  // the bot asked again: the row shows its new question
  assert.equal(askOf(item({ number: 4, question: 'Et demain ?', yourAnswer: row.yourAnswer }), NOW), 'Et demain ?')
  await inLanguage('en', () => {
    assert.equal(askOf(row, NOW), 'You answered at 11:20 AM: Oui, ce soir')
    assert.equal(buildView(board([answeredItem(2)]), chosen).answered, '1 has your answer, not read yet.')
    assert.equal(
      buildView(board([answeredItem(2), answeredItem(3)]), chosen).answered,
      '2 have your answer, not read yet.'
    )
  })
})

test('the oldest line names the oldest open ask, counted from when it was opened, and leaves answered ones out', async () => {
  const items = [
    item({ number: 1, title: 'Choisir le calendrier d’arrosage', createdAt: NOW - 6 * DAY }),
    item({ number: 2, title: 'Récent', createdAt: NOW - DAY }),
    answeredItem(3, { createdAt: NOW - 9 * DAY })
  ]
  const view = buildView(board(items), chosen)
  assert.deepEqual(view.oldest, {
    number: 1,
    bot: 'Cofounder',
    title: 'Choisir le calendrier d’arrosage',
    before: 'La plus ancienne : ',
    after: ', ouverte depuis 6 j.'
  })
  assert.equal(
    buildView(board([item({ number: 5, createdAt: NOW - 8 * DAY })]), chosen).oldest?.after,
    ', ouverte depuis le 17/11.'
  )
  assert.equal(buildView(board([answeredItem(3)]), chosen).oldest, null)
  await inLanguage('en', () => {
    const english = buildView(board(items), chosen).oldest!
    assert.deepEqual([english.before, english.after], ['Oldest: ', ', open for 6d.'])
    assert.equal(
      buildView(board([item({ number: 5, createdAt: NOW - 8 * DAY })]), chosen).oldest?.after,
      ', open since Nov 17.'
    )
  })
})

test('a long title in the oldest line is cut at a word', () => {
  const title = 'Choisir le calendrier d’arrosage des semis de tomates pour tout le potager du jardin partagé'
  assert.equal(
    buildView(board([item({ number: 1, title })]), chosen).oldest?.title,
    'Choisir le calendrier d’arrosage des semis de tomates pour…'
  )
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
    const { status } = buildView(quiet, chosen)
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
    const fine = buildView({ ...board([]), watchdogs: [nasWith([])] }, chosen).status
    assert.equal(
      fine.summary,
      `All checks OK · ${new Date(NOW - 5 * 60_000).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`
    )
  })
})

test("a watchdog's stalls are rows of their own in the Stalled group, and count in the stalled check", async () => {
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
    const view = buildView(shown, chosen)
    assert.equal(view.status.checks[0]!.name, '3 stalled')
    assert.equal(view.status.summary, '3 stalled')
    const section = view.sections.find((one) => one.key === 'stalled')!
    assert.equal(section.count, 3)
    assert.deepEqual(section.machineStalls, [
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
  // with no stalled item, the watchdog's stalls still make the group
  const onlyMachines = buildView({ ...board([]), watchdogs: [nasWith([machineStall()])] }, chosen)
  assert.deepEqual(
    onlyMachines.sections.map((section) => [section.key, section.count, section.machineStalls.length]),
    [['stalled', 1, 1]]
  )
  assert.equal(onlyMachines.empty, null)
  // a bot, a group or a topic narrows the list to bot items: the watchdog's rows step aside, the check stays
  const narrowed = buildView(
    { ...board([item({ number: 9, bot: 'Planner' })]), watchdogs: [nasWith([machineStall()])] },
    { ...chosen, bot: 'Planner' }
  )
  assert.equal(
    narrowed.sections.some((section) => section.machineStalls.length),
    false
  )
  assert.equal(narrowed.status.checks[0]!.name, '1 au point mort')
})

test('each code health repo is a project of the status panel, in the setting’s order, whatever the filters', () => {
  const shown = {
    ...board([item({ number: 9, bot: 'Planner' })]),
    codeHealth: [
      { name: 'Garden', repo: 'example/garden-app', state: 'missing' as const },
      { name: 'Seeds', repo: 'example/seed-shelf', state: 'reading' as const }
    ]
  }
  for (const choice of [chosen, { ...chosen, bot: 'Planner' }])
    assert.deepEqual(
      buildView(shown, choice).status.projects.map((project) => [project.name, project.detail]),
      [
        ['Garden', 'pas de quality-baseline.json sur main'],
        ['Seeds', 'lecture…']
      ]
    )
})

test('with no code health repo listed, the panel keeps one plain line on where the setting is and how to fill it', async () => {
  await inLanguage('en', () => {
    assert.equal(
      buildView(board([]), chosen).status.hint,
      'Code health: list projects in the "Code health repos" setting (Settings, Plugins, Bot Inbox), as "Name = owner/repo" pairs split by semicolons.'
    )
  })
  // Orca's menus are in English whatever the panel speaks: every language names them as they read
  for (const language of ['fr', 'ko'] as const)
    await inLanguage(language, () => {
      assert.ok(buildView(board([]), chosen).status.hint!.includes('(Settings, Plugins, Bot Inbox)'))
    })
  const listed = {
    ...board([]),
    codeHealth: [{ name: 'Garden', repo: 'example/garden-app', state: 'reading' as const }]
  }
  assert.equal(buildView(listed, chosen).status.hint, null)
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

test('what is ready to merge stands under what else asks you, even past the cap, and both are in the Inbox count', async () => {
  await inLanguage('en', () => {
    const pr = { repo: 'example/garden-app', number: 42 }
    const prs = [{ ...pr, url: 'https://github.com/x', title: 'Map', state: 'open' as const, checks: null }]
    const saidReady = ['example/garden-app#42']
    const facts = { base: 'main', head: 'a1', mergeable: 'MERGEABLE' as const, changesRequested: false }
    const ready = [{ ...pr, state: 'none' as const, checks: [], merge: facts }]
    const items = [
      item({ number: 1, activityAt: NOW - 1 }),
      item({ number: 2, prs, activityAt: NOW - DAY }),
      item({ number: 3, prs, saidReady, activityAt: NOW - 2 * DAY }),
      item({ number: 4, prs, saidReady, snoozedUntil: NOW + DAY }),
      item({ number: 5, prs, saidReady, status: 'in_progress' })
    ]
    const quality = Object.fromEntries(items.map((one) => [`${one.bot}#${one.number}`, one.prs.length ? ready : []]))
    const view = buildView({ ...board(items), quality }, chosen)
    const [section] = view.sections
    assert.deepEqual(
      section!.days.map((day) => [day.label, day.rows.map((one) => one.number)]),
      [
        ['Today', [1]],
        ['Yesterday', [2]],
        ['Ready to merge', [3]]
      ]
    )
    assert.equal(view.needsYou, 3)
    assert.equal(view.bots[0]!.needsYou, 3)
    assert.equal(section!.count, 3)
  })
})
