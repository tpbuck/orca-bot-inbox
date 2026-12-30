import { assert, test } from 'orca/testing'
import { inLanguage, item } from './test-fixtures'
import type { LinkedPr, PrQuality, QualityMetric } from './protocol'
import { qualityByItem, qualityLines, qualityPrs, withPrsRead, type PrRead } from './quality'

const REPOS = [{ name: 'Garden', repo: 'example/garden-app' }]
const pr = (number: number, fields: Partial<LinkedPr> = {}): LinkedPr => ({
  repo: 'example/garden-app',
  number,
  url: `https://github.com/example/garden-app/pull/${number}`,
  title: null,
  state: 'open',
  checks: null,
  ...fields
})
const metric = (key: string, base: number | null, current: number | null): QualityMetric => ({
  key,
  base,
  current,
  worse: base !== null && current !== null && current > base
})
const measured = (metrics: QualityMetric[], number = 42): PrQuality => ({
  repo: 'example/garden-app',
  number,
  state: 'measured',
  head: 'a1b2c3d',
  metrics
})
/** Each line as it reads, with the amber parts in brackets. */
const read = (qualities: PrQuality[]) =>
  qualityLines(qualities).map(
    (line) => `${line.lead} ${line.parts.map((part) => (part.warn ? `[${part.text}]` : part.text)).join(' · ')}`
  )

test('an item’s open and draft pull requests are read, for their merge alone outside the code health repos', () => {
  const card = item({
    number: 7,
    prs: [
      pr(1),
      pr(2, { state: 'draft' }),
      pr(3, { state: 'merged' }),
      pr(4, { state: 'closed' }),
      // not checked by Orca yet: gh says whether it is open
      pr(5, { state: null }),
      pr(6, { repo: 'Example/Garden-App' }),
      pr(8, { repo: 'example/other-app' })
    ]
  })
  assert.deepEqual(
    qualityPrs(card, REPOS).map((one) => `${one.repo}#${one.number}${one.mergeOnly ? ' merge' : ''}`),
    [
      'example/garden-app#1',
      'example/garden-app#2',
      'example/garden-app#5',
      'Example/Garden-App#6',
      'example/other-app#8 merge'
    ]
  )
  assert.ok(qualityPrs(card, []).every((one) => one.mergeOnly))
})

test('the board holds each item’s quality by its item key, a pull request not read yet as reading', () => {
  const first = measured([], 1)
  const items = [
    item({ number: 7, bot: 'Seed Keeper', prs: [pr(1), pr(2)] }),
    item({ number: 7, bot: 'Ops Bot', prs: [pr(3)] }),
    item({ number: 9, prs: [pr(8, { repo: 'example/other-app' })] })
  ]
  const lastRead = new Map<string, PrRead>([
    ['example/garden-app#1', first],
    // merged since Orca last looked: no line
    ['example/garden-app#3', 'merged']
  ])
  assert.deepEqual(
    qualityByItem(items, REPOS, (one) => lastRead.get(`${one.repo}#${one.number}`)),
    {
      'Seed Keeper#7': [first, { repo: 'example/garden-app', number: 2, state: 'reading' }],
      'Cofounder#9': [{ repo: 'example/other-app', number: 8, mergeOnly: true, state: 'reading' }]
    }
  )
})

test('GitHub’s last word says where a pull request stands, not what Orca saw earlier', () => {
  const merge = { base: 'main', head: 'a1b2c3d', mergeable: 'MERGEABLE' as const, changesRequested: false }
  const open = (state: 'none' | 'draft'): PrRead => ({ repo: 'example/garden-app', number: 0, state, merge })
  const reads: Record<number, PrRead> = {
    1: 'merged',
    2: 'closed',
    3: open('none'),
    4: open('draft'),
    5: { repo: 'example/garden-app', number: 5, state: 'failed', reason: 'HTTP 502' },
    7: open('none')
  }
  const link = (number: number) => ({ repo: 'example/garden-app', number })
  const card = withPrsRead(
    item({
      number: 7,
      prs: [pr(1), pr(2), pr(3, { state: null }), pr(4), pr(5), pr(6), pr(7, { state: 'merged' })],
      progress: {
        prs: [
          { link: link(1), state: 'open', checks: null, changesRequested: false },
          { state: 'open', checks: null, changesRequested: false }
        ],
        workerRunning: false,
        pageLinked: false,
        wakesAt: []
      }
    }),
    (one) => reads[one.number]
  )
  assert.deepEqual(
    card.prs.map((one) => one.state),
    ['merged', 'closed', 'open', 'draft', 'open', 'open', 'merged']
  )
  assert.deepEqual(
    card.progress.prs.map((one) => one.state),
    ['merged', 'open']
  )
})

