import { assert, test } from 'orca/testing'
import { NOW, DAY, inLanguage, item } from '../test-fixtures'
import type { RequestRow } from '../request'
import { draw, findAll, textOf, withClass, type Drawn } from './drawn'
import { PartOfLine, RequestCard, RequestsList, StageStrip } from './requests-view'

const row = (fields: Partial<RequestRow> = {}): RequestRow => ({
  uid: 'uid-1',
  bot: 'Seed Keeper',
  number: 1,
  title: 'Garden planner',
  stage: 'built',
  step: 2,
  open: true,
  steps: { done: 0, total: 0 },
  children: [],
  done: 0,
  total: 0,
  waiting: null,
  moreWaiting: 0,
  activityAt: NOW - DAY,
  factory: { summary: [], items: [] },
  ...fields
})

const card = (props: Partial<Parameters<typeof RequestCard>[0]> = {}) =>
  draw(
    RequestCard({
      row: row(),
      open: false,
      colors: {},
      onToggle: () => undefined,
      onOpenItem: () => undefined,
      ...props
    })
  )

test('a known stage is a five-step strip, done up to it, and named beside it', () => {
  const drawn = draw(StageStrip({ stage: 'built', step: 2 }))
  const steps = findAll(drawn, withClass('step'))
  assert.equal(steps.length, 5)
  assert.deepEqual(
    steps.map((step) => String(step.props.class)),
    ['step done', 'step done', 'step current', 'step', 'step']
  )
  assert.deepEqual(
    steps.map((step) => step.props.title),
    ['Convenue', 'Conçue', 'Construite', 'Fusionnée', 'Livrée']
  )
  assert.equal(findAll(drawn, withClass('stage-strip'))[0]!.props['aria-label'], 'Étape : Construite')
  assert.equal(textOf(findAll(drawn, withClass('stage-name'))), 'Construite')
})

test('a stage word outside the five shows as written, with no strip', () => {
  const drawn = draw(StageStrip({ stage: 'Half-built', step: null }))
  assert.equal(findAll(drawn, withClass('stage-strip')).length, 0)
  assert.equal(textOf(findAll(drawn, withClass('stage-name'))), 'Half-built')
})

test('a request row shows its bot, title, stage and how many of its items are done', () => {
  const children = [2, 3, 4].map((number) => ({
    bot: 'Weeder',
    number,
    title: `Step ${number}`,
    status: number === 4 ? ('done' as const) : ('planned' as const),
    open: number !== 4
  }))
  const drawn = card({ row: row({ children, done: 1, total: 3 }) })
  assert.equal(textOf(findAll(drawn, withClass('name'))), 'Seed Keeper')
  assert.equal(textOf(findAll(drawn, withClass('request-title'))), 'Garden planner')
  assert.equal(findAll(drawn, withClass('stage-strip')).length, 1)
  assert.equal(textOf(findAll(drawn, withClass('request-count'))), '1 sur 3 cartes faites')
  assert.equal(findAll(drawn, withClass('request-items')).length, 0)
})

test('a request counts the steps of its own checklist; with items too, both, steps first', async () => {
  const children = [
    { bot: 'Weeder', number: 2, title: 'Weed the beds', status: 'done' as const, open: false },
    { bot: 'Weeder', number: 3, title: 'Buy a hoe', status: 'planned' as const, open: true }
  ]
  await inLanguage('en', () => {
    const steps = card({ row: row({ steps: { done: 12, total: 41 } }) })
    assert.equal(textOf(findAll(steps, withClass('request-count'))), '12 of 41 steps done')
    const both = card({ row: row({ steps: { done: 12, total: 41 }, children, done: 1, total: 2 }) })
    assert.equal(textOf(findAll(both, withClass('request-count'))), '12 of 41 steps done · 1 of 2 items done')
    const one = card({ row: row({ steps: { done: 0, total: 1 } }) })
    assert.equal(textOf(findAll(one, withClass('request-count'))), '0 of 1 step done')
  })
  assert.equal(
    textOf(findAll(card({ row: row({ steps: { done: 3, total: 41 } }) }), withClass('request-count'))),
    '3 sur 41 étapes faites'
  )
})

