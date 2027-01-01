import { assert, test } from 'orca/testing'
import { autoNudge, openChat, withAnswers, withStalls } from './worker'
import { DAY, NOW, inLanguage, item } from './test-fixtures'
import type { Answered, Nudges } from './worker'
import { AUTO_NUDGE_AFTER, stallLabel } from './stall'
import { t } from './i18n'
import type { Board, BotItem, ClosedItem } from './protocol'
import { botReads, listBots, loadClosed as closedOf, type Runner } from './server/bot-reads'
import { CommandError } from './server/exec'
import type { StoredGroup } from './server/groups'

const envelope = (result: unknown) => JSON.stringify({ ok: true, result })
/** The board of one read of every bot, from nothing. */
async function loadBoard(
  runner: Runner,
  avatars: (names: string[]) => Promise<Board['avatars']>,
  groups: () => Promise<StoredGroup[]>,
  retryAfterMs?: number
): Promise<Board> {
  const reads = botReads(runner, { avatars, groups, retryAfterMs })
  await reads.read()
  await reads.rest()
  return reads.board()
}
const loadClosed = async (runner: Runner, last?: readonly ClosedItem[]) =>
  closedOf(runner, (await listBots(runner)).bots, last)

test('reads every bot, follows cursors, and names a bot that failed', async () => {
  const calls: string[][] = []
  const runner = async (args: string[]) => {
    calls.push(args)
    if (args[1] === 'list') return envelope({ bots: [{ name: 'Cofounder' }, { name: 'Broken' }, { name: 'Busy' }] })
    const bot = args[args.indexOf('--bot') + 1]
    if (bot === 'Broken') throw new Error('bot not found')
    if (bot === 'Busy') return envelope({ items: [], nextCursor: 'more' })
    if (!args.includes('--cursor'))
      return envelope({ items: [{ number: 1, status: 'needs_you', title: 'Un', createdAt: 1 }], nextCursor: 'c1' })
    return envelope({ items: [{ number: 2, status: 'done', title: 'Deux', createdAt: 2 }], nextCursor: null })
  }
  const board = await loadBoard(
    runner,
    async (names) => ({ [names[0]!]: 'data:image/svg+xml;base64,AA' }),
    async () => [],
    0
  )
  assert.deepEqual(
    board.items.map((row) => [row.bot, row.number]),
    [['Cofounder', 1]]
  )
  assert.deepEqual(board.failures, [
    { bot: 'Broken', reason: 'bot not found' },
    { bot: 'Busy', reason: 'coupé à 500 cartes' }
  ])
  assert.deepEqual(board.avatars, { Cofounder: 'data:image/svg+xml;base64,AA' })
  assert.ok(calls.every((args) => args.at(-1) === '--json'))
  assert.ok(
    calls.every((args) => ['list', 'item'].includes(args[1]) && !['set', 'done', 'cancel', 'comment'].includes(args[2]))
  )
})

test('reads the closed items of every bot on its own server, and keeps those tied to a request', async () => {
  const calls: string[][] = []
  const runner = async (args: string[]) => {
    calls.push(args)
    if (args[1] === 'list')
      return envelope({ bots: [{ name: 'Seed Keeper' }, { name: 'Weeder', server: { name: 'nas', on: 'nas' } }] })
    const bot = args[args.indexOf('--bot') + 1]
    const page = args.includes('--cursor') ? 2 : 1
    const row = (number: number, description: string) => ({
      number,
      uid: `uid-${number}`,
      status: 'done',
      title: `Item ${number}`,
      createdAt: 1,
      closedAt: 2,
      description
    })
    if (bot === 'Seed Keeper')
      return envelope(
        page === 1
          ? { items: [row(1, 'Request stage: released'), row(2, 'Nothing')], nextCursor: 'next' }
          : { items: [row(3, 'Part of request: Planner (uid-1)')], nextCursor: 'again' }
      )
    return envelope({ items: [row(4, 'Part of request: Planner (uid-1)')], nextCursor: null })
  }
  const closed = await loadClosed(runner)
  assert.deepEqual(
    closed.map((entry) => [entry.bot, entry.number]),
    [
      ['Seed Keeper', 1],
      ['Seed Keeper', 3],
      ['Weeder', 4]
    ]
  )
  const reads = calls.filter((args) => args[1] === 'item')
  assert.ok(reads.every((args) => args.includes('--status') && args[args.indexOf('--status') + 1] === 'done,canceled'))
  // two pages at most: the newest closed are what a request still shows
  assert.equal(reads.filter((args) => args.includes('Seed Keeper')).length, 2)
  assert.deepEqual(reads.find((args) => args.includes('Weeder'))!.slice(-3), ['--environment', 'nas', '--json'])
})

test('a bot whose closed items cannot be read keeps those of the last read', async () => {
  const last = [
    {
      bot: 'Weeder',
      number: 4,
      uid: 'uid-4',
      title: 'Item 4',
      status: 'done' as const,
      closedAt: 2,
      activityAt: 2,
      request: null,
      partOf: { uid: 'uid-1', title: 'Planner' }
    },
    {
      bot: 'Seed Keeper',
      number: 9,
      uid: 'uid-9',
      title: 'Item 9',
      status: 'done' as const,
      closedAt: 2,
      activityAt: 2,
      request: { stage: 'released', steps: { done: 0, total: 0 } },
      partOf: null
    }
  ]
  const runner = async (args: string[]) => {
    if (args[1] === 'list') return envelope({ bots: [{ name: 'Seed Keeper' }, { name: 'Weeder' }] })
    if (args.includes('Weeder')) throw new Error('unreachable')
    return envelope({ items: [], nextCursor: null })
  }
  assert.deepEqual(
    (await loadClosed(runner, last)).map((entry) => [entry.bot, entry.number]),
    [['Weeder', 4]]
  )
})

test("ties an item raised in a group's room to that group, and names the group's members", async () => {
  const runner = async (args: string[]) =>
    args[1] === 'list'
      ? envelope({
          bots: [
            { id: 'b1', name: 'Cofounder' },
            { id: 'b2', name: 'Release Manager' }
          ]
        })
      : envelope({
          items: [
            { number: 1, status: 'needs_you', title: 'Un', createdAt: 1, chat: { id: 'bot-group-member-1' } },
            { number: 2, status: 'needs_you', title: 'Deux', createdAt: 2, chat: { id: 'home' } }
          ]
        })
  const room = {
    id: 'g1',
    name: 'Dev Group',
    memberIds: ['b2', 'gone', 'b1'],
    workspaceId: 'w1',
    sessionIds: ['bot-group-member-1']
  }
  const empty = { ...room, id: 'g2', memberIds: ['gone'], sessionIds: [] }
  const board = await loadBoard(
    runner,
    async () => ({}),
    async () => [room, empty]
  )
  assert.deepEqual(board.groups, [{ id: 'g1', name: 'Dev Group', members: ['Release Manager', 'Cofounder'] }])
  assert.deepEqual(
    board.items.filter((row) => row.bot === 'Cofounder').map((row) => [row.number, row.groupId]),
    [
      [1, 'g1'],
      [2, null]
    ]
  )
})

test("a chat of a group's room opens the group's home, where Orca shows the room", async () => {
  const opened: string[] = []
  const room = { id: 'g1', name: 'Dev Group', memberIds: [], workspaceId: 'w1', sessionIds: ['bot-group-member-1'] }
  const runner = async () => envelope({ agents: [] })
  assert.deepEqual(
    await openChat(runner, async (id) => void opened.push(id), { chatId: 'bot-group-member-1' }, [room]),
    {
      opened: true
    }
  )
  assert.deepEqual(opened, ['w1'])
  // its home deleted, the chat opens where Orca still lists it
  const listed = async () => envelope({ agents: [{ orcaSessionId: 'bot-group-member-1', worktreeId: 'w2' }] })
  const refuseHome = async (id: string) => {
    if (id === 'w1') throw new Error('workspace not found')
    opened.push(id)
  }
  assert.deepEqual(await openChat(listed, refuseHome, { chatId: 'bot-group-member-1' }, [room]), { opened: true })
  assert.deepEqual(opened, ['w1', 'w2'])
})

/** An Orca with those chats running where they can be seen, and those bots' chats as `orca bot chats` lists them. */
const chatsRunner = (shown: Record<string, string>, chats: Record<string, unknown[]>, calls: string[][] = []) => {
  return async (args: string[]) => {
    calls.push(args)
    if (args[0] === 'agent')
      return envelope({
        agents: Object.entries(shown).map(([orcaSessionId, worktreeId]) => ({ orcaSessionId, worktreeId }))
      })
    const bot = args[args.indexOf('--bot') + 1]!
    return envelope({ bot, chats: chats[bot] ?? [] })
  }
}
const GARDEN_CHATS = [
  { id: 'task-chat', home: false, closed: false },
  { id: 'garden-home', home: true, closed: false }
]

test("opens the workspace that holds the item's chat, without a look at the bot's other chats", async () => {
  const calls: string[][] = []
  const opened: string[] = []
  const runner = chatsRunner(
    { 'garden-home': 'folder:home', 'chat-1': 'folder:abc' },
    { 'Garden Builder': GARDEN_CHATS },
    calls
  )
  const open = async (id: string) => void opened.push(id)
  assert.deepEqual(await openChat(runner, open, { chatId: 'chat-1', bot: 'Garden Builder' }), { opened: true })
  assert.deepEqual(opened, ['folder:abc'])
  assert.deepEqual(calls, [['agent', 'list', '--environment', 'local', '--json']])
})

