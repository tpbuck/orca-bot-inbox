import { assert, test } from 'orca/testing'
import { PILES, type Piles } from '../focus'
import { DAY, NOW, inLanguage, item } from '../test-fixtures'
import { draw, findAll, textOf, withClass } from './drawn'
import type { ListKind } from './layout'
import { NotPinned, PileLine, listName } from './piles-view'

const some = (count: number) => Array.from({ length: count }, (_, at) => item({ number: at + 1 }))
const piles = (ready: number, lastHour: number, earlier: number, quiet: number, questions: number): Piles => ({
  ready: some(ready),
  recent: some(lastHour + earlier),
  lastHour,
  earlier,
  quiet: some(quiet),
  questions: some(questions)
})
const drawn = (all: Piles, open: ListKind | null = null, fresh = 0) =>
  draw(NotPinned({ piles: all, fresh, all: 20, open, onPress: () => {} }))
const head = (all: Piles, fresh = 0) =>
  textOf(findAll(drawn(all, null, fresh), withClass('np-head')))
    .replace(/\s+/g, ' ')
    .trim()
const buttons = (all: Piles) =>
  findAll(drawn(all), withClass('pile')).map((one) => textOf([one]).replace(/\s+/g, ' ').trim())

test('the line and its buttons read right for one, for several and for none, in each language', async () => {
  await inLanguage('en', () => {
    assert.match(head(piles(0, 0, 0, 0, 0)), /^Not pinned: nothing needs you ?All 20 items$/)
    assert.deepEqual(buttons(piles(0, 0, 0, 0, 0)), [])
    assert.match(head(piles(0, 0, 0, 1, 0), 1), /^Not pinned: 1 needs you, new ?All 20 items$/)
    assert.match(head(piles(7, 2, 9, 12, 1), 2), /31 need you, 2 of them new/)
    assert.deepEqual(buttons(piles(7, 2, 9, 12, 1)), [
      '7 ready to merge',
      '2 in the last hour, 9 earlier today',
      '12 quiet for 5+ days',
      '1 other question'
    ])
    // a part with nothing in it is left out, and questions alone are not "other"
    assert.deepEqual(buttons(piles(0, 2, 0, 0, 1)), ['2 in the last hour', '1 other question'])
    assert.deepEqual(buttons(piles(0, 0, 9, 0, 0)), ['9 earlier today'])
    assert.deepEqual(buttons(piles(0, 0, 0, 0, 2)), ['2 questions'])
    assert.deepEqual(
      PILES.map((kind) => listName(kind, piles(1, 1, 1, 1, 1))),
      ['Ready to merge', 'Recent', 'Quiet for 5+ days', 'Other questions']
    )
    assert.equal(listName('questions', piles(0, 0, 0, 0, 2)), 'Questions')
  })
  assert.match(head(piles(0, 1, 2, 0, 2), 1), /5 t'attendent, dont 1 nouvelle/)
  assert.deepEqual(buttons(piles(2, 1, 9, 12, 2)), [
    '2 à fusionner',
    "1 dans la dernière heure, 9 plus tôt aujourd'hui",
    '12 sans activité depuis 5+ jours',
    '2 autres questions'
  ])
  await inLanguage('ko', () => {
    assert.match(head(piles(0, 1, 2, 0, 2), 3), /그중 새 항목 3개/)
    assert.deepEqual(buttons(piles(2, 1, 9, 12, 2)), [
      '병합 가능 2개',
      '최근 1시간 1개, 오늘 앞서 9개',
      '5일 이상 활동 없음 12개',
      '다른 질문 2개'
    ])
  })
})

test('only the counts are bold, not the days that make an item quiet', async () => {
  const bold = () =>
    findAll(drawn(piles(7, 2, 9, 12, 1)), (one) => one.type === 'b' && one.props.class === 'tabular').map((one) =>
      textOf([one]).trim()
    )
  for (const language of ['en', 'fr', 'ko'] as const)
    await inLanguage(language, () => assert.deepEqual(bold(), ['7', '2', '9', '12', '1'], language))
})

test('the open button shows a close sign in place of its arrow', () => {
  const signs = (open: ListKind | null) =>
    findAll(drawn(piles(0, 1, 3, 0, 0), open), withClass('chevron')).map((one) =>
      findAll([one], (each) => each.type === 'path').map((path) => path.props.d)
    )
  const arrow = signs(null)[0]!
  const cross = signs('recent')[1]!
  assert.notDeepEqual(cross, arrow)
  assert.deepEqual(signs(null), [arrow, arrow])
  assert.deepEqual(signs('recent'), [arrow, cross])
  assert.deepEqual(signs('all'), [cross, arrow])
})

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
      ready: false,
      fresh: true,
      expanded: false,
      quick: undefined,
      room: null,
      now: NOW,
      colors: {}
    }
    const text = (more = {}) => textOf(draw(PileLine({ ...props, ...more }))).replace(/\s+/g, ' ')
    assert.equal(text().match(/Weeder/g)!.length, 1)
    assert.match(text(), /Paths.*Gravel\? · \+1 more question/)
    assert.match(text(), /1d/)
    // a picture on the question is said beside it, until the card shows it
    assert.match(text({ item: { ...one, pictures: 2 } }), /2 pictures with the question.*Gravel/)
    assert.ok(!text({ item: { ...one, pictures: 2 }, expanded: true }).includes('pictures with'))
    assert.ok(!text().includes('with the question'))
    // in another list than its own, one ready to merge says so before its question
    assert.match(text({ ready: true }), /Ready to merge · Gravel\?/)
    assert.ok(!text().includes('Ready to merge'))
    assert.match(text({ quick: { error: 'NAS is away' } }), /NAS is away/)
    assert.ok(!text({ expanded: true }).includes('Gravel'))
    // an arrow says a press opens the row, and turns once it is open
    const arrows = (more = {}) =>
      findAll(draw(PileLine({ ...props, ...more })), withClass('chevron')).map((one) => one.props.class)
    assert.deepEqual(arrows(), ['row-arrow chevron'])
    assert.deepEqual(arrows({ expanded: true }), ['row-arrow chevron up'])
    assert.equal(findAll(draw(PileLine(props)), withClass('unread')).length, 1)
  }))