test("an open request's title opens its own card, without unfolding the row; a released one's is plain text", () => {
  const opened: { bot: string; number: number }[] = []
  const toggled: string[] = []
  const drawn = card({
    row: row({ number: 9 }),
    onToggle: () => toggled.push('uid-1'),
    onOpenItem: (ref) => opened.push(ref)
  })
  const [link] = findAll(findAll(drawn, withClass('request-title')), (node) => node.type === 'a')
  assert.equal(textOf([link!]), 'Garden planner')
  assert.equal(link!.props.href, '#item-Seed Keeper#9')
  let stopped = false
  ;(link!.props.onClick as (event: unknown) => void)({
    preventDefault: () => undefined,
    stopPropagation: () => (stopped = true)
  })
  assert.deepEqual([opened, stopped, toggled], [[{ bot: 'Seed Keeper', number: 9 }], true, []])
  // the chevron is the row's own button, named for what it unfolds
  const [toggle] = findAll(drawn, withClass('request-toggle'))
  assert.equal(toggle!.type, 'button')
  assert.equal(toggle!.props['aria-label'], 'Cartes de Garden planner')
  const released = card({ row: row({ open: false }) })
  assert.equal(findAll(findAll(released, withClass('request-title')), (node) => node.type === 'a').length, 0)
  assert.equal(textOf(findAll(released, withClass('request-title'))), 'Garden planner')
})

test('a request with no items says so, and keeps its stage', () => {
  const drawn = card()
  assert.equal(textOf(findAll(drawn, withClass('request-count'))), "Aucune carte pour l'instant")
  assert.equal(findAll(drawn, withClass('stage-strip')).length, 1)
})

test('what waits on you in a request is one press from its card', () => {
  const opened: { bot: string; number: number }[] = []
  const waiting = item({ number: 7, title: 'Pick the seed list' })
  const drawn = card({ row: row({ waiting, moreWaiting: 2 }), onOpenItem: (ref) => opened.push(ref) })
  const [line] = findAll(drawn, withClass('request-waiting'))
  assert.equal(textOf([line!]), "T'attend : carte 7 Cofounder Pick the seed list et 2 autres")
  const [link] = findAll([line!], (node) => node.type === 'a')
  ;(link!.props.onClick as (event: unknown) => void)({
    preventDefault: () => undefined,
    stopPropagation: () => undefined
  })
  assert.deepEqual(opened, [{ bot: 'Cofounder', number: 7 }])
})

test('unfolded, a request lists its items with their bots and statuses; an open one opens its card', () => {
  const opened: { bot: string; number: number }[] = []
  const toggled: string[] = []
  const drawn = card({
    open: true,
    onToggle: () => toggled.push('uid-1'),
    onOpenItem: (ref) => opened.push(ref),
    row: row({
      children: [
        { bot: 'Weeder', number: 2, title: 'Weed the beds', status: 'in_progress', open: true },
        { bot: 'Weeder', number: 4, title: 'Buy a hoe', status: 'done', open: false }
      ],
      done: 1,
      total: 2
    })
  })
  const [head] = findAll(drawn, withClass('request-head'))
  assert.equal(findAll(drawn, withClass('request-toggle'))[0]!.props['aria-expanded'], true)
  ;(head!.props.onClick as () => void)()
  assert.deepEqual(toggled, ['uid-1'])
  const items = findAll(drawn, withClass('request-item'))
  assert.deepEqual(
    items.map((entry) => [
      textOf(findAll([entry], withClass('name'))),
      textOf(findAll([entry], withClass('child-title'))),
      textOf(findAll([entry], withClass('child-status')))
    ]),
    [
      ['Weeder', 'Weed the beds', 'En cours'],
      ['Weeder', 'Buy a hoe', 'Terminée']
    ]
  )
  assert.equal(findAll([items[0]!], (node) => node.type === 'a').length, 1)
  assert.equal(findAll([items[1]!], (node) => node.type === 'a').length, 0)
  ;(findAll([items[0]!], (node) => node.type === 'a')[0]!.props.onClick as (event: unknown) => void)({
    preventDefault: () => undefined,
    stopPropagation: () => undefined
  })
  assert.deepEqual(opened, [{ bot: 'Weeder', number: 2 }])
})

