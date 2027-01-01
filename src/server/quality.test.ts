import { assert, test } from 'orca/testing'
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { PrQuality } from '../protocol'
import { notReady } from '../merge'
import type { PrRead } from '../quality'
import { qualityReader, readPrQuality } from './quality'

const PR = { repo: 'example/garden-app', number: 42 }
const HEAD = 'a1b2c3d'

const QUALITY = {
  'design:errors': { base: 141, current: 147, worse: true },
  'duplication:lines': { base: 812, current: 800, worse: false },
  'smell:retired-rule': { base: 3, current: null, worse: false },
  'smell:new-rule': { base: null, current: 0, worse: false }
}

/** Reads a pull request that is still open. */
async function readOpen(...asked: Parameters<typeof readPrQuality>): Promise<PrQuality> {
  const read = await readPrQuality(...asked)
  if (typeof read === 'string') throw new Error(`the pull request is ${read}`)
  return read
}

type Answers = {
  view?: unknown
  /** The runs of the head; an Error is what `gh run list` fails with. */
  runs?: unknown
  /** What the run's artifact holds, written as quality.json; an Error is what `gh run download` fails with. */
  download?: string | Error
}

/** A `gh` that answers as GitHub would, logging each call, and writes the artifact where it is asked to. */
function fakeGh(answers: Answers) {
  const calls: string[][] = []
  const dirs: string[] = []
  const gh = async (args: string[]) => {
    calls.push(args)
    const [group, command] = args
    if (group === 'pr' && command === 'view')
      return JSON.stringify(answers.view ?? { headRefOid: HEAD, isDraft: false, state: 'OPEN' })
    if (group === 'run' && command === 'list' && answers.runs instanceof Error) throw answers.runs
    if (group === 'run' && command === 'list') return JSON.stringify(answers.runs ?? [])
    if (group === 'run' && command === 'download') {
      const dir = args[args.indexOf('-D') + 1]!
      dirs.push(dir)
      if (answers.download instanceof Error) throw answers.download
      writeFileSync(join(dir, 'quality.json'), answers.download ?? JSON.stringify(QUALITY))
      return ''
    }
    throw new Error(`unexpected gh ${args.join(' ')}`)
  }
  return { gh, calls, dirs }
}

const completed = [{ databaseId: 9001, conclusion: 'failure', status: 'completed' }]

test('an open pull request reads the factory-quality run of its head, and its artifact, with gh', async () => {
  const { gh, calls } = fakeGh({ runs: completed })
  const quality = await readOpen(gh, PR, new Map())
  assert.deepEqual(quality, {
    ...PR,
    state: 'measured',
    head: HEAD,
    metrics: [
      { key: 'design:errors', base: 141, current: 147, worse: true },
      { key: 'duplication:lines', base: 812, current: 800, worse: false },
      { key: 'smell:new-rule', base: null, current: 0, worse: false },
      { key: 'smell:retired-rule', base: 3, current: null, worse: false }
    ]
  })
  assert.deepEqual(calls[0], [
    'pr',
    'view',
    '42',
    '-R',
    'example/garden-app',
    '--json',
    'baseRefName,headRefOid,isDraft,mergeable,reviewDecision,state,statusCheckRollup'
  ])
  assert.deepEqual(calls[1], [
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
  ])
  assert.deepEqual(calls[2]!.slice(0, 6), ['run', 'download', '9001', '-R', 'example/garden-app', '-n'])
  assert.equal(calls[2]![6], 'factory-quality')
})

test('the artifact is read from a folder of its own, removed once read', async () => {
  const { gh, dirs } = fakeGh({ runs: completed })
  await readOpen(gh, PR, new Map())
  assert.equal(dirs.length, 1)
  assert.equal(existsSync(dirs[0]!), false)
})

test('a head already measured is not read again: only the pull request is, to see whether its head moved', async () => {
  const measured = new Map<string, PrQuality>()
  const first = fakeGh({ runs: completed })
  const before = await readOpen(first.gh, PR, measured)
  const again = fakeGh({ runs: completed })
  assert.deepEqual(await readOpen(again.gh, PR, measured), before)
  assert.deepEqual(
    again.calls.map((args) => args.slice(0, 2).join(' ')),
    ['pr view']
  )
  // a new push is a new head: its run is read
  const moved = fakeGh({ view: { headRefOid: 'e4f5a6b', isDraft: false, state: 'OPEN' }, runs: completed })
  const after = await readOpen(moved.gh, PR, measured)
  assert.equal(after?.state === 'measured' && after.head, 'e4f5a6b')
  assert.equal(moved.calls.length, 3)
})