test("a chat that is closed, or open and shown nowhere, opens its own bot's Home Chat on the bot's computer", async () => {
  const shown = { 'seed-home': 'folder:seeds', 'garden-home': 'folder:home' }
  const chats = {
    'Seed Keeper': [{ id: 'seed-home', home: true, closed: false }],
    'Garden Builder': GARDEN_CHATS
  }
  for (const chatId of ['closed-chat', 'task-chat'])
    for (const [environment, named] of [
      [null, 'local'],
      ['NAS', 'NAS']
    ] as const) {
      const calls: string[][] = []
      const opened: string[] = []
      const open = async (id: string) => void opened.push(id)
      assert.deepEqual(
        await openChat(chatsRunner(shown, chats, calls), open, { chatId, bot: 'Garden Builder' }, [], environment),
        { opened: true }
      )
      assert.deepEqual(opened, ['folder:home'])
      // only ever read: a closed chat is not opened again
      assert.deepEqual(calls, [
        ['agent', 'list', '--environment', named, '--json'],
        ['bot', 'chats', '--bot', 'Garden Builder', '--environment', named, '--json']
      ])
    }
})

test('with no Home Chat to show nothing is opened, and an error of Orca is passed on', async () => {
  const shown = { 'seed-home': 'folder:seeds', 'old-home': 'folder:old', 'task-chat': 'folder:task' }
  const never = async () => assert.fail('nothing is opened')
  const gone = { chatId: 'gone', bot: 'Garden Builder' }
  for (const chats of [
    [],
    [{ id: 'garden-home', home: true, closed: false }],
    [{ id: 'old-home', home: true, closed: true }]
  ])
    assert.deepEqual(await openChat(chatsRunner(shown, { 'Garden Builder': chats }), never, gone), { opened: false })
  assert.deepEqual(await openChat(chatsRunner(shown, {}), never, { chatId: 'gone' }), { opened: false })

  const list = chatsRunner(shown, {})
  const failing = async (args: string[]) => {
    if (args[0] === 'bot') throw new Error('Orca is starting')
    return list(args)
  }
  await assert.rejects(openChat(failing, never, gone), /Orca is starting/)
  const refuses = async () => {
    throw new Error('workspace not found')
  }
  const home = chatsRunner({ 'garden-home': 'folder:home' }, { 'Garden Builder': GARDEN_CHATS })
  await assert.rejects(openChat(home, refuses, gone), /workspace not found/)
})

test('with its Home Chat not listed another running chat of the same bot is shown, the Home Chat first when it is', async () => {
  const opened: string[] = []
  const open = async (id: string) => void opened.push(id)
  const gone = { chatId: 'gone', bot: 'Garden Builder' }
  const shown = {
    'seed-home': 'folder:seeds',
    'old-chat': 'folder:old',
    'bot-group-member-1': 'folder:room',
    'task-chat': 'folder:garden'
  }
  const chats = {
    'Seed Keeper': [{ id: 'seed-home', home: true, closed: false }],
    'Garden Builder': [
      { id: 'old-chat', home: false, closed: true },
      // its seat in a group's room: a conversation of the group
      { id: 'bot-group-member-1', home: false, closed: false },
      ...GARDEN_CHATS
    ]
  }
  assert.deepEqual(await openChat(chatsRunner(shown, chats), open, gone), { opened: true })
  assert.deepEqual(opened, ['folder:garden'])
  opened.length = 0
  await openChat(chatsRunner({ ...shown, 'garden-home': 'folder:home' }, chats), open, gone)
  assert.deepEqual(opened, ['folder:home'])
})

test("when the workspace of the item's own chat is gone the bot's Home Chat is shown, each workspace tried once", async () => {
  const asked: string[] = []
  const open = async (id: string) => {
    asked.push(id)
    if (id !== 'folder:home') throw new Error(`${id} not found`)
  }
  const own = { chatId: 'task-chat', bot: 'Garden Builder' }
  const chats = { 'Garden Builder': GARDEN_CHATS }
  const apart = chatsRunner({ 'task-chat': 'folder:task', 'garden-home': 'folder:home' }, chats)
  assert.deepEqual(await openChat(apart, open, own), { opened: true })
  assert.deepEqual(asked, ['folder:task', 'folder:home'])
  asked.length = 0
  const shared = chatsRunner({ 'task-chat': 'folder:task', 'garden-home': 'folder:task' }, chats)
  await assert.rejects(openChat(shared, open, own), /folder:task not found/)
  assert.deepEqual(asked, ['folder:task'])
})

test("the button of a group never shows its bot's own chats instead: it names the group", async () => {
  const room = { id: 'g1', name: 'Dev Group', memberIds: [], workspaceId: 'w1', sessionIds: ['room-chat'] }
  const open = async (id: string) => {
    assert.equal(id, 'w1')
    throw new Error('workspace not found')
  }
  const runner = chatsRunner({ 'garden-home': 'folder:home' }, { 'Garden Builder': GARDEN_CHATS })
  assert.deepEqual(await openChat(runner, open, { chatId: 'room-chat', bot: 'Garden Builder' }, [room]), {
    opened: false
  })
})

test('an answer of Orca in an unknown shape is said in plain words', async () => {
  const never = async () => assert.fail('nothing is opened')
  const agents = envelope({ agents: [] })
  const unclear = [
    'Usage: orca',
    'null',
    '{"ok":true}',
    envelope(null),
    envelope({}),
    envelope({ agents: {}, chats: 'x' })
  ]
  for (const answer of unclear)
    for (const first of [answer, agents])
      await assert.rejects(
        openChat(async (args) => (args[0] === 'agent' ? first : answer), never, { chatId: 'c', bot: 'Garden Builder' }),
        /^Error: Bot Inbox n'a pas compris la réponse d'Orca$/
      )
  // a row that is none is passed over
  const rows = envelope({ agents: [null, 'x'], chats: [null, 7] })
  assert.deepEqual(await openChat(async () => rows, never, { chatId: 'c', bot: 'Garden Builder' }), { opened: false })
})

test("a snooze kept here holds until its date and wins over Orca's earlier one; an ended one is ignored", async () => {
  const { withSnoozes, waitingOnYou } = await import('./worker')
  const board = {
    loadedAt: NOW,
    failures: [],
    unreached: [],
    groups: [],
    avatars: {},
    snoozedHere: [],
    areas: {},
    colors: {},
    watchdogs: [],
    codeHealth: [],
    quality: {},
    threads: [],
    closed: [],
    items: [item({ number: 1 }), item({ number: 2, snoozedUntil: NOW + DAY }), item({ number: 3 })]
  }
  const snoozed = withSnoozes(
    board,
    { 'Cofounder#1': NOW + 2 * DAY, 'Cofounder#2': NOW + 3 * DAY, 'Cofounder#3': NOW - 1 },
    NOW
  )
  assert.deepEqual(
    snoozed.items.map((row) => row.snoozedUntil),
    [NOW + 2 * DAY, NOW + 3 * DAY, null]
  )
  assert.deepEqual(snoozed.snoozedHere, ['Cofounder#1', 'Cofounder#2'])
  assert.deepEqual(
    waitingOnYou(snoozed, NOW).map((row) => row.number),
    [3]
  )
  // the day comes: the item waits on you again
  assert.deepEqual(
    waitingOnYou(snoozed, NOW + 2 * DAY + 1).map((row) => row.number),
    [1, 3]
  )
})

test('snoozing item 70 on one computer leaves item 70 on the other waiting on you', async () => {
  const { withSnoozes, waitingOnYou } = await import('./worker')
  const board = {
    loadedAt: NOW,
    failures: [],
    unreached: [],
    groups: [],
    avatars: {},
    snoozedHere: [],
    areas: {},
    colors: {},
    watchdogs: [],
    codeHealth: [],
    quality: {},
    threads: [],
    closed: [],
    servers: { Greenhouse: 'nas' },
    items: [item({ number: 70, bot: 'Seed Keeper' }), item({ number: 70, bot: 'Greenhouse' })]
  }
  const snoozed = withSnoozes(board, { 'Greenhouse#70': NOW + DAY }, NOW)
  assert.deepEqual(
    snoozed.items.map((row) => [row.bot, row.snoozedUntil]),
    [
      ['Seed Keeper', null],
      ['Greenhouse', NOW + DAY]
    ]
  )
  assert.deepEqual(snoozed.snoozedHere, ['Greenhouse#70'])
  assert.deepEqual(
    waitingOnYou(snoozed, NOW).map((row) => row.bot),
    ['Seed Keeper']
  )
})

test('snoozes read back from storage keep only those kept by bot and number; the old number-only ones are dropped', async () => {
  const { snoozesFrom } = await import('./worker')
  assert.deepEqual(snoozesFrom({ '70': NOW + DAY, 'Greenhouse#70': NOW + DAY, 'Weeder#3': 'soon' }), {
    'Greenhouse#70': NOW + DAY
  })
  assert.deepEqual(snoozesFrom(null), {})
  assert.deepEqual(snoozesFrom([1, 2]), {})
})

