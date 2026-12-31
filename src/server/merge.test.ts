import { assert, test } from 'orca/testing'
import '../test-fixtures'
import { t } from '../i18n'
import { mergePr } from './merge'

const HEAD = 'a1b2c3d'
/** The pull request as the card showed it when its merge was pressed. */
const PR = { repo: 'example/garden-app', number: 42, head: HEAD, base: 'main' }

const view = (fields: Record<string, unknown> = {}) => ({
  baseRefName: 'main',
  headRefOid: HEAD,
  isDraft: false,
  mergeable: 'MERGEABLE',
  reviewDecision: 'APPROVED',
  state: 'OPEN',
  statusCheckRollup: [
    { __typename: 'CheckRun', name: 'test', workflowName: 'ci', status: 'COMPLETED', conclusion: 'SUCCESS' }
  ],
  ...fields
})

const ALL_ALLOWED = { squashMergeAllowed: true, mergeCommitAllowed: true, rebaseMergeAllowed: true }

/** A `gh` that answers as GitHub would, logging each call; `merge` is what `gh pr merge` prints or fails with. */
function fakeGh(answers: { view?: unknown; repo?: unknown; runs?: unknown[] | Error; merge?: string | Error } = {}) {
  const calls: string[][] = []
  const gh = async (args: string[]) => {
    calls.push(args)
    const [group, command] = args
    if (group === 'pr' && command === 'view') return JSON.stringify(answers.view ?? view())
    if (group === 'repo' && command === 'view') return JSON.stringify(answers.repo ?? ALL_ALLOWED)
    if (group === 'run' && command === 'list') {
      if (answers.runs instanceof Error) throw answers.runs
      return JSON.stringify(answers.runs ?? [])
    }
    if (group === 'pr' && command === 'merge') {
      if (answers.merge instanceof Error) throw answers.merge
      return answers.merge ?? ''
    }
    throw new Error(`unexpected gh ${args.join(' ')}`)
  }
  return { gh, calls }
}

/** A merge nothing holds back at its last moment. */
const merge = (gh: Parameters<typeof mergePr>[0], pr: Parameters<typeof mergePr>[1]) =>
  mergePr(gh, pr, async () => null)

test('a ready pull request is read again, then squashed into its base: the one read, at the head GitHub found ready', async () => {
  const { gh, calls } = fakeGh()
  assert.deepEqual(await merge(gh, PR), { merged: true, base: 'main' })
  assert.deepEqual(calls, [
    ['repo', 'view', 'example/garden-app', '--json', 'squashMergeAllowed,mergeCommitAllowed,rebaseMergeAllowed'],
    [
      'run',
      'list',
      '-R',
      'example/garden-app',
      '--workflow',
      'factory-quality',
      '--commit',
      HEAD,
      '--json',
      'databaseId,conclusion,status'
    ],
    [
      'pr',
      'view',
      '42',
      '-R',
      'example/garden-app',
      '--json',
      'baseRefName,headRefOid,isDraft,mergeable,reviewDecision,state,statusCheckRollup'
    ],
    ['pr', 'merge', '42', '-R', 'example/garden-app', '--squash', '--match-head-commit', HEAD]
  ])
})

test('a repo that does not allow squashing merges the way it allows: a merge commit, else a rebase', async () => {
  const commit = fakeGh({ repo: { squashMergeAllowed: false, mergeCommitAllowed: true, rebaseMergeAllowed: true } })
  await merge(commit.gh, PR)
  assert.deepEqual(commit.calls.at(-1), [
    'pr',
    'merge',
    '42',
    '-R',
    'example/garden-app',
    '--merge',
    '--match-head-commit',
    HEAD
  ])
  const rebase = fakeGh({ repo: { squashMergeAllowed: false, mergeCommitAllowed: false, rebaseMergeAllowed: true } })
  await merge(rebase.gh, PR)
  assert.deepEqual(rebase.calls.at(-1), [
    'pr',
    'merge',
    '42',
    '-R',
    'example/garden-app',
    '--rebase',
    '--match-head-commit',
    HEAD
  ])
})

test('a repo that allows no merge method is not merged', async () => {
  const { gh, calls } = fakeGh({
    repo: { squashMergeAllowed: false, mergeCommitAllowed: false, rebaseMergeAllowed: false }
  })
  assert.deepEqual(await merge(gh, PR), { merged: false, reason: t().merge.noMethod })
  assert.ok(!calls.some((args) => args[1] === 'merge'))
})

