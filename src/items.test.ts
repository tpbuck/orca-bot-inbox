import { assert, test } from 'orca/testing'
import { linkedPrs, ageLabel, whenLabel, choices, findItem, itemKey, toBotItem, toClosedItem } from './items'
import { DAY, NOW, inLanguage, item } from './test-fixtures'

test('a CLI row keeps what the item shows and drops closed items', () => {
  const raw = {
    number: 90,
    status: 'needs_you',
    title: 'Kinkslap : envoyer les e-mails',
    createdAt: NOW - 3 * DAY,
    description: 'not shown',
    chat: { id: 'chat-9' },
    question: {
      text: 'Long context\n\nComment je déclare ?\n   - Plus tard',
      gist: 'Long context',
      decisions: [{ question: "Comment je déclare l'adresse chez Apple ?" }]
    },
    wait: null
  }
  assert.deepEqual(toBotItem('Cofounder', raw), {
    bot: 'Cofounder',
    number: 90,
    status: 'needs_you',
    title: 'Kinkslap : envoyer les e-mails',
    question: "Comment je déclare l'adresse chez Apple ?",
    moreQuestions: 0,
    asks: [],
    part: null,
    noLongerAsked: [],
    waitsOn: null,
    createdAt: NOW - 3 * DAY,
    activityAt: NOW - 3 * DAY,
    scope: null,
    server: null,
    progress: { prs: [], workerRunning: false, pageLinked: false, wakesAt: [] },
    chatId: 'chat-9',
    groupId: null,
    pictures: 0,
    prs: [],
    merged: [],
    saidReady: [],
    readyFor: {},
    snoozedUntil: null,
    questionId: null,
    questionHash: null,
    answeredAt: null,
    yourAnswer: null,
    quickReply: null,
    stalled: null,
    uid: null,
    request: null,
    partOf: null
  })
  assert.equal(toBotItem('Cofounder', { ...raw, status: 'done' }), null)
  assert.equal(toBotItem('Cofounder', { ...raw, status: 'canceled' }), null)
  const waiting = toBotItem(
    'Bot Father',
    {
      ...raw,
      status: 'waiting',
      question: null,
      wait: { text: 'rappel du 02/12' }
    },
    NOW
  )
  assert.equal(waiting?.waitsOn, 'rappel du 02/12')
  assert.equal(toBotItem('Bot Father', { ...raw, question: { gist: 'Une seule ligne' } })?.question, 'Une seule ligne')
})

test('a CLI row carries its uid, and the request lines of its description', () => {
  const raw = { number: 92, status: 'planned', title: 'Seed list', createdAt: NOW, uid: 'uid-92' }
  const request = toBotItem('Seed Keeper', { ...raw, description: 'Plan the beds.\nRequest stage: designed' })
  assert.deepEqual(
    [request?.uid, request?.request, request?.partOf],
    ['uid-92', { stage: 'designed', steps: { done: 0, total: 0 } }, null]
  )
  const part = toBotItem('Weeder', { ...raw, description: 'Part of request: Garden planner (uid-7)' })
  assert.deepEqual([part?.request, part?.partOf], [null, { uid: 'uid-7', title: 'Garden planner' }])
})

test('a request counts the checklist of its own description: its steps and those ticked', () => {
  const raw = { number: 92, status: 'planned', title: 'Seed list', createdAt: NOW, uid: 'uid-92' }
  const description = 'Request stage: agreed\n\n- [x] **1. Dig.** Turn it.\n- [ ] **2. Sow.**\n  - [ ] Water'
  assert.deepEqual(toBotItem('Seed Keeper', { ...raw, description })?.request, {
    stage: 'agreed',
    steps: { done: 1, total: 3 }
  })
  const closedRow = { ...raw, status: 'done', closedAt: NOW, description }
  assert.deepEqual(toClosedItem('Seed Keeper', closedRow)?.request?.steps, { done: 1, total: 3 })
})