test('a draft runs no check, so it is not looked for', async () => {
  const { gh, calls } = fakeGh({ view: { headRefOid: HEAD, isDraft: true, state: 'OPEN' } })
  assert.deepEqual(await readOpen(gh, PR, new Map()), { ...PR, state: 'draft' })
  assert.equal(calls.length, 1)
})

test('a merged or closed pull request has no merge to weigh: nothing is read past it', async () => {
  for (const state of ['MERGED', 'CLOSED']) {
    const { gh, calls } = fakeGh({ view: { headRefOid: HEAD, isDraft: false, state } })
    assert.equal(await readPrQuality(gh, PR, new Map()), state.toLowerCase())
    assert.equal(calls.length, 1)
  }
})

test('a run still queued or under way is running, and is read again next time', async () => {
  const measured = new Map<string, PrQuality>()
  for (const status of ['queued', 'in_progress', 'waiting']) {
    const { gh, calls } = fakeGh({ runs: [{ databaseId: 9001, conclusion: '', status }] })
    assert.deepEqual(await readOpen(gh, PR, measured), { ...PR, state: 'running' })
    assert.equal(calls.length, 2)
  }
  assert.equal(measured.size, 0)
})

test('the newest run of the head speaks: a run started again replaces the one before', async () => {
  const { gh } = fakeGh({
    runs: [
      { databaseId: 9002, conclusion: '', status: 'in_progress' },
      { databaseId: 9001, conclusion: 'failure', status: 'completed' }
    ]
  })
  assert.deepEqual(await readOpen(gh, PR, new Map()), { ...PR, state: 'running' })
})

test('no run, a cancelled or skipped run, or a run that left no artifact gives no result, never a clean one', async () => {
  const none = { ...PR, state: 'none' }
  assert.deepEqual(await readOpen(fakeGh({ runs: [] }).gh, PR, new Map()), none)
  for (const conclusion of ['cancelled', 'skipped']) {
    const { gh, calls } = fakeGh({ runs: [{ databaseId: 9001, conclusion, status: 'completed' }] })
    assert.deepEqual(await readOpen(gh, PR, new Map()), none)
    assert.equal(calls.length, 2)
  }
  // gh's own words when the run has no artifact by that name, or none at all
  for (const message of [
    'no artifact matches any of the names or patterns provided',
    'no valid artifacts found to download'
  ]) {
    const measured = new Map<string, PrQuality>()
    const { gh } = fakeGh({ runs: completed, download: new Error(message) })
    assert.deepEqual(await readOpen(gh, PR, measured), none)
    // a run started again may still leave one
    assert.equal(measured.size, 0)
  }
})

test('a read that fails says why, and is not kept', async () => {
  const measured = new Map<string, PrQuality>()
  const { gh, dirs } = fakeGh({ runs: completed, download: new Error('HTTP 502: Bad Gateway') })
  assert.deepEqual(await readOpen(gh, PR, measured), { ...PR, state: 'failed', reason: 'HTTP 502: Bad Gateway' })
  assert.equal(existsSync(dirs[0]!), false)
  assert.equal(measured.size, 0)
  const unreadable = fakeGh({ runs: completed, download: 'not json' })
  const quality = await readOpen(unreadable.gh, PR, measured)
  assert.equal(quality?.state, 'failed')
  const viewFails = async () => {
    throw new Error('gh: Could not resolve to a PullRequest')
  }
  assert.deepEqual(await readOpen(viewFails, PR, measured), {
    ...PR,
    state: 'failed',
    reason: 'gh: Could not resolve to a PullRequest'
  })
})

