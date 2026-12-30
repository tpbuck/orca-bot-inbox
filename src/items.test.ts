import { assert, test } from 'orca/testing'
import {
  linkedPrs,
  ageLabel,
  whenLabel,
  applyFilters,
  choices,
  dateMention,
  deadlineOf,
  shorten,
  needsYou,
  findItem,
  itemKey,
  toBotItem,
  toClosedItem
} from './items'
import { DAY, NOW, inLanguage, item } from './test-fixtures'

test('a deadline is a date still to come or announced as one, never a past event', () => {
  const mention = (...texts: (string | null)[]) => dateMention(NOW, ...texts)
  assert.equal(mention('mon rappel du 27/11 à 10h vérifie sa mise en ligne'), 'Le 27/11')
  assert.equal(mention('le 1er décembre'), 'Le 1er décembre')
  assert.equal(mention('livrer avant le 2026-11-20'), 'Dépassée le 2026-11-20')
  assert.equal(mention('à rendre au plus tard le 25/11'), "Aujourd'hui")
  assert.equal(mention('reprise le 05/01'), 'Le 05/01')
  assert.equal(mention(null, 'à rendre vendredi'), 'Vendredi')
  assert.equal(mention("Revue de l'incident du 25/11 : décider"), null)
  assert.equal(mention('Secrets à changer après le 12/11'), null)
  assert.equal(mention('lancer la mise à jour 3.4.1', 'étape 2/13', '3/40 des tests'), null)
  assert.equal(mention('ouverte depuis 13 jours', 'dimanches', 'mardigras'), null)
})

test('an overdue deadline says so, and a relative word expires with its card', () => {
  assert.deepEqual(deadlineOf(NOW, NOW, 'à livrer avant le 20/11'), {
    label: 'Dépassée le 20/11',
    at: new Date(2026, 10, 20).getTime(),
    overdue: true
  })
  assert.equal(deadlineOf(NOW, NOW - DAY, 'je regarde ça demain')?.label, 'Demain')
  assert.equal(deadlineOf(NOW, NOW - 5 * DAY, 'je regarde ça demain'), null)
  assert.equal(deadlineOf(NOW, NOW, 'Deux ont une échéance'), null)
  assert.equal(deadlineOf(NOW, NOW, "l'échéance du 2026-11-20")?.label, 'Dépassée le 2026-11-20')
  const today = new Date(new Date(NOW).toDateString()).getTime()
  assert.equal(deadlineOf(NOW, NOW, 'je regarde ça demain')?.at, today + DAY)
  assert.equal(deadlineOf(NOW, NOW, 'à rendre vendredi')?.at, today + 2 * DAY)
})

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
    waitsOn: null,
    createdAt: NOW - 3 * DAY,
    activityAt: NOW - 3 * DAY,
    scope: null,
    server: null,
    progress: { prs: [], workerRunning: false, pageLinked: false, wakesAt: [] },
    chatId: 'chat-9',
    groupId: null,
    deadline: null,
    prs: [],
    merged: [],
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
  assert.equal(waiting?.deadline?.label, 'Le 02/12')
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

test("filters by one bot or a group's members, and counts what needs you", () => {
  const items = [
    item({ number: 1, bot: 'Cofounder', createdAt: NOW - 7 * DAY }),
    item({ number: 2, bot: 'Release Manager', createdAt: NOW - 2 * DAY }),
    item({ number: 3, bot: 'Release Manager', status: 'waiting', createdAt: NOW - 30 * DAY })
  ]
  assert.deepEqual(
    applyFilters(items, { bots: ['Release Manager'] }).map((row) => row.number),
    [2, 3]
  )
  assert.deepEqual(
    applyFilters(items, { bots: ['Cofounder', 'Security Officer'] }).map((row) => row.number),
    [1]
  )
  assert.deepEqual(needsYou(items), { count: 2, oldest: items[0] })
  assert.deepEqual(needsYou([]), { count: 0, oldest: null })
  assert.deepEqual(choices(['Écrire', 'Bot', null, 'Bot']), ['Bot', 'Écrire'])
})

