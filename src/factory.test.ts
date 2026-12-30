import { assert, test } from 'orca/testing'
import { inLanguage, item } from './test-fixtures'
import type { LinkedPr, PrCheck, PrQuality, QualityMetric } from './protocol'
import { factoryMarker, factoryPrs, factoryWords } from './factory'

const pr = (number: number, fields: Partial<LinkedPr> = {}): LinkedPr => ({
  repo: 'example/garden-app',
  number,
  url: `https://github.com/example/garden-app/pull/${number}`,
  title: `Pull request ${number}`,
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
const measured = (number: number, metrics: QualityMetric[], checks?: PrCheck[]): PrQuality => ({
  repo: 'example/garden-app',
  number,
  ...(checks ? { checks } : {}),
  state: 'measured',
  head: 'a1b2c3d',
  metrics
})
const check = (name: string, state: PrCheck['state']): PrCheck => ({ name, state })
/** Each pull request's lines as they read, with the loud parts in brackets. */
const read = (prs: LinkedPr[], qualities: PrQuality[]) =>
  factoryPrs(prs, qualities).map((one) => [
    one.number,
    one.checks.map((part) => (part.warn ? `[${part.text}]` : part.text)).join(' · ') || null,
    one.quality
      ? `${one.quality.lead} ${one.quality.parts.map((part) => (part.warn ? `[${part.text}]` : part.text)).join(' · ')}`
      : null
  ])

test('each open pull request lists its checks by name, failures first and loud, the rest quiet', async () => {
  const checks = [
    check('lint', 'pass'),
    check('e2e', 'fail'),
    check('build', 'running'),
    check('types', 'fail'),
    check('label', 'skipped'),
    check('deploy', 'cancelled'),
    check('docs', 'pass')
  ]
  await inLanguage('en', () => {
    assert.deepEqual(read([pr(42)], [measured(42, [], checks)]), [
      [42, '[2 failed: e2e, types] · 1 running · 2 passed · 1 skipped · 1 cancelled', 'Quality: no change']
    ])
    assert.deepEqual(read([pr(42)], [measured(42, [], [check('lint', 'pass'), check('build', 'running')])]), [
      [42, '1 running: build · 1 passed', 'Quality: no change']
    ])
    assert.deepEqual(read([pr(42)], [measured(42, [], [])]), [[42, 'none', 'Quality: no change']])
  })
  assert.deepEqual(read([pr(42)], [measured(42, [], [check('e2e', 'fail'), check('lint', 'pass')])]), [
    [42, '[1 en échec : e2e] · 1 réussi', 'Qualité : aucun changement']
  ])
})

test('a pull request whose checks are not read by name says what Orca last saw, and has no quality line outside the code health repos', async () => {
  await inLanguage('en', () => {
    assert.deepEqual(
      read(
        [
          pr(1, { checks: 'failure' }),
          pr(2, { checks: 'pending' }),
          pr(3, { checks: 'success' }),
          pr(4, { checks: null }),
          pr(5, { state: 'merged', checks: 'failure' }),
          pr(6, { state: 'closed' }),
          pr(7, { state: 'draft', checks: 'success' })
        ],
        []
      ),
      [
        [1, '[failing]', null],
        [2, 'running', null],
        [3, 'passed', null],
        [4, 'not read yet', null],
        [7, 'passed', null]
      ]
    )
  })
})

test('a pull request whose quality was read, worse counts first in amber, comes before the quiet ones', async () => {
  await inLanguage('en', () => {
    assert.deepEqual(
      read(
        [pr(41, { checks: 'success' }), pr(42, { checks: 'success' })],
        [
          measured(41, [metric('duplication:lines', 812, 800)], [check('lint', 'pass')]),
          measured(42, [metric('design:errors', 141, 147)], [check('lint', 'pass')])
        ]
      ),
      [
        [42, '1 passed', 'Quality: [design 141 → 147]'],
        [41, '1 passed', 'Quality: duplication 812 → 800 lines']
      ]
    )
    // no measurement never reads as clean
    assert.deepEqual(read([pr(42, { state: 'draft' })], [{ repo: 'example/garden-app', number: 42, state: 'draft' }]), [
      [42, 'not read yet', 'Quality: not measured (draft)']
    ])
  })
})

test('the row carries one small marker, only when a check failed or a count got worse', async () => {
  await inLanguage('en', () => {
    const calm = item({ number: 7, prs: [pr(42, { checks: 'success' })] })
    assert.equal(factoryMarker(calm, [measured(42, [metric('duplication:lines', 812, 800)])]), null)
    assert.equal(factoryMarker(calm, [measured(42, [], [check('build', 'running')])]), null)
    assert.deepEqual(factoryMarker(calm, [measured(42, [metric('design:errors', 141, 147)])]), {
      label: 'quality ↑',
      title: '#42: design errors up 6'
    })
    assert.deepEqual(factoryMarker(calm, [measured(42, [metric('design:errors', 141, 147)], [check('e2e', 'fail')])]), {
      label: 'check failed',
      title: '#42: 1 check failed (e2e), design errors up 6'
    })
    // a failure Orca saw on a pull request whose checks are not read by name
    const failing = item({
      number: 8,
      prs: [pr(43, { checks: 'failure' }), pr(44, { state: 'merged', checks: 'failure' })]
    })
    assert.deepEqual(factoryMarker(failing, []), { label: 'check failed', title: '#43: checks failed' })
  })
})

test('what an item’s pull requests failed or made worse adds up in words, for its request', async () => {
  await inLanguage('en', () => {
    const one = item({ number: 7, prs: [pr(42), pr(43, { checks: 'failure' })] })
    const words = factoryWords([
      {
        item: one,
        qualities: [
          measured(
            42,
            [metric('design:errors', 141, 143), { key: 'smell:long-function', base: null, current: 2, worse: true }],
            [check('e2e', 'fail')]
          )
        ]
      },
      { item: item({ number: 8, prs: [pr(50)] }), qualities: [measured(50, [metric('design:errors', 10, 11)])] }
    ])
    assert.deepEqual(words.summary, ['checks failed', 'design errors up 3', 'long functions up 2'])
    assert.deepEqual(words.items, [
      {
        bot: 'Cofounder',
        number: 7,
        title: 'Carte 7',
        prs: [
          {
            number: 42,
            url: 'https://github.com/example/garden-app/pull/42',
            words: '1 check failed (e2e), design errors up 2, long functions up 2'
          },
          { number: 43, url: 'https://github.com/example/garden-app/pull/43', words: 'checks failed' }
        ]
      },
      {
        bot: 'Cofounder',
        number: 8,
        title: 'Carte 8',
        prs: [{ number: 50, url: 'https://github.com/example/garden-app/pull/50', words: 'design errors up 1' }]
      }
    ])
    const named = factoryWords([
      { item: item({ number: 9, prs: [pr(42)] }), qualities: [measured(42, [], [check('e2e', 'fail')])] }
    ])
    assert.deepEqual(named.summary, ['1 check failed'])
    assert.deepEqual(factoryWords([{ item: item({ number: 9 }), qualities: [] }]), { summary: [], items: [] })
  })
})

test('a pull request read for its merge alone names its checks, with no quality line', () =>
  inLanguage('en', () => {
    const { repo, number } = pr(7)
    for (const state of ['none', 'reading', 'draft'] as const)
      assert.deepEqual(
        read([pr(7)], [{ repo, number, mergeOnly: true, state, checks: [check('lint', 'pass')] }]).map((one) => one[2]),
        [null],
        state
      )
    assert.match(
      String(read([pr(7)], [{ repo, number, mergeOnly: true, state: 'none', checks: [check('lint', 'fail')] }])[0]![1]),
      /lint/
    )
  }))