test('counts of another shape are left out, and only a true worse is worse', async () => {
  const { gh } = fakeGh({
    runs: completed,
    download: JSON.stringify({
      'design:errors': { base: 1, current: 2, worse: 'yes' },
      'words:errors': { base: '3', current: 3, worse: false },
      note: 'text'
    })
  })
  const quality = await readOpen(gh, PR, new Map())
  assert.deepEqual(quality?.state === 'measured' && quality.metrics, [
    { key: 'design:errors', base: 1, current: 2, worse: false }
  ])
})

/** A check as `gh pr view --json statusCheckRollup` lists it: a CheckRun of a workflow, or a commit status. */
const checkRun = (name: string, status: string, conclusion: string, startedAt = '2026-11-25T10:00:00Z') => ({
  __typename: 'CheckRun',
  name,
  workflowName: 'ci',
  status,
  conclusion,
  startedAt,
  detailsUrl: `https://github.com/example/garden-app/actions/runs/1/job/${name}`
})

test('the same read of the pull request names each of its checks: passed, failed, running, skipped or cancelled', async () => {
  const rollup = [
    checkRun('lint', 'COMPLETED', 'SUCCESS'),
    checkRun('e2e', 'COMPLETED', 'FAILURE'),
    checkRun('build', 'IN_PROGRESS', ''),
    checkRun('label', 'COMPLETED', 'SKIPPED'),
    checkRun('deploy', 'COMPLETED', 'CANCELLED'),
    checkRun('types', 'COMPLETED', 'TIMED_OUT'),
    checkRun('docs', 'QUEUED', ''),
    checkRun('notes', 'COMPLETED', 'NEUTRAL'),
    { __typename: 'StatusContext', context: 'coverage', state: 'ERROR', targetUrl: 'https://example.com/coverage' },
    { __typename: 'StatusContext', context: 'preview', state: 'PENDING', targetUrl: '' },
    { __typename: 'StatusContext', context: 'license', state: 'SUCCESS', targetUrl: '' },
    // not a check the panel can name: left out
    { __typename: 'CheckRun', status: 'COMPLETED', conclusion: 'SUCCESS' }
  ]
  const { gh, calls } = fakeGh({
    view: { headRefOid: HEAD, isDraft: false, state: 'OPEN', statusCheckRollup: rollup },
    runs: completed
  })
  const quality = await readOpen(gh, PR, new Map())
  assert.deepEqual(quality?.checks, [
    { name: 'lint', state: 'pass' },
    { name: 'e2e', state: 'fail' },
    { name: 'build', state: 'running' },
    { name: 'label', state: 'skipped' },
    { name: 'deploy', state: 'cancelled' },
    { name: 'types', state: 'fail' },
    { name: 'docs', state: 'running' },
    { name: 'notes', state: 'skipped' },
    { name: 'coverage', state: 'fail' },
    { name: 'preview', state: 'running' },
    { name: 'license', state: 'pass' }
  ])
  // no call of its own: the checks come with the pull request
  assert.equal(calls.filter((args) => args[0] === 'pr').length, 1)
})

test('a check run again is named once, by its latest run', async () => {
  const { gh } = fakeGh({
    view: {
      headRefOid: HEAD,
      isDraft: false,
      state: 'OPEN',
      statusCheckRollup: [
        checkRun('e2e', 'COMPLETED', 'FAILURE', '2026-11-25T10:00:00Z'),
        checkRun('e2e', 'COMPLETED', 'SUCCESS', '2026-11-25T11:00:00Z'),
        checkRun('lint', 'IN_PROGRESS', '', '2026-11-25T12:00:00Z'),
        checkRun('lint', 'COMPLETED', 'FAILURE', '2026-11-25T09:00:00Z')
      ]
    },
    runs: completed
  })
  assert.deepEqual((await readOpen(gh, PR, new Map()))?.checks, [
    { name: 'e2e', state: 'pass' },
    { name: 'lint', state: 'running' }
  ])
})

