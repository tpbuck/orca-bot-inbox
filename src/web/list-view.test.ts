import { assert, test } from 'orca/testing'
import type { GroupKind } from '../focus'
import { DAY, NOW, inLanguage, item } from '../test-fixtures'
import { draw, findAll, textOf, withClass, type Drawn } from './drawn'
import { NO_FILTER, isOn, type Filter, type Listed } from './list'
import { FilterBar, ItemsList, ListLine } from './list-view'

const listed = (more: Partial<Listed> = {}): Listed => ({
  groups: [],
  shown: 4,
  all: 170,
  kinds: [
    { kind: 'ready', count: 4 },
    { kind: 'lastHour', count: 0 },
    { kind: 'earlier', count: 7 },
    { kind: 'quiet', count: 9 },
    { kind: 'questions', count: 20 }
  ],
  topics: [{ name: 'Paths', count: 3 }],
  bots: [{ name: 'Tool Shed', count: 5 }],
  teams: [{ id: 'g1', name: 'Garden Group', count: 6 }],
  waiting: 40,
  hidden: [],
  pinned: 8,
  pinnedToo: 0,
  unsettled: {},
  pinnedUnsettled: {},
  ...more
})
const NAME = 'Ready to merge, Tool Shed'
const list = (filter: Partial<Filter> = {}, more: Partial<Listed> = {}, props = {}, onFilter = (_: Filter) => {}) =>
  draw(
    ItemsList({
      listed: listed(more),
      filter: { ...NO_FILTER, ...filter },
      name: NAME,
      bar: isOn({ ...NO_FILTER, ...filter })
        ? FilterBar({ listed: listed(more), name: NAME, fresh: 5, onClear: () => onFilter(NO_FILTER), ...props })
        : null,
      onFilter,
      children: null,
      ...props
    })
  )
const says = (drawn: ReturnType<typeof draw>) => textOf(drawn).replace(/\s+/g, ' ')
const chips = (drawn: ReturnType<typeof draw>) => findAll(drawn, withClass('chip'))

test('with no filter the head says how many items there are, and where the pinned ones stand', () =>
  inLanguage('en', () => {
    assert.match(says(list()), /All items ?170.*8 more pinned, above/)
    assert.ok(!says(list({}, { pinned: 0 })).includes('pinned'))
    assert.equal(findAll(list(), withClass('filter-bar')).length, 0)
    assert.equal(findAll(list(), withClass('filtered')).length, 0)
  }))

test('a filter on turns the head into a bar with its count, its name and the way out, and says what it hides', () =>
  inLanguage('en', () => {
    const asked = Array.from({ length: 38 }, (_, at) => item({ number: at + 1 }))
    const cleared: Filter[] = []
    const drawn = list({ kind: 'ready' }, { hidden: asked, pinnedToo: 1 }, {}, (filter) => cleared.push(filter))
    assert.match(
      says(drawn),
      /4 of 170 ?Ready to merge, Tool Shed ?Show all 170 ?This filter hides 38 that need you, 5 of them new\./
    )
    assert.match(says(drawn), /1 more is in your pinned threads\./)
    assert.equal(findAll(drawn, withClass('filtered')).length, 1)
    const out = findAll(findAll(drawn, withClass('filter-bar')), (node) => node.type === 'button')[0]!
    ;(out.props.onClick as () => void)()
    assert.deepEqual(cleared, [NO_FILTER])
    // said also when there is nothing to miss, and when nothing fits
    assert.match(says(list({ kind: 'ready' })), /This filter hides nothing that needs you\./)
    const none = says(list({ kind: 'ready' }, { shown: 0, hidden: asked }))
    assert.match(none, /0 of 170.*Nothing matches Ready to merge, Tool Shed.*stays on until you clear it/)
    assert.match(says(list({ kind: 'ready' }, { hidden: asked.slice(0, 1) }, { fresh: 0 })), /hides 1 that needs you\./)
  }))

test('a press puts one of the five on or off and leaves the others, and one that would show nothing is grey', () =>
  inLanguage('en', () => {
    const picked: Filter[] = []
    const at = { kind: 'ready' as const, bot: 'Tool Shed' }
    const drawn = chips(list(at, {}, {}, (filter) => picked.push(filter)))
    assert.deepEqual(
      drawn.slice(0, 5).map((chip) => [says([chip]).trim(), chip.props['aria-pressed'], withClass('none')(chip)]),
      [
        ['Ready to merge4', true, false],
        ['Last hour0', false, true],
        ['Earlier today7', false, false],
        ['Quiet 5+ days9', false, false],
        ['Other questions20', false, false]
      ]
    )
    for (const chip of drawn.slice(0, 2)) (chip.props.onClick as () => void)()
    assert.deepEqual(picked, [
      { ...NO_FILTER, bot: 'Tool Shed' },
      { ...NO_FILTER, bot: 'Tool Shed', kind: 'lastHour' }
    ])
  }))