test('the first read notifies nothing; later, one arrival names its bot and several are summed up', async () => {
  const { arrivals, notificationOf, attentionLine } = await import('./worker')
  const a = item({ number: 1, bot: 'Cofounder', title: 'Choisir' })
  const b = item({ number: 2, bot: 'Release Manager' })
  assert.deepEqual(arrivals(null, [a]), [])
  assert.deepEqual(arrivals(new Map([['Cofounder#1', 'Cofounder']]), [a, b]), [b])
  // the same number on the other computer is news of its own
  const twin = item({ number: 1, bot: 'Greenhouse' })
  assert.deepEqual(arrivals(new Map([['Cofounder#1', 'Cofounder']]), [a, twin]), [twin])
  assert.deepEqual(notificationOf([a]), { title: 'Cofounder a besoin de toi', body: '1 Choisir' })
  assert.deepEqual(notificationOf([a, b]), {
    title: "2 nouvelles cartes t'attendent",
    body: 'Cofounder, Release Manager'
  })
  assert.equal(notificationOf([]), null)
  assert.deepEqual(attentionLine([a, b]), {
    text: 'Bots 2',
    tone: 'warning',
    tooltip: "Bot Inbox : 2 cartes t'attendent chez 2 bots"
  })
  assert.equal(attentionLine([]).tone, 'neutral')
  // the count is the one of the Inbox: those to merge are among them
  assert.deepEqual(attentionLine([a, b], [], 1), {
    text: 'Bots 2',
    tone: 'warning',
    tooltip: "Bot Inbox : 2 cartes t'attendent chez 2 bots, dont 1 à fusionner"
  })
})

test('an unreadable bot keeps its items known, so its answer is no flood, and the count says it is a floor', async () => {
  const { nextKnown, arrivals, attentionLine } = await import('./worker')
  const a = item({ number: 1, bot: 'Cofounder' })
  const b = item({ number: 2, bot: 'Broken' })
  const known = nextKnown(
    new Map([
      ['Cofounder#1', 'Cofounder'],
      ['Broken#2', 'Broken']
    ]),
    [a],
    ['Broken']
  )
  assert.deepEqual([...known.keys()], ['Cofounder#1', 'Broken#2'])
  assert.deepEqual(arrivals(known, [a, b]), [])
  assert.deepEqual(attentionLine([a], ['Broken']), {
    text: 'Bots 1+',
    tone: 'warning',
    tooltip: "Bot Inbox : 1 carte t'attend\nBroken illisible"
  })
})

test('an answer goes to the chat that owns the item, only while the item still waits on you', async () => {
  const { answerItem } = await import('./worker')
  const calls: string[][] = []
  let status = 'needs_you'
  const runner = async (args: string[]) => {
    calls.push(args)
    if (args[0] === 'bot')
      return envelope({
        item: {
          number: 62,
          status,
          title: 'Jeton Sentry',
          owner: { name: 'Security Officer' },
          question: { eventId: 'e1066' }
        }
      })
    return envelope({ sent: true })
  }
  assert.deepEqual(await answerItem(runner, 62, [{ question: 'Tu les changes ?', reply: '  Oui\u0007 ' }]), {
    sent: true,
    question: 'e1066',
    bot: 'Security Officer',
    answers: [{ question: 'Tu les changes ?', reply: 'Oui' }]
  })
  const send = calls.find((args) => args[0] === 'orchestration')!
  assert.deepEqual(send.slice(0, 10), [
    'orchestration',
    'send',
    '--from',
    'plugin:bot-inbox',
    '--to',
    'bot:Security Officer',
    '--type',
    'status',
    '--item',
    '62'
  ])
  assert.match(send[send.indexOf('--body') + 1]!, /Question : Tu les changes \?\nRéponse : Oui\n/)
  calls.length = 0
  status = 'done'
  assert.deepEqual(await answerItem(runner, 62, [{ question: 'Q', reply: 'Oui' }]), {
    sent: false,
    reason: "La carte n'attend plus ta réponse"
  })
  assert.ok(calls.every((args) => args[0] !== 'orchestration'))
  assert.deepEqual(await answerItem(runner, 62, [{ question: 'Q', reply: '   ' }]), {
    sent: false,
    reason: 'Choisis ou écris une réponse'
  })
})

test('a question already answered from here is not answered twice, and a new question can be', async () => {
  const { answerItem } = await import('./worker')
  let question = 'e1066'
  const runner = async (args: string[]) =>
    args[0] === 'bot'
      ? envelope({
          item: { status: 'needs_you', title: 'T', owner: { name: 'Cofounder' }, question: { eventId: question } }
        })
      : envelope({ sent: true })
  const earlier = { question: 'e1066', at: NOW, answers: [{ question: 'Q', reply: 'Oui' }] }
  assert.deepEqual(await answerItem(runner, 5, [{ question: 'Q', reply: ' Oui ' }], earlier), {
    sent: false,
    reason: "Tu as déjà répondu ; Cofounder ne l'a pas encore lu"
  })
  question = 'e2000'
  assert.equal((await answerItem(runner, 5, [{ question: 'Q', reply: 'Oui' }], earlier)).sent, true)
})

test('another reply to a question answered here changes the answer, and tells the bot it replaces the first', async () => {
  const { answerItem } = await import('./worker')
  const bodies: string[] = []
  const runner = async (args: string[]) => {
    if (args[0] === 'bot')
      return envelope({
        item: { status: 'needs_you', title: 'T', owner: { name: 'Cofounder' }, question: { eventId: 'e1066' } }
      })
    bodies.push(args[args.indexOf('--body') + 1]!)
    return envelope({ sent: true })
  }
  const at = new Date(NOW)
  at.setHours(8, 17, 0, 0)
  const earlier = { question: 'e1066', at: at.getTime(), answers: [{ question: 'Q', reply: 'Oui' }] }
  assert.deepEqual(await answerItem(runner, 5, [{ question: 'Q', reply: 'Pas encore' }], earlier), {
    sent: true,
    question: 'e1066',
    bot: 'Cofounder',
    answers: [{ question: 'Q', reply: 'Pas encore' }]
  })
  assert.match(bodies[0]!, /Elle remplace celle envoyée à 08:17\./)
  // a first answer, or one to a new question, says nothing of an earlier one
  await answerItem(runner, 5, [{ question: 'Q', reply: 'Oui' }])
  await answerItem(runner, 5, [{ question: 'Q', reply: 'Oui' }], { ...earlier, question: 'e9' })
  assert.ok(bodies.slice(1).every((body) => !/remplace/.test(body)))
})

test('an answered card waits on its bot until the bot asks something else or moves it', async () => {
  const { withAnswers, waitingOnYou } = await import('./worker')
  const at = NOW - 60_000
  const board = {
    loadedAt: NOW,
    failures: [],
    unreached: [],
    groups: [],
    avatars: {},
    snoozedHere: [],
    areas: {},
    colors: {},
    watchdogs: [],
    codeHealth: [],
    quality: {},
    threads: [],
    closed: [],
    items: [
      item({ number: 1, questionId: 'e1', quickReply: { question: 'Q', label: 'Oui' } }),
      item({ number: 2, questionId: 'e9' }),
      item({ number: 3, questionId: 'e3' })
    ]
  }
  const shown = withAnswers(
    board,
    {
      'Cofounder#1': { question: 'e1', at, bot: 'Cofounder', answers: [] },
      'Cofounder#2': { question: 'e2', at, bot: 'Cofounder', answers: [] }
    },
    NOW
  )
  assert.deepEqual(
    shown.items.map((row) => [row.number, row.status, row.answeredAt]),
    [
      [1, 'waiting', at],
      [2, 'needs_you', null],
      [3, 'needs_you', null]
    ]
  )
  assert.match(shown.items[0]!.waitsOn!, /^que Cofounder lise ta réponse, envoyée à/)
  // the row offers no one-press reply to a question it has already answered
  assert.equal(shown.items[0]!.quickReply, null)
  assert.deepEqual(
    waitingOnYou(shown, NOW).map((row) => row.number),
    [2, 3]
  )
})

const MINUTE = 60_000
const answerBoard = (items: BotItem[]): Board => ({
  loadedAt: NOW,
  failures: [],
  unreached: [],
  groups: [],
  avatars: {},
  snoozedHere: [],
  areas: {},
  colors: {},
  watchdogs: [],
  codeHealth: [],
  quality: {},
  threads: [],
  closed: [],
  items
})
const sentAt = NOW - 31 * MINUTE
const given = [{ question: 'Arroser les semis ?', reply: 'Oui, ce soir' }]
const record = (fields: Partial<Answered[string]> = {}): Answered[string] => ({
  question: 'e1',
  at: sentAt,
  bot: 'Seed Keeper',
  answers: given,
  ...fields
})

test('an answer from this panel stays on its card, with when it left and what it said', async () => {
  const { withAnswers } = await import('./worker')
  const shown = withAnswers(
    answerBoard([item({ number: 7, bot: 'Seed Keeper', questionId: 'e1', activityAt: sentAt - MINUTE })]),
    { 'Seed Keeper#7': record() },
    NOW
  )
  assert.deepEqual(shown.items[0]!.yourAnswer, { at: sentAt, answers: given, asked: 'e1', noReply: true })
})

