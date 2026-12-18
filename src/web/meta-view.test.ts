import { assert, test } from 'orca/testing'
import { item, NOW, DAY } from '../test-fixtures'
import { nameHue, parseColors } from '../topic'
import { draw, findAll, textOf, withClass, type Drawn } from './drawn'
import { NamePill, RowMeta, StallLine, YourAnswer } from './meta-view'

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

const answered = (noReply: boolean) => ({
  at: Date.parse('2026-11-25T11:20:00'),
  answers: [{ question: 'Arroser les semis ?', reply: 'Oui, ce soir' }],
  noReply
})

test('an answer with no reply yet puts no badge of its own on the row: the Stalled group says it', () => {
  const line = meta({ item: item({ number: 1, bot: 'Seed Keeper', status: 'waiting', yourAnswer: answered(true) }) })
  assert.equal(findAll([line], withClass('no_reply')).length, 0)
})

const stallLine = (props: Partial<Parameters<typeof StallLine>[0]> = {}) =>
  draw(
    StallLine({
      stalled: { kind: 'quiet', at: NOW - 3 * 3_600_000, nudgedAt: null },
      bot: 'Seed Keeper',
      now: NOW,
      nudge: undefined,
      onNudge: () => undefined,
      ...props
    })
  )

test('a stalled row says which rule caught it and offers a Nudge to its bot', () => {
  let nudged = 0
  const line = stallLine({ onNudge: () => nudged++ })
  assert.equal(textOf(findAll(line, withClass('stall-why'))), 'Aucune activité depuis 3 h, aucun worker en cours')
  const [button] = findAll(line, (node) => node.type === 'button')
  assert.equal(textOf([button!]), 'Relancer')
  assert.equal(button!.props['aria-label'], "Relancer Seed Keeper pour qu'il reprenne le travail")
  ;(button!.props.onClick as () => void)()
  assert.equal(nudged, 1)
})

test('a nudged row says when, in place of the button, until the bot acts', () => {
  const at = new Date(NOW)
  at.setHours(8, 40, 0, 0)
  const line = stallLine({
    stalled: { kind: 'missed_wake', at: at.getTime() - 3_600_000, nudgedAt: at.getTime() },
    now: at.getTime() + 60_000
  })
  assert.equal(findAll(line, (node) => node.type === 'button').length, 0)
  assert.equal(textOf(findAll(line, withClass('stall-nudged'))), 'Relancé à 08:40')
})

test('a nudge on its way disables the button, and one refused says why', () => {
  const [sending] = findAll(stallLine({ nudge: 'sending' }), (node) => node.type === 'button')
  assert.equal(sending!.props.disabled, true)
  const failed = stallLine({ nudge: { error: 'hors ligne' } })
  const [alert] = findAll(failed, (node) => node.props.role === 'alert')
  assert.equal(alert!.props.title, 'hors ligne')
  assert.equal(textOf([alert!]), "La relance n'est pas partie")
  assert.equal(findAll(failed, (node) => node.type === 'button').length, 1)
})

test('the opened card shows your answer from Bot Inbox, with its time, and the flag while it has no reply', () => {
  const card = draw(YourAnswer({ answer: answered(true), now: NOW }))
  assert.equal(textOf(findAll(card, withClass('your-answer-head'))), 'Ta réponse depuis Bot Inbox · 11:20')
  assert.equal(textOf(findAll(card, withClass('no_reply'))), 'Pas encore de réponse')
  assert.equal(textOf(findAll(card, withClass('aq'))), 'Arroser les semis\u00a0?')
  assert.equal(textOf(findAll(card, withClass('ar'))), 'Oui, ce soir')
  assert.equal(findAll(draw(YourAnswer({ answer: answered(false), now: NOW })), withClass('no_reply')).length, 0)
})

test('your answer draws a URL you wrote as a link', () => {
  const card = draw(
    YourAnswer({
      answer: {
        at: NOW,
        noReply: false,
        answers: [{ question: 'Quel modèle ?', reply: 'Celui de https://example.com/m' }]
      },
      now: NOW
    })
  )
  assert.deepEqual(
    findAll(card, (node) => node.type === 'a').map((link) => link.props.href),
    ['https://example.com/m']
  )
})