test('a head already measured still carries the checks of this read, and a draft its own', async () => {
  const measured = new Map<string, PrQuality>()
  await readOpen(fakeGh({ runs: completed }).gh, PR, measured)
  const later = fakeGh({
    view: {
      headRefOid: HEAD,
      isDraft: false,
      state: 'OPEN',
      statusCheckRollup: [checkRun('e2e', 'COMPLETED', 'FAILURE')]
    },
    runs: completed
  })
  const again = await readOpen(later.gh, PR, measured)
  assert.equal(again?.state, 'measured')
  assert.deepEqual(again?.checks, [{ name: 'e2e', state: 'fail' }])
  const draft = fakeGh({
    view: {
      headRefOid: HEAD,
      isDraft: true,
      state: 'OPEN',
      statusCheckRollup: [checkRun('lint', 'COMPLETED', 'SUCCESS')]
    }
  })
  assert.deepEqual(await readOpen(draft.gh, PR, new Map()), {
    ...PR,
    state: 'draft',
    checks: [{ name: 'lint', state: 'pass' }]
  })
})

/** The read of a pull request still open. */
const open = (read: PrRead | undefined) => (typeof read === 'object' ? read : undefined)
const one = { repo: 'example/garden-app', number: 1 }
const two = { repo: 'example/garden-app', number: 2 }
const asked = (calls: string[][]) => calls.map((args) => `${args.slice(0, 2).join(' ')} ${args[2]}`)

test('the reader reads a pull request when first asked, then an open one once its clock is up', async () => {
  let now = 0
  const { gh, calls } = fakeGh({ runs: completed })
  const reader = qualityReader(gh, 600_000, () => now)
  assert.equal(reader.lastRead(one), undefined)
  assert.equal(await reader.refresh([one]), true)
  assert.equal(open(reader.lastRead(one))?.state, 'measured')
  // within the clock: nothing read, nothing changed
  now = 300_000
  calls.length = 0
  assert.equal(await reader.refresh([one]), false)
  assert.equal(calls.length, 0)
  // a pull request newly linked is read at once, and only it
  assert.equal(await reader.refresh([one, two]), true)
  // (its head is the one already measured for the first, so its run is not read again)
  assert.deepEqual(asked(calls), ['pr view 2'])
  // each open one on its own clock: an unmoved head costs only its pull request
  now = 600_000
  calls.length = 0
  assert.equal(await reader.refresh([one, two]), false)
  assert.deepEqual(asked(calls), ['pr view 1'])
  // the repo's case does not make it another pull request
  assert.equal(open(reader.lastRead({ repo: 'Example/Garden-App', number: 2 }))?.state, 'measured')
})

test('a pull request found merged or closed is remembered, and the list never asks about it again', async () => {
  let now = 0
  for (const state of ['MERGED', 'CLOSED']) {
    const { gh, calls } = fakeGh({ view: { headRefOid: HEAD, isDraft: false, state } })
    const reader = qualityReader(gh, 600_000, () => now)
    assert.equal(await reader.refresh([one]), true)
    assert.equal(reader.lastRead(one), state.toLowerCase())
    now += 3_600_000
    await reader.refresh([one])
    // a merge is for good, so that its card does not ask either
    if (state === 'MERGED') await reader.refresh([one], { unfolded: true })
    assert.equal(calls.length, 1)
  }
})

test('an unfolded card reads its open pull requests at once, at most once a minute, and leaves the others be', async () => {
  let now = 0
  const { gh, calls } = fakeGh({ runs: completed })
  const reader = qualityReader(gh, 600_000, () => now)
  await reader.refresh([one, two])
  now = 120_000
  calls.length = 0
  await reader.refresh([one], { unfolded: true })
  assert.deepEqual(asked(calls), ['pr view 1'])
  // the panel asks again for an unfolded card with each read of the list: a minute apart at most
  now = 150_000
  calls.length = 0
  await reader.refresh([one], { unfolded: true })
  assert.equal(calls.length, 0)
  // a card's read keeps every other pull request's last read
  assert.equal(open(reader.lastRead(two))?.state, 'measured')
})

test('a pull request no item links any more is forgotten', async () => {
  const { gh } = fakeGh({ runs: completed })
  const reader = qualityReader(gh, 600_000, () => 0)
  await reader.refresh([one, two])
  assert.equal(await reader.refresh([two]), true)
  assert.equal(reader.lastRead(one), undefined)
})

test('two refreshes at once share one read', async () => {
  const { gh, calls } = fakeGh({ runs: completed })
  const reader = qualityReader(gh, 600_000, () => 0)
  await Promise.all([reader.refresh([one]), reader.refresh([one]), reader.refresh([one], { unfolded: true })])
  assert.equal(calls.filter((args) => args[1] === 'view').length, 1)
})