test('a closed CLI row is kept, slim, only when it is a request or part of one', () => {
  const raw = {
    number: 93,
    uid: 'uid-93',
    status: 'done',
    title: 'Garden planner',
    createdAt: NOW - 9 * DAY,
    lastActivityAt: NOW - 2 * DAY,
    closedAt: NOW - 2 * DAY,
    description: 'Request stage: released'
  }
  assert.deepEqual(toClosedItem('Seed Keeper', raw), {
    bot: 'Seed Keeper',
    number: 93,
    uid: 'uid-93',
    title: 'Garden planner',
    status: 'done',
    closedAt: NOW - 2 * DAY,
    activityAt: NOW - 2 * DAY,
    request: { stage: 'released', steps: { done: 0, total: 0 } },
    partOf: null
  })
  assert.equal(
    toClosedItem('Weeder', { ...raw, status: 'canceled', description: 'Part of request: G (uid-1)' })?.status,
    'canceled'
  )
  assert.equal(toClosedItem('Seed Keeper', { ...raw, description: 'Nothing to tie it.' }), null)
  assert.equal(toClosedItem('Seed Keeper', { ...raw, status: 'in_progress' }), null)
  assert.equal(toClosedItem('Seed Keeper', { ...raw, uid: undefined }), null)
})

test("a CLI row carries its last activity, its brief's scope line and what its links say of the work", () => {
  const raw = {
    number: 91,
    status: 'needs_you',
    title: 'Planner: pick the seed list',
    createdAt: NOW - 3 * DAY,
    lastActivityAt: NOW - DAY,
    question: {
      text: [
        '## Your decision',
        'Scope: Garden app: Planner',
        'Use the short list?',
        '## Risk',
        'Low.',
        '## The situation',
        'Two lists.',
        '## Evidence and links',
        '- the mockup'
      ].join('\n')
    },
    links: [
      { kind: 'url', ref: 'https://claude.ai/artifact/abc' },
      { kind: 'pr', ref: 'acme/app#3', pr: { shown: true, ref: 'acme/app#3', state: 'merged', checks: 'success' } }
    ]
  }
  const row = toBotItem('Seed Keeper', raw, NOW)
  assert.equal(row?.activityAt, NOW - DAY)
  assert.equal(row?.scope, 'Garden app: Planner')
  assert.deepEqual(row?.progress, {
    prs: [{ link: { repo: 'acme/app', number: 3 }, state: 'merged', checks: 'success', changesRequested: false }],
    workerRunning: false,
    pageLinked: true,
    wakesAt: []
  })
  // no activity time: the creation stands for it; no brief: no scope
  const bare = toBotItem('Seed Keeper', {
    ...raw,
    lastActivityAt: undefined,
    question: { text: 'Scope: Garden platform' }
  })
  assert.equal(bare?.activityAt, NOW - 3 * DAY)
  assert.equal(bare?.scope, null)
})

test('the choices of a menu are each there once, in the order of the alphabet', () => {
  assert.deepEqual(choices(['Écrire', 'Bot', null, 'Bot']), ['Bot', 'Écrire'])
})

test('ages read short and in French', () => {
  assert.equal(ageLabel(NOW - 10_000, NOW), '1 min')
  assert.equal(ageLabel(NOW - 3 * 3_600_000, NOW), '3 h')
  assert.equal(ageLabel(NOW - 12 * DAY, NOW), '12 j')
  assert.equal(whenLabel(NOW - 2 * DAY, NOW), '2 j')
  assert.equal(whenLabel(NOW - 12 * DAY, NOW), '13/11')
})

test("an item's pull requests keep Orca's cached state, and one Orca never checked still links to GitHub", () => {
  const prs = linkedPrs([
    {
      kind: 'pr',
      ref: 'acme/app#12',
      pr: { url: 'https://github.com/acme/app/pull/12', title: 'Fix', state: 'open', checks: 'failure' }
    },
    { kind: 'pr', ref: 'acme/app#12', pr: null },
    { kind: 'pr', ref: 'acme/web#7', pr: null },
    { kind: 'file', ref: 'item:80' },
    { kind: 'pr', ref: 'not a ref' }
  ])
  assert.deepEqual(prs, [
    {
      repo: 'acme/app',
      number: 12,
      url: 'https://github.com/acme/app/pull/12',
      title: 'Fix',
      state: 'open',
      checks: 'failure'
    },
    { repo: 'acme/web', number: 7, url: 'https://github.com/acme/web/pull/7', title: null, state: null, checks: null }
  ])
})

