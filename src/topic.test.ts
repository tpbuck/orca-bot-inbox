import { readFileSync } from 'node:fs'
import { assert, test } from 'orca/testing'
import {
  areasOf,
  colorsOf,
  DEFAULT_AREAS,
  DEFAULT_COLORS,
  HUES,
  nameHue,
  parseColors,
  parsePairs,
  sameName,
  scopeTopic,
  topicOf
} from './topic'

test("a scope line's topic: the platform, the one app it names, or the first of several apps", () => {
  assert.equal(scopeTopic('Garden platform'), 'Garden platform')
  assert.equal(scopeTopic('Garden app: Planner'), 'Planner')
  assert.equal(scopeTopic('Garden apps: Planner, Harvest and Seeds'), 'Planner')
  assert.equal(scopeTopic('Garden apps: Planner and Harvest'), 'Planner')
  assert.equal(scopeTopic('Garden platform, for Planner'), 'Garden platform')
})

test("a scope line's asides are left out: brackets, a second sentence, what follows a comma", () => {
  assert.equal(scopeTopic('Garden app: Planner (a clean-up job removed its copy)'), 'Planner')
  assert.equal(scopeTopic('Garden platform (the build image), for Planner'), 'Garden platform')
  assert.equal(scopeTopic('Garden app: Planner (the seed app). No Garden platform change.'), 'Planner')
  assert.equal(scopeTopic('  '), null)
  assert.equal(scopeTopic('(only an aside)'), null)
})

test('the area table reads "Bot = Area" pairs split by semicolons or lines, and skips what is not a pair', () => {
  assert.deepEqual(
    parsePairs('Garden Bot = Garden; Seed Keeper=Seeds\nPlanner = Planner ;; nonsense ; = Empty; Empty ='),
    {
      'garden bot': 'Garden',
      'seed keeper': 'Seeds',
      planner: 'Planner'
    }
  )
  assert.deepEqual(parsePairs(''), {})
})

test('the default table maps every bot of the approved list to its area', () => {
  assert.deepEqual(parsePairs(DEFAULT_AREAS), {
    'nas bot': 'NAS',
    'software factory': 'Factory',
    opal: 'Opal',
    'orca setup': 'Orca setup',
    'vpn relay': 'Orca setup',
    fortified: 'FORTIFIED',
    'staffing guidance': 'Staffing Guidance',
    trace: 'TRACE platform',
    humble: 'TRACE platform',
    norman: 'TRACE platform'
  })
})

test("an item's topic: its scope line first, else its bot's area, else the bot's own name", () => {
  const areas = parsePairs('Seed Keeper = Seeds')
  assert.equal(topicOf({ scope: 'Garden app: Planner', bot: 'Seed Keeper' }, areas), 'Planner')
  assert.equal(topicOf({ scope: null, bot: 'Seed Keeper' }, areas), 'Seeds')
  assert.equal(topicOf({ scope: null, bot: 'SEED KEEPER ' }, areas), 'Seeds')
  assert.equal(topicOf({ scope: '(aside)', bot: 'Seed Keeper' }, areas), 'Seeds')
  assert.equal(topicOf({ scope: null, bot: 'Weeder' }, areas), 'Weeder')
})

test('the Bot areas setting is read as written, and its default stands in when it is not text', () => {
  assert.deepEqual(areasOf('Seed Keeper = Seeds'), { 'seed keeper': 'Seeds' })
  assert.deepEqual(areasOf(''), {})
  assert.deepEqual(areasOf(undefined), parsePairs(DEFAULT_AREAS))
  assert.deepEqual(areasOf(42), parsePairs(DEFAULT_AREAS))
})

test("each setting's default in the manifest is the table the worker falls back to", () => {
  const manifest = JSON.parse(readFileSync(new URL('../orca-plugin.json', import.meta.url), 'utf8')) as {
    contributes: { settings: { key: string; default: unknown }[] }
  }
  const defaultOf = (key: string) => manifest.contributes.settings.find((setting) => setting.key === key)?.default
  assert.equal(defaultOf('areas'), DEFAULT_AREAS)
  assert.equal(defaultOf('colors'), DEFAULT_COLORS)
})

test('a bot named like its topic, whatever the case, is not named twice', () => {
  assert.equal(sameName('Orca setup', 'Orca Setup'), true)
  assert.equal(sameName('Seeds', ' seeds '), true)
  assert.equal(sameName('Seeds', 'Seed Keeper'), false)
})