test('a pull request whose read failed is read again within minutes, not on its whole clock', async () => {
  let now = 0
  let down = true
  const { gh: online, calls } = fakeGh({ runs: completed })
  const gh = async (args: string[]) => {
    if (down) {
      calls.push(args)
      throw new Error('error connecting to api.github.com')
    }
    return online(args)
  }
  const reader = qualityReader(gh, 600_000, () => now)
  await reader.refresh([one])
  assert.equal(open(reader.lastRead(one))?.state, 'failed')
  down = false
  now = 120_000
  calls.length = 0
  await reader.refresh([one])
  assert.equal(calls.length, 0)
  now = 180_000
  assert.equal(await reader.refresh([one]), true)
  assert.equal(open(reader.lastRead(one))?.state, 'measured')
})

const mergeView = (fields: Record<string, unknown> = {}) => ({
  headRefOid: HEAD,
  isDraft: false,
  state: 'OPEN',
  statusCheckRollup: [checkRun('test', 'COMPLETED', 'SUCCESS')],
  baseRefName: 'main',
  mergeable: 'MERGEABLE',
  reviewDecision: 'APPROVED',
  ...fields
})

test('the same read of the pull request says what GitHub says of merging it', async () => {
  const { gh, calls } = fakeGh({ view: mergeView(), runs: completed })
  const quality = await readOpen(gh, PR, new Map())
  assert.deepEqual(quality?.merge, { base: 'main', head: HEAD, mergeable: 'MERGEABLE', changesRequested: false })
  assert.equal(calls.filter((args) => args[0] === 'pr').length, 1)
  const asked = await readOpen(
    fakeGh({ view: mergeView({ mergeable: 'CONFLICTING', reviewDecision: 'CHANGES_REQUESTED' }), runs: completed }).gh,
    PR,
    new Map()
  )
  assert.deepEqual(asked?.merge, { base: 'main', head: HEAD, mergeable: 'CONFLICTING', changesRequested: true })
})

test('a mergeable state GitHub has not worked out, or one the panel does not know, is unknown', async () => {
  for (const mergeable of ['UNKNOWN', 'SOMETHING_NEW', undefined]) {
    const quality = await readOpen(fakeGh({ view: mergeView({ mergeable }), runs: completed }).gh, PR, new Map())
    assert.equal(quality?.merge?.mergeable, 'UNKNOWN', String(mergeable))
  }
})

test('a pull request read without its base says nothing of merging it', async () => {
  const quality = await readOpen(
    fakeGh({ view: mergeView({ baseRefName: undefined }), runs: completed }).gh,
    PR,
    new Map()
  )
  assert.equal(quality?.merge, undefined)
})

test('a repo with no factory-quality workflow has no quality measured, and its pull request can be ready to merge', async () => {
  // gh's own words when the repo has no workflow by that name
  const runs = new Error('could not find any workflows named factory-quality')
  const quality = await readOpen(fakeGh({ view: mergeView({ statusCheckRollup: [] }), runs }).gh, PR, new Map())
  assert.deepEqual(quality, {
    ...PR,
    state: 'none',
    checks: [],
    merge: { base: 'main', head: HEAD, mergeable: 'MERGEABLE', changesRequested: false }
  })
  assert.equal(notReady(quality!), null)
})

test('a quality read that fails once the pull request was read keeps its checks and what GitHub says of merging it', async () => {
  const down = new Error('HTTP 502: Bad Gateway')
  for (const answers of [{ runs: down }, { runs: completed, download: down }]) {
    const quality = await readOpen(fakeGh({ view: mergeView(), ...answers }).gh, PR, new Map())
    assert.deepEqual(quality, {
      ...PR,
      state: 'failed',
      reason: 'HTTP 502: Bad Gateway',
      checks: [{ name: 'test', state: 'pass' }],
      merge: { base: 'main', head: HEAD, mergeable: 'MERGEABLE', changesRequested: false }
    })
    assert.equal(notReady(quality!), null)
  }
})