test('a request whose items’ pull requests failed a check or made a count worse says so in amber; unfolded, which item and pull request', async () => {
  const opened: { bot: string; number: number }[] = []
  const factory = {
    summary: ['1 check failed', 'design errors up 2'],
    items: [
      {
        bot: 'Weeder',
        number: 2,
        title: 'Weed the beds',
        prs: [
          {
            number: 42,
            url: 'https://github.com/example/garden-app/pull/42',
            words: '1 check failed (e2e), design errors up 2'
          }
        ]
      }
    ]
  }
  await inLanguage('en', () => {
    const folded = card({ row: row({ factory }) })
    const [line] = findAll(folded, withClass('request-factory'))
    assert.equal(textOf([line!]), '1 check failed · design errors up 2')
    assert.equal(findAll(folded, withClass('request-factory-items')).length, 0)
    const unfolded = card({ open: true, row: row({ factory }), onOpenItem: (ref) => opened.push(ref) })
    const [list] = findAll(unfolded, withClass('request-factory-items'))
    assert.equal(
      textOf([list!]).replace(/\s+/g, ' ').trim(),
      'item 2 Weeder Weed the beds #42 1 check failed (e2e), design errors up 2'
    )
    const [link] = findAll([list!], (node) => node.type === 'a' && textOf([node]) === 'Weed the beds')
    ;(link!.props.onClick as (event: unknown) => void)({
      preventDefault: () => undefined,
      stopPropagation: () => undefined
    })
    assert.deepEqual(opened, [{ bot: 'Weeder', number: 2 }])
    // nothing failed and nothing got worse: no line at all
    assert.equal(findAll(card(), withClass('request-factory')).length, 0)
  })
})

const list = (props: Partial<Parameters<typeof RequestsList>[0]> = {}) =>
  draw(
    RequestsList({
      view: { open: [], released: [] },
      unfolded: [],
      releasedOpen: false,
      colors: {},
      onToggle: () => undefined,
      onToggleReleased: () => undefined,
      onOpenItem: () => undefined,
      ...props
    })
  )

test('with no request, one sentence says how requests appear', async () => {
  await inLanguage('en', () => {
    const drawn = list()
    assert.equal(
      textOf(findAll(drawn, withClass('empty'))),
      'No requests openA bot opens a request when you ask it for a feature, and the items it splits it into show under it here.'
    )
  })
})

test('released requests wait folded under one line, and unfold on a press', () => {
  const folded = list({ view: { open: [row()], released: [row({ uid: 'uid-2', title: 'Seed swap' })] } })
  assert.equal(findAll(folded, withClass('empty')).length, 0)
  assert.equal(textOf(findAll(folded, withClass('snoozed-head'))), 'Livrées cette semaine (1)')
  assert.deepEqual(
    findAll(folded, withClass('request-title')).map((node) => textOf([node])),
    ['Garden planner']
  )
  const unfolded = list({
    view: { open: [], released: [row({ uid: 'uid-2', title: 'Seed swap' })] },
    releasedOpen: true
  })
  assert.equal(findAll(unfolded, withClass('empty')).length, 0)
  assert.deepEqual(
    findAll(unfolded, withClass('request-title')).map((node) => textOf([node])),
    ['Seed swap']
  )
})

test('each request unfolds on its own', () => {
  const drawn = list({
    view: { open: [row(), row({ uid: 'uid-2', title: 'Seed swap' })], released: [] },
    unfolded: ['uid-2']
  })
  assert.deepEqual(
    findAll(drawn, withClass('request-toggle')).map((toggle) => toggle.props['aria-expanded']),
    [false, true]
  )
})

test('an item of a request names it in a small line, and says when the request cannot be found', async () => {
  assert.equal(
    textOf(draw(PartOfLine({ line: { title: 'Garden planner', found: true } }))),
    'Fait partie de Garden planner'
  )
  await inLanguage('en', () => {
    const drawn = draw(PartOfLine({ line: { title: 'Compost rota', found: false } }))
    assert.equal(textOf(drawn), 'Part of Compost rota · request not found')
    assert.ok(withClass('part-of')(drawn[0] as Drawn))
  })
})

test('a request and every item it names start with their number, and the bot whose count it is stands beside it', () => {
  const drawn = card({
    open: true,
    row: row({
      number: 42,
      children: [{ bot: 'Weeder', number: 7, title: 'Weed the beds', status: 'done', open: false }],
      waiting: item({ bot: 'Tool Shed', number: 120, title: 'Buy a hoe' }),
      factory: { summary: ['1 failed'], items: [{ bot: 'Sower', number: 8, title: 'Sow', prs: [] }] }
    })
  })
  const heads = ['request-head', 'request-waiting', 'request-factory-items', 'request-items']
  assert.deepEqual(
    heads.map((part) => {
      const [found] = findAll(drawn, withClass(part))
      return [textOf(findAll([found!], withClass('number'))), textOf(findAll([found!], withClass('name')))]
    }),
    [
      ['carte 42', 'Seed Keeper'],
      ['carte 120', 'Tool Shed'],
      ['carte 8', 'Sower'],
      ['carte 7', 'Weeder']
    ]
  )
})