test('a pull request linked by its GitHub address is a pull request, once, with the state its pr: ref carries', () => {
  const prs = linkedPrs([
    { kind: 'url', ref: 'https://github.com/acme/app/pull/12' },
    { kind: 'pr', ref: 'acme/app#12', pr: { title: 'Fix', state: 'open' } },
    { kind: 'url', ref: 'https://github.com/acme/web/pull/7/files' },
    { kind: 'url', ref: 'https://github.com/acme/web/issues/8' },
    { kind: 'url', ref: 'https://example.com/acme/web/pull/9' }
  ])
  assert.deepEqual(
    prs.map((pr) => [pr.repo, pr.number, pr.url, pr.state]),
    [
      ['acme/app', 12, 'https://github.com/acme/app/pull/12', 'open'],
      ['acme/web', 7, 'https://github.com/acme/web/pull/7', null]
    ]
  )
})

test('a snooze set in Orca holds until its date, and one already over is dropped', () => {
  const raw = { number: 3, status: 'needs_you', title: 'Trois', createdAt: NOW - DAY }
  assert.equal(toBotItem('Cofounder', { ...raw, snoozedUntil: NOW + DAY }, NOW)?.snoozedUntil, NOW + DAY)
  assert.equal(toBotItem('Cofounder', { ...raw, snoozedUntil: NOW - 1 }, NOW)?.snoozedUntil, null)
})

test('a single question with a recommended reply is offered on the row, several questions are not', () => {
  const raw = (decisions: unknown) => ({
    number: 7,
    status: 'needs_you',
    title: 'T',
    createdAt: NOW,
    question: { decisions }
  })
  const one = [
    { question: 'Je fusionne la PR 433 ?', replies: [{ label: 'Fusionne', recommended: true }, { label: 'Plus tard' }] }
  ]
  assert.deepEqual(toBotItem('Cofounder', raw(one), NOW)?.quickReply, {
    question: 'Je fusionne la PR 433 ?',
    label: 'Fusionne'
  })
  assert.equal(toBotItem('Cofounder', raw([...one, ...one]), NOW)?.quickReply, null)
  assert.equal(toBotItem('Cofounder', raw([{ question: 'Q', replies: [{ label: 'A' }] }]), NOW)?.quickReply, null)
  // one press would send one answer as if it were all of them
  assert.equal(toBotItem('Cofounder', raw([{ ...one[0], multi: true }]), NOW)?.quickReply, null)
})

test('with several questions, the row keeps the first in full and counts the others', () => {
  const several = toBotItem(
    'Cofounder',
    {
      number: 7,
      status: 'needs_you',
      title: 'T',
      createdAt: NOW,
      question: {
        decisions: [
          { question: 'Je fusionne la PR 70 · la mise à jour du parseur ?' },
          { question: 'Je lance un petit worker ?' },
          { question: 'Je préviens l’équipe avant le 27/11 ?' }
        ]
      }
    },
    NOW
  )
  assert.equal(several?.question, 'Je fusionne la PR 70 · la mise à jour du parseur ?')
  assert.equal(several?.moreQuestions, 2)
  const gist = toBotItem(
    'Cofounder',
    { number: 8, status: 'needs_you', title: 'T', question: { gist: 'Une ligne' } },
    NOW
  )
  assert.equal(gist?.moreQuestions, 0)
})

test('a date in the words of an item is only words: its row holds no date Orca did not record', () => {
  const words = 'Pay before Dec 1, due today, overdue since 11/20, échéance vendredi'
  for (const status of ['needs_you', 'waiting', 'in_progress', 'planned']) {
    const row = (said: string) =>
      toBotItem(
        'Seed Keeper',
        { number: 1, status, title: said, createdAt: NOW - 86_400_000, question: { text: said }, wait: { text: said } },
        NOW
      )
    // the same row but for the words themselves
    const plain = JSON.stringify(row('Pay')).replaceAll('"Pay"', JSON.stringify(words))
    assert.equal(JSON.stringify(row(words)), plain)
  }
})

