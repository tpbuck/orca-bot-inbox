import { assert, test } from 'orca/testing'
import { inLanguage, item, NOW, DAY } from '../test-fixtures'
import { nameHue, parseColors } from '../topic'
import { draw, findAll, textOf, withClass, type Drawn } from './drawn'
import { FactoryChecks, NamePill, RowMeta, SentReplies, StallLine, YouSaid } from './meta-view'
import type { PrQuality } from '../protocol'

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

const worse: PrQuality = {
  repo: 'example/garden-app',
  number: 42,
  state: 'measured',
  head: 'a1b2c3d',
  metrics: [
    { key: 'design:errors', base: 141, current: 147, worse: true },
    { key: 'duplication:lines', base: 812, current: 800, worse: false }
  ]
}

const linked = (number: number, checks: 'failure' | 'success' | null = null) => ({
  repo: 'example/garden-app',
  number,
  url: `https://github.com/example/garden-app/pull/${number}`,
  title: `Pull request ${number}`,
  state: 'open' as const,
  checks
})

test('a row whose pull request makes a count worse carries one small amber mark after its stage', () => {
  const line = meta({ item: item({ number: 1, bot: 'Seed Keeper', prs: [linked(42)] }), quality: [worse] })
  assert.deepEqual(parts(line), [
    ['name', 'Seed Keeper'],
    ['stage', 'Pas commencée'],
    ['factory-marker', 'qualité ↑'],
    ['name', 'Seeds']
  ])
  const [mark] = findAll([line], withClass('factory-marker'))
  assert.equal(mark!.props.title, '#42 : erreurs de conception en hausse de 6')
})

test('a row whose pull request failed a check carries the same one mark, saying so', async () => {
  await inLanguage('en', () => {
    const line = meta({
      item: item({ number: 1, prs: [linked(42)] }),
      quality: [{ ...worse, checks: [{ name: 'e2e', state: 'fail' }] }]
    })
    const marks = findAll([line], withClass('factory-marker'))
    assert.equal(marks.length, 1)
    assert.equal(textOf(marks), 'check failed')
    assert.equal(marks[0]!.props.title, '#42: 1 check failed (e2e), design errors up 6')
  })
})

test('a row whose pull requests made nothing worse and failed nothing, or were not measured, has no mark', () => {
  const better: PrQuality = { ...worse, metrics: [{ key: 'design:errors', base: 141, current: 140, worse: false }] }
  const draft: PrQuality = { repo: 'example/garden-app', number: 42, state: 'draft' }
  for (const quality of [undefined, [better], [draft]])
    assert.equal(
      findAll([meta({ item: item({ number: 1, prs: [linked(42, 'success')] }), quality })], withClass('factory-marker'))
        .length,
      0
    )
})

test('the card’s Factory checks section gives each open pull request its checks and its quality, only failures and worse counts loud', async () => {
  await inLanguage('en', () => {
    const section = draw(
      FactoryChecks({
        prs: [linked(41, 'success'), linked(42), { ...linked(43), state: 'merged' as const }],
        qualities: [
          {
            ...worse,
            checks: [
              { name: 'e2e', state: 'fail' },
              { name: 'lint', state: 'pass' }
            ]
          },
          { repo: 'example/garden-app', number: 41, state: 'running' }
        ]
      })
    )
    assert.equal(textOf(findAll(section, withClass('factory-head'))), 'Factory checks')
    const prs = findAll(section, withClass('factory-pr'))
    assert.deepEqual(
      prs.map((pr) => [
        textOf(findAll([pr], withClass('factory-ref'))),
        textOf(findAll([pr], withClass('factory-checks'))),
        textOf(findAll([pr], withClass('quality')))
      ]),
      [
        [
          '#42 Pull request 42',
          'Checks: 1 failed: e2e · 1 passed',
          'Quality: design 141 → 147 · duplication 812 → 800 lines'
        ],
        ['#41 Pull request 41', 'Checks: passed', 'Quality: not measured (running)']
      ]
    )
    assert.deepEqual(
      findAll(section, withClass('warn')).map((part) => textOf([part])),
      ['1 failed: e2e', 'design 141 → 147']
    )
    assert.equal(draw(FactoryChecks({ prs: [{ ...linked(43), state: 'merged' as const }], qualities: [] })).length, 0)
    // one pull request is already named just above, in the pull requests: its lines need no name
    const one = draw(FactoryChecks({ prs: [linked(41, 'success')], qualities: [] }))
    assert.equal(findAll(one, withClass('factory-ref')).length, 0)
    assert.equal(textOf(findAll(one, withClass('factory-checks'))), 'Checks: passed')
  })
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
      stalled: { kind: 'quiet', at: NOW - 3 * 3_600_000, nudgedAt: null, autoNudged: false },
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
    stalled: { kind: 'missed_wake', at: at.getTime() - 3_600_000, nudgedAt: at.getTime(), autoNudged: false },
    now: at.getTime() + 60_000
  })
  assert.equal(findAll(line, (node) => node.type === 'button').length, 0)
  assert.equal(textOf(findAll(line, withClass('stall-nudged'))), 'Relancé à 08:40')
})

