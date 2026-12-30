import { assert, test } from 'orca/testing'
import type { Piles } from '../focus'
import { DAY, NOW, inLanguage, item } from '../test-fixtures'
import { NotPinned, PileLine, listName } from './piles-view'
import { draw, findAll, textOf, withClass } from './drawn'

const some = (count: number) => Array.from({ length: count }, (_, at) => item({ number: at + 1 }))
const piles = (overdue: number, today: number, ready: number, questions: number): Piles => ({
  due: some(overdue + today),
  overdue,
  today,
  ready: some(ready),
  questions: some(questions)
})
const line = (all: Piles, fresh = 0) =>
  textOf(draw(NotPinned({ piles: all, fresh, all: 20, open: null, onPress: () => {} })))
    .replace(/(?=All |1 (overdue|due|other|pour)|7 ready|2 (à|autres)|오늘|병합|다른)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

test('the line and its buttons read right for one, for several and for none, in each language', async () => {
  await inLanguage('en', () => {
    assert.match(line(piles(0, 0, 0, 0)), /^Not pinned: nothing needs you All 20 items$/)
    assert.match(line(piles(1, 0, 0, 0), 1), /^Not pinned: 1 needs you, new All 20 items 1 overdue$/)
    assert.match(
      line(piles(1, 3, 7, 1), 2),
      /12 need you, 2 of them new .*1 overdue, 3 due today 7 ready to merge 1 other question$/
    )
    assert.equal(listName('due', piles(1, 3, 0, 0)), 'Overdue or due today')
    assert.equal(listName('due', piles(0, 3, 0, 0)), 'Due today')
    assert.equal(listName('questions', piles(0, 0, 0, 2)), 'Questions')
  })
  assert.match(
    line(piles(0, 1, 2, 2), 1),
    /5 t'attendent, dont 1 nouvelle.*1 pour aujourd'hui 2 à fusionner 2 autres questions$/
  )
  await inLanguage('ko', () =>
    assert.match(line(piles(0, 1, 2, 2), 3), /그중 새 항목 3개.*오늘 마감 1개 병합 가능 2개 다른 질문 2개$/)
  )
})

test('only the overdue part of a button is red, and the open one shows a close sign in place of its arrow', () =>
  inLanguage('en', () => {
    const drawn = (all: Piles, open: 'due' | 'all' | null = null) =>
      draw(NotPinned({ piles: all, fresh: 0, all: 20, open, onPress: () => {} }))
    const late = (all: Piles) => findAll(drawn(all), withClass('late')).map((one) => textOf([one]).trim())
    assert.deepEqual(late(piles(1, 3, 7, 1)), ['1 overdue'])
    assert.deepEqual(late(piles(2, 0, 7, 1)), ['2 overdue'])
    assert.deepEqual(late(piles(0, 3, 7, 1)), [])
    const signs = (open: 'due' | 'all' | null) =>
      findAll(drawn(piles(1, 3, 0, 0), open), withClass('chevron')).map((one) =>
        findAll([one], (each) => each.type === 'path').map((path) => path.props.d)
      )
    const arrow = signs(null)[0]!
    const cross = signs('due')[1]!
    assert.notDeepEqual(cross, arrow)
    assert.deepEqual(signs(null), [arrow, arrow])
    assert.deepEqual(signs('due'), [arrow, cross])
    assert.deepEqual(signs('all'), [cross, arrow])
  }))

test('a row gives the bot once, the title, and when it moved or is due, with its question under it', () =>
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
      due: false,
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
    const late = { ...one, deadline: { label: 'Overdue since Nov 20', at: NOW - 5 * DAY, overdue: true } }
    assert.match(text({ item: late, due: true }), /Overdue since Nov 20/)
    assert.match(text({ quick: { error: 'NAS is away' } }), /NAS is away/)
    assert.ok(!text({ expanded: true }).includes('Gravel'))
    const tones = (more: object) =>
      findAll(draw(PileLine({ ...props, due: true, ...more })), withClass('when')).map((one) => one.props.class)
    assert.deepEqual(tones({ item: late }), ['when tabular late'])
    const today = { ...one, deadline: { label: 'Today', at: NOW, overdue: false } }
    assert.deepEqual(tones({ item: today }), ['when tabular need'])
    // an arrow says a press opens the row, and turns once it is open
    const arrows = (more = {}) =>
      findAll(draw(PileLine({ ...props, ...more })), withClass('chevron')).map((one) => one.props.class)
    assert.deepEqual(arrows(), ['row-arrow chevron'])
    assert.deepEqual(arrows({ expanded: true }), ['row-arrow chevron up'])
    assert.equal(findAll(draw(PileLine(props)), withClass('unread')).length, 1)
  }))