test('nothing moved: one quiet line says so', async () => {
  await inLanguage('en', () => {
    assert.deepEqual(read([measured([metric('design:errors', 141, 141), metric('smell:new-rule', null, 0)])]), [
      'Quality: no change'
    ])
    assert.deepEqual(read([measured([])]), ['Quality: no change'])
  })
})

test('each group that moved shows base → current with the code health line’s names, worse ones first in amber', async () => {
  await inLanguage('en', () => {
    assert.deepEqual(
      read([
        measured([
          metric('architecture:exceptions', 12, 12),
          metric('architecture:violations', 0, 0),
          metric('design:errors', 141, 147),
          metric('duplication:lines', 812, 800),
          metric('smell:large-file', 28, 29),
          metric('smell:long-function', 3, 3),
          metric('words:errors', 9, 9)
        ])
      ]),
      ['Quality: [design 141 → 147] · [smells 31 → 32] · duplication 812 → 800 lines']
    )
    assert.deepEqual(
      read([measured([metric('architecture:violations', 0, 2), metric('architecture:exceptions', 12, 12)])]),
      ['Quality: [standards 0 → 2 violations, 12 exceptions]']
    )
  })
})

test('a group whose counts cancel out is still amber when one of them rose', async () => {
  await inLanguage('en', () => {
    const [line] = qualityLines([measured([metric('smell:large-file', 28, 29), metric('smell:long-function', 3, 2)])])
    assert.deepEqual(line!.parts, [
      {
        text: 'smells 31',
        warn: true,
        title: 'smell:large-file 28 → 29 · smell:long-function 3 → 2'
      }
    ])
  })
})

test('a count the check could not measure is amber, after what got worse; a count not in the baseline says so', async () => {
  await inLanguage('en', () => {
    const [line] = qualityLines([
      measured([
        metric('smell:retired-rule', 3, null),
        metric('design:errors', 141, 150),
        metric('words:errors', null, 2)
      ])
    ])
    assert.deepEqual(line!.parts, [
      { text: 'design 141 → 150', warn: true, title: 'design:errors 141 → 150' },
      { text: 'smells not measured', warn: true, title: 'smell:retired-rule 3 → not measured' },
      { text: 'words 0 → 2', warn: false, title: 'words:errors not in baseline → 2' }
    ])
  })
})

test('a count no group names keeps its own name', async () => {
  await inLanguage('en', () => {
    assert.deepEqual(read([measured([metric('duplication:clones', 10, 12), metric('duplication:lines', 812, 812)])]), [
      'Quality: [duplication:clones 10 → 12]'
    ])
  })
})

test('no artifact is never clean: the line says why nothing was measured', async () => {
  const of = (state: 'draft' | 'running' | 'none' | 'reading') =>
    read([{ repo: 'example/garden-app', number: 42, state }])[0]
  await inLanguage('en', () => {
    assert.equal(of('draft'), 'Quality: not measured (draft)')
    assert.equal(of('running'), 'Quality: not measured (running)')
    assert.equal(of('none'), 'Quality: not measured (no result)')
    assert.equal(of('reading'), 'Quality: reading…')
    assert.deepEqual(read([{ repo: 'example/garden-app', number: 42, state: 'failed', reason: 'HTTP 502' }]), [
      'Quality: [could not be read: HTTP 502]'
    ])
  })
  assert.equal(of('none'), 'Qualité : non mesurée (aucun résultat)')
  await inLanguage('ko', () => assert.equal(of('draft'), '품질: 측정 안 됨 (초안)'))
})

test('an item with several pull requests names each line’s', async () => {
  await inLanguage('en', () => {
    assert.deepEqual(read([measured([], 41), { repo: 'example/garden-app', number: 42, state: 'draft' }]), [
      'Quality of #41: no change',
      'Quality of #42: not measured (draft)'
    ])
  })
})