test('the Bot colors setting is read whatever the case of its names and colours', () => {
  assert.deepEqual(parseColors('Seed Keeper = Blue; SEEDS = green;weeder=PINK'), {
    'seed keeper': 'blue',
    seeds: 'green',
    weeder: 'pink'
  })
})

test('a colour the palette does not have is left out of the Bot colors setting', () => {
  assert.deepEqual(parseColors('Seed Keeper = blue; Weeder = chartreuse; Planner ='), { 'seed keeper': 'blue' })
})

test('the Bot colors default gives TRACE blue, FORTIFIED green, Opal pink and Orca setup grey', () => {
  const colors = colorsOf(undefined)
  assert.deepEqual(colors, parseColors(DEFAULT_COLORS))
  assert.equal(nameHue('TRACE', colors), 'blue')
  assert.equal(nameHue('TRACE platform', colors), 'blue')
  assert.equal(nameHue('FORTIFIED', colors), 'green')
  assert.equal(nameHue('Opal', colors), 'pink')
  assert.equal(nameHue('Orca setup', colors), 'grey')
  assert.equal(nameHue('Orca Setup', colors), 'grey')
  assert.deepEqual(colorsOf('Seed Keeper = teal'), { 'seed keeper': 'teal' })
  assert.deepEqual(colorsOf(''), {})
  assert.deepEqual(colorsOf(42), parseColors(DEFAULT_COLORS))
})

test('a name in the Bot colors setting takes its chosen colour, whatever its case', () => {
  const colors = parseColors('Seed Keeper = teal')
  assert.equal(nameHue('Seed Keeper', colors), 'teal')
  assert.equal(nameHue(' SEED KEEPER ', colors), 'teal')
})

test('a name keeps its colour every time, whatever its case or the spaces around it', () => {
  const colors = parseColors(DEFAULT_COLORS)
  assert.equal(nameHue('Weeder', colors), nameHue('Weeder', colors))
  assert.equal(nameHue('Weeder', colors), nameHue(' weeder ', colors))
  assert.ok(HUES.includes(nameHue('Weeder', {})))
})

test('a name left out of the setting never takes a colour a chosen name uses', () => {
  const names = ['Seed Keeper', 'Weeder', 'Planner', 'Harvest', 'Garden Bot', 'Seeds', 'Compost', 'Sprinkler']
  names.push('Greenhouse', 'Orchard', 'Beekeeper', 'Trellis', 'Mulch', 'Pruner', 'Seedling', 'Rain Gauge')
  const colors = parseColors('Ops Bot = blue; Shed = green; Hive = pink; Barn = grey')
  for (const name of names) assert.ok(!['blue', 'green', 'pink', 'grey'].includes(nameHue(name, colors)), name)
})

test('red and orange, the colours of Fix needed and Waiting, are never picked for a name left out', () => {
  const names = ['Seed Keeper', 'Weeder', 'Planner', 'Harvest', 'Garden Bot', 'Seeds', 'Compost', 'Sprinkler']
  names.push('Greenhouse', 'Orchard', 'Beekeeper', 'Trellis', 'Mulch', 'Pruner', 'Seedling', 'Rain Gauge')
  for (const colors of [{}, parseColors(DEFAULT_COLORS)])
    for (const name of names) assert.ok(!['red', 'orange'].includes(nameHue(name, colors)), name)
})

test('red and orange stay available when the setting chooses them', () => {
  const colors = parseColors('Seed Keeper = red; Weeder = orange')
  assert.equal(nameHue('Seed Keeper', colors), 'red')
  assert.equal(nameHue('Weeder', colors), 'orange')
})

test('a colour word the palette does not have falls back to the name’s own colour', () => {
  assert.equal(nameHue('Weeder', parseColors('Weeder = chartreuse')), nameHue('Weeder', {}))
})

test('different names spread across the colours left free', () => {
  const names = ['Seed Keeper', 'Weeder', 'Planner', 'Harvest', 'Garden Bot', 'Seeds', 'Compost', 'Sprinkler']
  names.push('Greenhouse', 'Orchard', 'Beekeeper', 'Trellis', 'Mulch', 'Pruner', 'Seedling', 'Rain Gauge')
  const colors = parseColors(DEFAULT_COLORS)
  const free = HUES.filter((hue) => !Object.values(colors).includes(hue) && hue !== 'red' && hue !== 'orange')
  const used = new Set(names.map((name) => nameHue(name, colors)))
  assert.ok(HUES.length >= 9, `a palette of ${HUES.length}`)
  assert.ok(used.size >= free.length - 1, `16 names use ${used.size} of ${free.length} free colours`)
})