test('no reply yet once 30 minutes pass with nothing newer from the bot on the item', async () => {
  const { withAnswers } = await import('./worker')
  const card = (at: number, activityAt: number) =>
    withAnswers(
      answerBoard([item({ number: 7, bot: 'Seed Keeper', questionId: 'e1', activityAt })]),
      { 'Seed Keeper#7': record({ at }) },
      NOW
    ).items[0]!.yourAnswer!.noReply
  assert.equal(card(NOW - 30 * MINUTE, NOW - 40 * MINUTE), true)
  assert.equal(card(NOW - 29 * MINUTE, NOW - 40 * MINUTE), false, 'not before 30 minutes')
})

test('the flag clears as soon as the bot comments, moves the item or asks again', async () => {
  const { withAnswers } = await import('./worker')
  const after = sentAt + MINUTE
  const items = [
    // a comment: the question stays, the item's activity moves past the answer
    item({ number: 1, bot: 'Seed Keeper', questionId: 'e1', activityAt: after }),
    // a status change
    item({ number: 2, bot: 'Seed Keeper', status: 'in_progress', activityAt: after }),
    // a new ask
    item({ number: 3, bot: 'Seed Keeper', questionId: 'e5', activityAt: after })
  ]
  const shown = withAnswers(
    answerBoard(items),
    { 'Seed Keeper#1': record(), 'Seed Keeper#2': record(), 'Seed Keeper#3': record() },
    NOW
  )
  assert.deepEqual(
    shown.items.map((row) => [row.number, row.status, row.yourAnswer?.noReply]),
    [
      [1, 'waiting', false],
      [2, 'in_progress', false],
      [3, 'needs_you', false]
    ]
  )
})

test('once the bot writes after your answer, the answer is read: no longer pending, and the item is not yours again', async () => {
  const { withAnswers, waitingOnYou } = await import('./worker')
  // the bot commented after the answer, on the same question
  const shown = withAnswers(
    answerBoard([
      item({
        number: 7,
        bot: 'Seed Keeper',
        questionId: 'e1',
        activityAt: sentAt + 18_000,
        quickReply: { question: 'Q', label: 'Oui' }
      })
    ]),
    { 'Seed Keeper#7': record() },
    NOW
  ).items[0]!
  assert.deepEqual(
    [shown.status, shown.answeredAt, shown.waitsOn, shown.quickReply, shown.yourAnswer?.noReply],
    ['waiting', null, null, null, false]
  )
  assert.deepEqual(waitingOnYou(answerBoard([shown]), NOW), [])
})

test("an answer is tied to its bot: another bot's item of the same number, on another computer, is left alone", async () => {
  const { withAnswers } = await import('./worker')
  const board = {
    ...answerBoard([
      item({ number: 7, bot: 'Seed Keeper', questionId: 'e1', activityAt: sentAt - MINUTE }),
      item({ number: 7, bot: 'Weeder', questionId: 'e1', activityAt: sentAt - MINUTE })
    ]),
    servers: { 'Seed Keeper': 'garden-nas' }
  }
  const shown = withAnswers(board, { 'Seed Keeper#7': record() }, NOW)
  assert.deepEqual(
    shown.items.map((row) => [row.bot, row.status, row.yourAnswer?.noReply ?? null]),
    [
      ['Seed Keeper', 'waiting', true],
      ['Weeder', 'needs_you', null]
    ]
  )
})

test('answering item 70 on each computer keeps both records, each on its own card', async () => {
  const { recordOpen, withAnswers } = await import('./worker')
  const read = answerBoard([
    item({ number: 70, bot: 'Seed Keeper', questionId: 'e1', activityAt: sentAt - MINUTE }),
    item({ number: 70, bot: 'Greenhouse', questionId: 'e2', activityAt: sentAt - MINUTE })
  ])
  const here = record({ bot: 'Seed Keeper', question: 'e1', answers: [{ question: 'Q', reply: 'Beans' }] })
  const there = record({ bot: 'Greenhouse', question: 'e2', answers: [{ question: 'Q', reply: 'Tomatoes' }] })
  const stored = recordOpen(recordOpen({}, read, 70, here), read, 70, there)
  assert.deepEqual(stored, { 'Seed Keeper#70': here, 'Greenhouse#70': there })
  assert.deepEqual(
    withAnswers(read, stored, NOW).items.map((row) => [row.bot, row.yourAnswer?.answers[0]?.reply]),
    [
      ['Seed Keeper', 'Beans'],
      ['Greenhouse', 'Tomatoes']
    ]
  )
})

test('answering records the replies, the bot and when it left; records of closed items are dropped', async () => {
  const { recordOpen } = await import('./worker')
  const read = {
    ...answerBoard([item({ number: 7, bot: 'Seed Keeper' }), item({ number: 8, bot: 'Weeder' })]),
    readAt: { 'Seed Keeper': NOW, Weeder: NOW, Pruner: NOW - 1 },
    failures: [{ bot: 'Pruner', reason: 'hors ligne' }]
  }
  const stored: Answered = {
    'Weeder#8': record({ bot: 'Weeder' }),
    'Seed Keeper#9': record({ bot: 'Seed Keeper' }),
    'Pruner#10': record({ bot: 'Pruner' })
  }
  assert.deepEqual(recordOpen(stored, read, 7, record({ at: NOW })), {
    'Seed Keeper#7': record({ at: NOW }),
    'Weeder#8': record({ bot: 'Weeder' }),
    // a bot that could not be read keeps its records until it can
    'Pruner#10': record({ bot: 'Pruner' })
  })
})

test('what was sent from here is kept while its bot is missing from the board, or before anything was read', async () => {
  const { recordOpen } = await import('./worker')
  const [mine, away, gone] = [record({ at: NOW }), record({ bot: 'Composter' }), record({ bot: 'Seed Keeper' })]
  const stored: Answered = { 'Composter#10': away, 'Seed Keeper#9': gone }
  // a computer that does not answer has its bots left out of the list
  const read = { ...answerBoard([item({ number: 7, bot: 'Seed Keeper' })]), readAt: { 'Seed Keeper': NOW } }
  assert.deepEqual(recordOpen(stored, read, 7, mine), { 'Composter#10': away, 'Seed Keeper#7': mine })
  assert.deepEqual(recordOpen(stored, { ...read, reading: ['Composter'] }, 7, mine)['Composter#10'], away)
  assert.deepEqual(recordOpen(stored, null, 7, mine), { ...stored, 'Seed Keeper#7': mine })
})

const HOUR = 60 * MINUTE

test('a stalled item says which rule caught it; Needs you and moving items are left alone', async () => {
  const { withStalls } = await import('./worker')
  const progress = { prs: [], workerRunning: false, pageLinked: false, wakesAt: [] }
  const items = [
    item({ number: 1, status: 'in_progress', activityAt: NOW - 3 * HOUR, progress }),
    item({
      number: 2,
      status: 'in_progress',
      activityAt: NOW - 3 * HOUR,
      progress: { ...progress, workerRunning: true }
    }),
    item({ number: 3, status: 'needs_you', activityAt: NOW - 3 * HOUR, progress })
  ]
  assert.deepEqual(
    withStalls(answerBoard(items), {}, NOW).items.map((row) => [row.number, row.stalled]),
    [
      [1, { kind: 'quiet', at: NOW - 3 * HOUR, nudgedAt: null, autoNudged: false }],
      [2, null],
      [3, null]
    ]
  )
})

test('a nudge shows on its stalled item until the bot acts, and is tied to its bot', async () => {
  const { withStalls } = await import('./worker')
  const progress = { prs: [], workerRunning: false, pageLinked: false, wakesAt: [] }
  const quiet = (number: number, bot: string) =>
    item({ number, bot, status: 'in_progress', activityAt: NOW - 3 * HOUR, progress })
  const nudged = NOW - 10 * MINUTE
  const shown = withStalls(
    answerBoard([quiet(1, 'Seed Keeper'), quiet(2, 'Seed Keeper'), quiet(3, 'Seed Keeper')]),
    {
      'Seed Keeper#1': { at: nudged, bot: 'Seed Keeper' },
      // a nudge older than the bot's last move was answered by it
      'Seed Keeper#2': { at: NOW - 4 * HOUR, bot: 'Seed Keeper' },
      'Weeder#3': { at: nudged, bot: 'Weeder' }
    },
    NOW
  )
  assert.deepEqual(
    shown.items.map((row) => row.stalled?.nudgedAt),
    [nudged, null, null]
  )
})

test('nudging item 70 on each computer keeps both records, each on its own stalled card', async () => {
  const { recordOpen, withStalls } = await import('./worker')
  const progress = { prs: [], workerRunning: false, pageLinked: false, wakesAt: [] }
  const quiet = (bot: string) => item({ number: 70, bot, status: 'in_progress', activityAt: NOW - 3 * HOUR, progress })
  const read = answerBoard([quiet('Seed Keeper'), quiet('Greenhouse')])
  const [first, second] = [NOW - 20 * MINUTE, NOW - 10 * MINUTE]
  const stored = recordOpen(recordOpen({}, read, 70, { at: first, bot: 'Seed Keeper' }), read, 70, {
    at: second,
    bot: 'Greenhouse'
  })
  assert.deepEqual(stored, {
    'Seed Keeper#70': { at: first, bot: 'Seed Keeper' },
    'Greenhouse#70': { at: second, bot: 'Greenhouse' }
  })
  assert.deepEqual(
    withStalls(read, stored, NOW).items.map((row) => [row.bot, row.stalled?.nudgedAt]),
    [
      ['Seed Keeper', first],
      ['Greenhouse', second]
    ]
  )
})

