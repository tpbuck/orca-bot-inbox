import { assert, test } from 'orca/testing'
import { item, NOW, DAY } from '../test-fixtures'
import { nameHue, parseColors } from '../topic'
import { draw, findAll, textOf, withClass, type Drawn } from './drawn'
import { NamePill, RowMeta } from './meta-view'

const meta = (props: Partial<Parameters<typeof RowMeta>[0]> & { item: Parameters<typeof RowMeta>[0]['item'] }) =>
  draw(RowMeta({ topic: 'Seeds', room: null, showStatus: false, now: NOW, colors: {}, ...props }))[0] as Drawn
/** The meta line's parts in order, each as its kind and its text: separators left out. */
const parts = (line: Drawn) =>
  line.children
    .filter((child): child is Drawn => typeof child !== 'string' && child.props['aria-hidden'] !== 'true')
    .map((child) => [String(child.props.class ?? '').split(' ')[0], textOf([child])])

test('a row names its bot first, then where the work stands, then its topic', () => {
  const line = meta({ item: item({ number: 1, bot: 'Seed Keeper' }) })
  assert.deepEqual(parts(line), [
    ['name', 'Seed Keeper'],
    ['stage', 'Pas commencée'],
    ['name', 'Seeds']
  ])
})

test('the bot is named even when the topic carries its name, and the topic is then left out', () => {
  const line = meta({ item: item({ number: 1, bot: 'Seeds ' }) })
  assert.deepEqual(parts(line), [
    ['name', 'Seeds '],
    ['stage', 'Pas commencée']
  ])
})

test('the bot pill names the room it was raised in, and its colour stays the bot’s own', () => {
  const line = meta({ item: item({ number: 1, bot: 'Seed Keeper' }), room: 'Garden' })
  const [bot] = findAll([line], withClass('name'))
  assert.equal(textOf([bot!]), 'Seed Keeper dans Garden')
  assert.ok(withClass(`hue-${nameHue('Seed Keeper', {})}`)(bot!))
})

test('bot and topic pills each take their name’s colour', () => {
  const [bot, topic] = findAll([meta({ item: item({ number: 1, bot: 'Seed Keeper' }) })], withClass('name'))
  assert.ok(withClass(`hue-${nameHue('Seed Keeper', {})}`)(bot!))
  assert.ok(withClass(`hue-${nameHue('Seeds', {})}`)(topic!))
})

test('bot and topic pills take the colours chosen in the Bot colors setting, whatever their case', () => {
  const colors = parseColors('Seed Keeper = blue; Seeds = green')
  const [bot, topic] = findAll(
    [meta({ item: item({ number: 1, bot: 'SEED KEEPER' }), topic: 'seeds', colors })],
    withClass('name')
  )
  assert.ok(withClass('hue-blue')(bot!))
  assert.ok(withClass('hue-green')(topic!))
})

test('a pill for a name left out of the setting avoids the chosen colours', () => {
  const colors = parseColors('Seed Keeper = blue; Seeds = green')
  const [bot] = findAll([meta({ item: item({ number: 1, bot: 'Weeder' }), colors })], withClass('name'))
  assert.ok(withClass(`hue-${nameHue('Weeder', colors)}`)(bot!))
  assert.ok(!withClass('hue-blue')(bot!) && !withClass('hue-green')(bot!))
})

test('the deadline stays last, and a snoozed row says until when in place of its stage', () => {
  const due = meta({
    item: item({ number: 1, bot: 'Seed Keeper', deadline: { label: 'avant le 20/11', at: null, overdue: true } })
  })
  assert.deepEqual(parts(due).at(-1), ['due', 'avant le 20/11'])
  const snoozed = meta({ item: item({ number: 2, bot: 'Seed Keeper', snoozedUntil: NOW + DAY }) })
  assert.equal(parts(snoozed)[1]![0], 'stage')
  assert.ok(findAll([snoozed], withClass('snoozed')).length === 1)
})

test('in Other work the status sits after the stage, before the topic', () => {
  const line = meta({ item: item({ number: 1, bot: 'Seed Keeper', status: 'in_progress' }), showStatus: true })
  assert.deepEqual(
    parts(line).map(([kind]) => kind),
    ['name', 'stage', 'status', 'name']
  )
})

test('a name pill is drawn as a name, not as a stage', () => {
  const [pill] = draw(NamePill({ name: 'Weeder', colors: {} })) as Drawn[]
  assert.ok(withClass('name')(pill!) && !withClass('stage')(pill!))
  assert.equal(textOf([pill!]), 'Weeder')
})