test('a row counts the pictures on its question while it asks, whatever the CLI sends, and holds nothing else of them', () => {
  const row = (question: object | null, status = 'needs_you') =>
    toBotItem('Seed Keeper', { number: 1, status, title: 'Labels', createdAt: NOW, question }, NOW)
  const image = { path: '/store/label.png', name: 'label.png', bytes: 9 }
  assert.equal(row({ text: 'Which one?', images: [image, image] })?.pictures, 2)
  assert.ok(!JSON.stringify(row({ text: 'Which one?', images: [image] })).includes('label.png'))
  // one without a path is not on its card either
  assert.equal(row({ text: 'Which one?', images: [image, null, { name: 'x' }] })?.pictures, 1)
  assert.equal(row({ text: 'Which one?', images: [image] }, 'in_progress')?.pictures, 0)
  for (const images of [undefined, null, 'none', {}]) assert.equal(row({ text: 'Which one?', images })?.pictures, 0)
  assert.equal(row(null)?.pictures, 0)
})

test('English ages and dates', async () => {
  await inLanguage('en', () => {
    assert.equal(ageLabel(NOW - 10_000, NOW), '1m')
    assert.equal(ageLabel(NOW - 3 * 3_600_000, NOW), '3h')
    assert.equal(whenLabel(NOW - 2 * DAY, NOW), '2d')
    assert.equal(whenLabel(NOW - 12 * DAY, NOW), 'Nov 13')
  })
})

test('Korean ages and dates', async () => {
  await inLanguage('ko', () => {
    assert.equal(ageLabel(NOW - 10_000, NOW), '1분')
    assert.equal(ageLabel(NOW - 3 * 3_600_000, NOW), '3시간')
    assert.equal(whenLabel(NOW - 2 * DAY, NOW), '2일')
    assert.equal(whenLabel(NOW - 12 * DAY, NOW), '11월 13일')
  })
})

test('the Language setting wins over the machine, and auto or anything else follows the machine', async () => {
  const { resolveLanguage, detectLanguage, localeLanguage } = await import('./i18n.ts')
  assert.equal(resolveLanguage('fr'), 'fr')
  assert.equal(resolveLanguage('en'), 'en')
  assert.equal(resolveLanguage('ko'), 'ko')
  assert.equal(resolveLanguage('auto'), detectLanguage())
  assert.equal(resolveLanguage(undefined), detectLanguage())
  assert.equal(localeLanguage('ko-KR'), 'ko')
  assert.equal(localeLanguage('ko_KR.UTF-8'), 'ko')
  assert.equal(localeLanguage('ko.UTF-8'), 'ko')
  assert.equal(localeLanguage('fr-FR'), 'fr')
  assert.equal(localeLanguage('fr.UTF-8'), 'fr')
  assert.equal(localeLanguage('fr@euro'), 'fr')
  assert.equal(localeLanguage('kok-IN'), 'en')
  assert.equal(localeLanguage('en-US'), 'en')
})

test('the laptop and the NAS each count items from 1: an item is found by its bot and number', () => {
  const here = item({ number: 70, bot: 'Seed Keeper', title: 'Plant the beans' })
  const there = item({ number: 70, bot: 'Greenhouse', title: 'Water the tomatoes' })
  const items = [here, there]
  const servers = { Greenhouse: 'nas' }
  assert.notEqual(itemKey(here), itemKey(there))
  assert.equal(findItem(items, { number: 70, bot: 'Greenhouse' }, servers), there)
  assert.equal(findItem(items, { number: 70, bot: 'Seed Keeper' }, servers), here)
  assert.equal(findItem(items, { number: 70, bot: 'Weeder' }, servers), undefined)
  // a number alone, as a command gives it, is this computer's own
  assert.equal(findItem(items, { number: 70 }, servers), here)
  assert.equal(findItem([there], { number: 70 }, servers), there)
  assert.equal(findItem(items, { number: 71 }, servers), undefined)
})

