import { readFileSync } from 'node:fs'
import { assert, test } from 'orca/testing'
import { areasOf, DEFAULT_AREAS, nameTone, parseAreas, sameName, scopeTopic, TONES, topicOf } from './topic'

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
    parseAreas('Garden Bot = Garden; Seed Keeper=Seeds\nPlanner = Planner ;; nonsense ; = Empty; Empty ='),
    {
      'garden bot': 'Garden',
      'seed keeper': 'Seeds',
      planner: 'Planner'
    }
  )
  assert.deepEqual(parseAreas(''), {})
})

test('the default table maps every bot of the approved list to its area', () => {
  assert.deepEqual(parseAreas(DEFAULT_AREAS), {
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
  const areas = parseAreas('Seed Keeper = Seeds')
  assert.equal(topicOf({ scope: 'Garden app: Planner', bot: 'Seed Keeper' }, areas), 'Planner')
  assert.equal(topicOf({ scope: null, bot: 'Seed Keeper' }, areas), 'Seeds')
  assert.equal(topicOf({ scope: null, bot: 'SEED KEEPER ' }, areas), 'Seeds')
  assert.equal(topicOf({ scope: '(aside)', bot: 'Seed Keeper' }, areas), 'Seeds')
  assert.equal(topicOf({ scope: null, bot: 'Weeder' }, areas), 'Weeder')
})

test('the Bot areas setting is read as written, and its default stands in when it is not text', () => {
  assert.deepEqual(areasOf('Seed Keeper = Seeds'), { 'seed keeper': 'Seeds' })
  assert.deepEqual(areasOf(''), {})
  assert.deepEqual(areasOf(undefined), parseAreas(DEFAULT_AREAS))
  assert.deepEqual(areasOf(42), parseAreas(DEFAULT_AREAS))
})

test("the setting's default in the manifest is the table the worker falls back to", () => {
  const manifest = JSON.parse(readFileSync(new URL('../orca-plugin.json', import.meta.url), 'utf8')) as {
    contributes: { settings: { key: string; default: unknown }[] }
  }
  assert.equal(manifest.contributes.settings.find((setting) => setting.key === 'areas')?.default, DEFAULT_AREAS)
})

test('a bot named like its topic, whatever the case, is not named twice', () => {
  assert.equal(sameName('Orca setup', 'Orca Setup'), true)
  assert.equal(sameName('Seeds', ' seeds '), true)
  assert.equal(sameName('Seeds', 'Seed Keeper'), false)
})

test('a name keeps its colour every time, whatever its case or the spaces around it', () => {
  assert.equal(nameTone('Seed Keeper'), nameTone('Seed Keeper'))
  assert.equal(nameTone('Seed Keeper'), nameTone(' seed keeper '))
  const tone = nameTone('Weeder')
  assert.ok(Number.isInteger(tone) && tone >= 0 && tone < TONES)
})

test('different names spread across the palette', () => {
  const names = ['Seed Keeper', 'Weeder', 'Planner', 'Harvest', 'Garden Bot', 'Seeds', 'Compost', 'Sprinkler']
  names.push('Greenhouse', 'Orchard', 'Beekeeper', 'Trellis', 'Mulch', 'Pruner', 'Seedling', 'Rain Gauge')
  const used = new Set(names.map(nameTone))
  assert.ok(TONES >= 8, `a palette of ${TONES}`)
  assert.ok(used.size >= TONES - 2, `16 names use ${used.size} of ${TONES} colours`)
})