test('the topic and the bot are menus, with their counts inside and what is picked on their face', () =>
  inLanguage('en', () => {
    const picked: Filter[] = []
    const menus = (filter: Partial<Filter>) =>
      chips(list(filter, {}, {}, (next) => picked.push(next))).slice(5) as [Drawn, Drawn]
    const face = (chip: Drawn) => textOf(findAll([chip], withClass('chip-label')))
    assert.deepEqual(menus({}).map(face), ['Any topic', 'Any bot'])
    assert.deepEqual(menus({ topic: 'Paths', bot: 'Tool Shed' }).map(face), ['Paths', 'Tool Shed'])
    assert.equal(face(menus({ group: { id: 'g1', name: 'Old name' } })[1]), 'Garden Group')
    const options = findAll(menus({}), (node) => node.type === 'option').map((one) => textOf([one]))
    assert.deepEqual(options, ['Any topic', 'Paths (3)', 'Any bot', 'Garden Group (6)', 'Tool Shed (5)'])
    const pick = (at: 0 | 1, value: string) => {
      const [select] = findAll([menus({ kind: 'quiet', bot: 'Tool Shed' })[at]], (node) => node.type === 'select')
      ;(select!.props.onChange as (event: unknown) => void)({ currentTarget: { value } })
    }
    pick(0, 'Paths')
    pick(1, 'group:g1')
    pick(1, '')
    assert.deepEqual(picked, [
      { ...NO_FILTER, kind: 'quiet', bot: 'Tool Shed', topic: 'Paths' },
      { ...NO_FILTER, kind: 'quiet', group: { id: 'g1', name: 'Garden Group' } },
      { ...NO_FILTER, kind: 'quiet' }
    ])
  }))

test('a row gives the bot once, the title, and when it moved, with its question under it', () =>
  inLanguage('en', () => {
    const one = item({
      number: 4,
      bot: 'Weeder',
      title: 'Paths',
      question: 'Gravel?',
      moreQuestions: 1,
      activityAt: NOW - DAY
    })
    const props = {
      item: one,
      group: 'questions' as GroupKind,
      fresh: true,
      expanded: false,
      unsent: null,
      failed: null,
      room: null,
      now: NOW,
      colors: {}
    }
    const text = (more = {}) => textOf(draw(ListLine({ ...props, ...more }))).replace(/\s+/g, ' ')
    assert.equal(text().match(/Weeder/g)!.length, 1)
    assert.match(text(), /Paths.*1d.*Gravel\? · \+1 more question/)
    // a picture on the question is said beside it, until the card shows it
    assert.match(text({ item: { ...one, pictures: 2 } }), /2 pictures with the question.*Gravel/)
    assert.ok(!text({ item: { ...one, pictures: 2 }, expanded: true }).includes('pictures with'))
    assert.ok(!text().includes('with the question'))
    const quiet = { ...one, question: null, moreQuestions: 0, status: 'waiting' as const }
    assert.match(text({ unsent: 'Answered, not sent: NAS is away' }), /Answered, not sent: NAS is away/)
    assert.match(text({ failed: '#12: 1 check failed (lint)' }), /check failed.*Gravel/)
    assert.ok(!text({ failed: '#12: 1 check failed (lint)', expanded: true }).includes('check failed'))
    assert.ok(!text({ expanded: true }).includes('Gravel'))
    // one that waits on something else says what
    assert.match(text({ item: { ...quiet, waitsOn: 'the rain' }, group: 'waiting' }), /the rain/)
    const stalled = { kind: 'quiet' as const, at: NOW - DAY, nudgedAt: null, autoNudged: false }
    assert.match(text({ item: { ...quiet, stalled }, group: 'stalled' }), /No activity/)
    assert.match(text({ item: { ...quiet, snoozedUntil: NOW + DAY }, group: 'snoozed' }), /Snoozed until/)
    // an arrow says a press opens the row, and turns once it is open
    const arrows = (more = {}) =>
      findAll(draw(ListLine({ ...props, ...more })), withClass('chevron')).map((node) => node.props.class)
    assert.deepEqual(arrows(), ['row-arrow chevron'])
    assert.deepEqual(arrows({ expanded: true }), ['row-arrow chevron up'])
    assert.equal(findAll(draw(ListLine(props)), withClass('unread')).length, 1)
  }))

test('a count of what is ready to merge that is not known yet is no 0, in every language', async () => {
  const seen = () => {
    const drawn = list(
      { kind: 'ready' },
      {
        shown: 0,
        kinds: [{ kind: 'ready', count: 0, checking: 2 }],
        bots: [{ name: 'Tool Shed', count: 1, checking: 1 }],
        unsettled: { checking: 2 },
        pinnedToo: 1,
        pinnedUnsettled: { unread: 1 }
      }
    )
    return {
      chip: says([chips(drawn)[0]!]),
      grey: withClass('none')(chips(drawn)[0]!),
      bot: textOf([findAll(drawn, (node) => node.type === 'option').at(-1)!]),
      bar: textOf(findAll(findAll(drawn, withClass('filter-bar')), (node) => node.type === 'b')),
      all: says(drawn)
    }
  }
  await inLanguage('en', () => {
    const { chip, grey, bot, bar, all } = seen()
    assert.deepEqual(
      [chip.trim(), grey, bot, bar],
      ['Ready to mergechecking 2', false, 'Tool Shed (1, checking 1 more)', 'checking 2']
    )
    assert.match(all, /Still checking what can be merged/)
    assert.match(all, /In your pinned threads: 1, couldn't check 1\./)
    assert.ok(!all.includes('Nothing matches'))
  })
  for (const language of ['fr', 'ko'] as const)
    await inLanguage(language, () => {
      const { chip, bar, all } = seen()
      for (const text of [chip, bar]) assert.ok(!/(^|\D)0/.test(text) && text.includes('2'), text)
      assert.ok(!/checking|merged/.test(all), all)
    })
})