test('a long question is cut at a word, a short one is kept', () => {
  assert.equal(shorten('Tu fusionnes ?', 90), 'Tu fusionnes ?')
  assert.equal(
    shorten('Je prépare une surveillance extérieure des quatre adresses', 30),
    'Je prépare une surveillance…'
  )
  assert.equal(shorten('ligne\n\n  suivante', 90), 'ligne suivante')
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

test('with several questions, the row keeps the first in full and counts the others; a deadline in any of them is found', () => {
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
  assert.equal(several?.deadline?.at === null, false)
  const gist = toBotItem(
    'Cofounder',
    { number: 8, status: 'needs_you', title: 'T', question: { gist: 'Une ligne' } },
    NOW
  )
  assert.equal(gist?.moreQuestions, 0)
})

test('English ages and dates', async () => {
  await inLanguage('en', () => {
    assert.equal(ageLabel(NOW - 10_000, NOW), '1m')
    assert.equal(ageLabel(NOW - 3 * 3_600_000, NOW), '3h')
    assert.equal(whenLabel(NOW - 2 * DAY, NOW), '2d')
    assert.equal(whenLabel(NOW - 12 * DAY, NOW), 'Nov 13')
  })
})

test('an English deadline is found, and so is a French one, labelled in English', async () => {
  await inLanguage('en', () => {
    const mention = (...texts: (string | null)[]) => dateMention(NOW, ...texts)
    assert.equal(mention('ship it by Friday'), 'Friday')
    assert.equal(mention('merge before Dec 1'), 'Dec 1')
    assert.equal(mention('due tomorrow'), 'Tomorrow')
    assert.equal(mention('the launch on December 1st'), 'Dec 1')
    assert.equal(mention('renew the key no later than 3 Jan'), 'Jan 3')
    assert.equal(mention('answer today'), 'Today')
    assert.equal(mention('à rendre vendredi'), 'Friday')
    assert.equal(mention('mon rappel du 27/11'), 'Nov 27')
    assert.equal(mention('12/01 release'), 'Jan 12')
    assert.equal(mention('the outage of Nov 20: decide'), null)
    assert.equal(mention('nearby 25/11'), null)
    assert.equal(mention('it may take 2 days', 'Mondays are busy'), null)
  })
})

test('an overdue English deadline says so, and an English date reads as a French day in French', async () => {
  await inLanguage('en', () => {
    assert.deepEqual(deadlineOf(NOW, NOW, 'due by Nov 20'), {
      label: 'Overdue since Nov 20',
      at: new Date(2026, 10, 20).getTime(),
      overdue: true
    })
    assert.equal(deadlineOf(NOW, NOW, 'à livrer avant le 20/11')?.label, 'Overdue since Nov 20')
    assert.equal(deadlineOf(NOW, NOW, 'until Nov 25')?.label, 'Today')
    assert.equal(deadlineOf(NOW, NOW - 5 * DAY, "I'll look at it tomorrow"), null)
  })
  assert.equal(dateMention(NOW, 'merge before Dec 1'), 'Le 01/12')
  assert.equal(dateMention(NOW, 'due by Nov 20'), 'Dépassée le 20/11')
  assert.equal(dateMention(NOW, 'ship it by Friday'), 'Vendredi')
})

test('Korean ages and dates', async () => {
  await inLanguage('ko', () => {
    assert.equal(ageLabel(NOW - 10_000, NOW), '1분')
    assert.equal(ageLabel(NOW - 3 * 3_600_000, NOW), '3시간')
    assert.equal(whenLabel(NOW - 2 * DAY, NOW), '2일')
    assert.equal(whenLabel(NOW - 12 * DAY, NOW), '11월 13일')
    assert.equal(dateMention(NOW, 'merge before Dec 1'), '12월 1일')
    assert.equal(dateMention(NOW, 'due by Nov 20'), '11월 20일 기한 지남')
    assert.equal(dateMention(NOW, 'ship it by Friday'), '금요일')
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