test('a nudge goes to the bot as mail on its item, on the server the bot lives on', async () => {
  const { nudgeItem } = await import('./worker')
  const calls: string[][] = []
  const runner = async (args: string[]) => {
    calls.push(args)
    return envelope({ sent: true })
  }
  await inLanguage('en', async () => {
    await nudgeItem(
      runner,
      { number: 12, bot: 'Seed Keeper', title: 'Water the seedlings' },
      'Missed its 8:24 AM wake-up',
      'garden-nas'
    )
  })
  assert.equal(calls.length, 1)
  const send = calls[0]!
  assert.deepEqual(send.slice(0, 10), [
    'orchestration',
    'send',
    '--from',
    'plugin:bot-inbox',
    '--to',
    'bot:Seed Keeper',
    '--type',
    'status',
    '--item',
    '12'
  ])
  assert.equal(send[send.indexOf('--subject') + 1], 'Nudge on item 12')
  assert.equal(
    send[send.indexOf('--body') + 1],
    [
      'Your owner nudged item 12 "Water the seedlings" from the Bot Inbox panel: it looks stalled (Missed its 8:24 AM wake-up).',
      '',
      'Check where the work stands and pick it back up, or say on the item why it is waiting, with orca bot item comment or set.'
    ].join('\n')
  )
  assert.deepEqual(send.slice(-3), ['--environment', 'garden-nas', '--json'])
})

test('nudges read back from storage keep only well-formed records kept by bot and number', async () => {
  const { nudgesFrom } = await import('./worker')
  assert.deepEqual(nudgesFrom(null), {})
  assert.deepEqual(nudgesFrom([{ at: NOW, bot: 'Weeder' }]), {})
  assert.deepEqual(
    nudgesFrom({
      'Weeder#7': { at: NOW, bot: 'Weeder' },
      'Weeder#8': { at: 'now', bot: 'Weeder' },
      'Weeder#9': { at: NOW },
      'Weeder#11': { at: NOW, bot: 'Weeder', auto: true },
      'Weeder#12': { at: NOW, bot: 'Weeder', auto: 'yes' },
      // kept by number alone, before the laptop's and the NAS's items were told apart: dropped
      '10': { at: NOW, bot: 'Weeder' }
    }),
    {
      'Weeder#7': { at: NOW, bot: 'Weeder' },
      'Weeder#11': { at: NOW, bot: 'Weeder', auto: true }
    }
  )
})

/** A board read now, with each answer and nudge applied as the worker does before it publishes. */
const unansweredBoard = (items: BotItem[], answered: Answered, nudges: Nudges = {}) =>
  withStalls(withAnswers(answerBoard(items), answered, NOW), nudges, NOW)
const asked = (number: number, bot = 'Seed Keeper') =>
  item({ number, bot, questionId: 'e1', activityAt: sentAt - MINUTE, title: `Arroser la planche ${number}` })

test('an answer with no reply for 30 minutes nudges its bot once, with the Nudge message', async () => {
  const calls: string[][] = []
  const runner = async (args: string[]) => {
    calls.push(args)
    return envelope({ sent: true })
  }
  const board = unansweredBoard([asked(7)], { 'Seed Keeper#7': record() })
  const sent = await autoNudge(
    runner,
    board,
    {},
    NOW,
    async () => 'garden-nas',
    () => undefined
  )
  assert.deepEqual(sent, { 'Seed Keeper#7': { at: NOW, bot: 'Seed Keeper', auto: true } })
  assert.equal(calls.length, 1)
  const by = calls[0]!
  // the same mail the Nudge button sends, naming the rule that caught it
  assert.equal(by[by.indexOf('--to') + 1], 'bot:Seed Keeper')
  assert.equal(by[by.indexOf('--item') + 1], '7')
  assert.equal(by[by.indexOf('--subject') + 1], t().nudgeSubject(7))
  assert.equal(
    by[by.indexOf('--body') + 1],
    t().nudgeBody(7, 'Arroser la planche 7', stallLabel(board.items[0]!.stalled!, NOW))
  )
  assert.deepEqual(by.slice(-3), ['--environment', 'garden-nas', '--json'])
})

test('an answer is nudged automatically only once: any nudge since it left, by hand or not, holds it', async () => {
  const calls: string[][] = []
  const runner = async (args: string[]) => {
    calls.push(args)
    return envelope({ sent: true })
  }
  const answered = { 'Seed Keeper#7': record(), 'Seed Keeper#8': record() }
  const nudges: Nudges = {
    'Seed Keeper#7': { at: sentAt + 30 * MINUTE, bot: 'Seed Keeper', auto: true },
    'Seed Keeper#8': { at: sentAt + 30 * MINUTE, bot: 'Seed Keeper' }
  }
  const board = unansweredBoard([asked(7), asked(8)], answered, nudges)
  assert.deepEqual(
    await autoNudge(
      runner,
      board,
      nudges,
      NOW,
      async () => null,
      () => undefined
    ),
    {}
  )
  assert.equal(calls.length, 0)
})

test('a new answer to an item nudged before is nudged again, once its own 30 minutes pass', async () => {
  const runner = async () => envelope({ sent: true })
  const earlier: Nudges = { 'Seed Keeper#7': { at: sentAt - HOUR, bot: 'Seed Keeper', auto: true } }
  const board = unansweredBoard([asked(7)], { 'Seed Keeper#7': record() }, earlier)
  assert.deepEqual(
    Object.keys(
      await autoNudge(
        runner,
        board,
        earlier,
        NOW,
        async () => null,
        () => undefined
      )
    ),
    ['Seed Keeper#7']
  )
})

test('nothing is nudged automatically before 30 minutes, after the bot writes, or for another stall rule', async () => {
  const calls: string[][] = []
  const runner = async (args: string[]) => {
    calls.push(args)
    return envelope({ sent: true })
  }
  const progress = { prs: [], workerRunning: false, pageLinked: false, wakesAt: [NOW - 2 * HOUR] }
  const board = unansweredBoard(
    [
      asked(1),
      // the bot commented after the answer
      item({ number: 2, bot: 'Seed Keeper', questionId: 'e1', activityAt: sentAt + MINUTE }),
      // a quiet item and a missed wake-up keep their Nudge button for you to press
      item({ number: 3, bot: 'Seed Keeper', status: 'in_progress', activityAt: NOW - 3 * HOUR }),
      item({ number: 4, bot: 'Seed Keeper', status: 'waiting', activityAt: NOW - 3 * HOUR, progress })
    ],
    { 'Seed Keeper#1': record({ at: NOW - AUTO_NUDGE_AFTER + MINUTE }), 'Seed Keeper#2': record() }
  )
  assert.deepEqual(
    board.items.map((row) => row.stalled?.kind ?? null),
    [null, null, 'quiet', 'missed_wake']
  )
  assert.deepEqual(
    await autoNudge(
      runner,
      board,
      {},
      NOW,
      async () => null,
      () => undefined
    ),
    {}
  )
  assert.equal(calls.length, 0)
})

test('a nudge that fails to leave is not recorded, is logged, and the others still go', async () => {
  const logged: string[] = []
  const runner = async (args: string[]) => {
    if (args[args.indexOf('--item') + 1] === '7') throw new Error('refused')
    return envelope({ sent: true })
  }
  const board = unansweredBoard([asked(7), asked(8)], { 'Seed Keeper#7': record(), 'Seed Keeper#8': record() })
  const sent = await autoNudge(
    runner,
    board,
    {},
    NOW,
    async () => null,
    (line) => logged.push(line)
  )
  assert.deepEqual(Object.keys(sent), ['Seed Keeper#8'])
  assert.deepEqual(logged, ['automatic nudge of Seed Keeper#7 not sent: refused'])
})

test('a stalled card says whether its nudge was sent automatically', async () => {
  const shown = unansweredBoard(
    [asked(7), asked(8)],
    { 'Seed Keeper#7': record(), 'Seed Keeper#8': record() },
    {
      'Seed Keeper#7': { at: NOW - MINUTE, bot: 'Seed Keeper', auto: true },
      'Seed Keeper#8': { at: NOW - MINUTE, bot: 'Seed Keeper' }
    }
  )
  assert.deepEqual(
    shown.items.map((row) => [row.stalled?.nudgedAt, row.stalled?.autoNudged]),
    [
      [NOW - MINUTE, true],
      [NOW - MINUTE, false]
    ]
  )
})

test('answers read back from storage keep only well-formed records kept by bot and number', async () => {
  const { answeredFrom } = await import('./worker')
  assert.deepEqual(answeredFrom(null), {})
  assert.deepEqual(answeredFrom([record()]), {})
  assert.deepEqual(
    answeredFrom({
      'Seed Keeper#7': record(),
      'Seed Keeper#8': { question: 'e1', at: NOW },
      'Seed Keeper#9': { ...record(), answers: 'Oui' },
      // kept by number alone, before the laptop's and the NAS's items were told apart: dropped
      '10': record()
    }),
    { 'Seed Keeper#7': record() }
  )
})