test('a draft and a head already measured still carry what GitHub says of merging now', async () => {
  const draft = await readOpen(fakeGh({ view: mergeView({ isDraft: true }) }).gh, PR, new Map())
  assert.equal(draft?.state, 'draft')
  assert.equal(draft?.merge?.base, 'main')
  const measured = new Map<string, PrQuality>()
  await readOpen(fakeGh({ view: mergeView({ mergeable: 'UNKNOWN' }), runs: completed }).gh, PR, measured)
  const again = fakeGh({ view: mergeView({ reviewDecision: 'CHANGES_REQUESTED' }), runs: completed })
  const later = await readOpen(again.gh, PR, measured)
  assert.deepEqual(later?.merge, { base: 'main', head: HEAD, mergeable: 'MERGEABLE', changesRequested: true })
  assert.equal(again.calls.length, 1)
})

test('a pull request read again on purpose, once merged from the card, is read on the next refresh', async () => {
  let view: Record<string, unknown> = { headRefOid: HEAD, isDraft: false, state: 'OPEN' }
  const calls: string[][] = []
  const gh = async (args: string[]) => {
    calls.push(args)
    return JSON.stringify(args[0] === 'pr' ? view : [])
  }
  const reader = qualityReader(gh, 600_000, () => 0)
  await reader.refresh([PR])
  assert.equal(open(reader.lastRead(PR))?.state, 'none')
  view = { ...view, state: 'MERGED' }
  reader.readAgain({ repo: 'Example/Garden-App', number: 42 })
  calls.length = 0
  assert.equal(await reader.refresh([PR]), true)
  assert.equal(reader.lastRead(PR), 'merged')
  assert.equal(calls.length, 1)
})

test('one asked for again while its read is under way is read once more: that read may be older than the change', async () => {
  let calls = 0
  let answer = () => {}
  const gh = async () => {
    calls++
    if (calls === 1) await new Promise<void>((resolve) => (answer = resolve))
    return JSON.stringify(mergeView({ isDraft: calls > 1 }))
  }
  const reader = qualityReader(gh, 10 * 60_000)
  const pr = { repo: 'example/garden-app', number: 42, mergeOnly: true as const }
  const first = reader.refresh([pr])
  while (!calls) await new Promise((resolve) => setTimeout(resolve, 1))
  reader.readAgain(pr)
  answer()
  await first
  await reader.refresh([pr])
  assert.equal(calls, 2)
  assert.equal((reader.lastRead(pr) as PrQuality).state, 'draft')
  await reader.refresh([pr])
  assert.equal(calls, 2)
})

test('a read is of now until one is asked for again, and the one that follows is told of even when it says the same', async () => {
  let told = 0
  let answer = () => {}
  let calls = 0
  const gh = async () => {
    calls++
    if (calls === 2) await new Promise<void>((resolve) => (answer = resolve))
    return JSON.stringify(mergeView())
  }
  const reader = qualityReader(gh, 10 * 60_000, Date.now, { onRead: () => told++ })
  const pr = { repo: 'example/garden-app', number: 42, mergeOnly: true as const }
  assert.equal(reader.readNow(pr), undefined)
  await reader.refresh([pr])
  assert.deepEqual([told, reader.readNow(pr)], [1, reader.lastRead(pr)])
  reader.readAgain(pr)
  assert.equal(reader.readNow(pr), undefined)
  // asked for again while that read is under way: the refresh is over once a read begun since is in
  const under = reader.refresh([pr])
  while (calls < 2) await new Promise((resolve) => setTimeout(resolve, 1))
  reader.readAgain(pr)
  const since = reader.refresh([pr], { unfolded: true })
  answer()
  await under
  await since
  assert.equal(calls, 3)
  assert.ok(told >= 2)
  assert.ok(reader.readNow(pr))
})

test('one read closed is asked about once more when its item moves on: it may have been opened again', async () => {
  const states = ['CLOSED', 'OPEN']
  let calls = 0
  const reader = qualityReader(async () => JSON.stringify(mergeView({ state: states[calls++] })), 10 * 60_000)
  const pr = { repo: 'example/garden-app', number: 42, mergeOnly: true as const }
  await reader.refresh([pr])
  await reader.refresh([pr])
  assert.deepEqual([calls, reader.lastRead(pr)], [1, 'closed'])
  reader.readAgain(pr)
  await reader.refresh([pr])
  assert.deepEqual([calls, (reader.lastRead(pr) as PrQuality).state], [2, 'none'])
})