test('an item keeps what its question says can be merged, linked or not, and never reads that line as the question', () => {
  const line = 'Ready to merge: https://github.com/acme/app/pull/42'
  const raw = { number: 90, status: 'needs_you', title: 'Bed map', createdAt: NOW }
  const links = [{ kind: 'pr', ref: 'Acme/App#42', pr: { state: 'open', title: 'Map' } }]
  const linked = toBotItem('Seed Keeper', { ...raw, links, question: { text: `Drawn.\n${line}`, gist: 'Merge it?' } })!
  assert.deepEqual(linked.saidReady, ['acme/app#42'])
  assert.deepEqual(
    linked.prs.map((pr) => [pr.repo, pr.title]),
    [['Acme/App', 'Map']]
  )
  const alone = toBotItem('Seed Keeper', { ...raw, question: { text: `${line}\n\nMerge the bed map?` } })!
  assert.equal(alone.question, 'Merge the bed map?')
  assert.deepEqual(alone.prs, [
    { repo: 'acme/app', number: 42, url: 'https://github.com/acme/app/pull/42', title: null, state: null, checks: null }
  ])
  assert.equal(toBotItem('Seed Keeper', { ...raw, question: { text: line, gist: line } })!.question, line)
  assert.deepEqual(toBotItem('Seed Keeper', { ...raw, description: line, question: { text: 'Go?' } })!.saidReady, [])
})

test('two links to one pull request, its repo written in another case, are one', () => {
  const links = [
    { kind: 'pr', ref: 'Example/Garden-App#42', pr: { state: 'open' } },
    { kind: 'url', ref: 'https://github.com/example/garden-app/pull/42' }
  ]
  for (const all of [links, [...links].reverse()])
    assert.deepEqual(
      linkedPrs(all).map(({ repo, number, state }) => [repo, number, state]),
      [['Example/Garden-App', 42, 'open']]
    )
})

test('a "Ready to merge" line is about the question whose heading it alone stands under, else about none known', () => {
  const line = (number: number) => `Ready to merge: https://github.com/example/garden-app/pull/${number}`
  const readyFor = (text: string, asked = ['Live?', 'Signs?']) =>
    toBotItem('Cofounder', {
      number: 7,
      status: 'needs_you',
      title: 'Bed map',
      question: { text, decisions: asked.map((question) => ({ question })) }
    })?.readyFor
  const under = (first: string, second = '', before = '') =>
    `## Your decision\n${before}\n\n## Question 1: Live?\n\n${first}\n\n## Question 2: Signs?\n\n${second}`
  assert.deepEqual(readyFor(under(line(42), `${line(43)}\n\n### The situation\nWet.`)), {
    'example/garden-app#42': 'Live?',
    'example/garden-app#43': 'Signs?'
  })
  assert.deepEqual(readyFor(under('It is.', '', line(42))), {}, 'over all questions')
  assert.deepEqual(readyFor(under('It is.', line(42))), {}, 'at the end of the comment')
  assert.deepEqual(
    readyFor(under('It is.', `### The situation\nWet.\n\n### Evidence\nA log.\n\n${line(42)}\n\nLive?\n- Yes`)),
    {},
    'at the end, before the choices Orca adds'
  )
  assert.deepEqual(
    readyFor(under('It is.', `### The situation\nWet.\n\n## Risk\nLow.\n\n${line(42)}`)),
    {},
    'under a part for all'
  )
  assert.deepEqual(readyFor(under(line(42), line(42))), {}, 'under two')
  assert.deepEqual(readyFor(under(line(42)).replace('Question 2', 'Question 3')), {}, 'headings that do not fit')
  assert.deepEqual(readyFor(under(`\`\`\`\n${line(42)}\n\`\`\``)), {}, 'in code')
  assert.deepEqual(readyFor(under(line(42)), ['Live?']), {}, 'one question asked')
})