test('on an English machine the bot gets its answer in English, and the status bar and notifications speak it', async () => {
  const { answerBody, answerItem, attentionLine, notificationOf, failedLine } = await import('./worker')
  await inLanguage('en', async () => {
    assert.equal(
      answerBody(62, 'Sentry token', [{ question: 'Rotate them?', reply: 'Yes' }]),
      [
        'Answer from your owner to item 62 "Sentry token", sent from the Bot Inbox panel.',
        '',
        'Question: Rotate them?\nAnswer: Yes',
        '',
        'Carry on accordingly, then reply in this chat or update item 62 with orca bot item comment or set.'
      ].join('\n')
    )
    assert.match(
      answerBody(5, 'T', [
        { question: 'A?', reply: 'x' },
        { question: 'B?', reply: 'y' }
      ]),
      /\n- A\?\n {2}Answer: x\n- B\?\n {2}Answer: y\n/
    )
    const calls: string[][] = []
    const runner = async (args: string[]) => {
      calls.push(args)
      return args[0] === 'bot'
        ? envelope({
            item: { status: 'needs_you', title: 'T', owner: { name: 'Cofounder' }, question: { eventId: 'e1' } }
          })
        : envelope({ sent: true })
    }
    await answerItem(runner, 5, [{ question: 'Q', reply: 'Yes' }])
    const send = calls.find((args) => args[0] === 'orchestration')!
    assert.equal(send[send.indexOf('--subject') + 1], 'Your answer to item 5')
    assert.deepEqual(await answerItem(runner, 5, [{ question: 'Q', reply: ' ' }]), {
      sent: false,
      reason: 'Pick or write an answer'
    })
    const a = item({ number: 1, bot: 'Cofounder', title: 'Pick' })
    const b = item({ number: 2, bot: 'Release Manager' })
    assert.deepEqual(attentionLine([a, b], ['Broken']), {
      text: 'Bots 2+',
      tone: 'warning',
      tooltip: 'Bot Inbox: 2 items need you across 2 bots\nBroken unreadable'
    })
    assert.equal(attentionLine([a]).tooltip, 'Bot Inbox: 1 item needs you')
    assert.equal(attentionLine([]).tooltip, 'Bot Inbox: nothing needs you')
    assert.equal(failedLine('timeout').tooltip, 'Bot Inbox: could not read the bots (timeout)')
    assert.deepEqual(notificationOf([a]), { title: 'Cofounder needs you', body: '1 Pick' })
    assert.equal(notificationOf([a, b])?.title, '2 new items need you')
  })
})

test('on a Korean machine the bot gets its answer in Korean, and the status bar and notifications speak it', async () => {
  const { answerBody, answerItem, attentionLine, notificationOf, failedLine, withAnswers } = await import('./worker')
  await inLanguage('ko', async () => {
    assert.equal(
      answerBody(62, 'Sentry token', [{ question: '교체할까요?', reply: '네' }]),
      [
        '항목 62 「Sentry token」에 대한 소유자의 답변입니다. 봇 받은편지함 패널에서 보냈습니다.',
        '',
        '질문: 교체할까요?\n답변: 네',
        '',
        '답변에 따라 진행한 뒤 이 채팅에 회신하거나 orca bot item comment 또는 set 명령으로 62번 항목을 업데이트하세요.'
      ].join('\n')
    )
    const waitingBoard = withAnswers(
      {
        loadedAt: NOW,
        failures: [],
        unreached: [],
        groups: [],
        avatars: {},
        snoozedHere: [],
        areas: {},
        colors: {},
        watchdogs: [],
        codeHealth: [],
        quality: {},
        threads: [],
        closed: [],
        items: [item({ number: 1, bot: '매니저', questionId: 'e1' })]
      },
      { '매니저#1': { question: 'e1', at: NOW - 60_000, bot: '매니저', answers: [] } },
      NOW
    )
    assert.match(waitingBoard.items[0]!.waitsOn!, /^매니저의 내 답변 확인 \(.+ 전송\)$/)
    assert.match(
      answerBody(5, 'T', [
        { question: 'A?', reply: 'x' },
        { question: 'B?', reply: 'y' }
      ]),
      /\n- A\?\n {2}답변: x\n- B\?\n {2}답변: y\n/
    )
    const calls: string[][] = []
    const runner = async (args: string[]) => {
      calls.push(args)
      return args[0] === 'bot'
        ? envelope({
            item: { status: 'needs_you', title: 'T', owner: { name: '매니저' }, question: { eventId: 'e1' } }
          })
        : envelope({ sent: true })
    }
    await answerItem(runner, 5, [{ question: 'Q', reply: '네' }])
    const send = calls.find((args) => args[0] === 'orchestration')!
    assert.equal(send[send.indexOf('--subject') + 1], '항목 5에 대한 답변')
    assert.deepEqual(await answerItem(runner, 5, [{ question: 'Q', reply: ' ' }]), {
      sent: false,
      reason: '답변을 선택하거나 입력하세요.'
    })
    const a = item({ number: 1, bot: '매니저', title: 'Pick' })
    const b = item({ number: 2, bot: 'QA' })
    assert.deepEqual(attentionLine([a, b], ['Broken']), {
      text: 'Bots 2+',
      tone: 'warning',
      tooltip: '봇 받은편지함 · 확인할 항목 2개 · 봇 2개\n읽지 못한 봇: Broken'
    })
    assert.equal(attentionLine([a]).tooltip, '봇 받은편지함 · 확인할 항목 1개')
    assert.equal(attentionLine([]).tooltip, '봇 받은편지함 · 확인할 항목 없음')
    assert.equal(failedLine('timeout').tooltip, '봇 받은편지함 · 봇을 읽지 못했습니다 (timeout)')
    assert.deepEqual(notificationOf([a]), { title: '매니저에게 답변이 필요합니다', body: '1 Pick' })
    assert.equal(notificationOf([a, b])?.title, '답변할 새 항목 2개')
  })
})

test("a paired server's bots are read on that server, this computer's bots here", async () => {
  const calls: string[][] = []
  const runner = async (args: string[]) => {
    calls.push(args)
    if (args[1] === 'list')
      return envelope({
        bots: [{ name: 'Local' }, { name: 'Reviewer', server: { name: 'build-mac', on: 'build-mac' } }],
        unreachable: []
      })
    const bot = args[args.indexOf('--bot') + 1]
    const remote = !args.includes('local')
    // as Orca answers: a server's bot is unknown to the other computer
    if ((bot === 'Reviewer') !== remote) throw new Error(`No bot named ${bot}`)
    return envelope({ items: [{ number: bot === 'Reviewer' ? 76 : 3, status: 'needs_you', title: 'T', createdAt: 1 }] })
  }
  const board = await loadBoard(
    runner,
    async () => ({}),
    async () => []
  )
  assert.deepEqual(board.failures, [])
  assert.deepEqual(
    board.items.map((row) => [row.bot, row.number]),
    [
      ['Local', 3],
      ['Reviewer', 76]
    ]
  )
  assert.deepEqual(board.servers, { Reviewer: 'build-mac' })
  const list = calls.find((args) => args.includes('Reviewer'))!
  assert.deepEqual(list.slice(-3), ['--environment', 'build-mac', '--json'])
  assert.deepEqual(calls.find((args) => args.includes('Local'))!.slice(-3), ['--environment', 'local', '--json'])
  assert.deepEqual(calls[0], ['bot', 'list', '--environment', 'local', '--json'])
})

test('an item, a chat or a bot of the last read names the server to ask', async () => {
  const { environmentOf } = await import('./worker')
  const board = {
    loadedAt: NOW,
    failures: [],
    unreached: [],
    avatars: {},
    snoozedHere: [],
    areas: {},
    colors: {},
    watchdogs: [],
    codeHealth: [],
    quality: {},
    threads: [],
    closed: [],
    groups: [],
    servers: { Reviewer: 'build-mac' },
    items: [
      item({ number: 76, bot: 'Reviewer', server: 'build-mac', chatId: 'chat-mac' }),
      item({ number: 3, bot: 'Local', chatId: 'chat-here' })
    ]
  }
  assert.equal(environmentOf(board, { number: 76 }), 'build-mac')
  assert.equal(environmentOf(board, { number: 3 }), null)
  assert.equal(environmentOf(board, { chatId: 'chat-mac' }), 'build-mac')
  assert.equal(environmentOf(board, { chatId: 'chat-here' }), null)
  // the panel's bot name wins over a number two servers could share
  assert.equal(environmentOf(board, { bot: 'Reviewer', number: 3 }), 'build-mac')
  // the server the panel sent with the item wins over all: the board may have moved on
  assert.equal(environmentOf(board, { bot: 'Reviewer', number: 3, server: null }), null)
  assert.equal(environmentOf(null, { bot: 'Reviewer', number: 76, server: 'build-mac' }), 'build-mac')
  // what nobody knows the computer of is never taken for this one's
  for (const [from, key] of [
    [board, { number: 999 }],
    [board, { bot: 'Stranger', number: 3 }],
    [board, { chatId: 'gone' }],
    [null, { number: 76 }]
  ] as const)
    assert.throws(() => environmentOf(from, key), /quel ordinateur/)
})