test('a row nudged automatically says so, and keeps its Nudge button for you to press', () => {
  const at = new Date(NOW)
  at.setHours(20, 40, 0, 0)
  let nudged = 0
  const line = stallLine({
    stalled: { kind: 'no_reply', at: at.getTime() - 1_800_000, nudgedAt: at.getTime(), autoNudged: true },
    now: at.getTime() + 60_000,
    onNudge: () => nudged++
  })
  assert.equal(textOf(findAll(line, withClass('stall-nudged'))), 'Relancé automatiquement à 20:40')
  const [button] = findAll(line, (node) => node.type === 'button')
  ;(button!.props.onClick as () => void)()
  assert.equal(nudged, 1)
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

test('a new question shows what you said before it, with its time', async () => {
  const line = draw(YouSaid({ answer: answered(false), now: NOW }))
  assert.equal(textOf(line), 'Tu as dit à 11:20 : Arroser les semis ? Oui, ce soir')
  assert.equal(textOf(findAll(line, withClass('said'))), 'Oui, ce soir')
  const several = draw(
    YouSaid({
      answer: {
        at: Date.parse('2026-11-25T11:20:00'),
        noReply: false,
        answers: [
          { question: 'Arroser ?', reply: 'Oui' },
          { question: 'Quand ?', reply: 'Ce soir' }
        ]
      },
      now: NOW
    })
  )
  assert.deepEqual(
    ['said-to', 'said'].map((name) => findAll(several, withClass(name)).map((one) => textOf([one]))),
    [
      ['Arroser ?', 'Quand ?'],
      ['Oui', 'Ce soir']
    ]
  )
  await inLanguage('en', () =>
    assert.equal(
      textOf(draw(YouSaid({ answer: answered(false), now: NOW }))),
      'You said at 11:20 AM: Arroser les semis ? Oui, ce soir'
    )
  )
})

test('what you said draws a URL you wrote as a link', () => {
  const line = draw(
    YouSaid({
      answer: {
        at: NOW,
        noReply: false,
        answers: [{ question: 'Quel modèle ?', reply: 'Celui de https://example.com/m' }]
      },
      now: NOW
    })
  )
  assert.deepEqual(
    findAll(line, (node) => node.type === 'a').map((link) => link.props.href),
    ['https://example.com/m']
  )
})

const replies = [
  { label: 'Oui, toute l’équipe', recommended: true },
  { label: 'Pas encore', recommended: false }
]
const sentList = (sent: string | undefined, onPick: (label: string) => void = () => undefined) =>
  draw(SentReplies({ replies, sent, at: Date.parse('2026-11-25T11:20:00'), now: NOW, onPick }))

test('a question answered here marks your reply as sent, and dims the others without a star', () => {
  const list = sentList('Pas encore')
  const rows = findAll(list, (node) => node.type === 'li')
  assert.deepEqual(
    rows.map((row) => textOf(findAll([row], withClass('label')))),
    ['Oui, toute l’équipe', 'Pas encore']
  )
  const [sent] = findAll(list, withClass('mine'))
  assert.equal(textOf(findAll([sent!], withClass('label'))), 'Pas encore')
  assert.equal(textOf(findAll([sent!], withClass('sent-at'))), 'Envoyée à 11:20')
  assert.equal(sent!.type, 'div')
  assert.equal(findAll(list, withClass('dim')).length, 1)
  assert.equal(findAll(list, withClass('star')).length, 0)
})

test('your own words take the Other place, and another reply picked changes the answer', () => {
  const picked: string[] = []
  const list = sentList('Seulement les chefs d’équipe', (label) => picked.push(label))
  const rows = findAll(list, (node) => node.type === 'li')
  assert.deepEqual(
    rows.map((row) => textOf(findAll([row], withClass('label')))),
    ['Oui, toute l’équipe', 'Pas encore', 'Seulement les chefs d’équipe']
  )
  assert.ok(findAll([rows[2]!], withClass('mine')).length === 1)
  const buttons = findAll(list, (node) => node.type === 'button')
  assert.equal(buttons.length, 2)
  ;(buttons[0]!.props.onClick as () => void)()
  assert.deepEqual(picked, ['Oui, toute l’équipe'])
})