test('outside the code health repos only the pull request is read: one call, no run and no quality', async () => {
  const { gh, calls } = fakeGh({ view: mergeView() })
  assert.deepEqual(await readOpen(gh, { ...PR, mergeOnly: true }, new Map()), {
    ...PR,
    mergeOnly: true,
    state: 'none',
    checks: [{ name: 'test', state: 'pass' }],
    merge: { base: 'main', head: HEAD, mergeable: 'MERGEABLE', changesRequested: false }
  })
  assert.equal(calls.length, 1)
})

test('a repo added to the code health repos has its pull requests read again at once', async () => {
  const { gh, calls } = fakeGh({ view: mergeView(), runs: completed })
  const reader = qualityReader(gh, 600_000, () => 0)
  await reader.refresh([{ ...PR, mergeOnly: true }])
  assert.equal(calls.length, 1)
  await reader.refresh([PR])
  assert.equal(open(reader.lastRead(PR))?.state, 'measured')
})

test('GitHub still working out a merge is asked again within seconds, a few times, and says it is checking', async () => {
  const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
  for (const [settlesAt, asks] of [
    [3, 3],
    [99, 4]
  ] as const) {
    let calls = 0
    let heard = 0
    const gh = async () => JSON.stringify(mergeView({ mergeable: ++calls < settlesAt ? 'UNKNOWN' : 'MERGEABLE' }))
    const reader = qualityReader(gh, 600_000, () => 0, { onRead: () => heard++, askAgainMs: [10, 10, 10] })
    await reader.refresh([{ ...PR, mergeOnly: true }])
    assert.equal(notReady(open(reader.lastRead(PR))!), 'checking')
    // the timers of the reader never keep a process open, so this waits with one of its own
    await pause(120)
    assert.equal(calls, asks)
    assert.equal(notReady(open(reader.lastRead(PR))!), settlesAt === 99 ? 'unknown' : null)
    assert.equal(heard, 2, 'told when it starts and when it is over')
  }
})

test('one read closed is asked about again once its card is opened, at most once a minute, with its item as it was', async () => {
  const states = ['CLOSED', 'CLOSED', 'OPEN']
  let calls = 0
  let now = 0
  const reader = qualityReader(
    async () => JSON.stringify(mergeView({ state: states[calls++] })),
    10 * 60_000,
    () => now
  )
  const pr = { repo: 'example/garden-app', number: 42, mergeOnly: true as const }
  await reader.refresh([pr])
  now = 10 * 60 * 60_000
  await reader.refresh([pr])
  assert.equal(calls, 1, 'the list does not ask')
  await reader.refresh([pr], { unfolded: true })
  await reader.refresh([pr], { unfolded: true })
  assert.deepEqual([calls, reader.lastRead(pr)], [2, 'closed'])
  now += 60_000
  assert.equal(await reader.refresh([pr], { unfolded: true }), true)
  assert.deepEqual([calls, (reader.lastRead(pr) as PrQuality).state], [3, 'none'])
})

test('what is to be read first goes ahead of the list, also of one being read, and is kept by the lists asked before it', async () => {
  const { gh, calls } = fakeGh({ view: { headRefOid: HEAD, isDraft: false, state: 'OPEN' } })
  const reader = qualityReader(gh, 600_000, () => 0)
  const prs = [1, 2, 3, 4].map((number) => ({ repo: PR.repo, number, mergeOnly: true as const }))
  const [a, b, c, d] = prs as [(typeof prs)[0], (typeof prs)[0], (typeof prs)[0], (typeof prs)[0]]
  const before = [reader.refresh([a, b, c]), reader.refresh([a, b, c])]
  await reader.refresh([a, b, c, d], { first: [d] })
  await Promise.all(before)
  assert.equal(calls.length, 4)
  const order = asked(calls)
  assert.ok(order.indexOf('pr view 4') <= 1, order.join(', '))
  assert.equal(open(reader.lastRead(d))?.state, 'none')
})