test("an item of a paired server's bot is shown and answered on that server", async () => {
  const { answerItem, showItem } = await import('./worker')
  const calls: string[][] = []
  const runner = async (args: string[]) => {
    calls.push(args)
    if (args[0] === 'bot')
      return envelope({
        item: { number: 76, status: 'needs_you', title: 'T', owner: { name: 'Reviewer' }, question: { eventId: 'e7' } }
      })
    return envelope({ sent: true })
  }
  await showItem(runner, 76, 'build-mac')
  assert.deepEqual(calls[0], ['bot', 'item', 'show', '76', '--environment', 'build-mac', '--json'])
  calls.length = 0
  assert.deepEqual(await answerItem(runner, 76, [{ question: 'Q', reply: 'Oui' }], null, 'build-mac'), {
    sent: true,
    question: 'e7',
    bot: 'Reviewer',
    answers: [{ question: 'Q', reply: 'Oui' }]
  })
  assert.deepEqual(calls[0], ['bot', 'item', 'show', '76', '--environment', 'build-mac', '--json'])
  const send = calls.find((args) => args[0] === 'orchestration')!
  assert.equal(send[send.indexOf('--to') + 1], 'bot:Reviewer')
  assert.deepEqual(send.slice(-3), ['--environment', 'build-mac', '--json'])
  // this computer's bot: read and answered here, whatever server the environment names
  calls.length = 0
  await answerItem(runner, 76, [{ question: 'Q', reply: 'Oui' }])
  assert.deepEqual(
    calls.map((args) => args.slice(-3)),
    [
      ['--environment', 'local', '--json'],
      ['--environment', 'local', '--json']
    ]
  )
})

test("a picture is read only when the item's current question holds it, on the item's own server", async () => {
  const { itemAttachments } = await import('./worker')
  const path = '/x/agent-session-attachments/11111111-2222-4333-8444-555555555555/beds.png'
  const calls: string[][] = []
  const runner = async (args: string[]) => {
    calls.push(args)
    return envelope({
      item: { number: 76, status: 'needs_you', question: { eventId: 'e7' } },
      events: [
        {
          id: 'e7',
          kind: 'commented',
          at: 1,
          actor: { kind: 'bot' },
          data: { text: 'Which beds?', images: [{ path, name: 'beds.png', bytes: 4 }] }
        }
      ]
    })
  }
  const reads: unknown[] = []
  const pictures = itemAttachments(runner, {
    picture: async (picture, server, part) => {
      reads.push([picture.path, server, part])
      return { state: 'waiting' }
    },
    file: async () => {
      throw new Error('not to be called')
    }
  })
  const detail = await pictures.show(76, 'NAS')
  // the panel gets no path
  assert.deepEqual(detail.pictures, [{ id: 'e7-0', name: 'beds.png', at: 1 }])
  assert.deepEqual(await pictures.picture(76, 'e7-0', 0, 'NAS'), { state: 'waiting' })
  assert.equal(calls.length, 1, 'the item is not read again for its pictures')
  assert.deepEqual(await pictures.picture(76, path, 0, 'NAS'), { state: 'unshown', reason: 'missing' })
  assert.deepEqual(reads, [[path, 'NAS', 0]])
  // the item of the same number here is another item, not shown yet: read first, on this computer
  await pictures.picture(76, 'e7-0', 1, null)
  assert.deepEqual(calls[1], ['bot', 'item', 'show', '76', '--environment', 'local', '--json'])
  assert.deepEqual(reads[1], [path, null, 1])
})

test("a file is read only when the item's current question holds it, by the id its card was given", async () => {
  const { itemAttachments } = await import('./worker')
  const path = '/x/agent-session-attachments/11111111-2222-4333-8444-555555555555/plan.md'
  const runner = async () =>
    envelope({
      item: { number: 76, status: 'needs_you', question: { eventId: 'e7' } },
      events: [
        {
          id: 'e7',
          kind: 'commented',
          at: 1,
          actor: { kind: 'bot' },
          data: { ask: {}, text: `Which plan?\n\n@${path}` }
        }
      ]
    })
  const reads: unknown[] = []
  const items = itemAttachments(runner, {
    picture: async () => {
      throw new Error('not to be called')
    },
    file: async (file, server, part) => {
      reads.push([file.path, server, part])
      return { state: 'waiting' }
    }
  })
  const detail = await items.show(76, 'NAS')
  assert.deepEqual(detail.files.attached, [{ id: 'e7-f0', name: 'plan.md', type: 'text/markdown', at: 1 }])
  assert.deepEqual(reads, [], 'nothing is read with the card')
  assert.deepEqual(await items.file(76, 'e7-f0', 0, 'NAS'), { state: 'waiting' })
  for (const id of [path, 'e7-0', 'e6-f0'])
    assert.deepEqual(await items.file(76, id, 0, 'NAS'), { state: 'unshown', reason: 'missing' })
  assert.deepEqual(reads, [[path, 'NAS', 0]])
})

test("a paired server's chat is found on that server and opened here, a Git worktree by this Orca's id for it", async () => {
  const calls: string[][] = []
  const runner = async (args: string[]) => {
    calls.push(args)
    return envelope({
      agents: [
        { orcaSessionId: 'bot-chat', worktreeId: 'folder:4034f436' },
        { orcaSessionId: 'worker-chat', worktreeId: 'repo-1::/Users/alice/projects/demo-app' }
      ]
    })
  }
  const opened: string[] = []
  const open = async (id: string) => void opened.push(id)
  const list = async () => [
    {
      id: 'identity:local|repo-9::/Users/alice/projects/demo-app',
      path: '/Users/alice/projects/demo-app',
      hostId: 'local'
    },
    {
      id: 'identity:runtime:470a|repo-1::/Users/alice/projects/demo-app',
      path: '/Users/alice/projects/demo-app',
      hostId: 'runtime:470a'
    }
  ]
  assert.deepEqual(await openChat(runner, open, { chatId: 'bot-chat' }, [], 'build-mac', list), { opened: true })
  assert.deepEqual(calls[0], ['agent', 'list', '--environment', 'build-mac', '--json'])
  assert.deepEqual(await openChat(runner, open, { chatId: 'worker-chat' }, [], 'build-mac', list), { opened: true })
  assert.deepEqual(opened, ['folder:4034f436', 'identity:runtime:470a|repo-1::/Users/alice/projects/demo-app'])
  // a worktree this Orca does not list is tried by the server's own id
  opened.length = 0
  await openChat(runner, open, { chatId: 'worker-chat' }, [], 'build-mac', async () => [])
  assert.deepEqual(opened, ['repo-1::/Users/alice/projects/demo-app'])
})

/** Bots on this computer and on a paired server named NAS, each read by `read`; every call is counted. */
const nasRunner = (read: (bot: string, attempt: number) => unknown) => {
  const attempts: Record<string, number> = {}
  const runner = async (args: string[]) => {
    if (args[1] === 'list')
      return envelope({
        bots: [
          { name: 'Gardener' },
          { name: 'Lighthouse', server: { name: 'NAS', on: 'NAS' } },
          { name: 'Tidewatch', server: { name: 'NAS', on: 'NAS' } }
        ]
      })
    const bot = args[args.indexOf('--bot') + 1]!
    attempts[bot] = (attempts[bot] ?? 0) + 1
    return envelope({ items: [read(bot, attempts[bot]!)].flat().filter(Boolean) })
  }
  return { runner, attempts }
}
const load = (runner: (args: string[]) => Promise<string>) =>
  loadBoard(
    runner,
    async () => ({}),
    async () => [],
    0
  )
const row = (number: number) => ({ number, status: 'needs_you', title: 'T', createdAt: 1 })

test('a bot whose read fails is read once more before it is reported', async () => {
  const { runner, attempts } = nasRunner((bot, attempt) => {
    if (bot === 'Lighthouse' && attempt === 1) throw new Error('Orca server NAS is busy')
    return bot === 'Lighthouse' ? row(4) : null
  })
  const board = await load(runner)
  assert.deepEqual(board.failures, [])
  assert.deepEqual(board.unreached, [])
  assert.deepEqual(
    board.items.map((item) => [item.bot, item.number]),
    [['Lighthouse', 4]]
  )
  assert.deepEqual(attempts, { Gardener: 1, Lighthouse: 2, Tidewatch: 1 })
})

test('a bot that fails twice is reported with the reason of its last read, alone on its line', async () => {
  const { runner, attempts } = nasRunner((bot, attempt) => {
    if (bot === 'Lighthouse') throw new Error(attempt === 1 ? 'first' : 'timed out after 20 s')
    return null
  })
  const board = await load(runner)
  assert.deepEqual(board.failures, [{ bot: 'Lighthouse', reason: 'timed out after 20 s' }])
  assert.deepEqual(board.unreached, [
    { server: 'NAS', bots: ['Lighthouse'], whole: false, at: null, reason: 'timed out after 20 s' }
  ])
  assert.equal(attempts.Lighthouse, 2)
})