test('a pull request GitHub no longer finds ready is not merged, and says why', async () => {
  const failing = [
    { __typename: 'CheckRun', name: 'lint', workflowName: 'ci', status: 'COMPLETED', conclusion: 'FAILURE' }
  ]
  const cases: [Record<string, unknown>, string][] = [
    [{ state: 'MERGED' }, t().merge.notReady.closed],
    [{ state: 'CLOSED' }, t().merge.notReady.closed],
    [{ isDraft: true }, t().merge.notReady.draft],
    [{ mergeable: 'CONFLICTING' }, t().merge.notReady.conflict],
    [{ mergeable: 'UNKNOWN' }, t().merge.notReady.unknown],
    [{ statusCheckRollup: failing }, t().merge.notReady.checks],
    [{ reviewDecision: 'CHANGES_REQUESTED' }, t().merge.notReady.changes],
    [{ statusCheckRollup: undefined }, t().merge.notReady.unread]
  ]
  for (const [fields, reason] of cases) {
    const { gh, calls } = fakeGh({ view: view(fields) })
    assert.deepEqual(await merge(gh, PR), { merged: false, reason }, JSON.stringify(fields))
    assert.ok(!calls.some((args) => args[1] === 'merge'), JSON.stringify(fields))
  }
})

test('a pull request with another last commit or base than the one seen is not merged, and says what changed', async () => {
  const commits = t().merge.changed.commits
  const base = t().merge.changed.base('main', 'release')
  const cases: [Record<string, unknown>, string][] = [
    [{ headRefOid: 'ffff999' }, commits],
    [{ baseRefName: 'release' }, base],
    [{ headRefOid: 'ffff999', baseRefName: 'release' }, `${commits} ${base}`],
    // what changed is said before what it is not ready for: a new commit's checks are often still running
    [{ headRefOid: 'ffff999', mergeable: 'UNKNOWN' }, commits]
  ]
  for (const [fields, reason] of cases) {
    const { gh, calls } = fakeGh({ view: view(fields) })
    assert.deepEqual(await merge(gh, PR), { merged: false, changed: true, reason }, JSON.stringify(fields))
    assert.ok(!calls.some((args) => args[1] === 'merge'), JSON.stringify(fields))
  }
})

test('while the quality workflow of that commit runs, nothing is merged, also when no check is listed yet', async () => {
  const none = view({ statusCheckRollup: [] })
  for (const status of ['queued', 'in_progress']) {
    const { gh, calls } = fakeGh({ view: none, runs: [{ databaseId: 1, conclusion: '', status }] })
    assert.deepEqual(await merge(gh, PR), { merged: false, reason: t().merge.notReady.running }, status)
    assert.ok(!calls.some((args) => args[1] === 'merge'), status)
  }
  // done, or in a repo with no such workflow, it holds nothing
  const done = [{ databaseId: 1, conclusion: 'success', status: 'completed' }]
  for (const runs of [done, new Error('could not find any workflows named factory-quality')])
    assert.equal((await merge(fakeGh({ view: none, runs }).gh, PR)).merged, true)
})

test('a confirm that does not say which commit and base were seen merges nothing', async () => {
  for (const missing of [{ head: undefined }, { base: undefined }, { head: '' }, { base: '' }, { head: null }]) {
    const { gh, calls } = fakeGh()
    const seen = { ...PR, ...missing } as typeof PR
    assert.deepEqual(await merge(gh, seen), { merged: false, changed: true, reason: t().merge.changed.unseen })
    assert.deepEqual(calls, [])
  }
})

test('the last thing asked before the merge is how the pull request stands', async () => {
  const { gh, calls } = fakeGh()
  await merge(gh, PR)
  assert.deepEqual(
    calls.slice(-2).map((args) => args.slice(0, 2).join(' ')),
    ['pr view', 'pr merge']
  )
})

test('what gh says when the merge fails is what the card shows', async () => {
  const { gh } = fakeGh({
    merge: new Error(
      'X Pull request example/garden-app#42 is not mergeable: the base branch policy prohibits the merge.'
    )
  })
  assert.deepEqual(await merge(gh, PR), {
    merged: false,
    reason: 'X Pull request example/garden-app#42 is not mergeable: the base branch policy prohibits the merge.'
  })
})

test('a read that fails before the merge says why, and merges nothing', async () => {
  const calls: string[][] = []
  const gh = async (args: string[]) => {
    calls.push(args)
    throw new Error('HTTP 502: Bad Gateway')
  }
  assert.deepEqual(await merge(gh, PR), { merged: false, reason: 'HTTP 502: Bad Gateway' })
  assert.ok(!calls.some((args) => args[1] === 'merge'))
})

test('what may hold the merge is asked last, once GitHub has said all it is asked, and its reason is given', async () => {
  const { gh, calls } = fakeGh()
  const asked: string[] = []
  const held = await mergePr(gh, PR, async () => {
    asked.push(...calls.map(([group, command]) => `${group} ${command}`))
    return 'On hold.'
  })
  assert.deepEqual(held, { merged: false, reason: 'On hold.' })
  assert.deepEqual(asked, ['repo view', 'run list', 'pr view'])
  assert.equal(calls.length, 3)
})