test('of those to be read again the ones to be read first go first, also after a read of them failed', async () => {
  let now = 0
  let away = true
  const calls: number[] = []
  const [a, b, c] = [1, 2, 3].map((number) => ({ repo: PR.repo, number, mergeOnly: true as const }))
  const reader = qualityReader(
    async (args) => {
      calls.push(Number(args[2]))
      if (away) throw new Error('offline')
      return JSON.stringify({ headRefOid: HEAD, isDraft: false, state: 'OPEN' })
    },
    600_000,
    () => now
  )
  await reader.refresh([a!, b!, c!], { first: [c!] })
  away = false
  now = 5 * 60_000
  await reader.refresh([a!, b!, c!], { first: [c!] })
  assert.deepEqual(calls, [3, 1, 2, 3, 1, 2])
})

test('however many of those to be read first hang, the others are read, and those first are tried again', async () => {
  let now = 0
  const pr = (number: number) => ({ repo: PR.repo, number, mergeOnly: true as const })
  const first = Array.from({ length: 12 }, (_, at) => pr(at + 1))
  const others = Array.from({ length: 6 }, (_, at) => pr(at + 21))
  const prs = [...others, ...first]
  const calls: number[] = []
  let refreshed = 0
  const reader = qualityReader(
    async (args) => {
      const number = Number(args[2])
      calls.push(number)
      // each hangs for as long as a call may take; the bots are read every 45 seconds meanwhile
      now += number < 20 ? 20_000 : 1_000
      while (now - refreshed >= 45_000 && now < 20 * 60_000) {
        refreshed += 45_000
        void reader.refresh(prs, { first })
      }
      if (number < 20) throw new Error('timed out')
      return JSON.stringify({ headRefOid: HEAD, isDraft: false, state: 'OPEN' })
    },
    600_000,
    () => now
  )
  await reader.refresh(prs, { first })
  assert.deepEqual(
    calls.slice(0, 12),
    first.map(({ number }) => number),
    'those first are'
  )
  const thirdTry = calls.findIndex((number, at) => calls.slice(0, at).filter((one) => one === number).length === 2)
  const before = calls.slice(0, thirdTry < 0 ? undefined : thirdTry)
  for (const { number } of others)
    assert.ok(before.includes(number), `${number} is read before any is tried a third time`)
  await reader.refresh(prs, { first })
  assert.ok(calls.filter((number) => number === 1).length > 1, 'and the first again')
})

test('one to be read first stands once in the list: a hanging one is not tried twice before the others', async () => {
  let now = 0
  const pr = (number: number) => ({ repo: PR.repo, number, mergeOnly: true as const })
  const first = Array.from({ length: 10 }, (_, at) => pr(at + 1))
  const other = pr(21)
  const calls: number[] = []
  const reader = qualityReader(
    async (args) => {
      calls.push(Number(args[2]))
      if (Number(args[2]) === 21) return JSON.stringify({ headRefOid: HEAD, isDraft: false, state: 'OPEN' })
      // each hangs for as long as a call may take: the first is due again before the tenth is over
      now += 20_000
      throw new Error('timed out')
    },
    600_000,
    () => now
  )
  await reader.refresh([...first, other], { first })
  assert.deepEqual(calls.slice(10), [21])
  // those that hang are tried again with the next list, each once
  await reader.refresh([...first, other], { first })
  assert.deepEqual(
    calls.slice(11),
    first.map(({ number }) => number)
  )
})

test('a known one asked about anew goes ahead of a list being read', async () => {
  let now = 0
  const pr = (number: number) => ({ repo: PR.repo, number, mergeOnly: true as const })
  const prs = [1, 2, 3, 4].map(pr)
  const calls: number[] = []
  const reader = qualityReader(
    async (args) => {
      calls.push(Number(args[2]))
      return JSON.stringify({ headRefOid: HEAD, isDraft: false, state: 'OPEN' })
    },
    600_000,
    () => now
  )
  await reader.refresh(prs)
  now = 600_000
  const pass = reader.refresh(prs)
  reader.readAgain(prs[3]!)
  await reader.refresh(prs, { first: [prs[3]!] })
  await pass
  assert.ok(calls.slice(4).indexOf(4) <= 1, calls.join())
})