test('when no bot of a computer can be read, the board names that computer once, with the reason', async () => {
  const { runner } = nasRunner((bot) => {
    if (bot !== 'Gardener') throw new Error('Orca server NAS is busy')
    return row(1)
  })
  const board = await load(runner)
  assert.deepEqual(board.unreached, [
    { server: 'NAS', bots: ['Lighthouse', 'Tidewatch'], whole: true, at: null, reason: 'Orca server NAS is busy' }
  ])
  // each bot stays unread, so its answers, nudges and known items are kept until it reads again
  assert.deepEqual(
    board.failures.map((failure) => failure.bot),
    ['Lighthouse', 'Tidewatch']
  )
})

test('a bot that cannot be read keeps the items of its last good read, whether it fails alone or with its computer', async () => {
  let lost: string[] = []
  const { runner } = nasRunner((bot, attempt) => {
    if (lost.includes(bot)) throw new Error('busy')
    return row({ Gardener: 10, Lighthouse: 20, Tidewatch: 30 }[bot]! + attempt)
  })
  const reads = botReads(runner, { retryAfterMs: 0 })
  const numbers = async () => {
    await reads.read()
    await reads.rest()
    return reads.board().items.map((item) => item.number)
  }
  assert.deepEqual(await numbers(), [11, 21, 31])
  lost = ['Lighthouse']
  assert.deepEqual(await numbers(), [12, 21, 32])
  lost = ['Lighthouse', 'Tidewatch']
  assert.deepEqual(await numbers(), [13, 21, 32])
  lost = []
  assert.deepEqual((await numbers()).at(-1), 34)
  assert.deepEqual(reads.board().unreached, [])
})

test('a server that answered nothing is asked once more, by one other bot, then by one each read', async () => {
  const asked: string[] = []
  const names = Array.from({ length: 10 }, (_, at) => `Bot ${at}`)
  const runner = async (args: string[]) => {
    if (args[1] === 'list')
      return envelope({ bots: names.map((name) => ({ name, server: { name: 'NAS', on: 'NAS' } })) })
    asked.push(args[args.indexOf('--bot') + 1]!)
    throw new CommandError('timed out after 8 s', null, true)
  }
  const reads = botReads(runner, { retryAfterMs: 0 })
  await reads.read()
  await reads.rest()
  assert.deepEqual(asked, ['Bot 0', 'Bot 1', 'Bot 2', 'Bot 3'])
  assert.equal(reads.board().unreached[0]!.bots.length, 10)
  // then one at a time, another each read, until it answers
  await reads.read()
  await reads.rest()
  await reads.read()
  await reads.rest()
  assert.deepEqual(asked.slice(4), ['Bot 4', 'Bot 5'])
})

test('a slow read is made at most once in its time, two asks at once share it, and a failed one is tried again', async () => {
  const { cachedFor } = await import('./worker')
  let reads = 0
  let now = NOW
  let fail = false
  const read = cachedFor(
    60_000,
    async () => {
      reads++
      if (fail) throw new Error('down')
      return reads
    },
    () => now
  )
  assert.deepEqual(await Promise.all([read(), read()]), [1, 1])
  now += 59_000
  assert.equal(await read(), 1)
  now += 2_000
  fail = true
  await assert.rejects(read(), /down/)
  fail = false
  assert.equal(await read(), 3)
})

test('a slow read whose value says it failed is tried again after its retry time, not its whole time', async () => {
  const { cachedFor } = await import('./worker')
  let reads = 0
  let now = NOW
  let failed = true
  const read = cachedFor(
    3_600_000,
    async () => ({ read: ++reads, failed }),
    () => now,
    { afterMs: 180_000, when: (value) => value.failed }
  )
  assert.equal((await read()).read, 1)
  now += 179_000
  assert.equal((await read()).read, 1)
  now += 2_000
  failed = false
  assert.equal((await read()).read, 2)
  // a read that worked keeps its whole time
  now += 180_000
  assert.equal((await read()).read, 2)
  now += 3_600_000
  assert.equal((await read()).read, 3)
})

test('code health reads a project that failed again within minutes, and leaves one that was read for the hour', async () => {
  const { codeHealthReader } = await import('./worker')
  let now = NOW
  let online = false
  const calls: string[] = []
  const gh = async (args: string[]) => {
    const path = args[1]!
    calls.push(path)
    if (path.startsWith('repos/example/seed-shop/') && !online) throw new Error('error connecting to api.github.com')
    // a project without a baseline is read in one call, and stays that way for the hour
    throw new Error('gh: Not Found (HTTP 404)')
  }
  const read = codeHealthReader(
    gh,
    [
      { name: 'Garden', repo: 'example/garden-app' },
      { name: 'Seeds', repo: 'example/seed-shop' }
    ],
    () => now
  )
  assert.deepEqual(
    (await read()).map((health) => health.state),
    ['missing', 'failed']
  )
  // the network is back a minute later: the failed project is read again within minutes, and only it
  online = true
  now += 60_000
  calls.length = 0
  assert.deepEqual(
    (await read()).map((health) => health.state),
    ['missing', 'failed']
  )
  assert.equal(calls.length, 0)
  now += 3 * 60_000
  assert.deepEqual(
    (await read()).map((health) => health.state),
    ['missing', 'missing']
  )
  assert.deepEqual(calls, ['repos/example/seed-shop/contents/quality-baseline.json'])
})

const MERGE_PR = {
  repo: 'example/garden-app',
  number: 42,
  url: 'https://github.com/example/garden-app/pull/42',
  title: 'Seed tray sizes',
  state: 'open' as const,
  checks: 'success' as const
}

test('a pull request merged from the card is told to its bot as mail on the item, as an answer is', async () => {
  const { mergeAndTell } = await import('./worker')
  const merged: string[] = []
  const calls: string[][] = []
  const runner = async (args: string[]) => {
    calls.push(args)
    return envelope({ sent: true })
  }
  const result = await mergeAndTell(
    async (pr) => {
      merged.push(`${pr.repo}#${pr.number}`)
      return { merged: true, base: 'main' }
    },
    runner,
    item({ number: 7, bot: 'Seed Keeper', prs: [MERGE_PR] }),
    { repo: 'Example/Garden-App', number: 42 },
    'NAS'
  )
  assert.ok(result.merged && result.told)
  assert.equal(result.answered, null, 'the item asks nothing')
  assert.deepEqual(merged, ['example/garden-app#42'])
  assert.deepEqual(calls, [
    [
      'orchestration',
      'send',
      '--from',
      'plugin:bot-inbox',
      '--to',
      'bot:Seed Keeper',
      '--type',
      'status',
      '--item',
      '7',
      '--subject',
      'PR fusionnée sur la carte 7',
      '--body',
      [
        'Ton propriétaire a fusionné https://github.com/example/garden-app/pull/42 depuis Bot Inbox.',
        '',
        'Continue avec ce qui suit la fusion, puis mets la carte 7 à jour avec orca bot item comment ou set.'
      ].join('\n'),
      '--environment',
      'NAS',
      '--json'
    ]
  ])
  await inLanguage('en', async () => {
    const body = t().mergedBody(7, MERGE_PR.url)
    assert.match(body, /^Your owner merged https:\/\/github\.com\/example\/garden-app\/pull\/42 from Bot Inbox\./)
  })
})

test('a merge that fails tells the bot nothing, and gives what gh said', async () => {
  const { mergeAndTell } = await import('./worker')
  const calls: string[][] = []
  const result = await mergeAndTell(
    async () => ({ merged: false, reason: 'X Pull request example/garden-app#42 is not mergeable' }),
    async (args) => {
      calls.push(args)
      return envelope({ sent: true })
    },
    item({ number: 7, bot: 'Seed Keeper', prs: [MERGE_PR] }),
    { repo: 'example/garden-app', number: 42 },
    null
  )
  assert.deepEqual(result, { merged: false, reason: 'X Pull request example/garden-app#42 is not mergeable' })
  assert.deepEqual(calls, [])
})

test('a pull request the item does not link, or an item no longer read, is never merged', async () => {
  const { mergeAndTell } = await import('./worker')
  let asked = 0
  const merge = async () => {
    asked++
    return { merged: true as const, base: 'main' }
  }
  const runner = async () => envelope({ sent: true })
  assert.deepEqual(
    await mergeAndTell(
      merge,
      runner,
      item({ number: 7, prs: [MERGE_PR] }),
      { repo: 'example/seed-api', number: 42 },
      null
    ),
    { merged: false, reason: t().merge.notLinked }
  )
  assert.deepEqual(await mergeAndTell(merge, runner, null, { repo: 'example/garden-app', number: 42 }, null), {
    merged: false,
    reason: t().merge.notLinked
  })
  assert.equal(asked, 0)
})

test('a merge whose mail to the bot fails is still merged, and says the bot was not told', async () => {
  const { mergeAndTell } = await import('./worker')
  const result = await mergeAndTell(
    async () => ({ merged: true, base: 'main' }),
    async () => JSON.stringify({ ok: false, error: { message: 'bot not found' } }),
    item({ number: 7, bot: 'Seed Keeper', prs: [MERGE_PR] }),
    { repo: 'example/garden-app', number: 42 },
    null
  )
  assert.deepEqual(result, { merged: true, told: false, pr: MERGE_PR, reason: 'bot not found' })
})
