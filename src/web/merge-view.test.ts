import { assert, test } from 'orca/testing'
import '../test-fixtures'
import { draw, findAll, textOf, withClass, type Drawn } from './drawn'
import { closeConfirms, MergeButtons, nextMerge, requestMerge, type MergeEntry } from './merge-view'
import type { MergeablePr } from '../merge'
import type { PrQuality } from '../protocol'

const PR: MergeablePr = {
  repo: 'example/garden-app',
  number: 42,
  url: 'https://github.com/example/garden-app/pull/42',
  title: 'Seed tray',
  base: 'main',
  head: 'a1b2c3d',
  passed: true
}
const OTHER: MergeablePr = {
  repo: 'example/seed-api',
  number: 7,
  url: 'https://github.com/example/seed-api/pull/7',
  title: null,
  base: 'trunk',
  head: 'b2c3d4e',
  passed: false
}

function drawn(ready: MergeablePr[], merges: MergeEntry[] = []) {
  const asked: string[] = []
  const nodes = draw(
    MergeButtons({
      title: 'Garden planner',
      ready,
      merges,
      onAsk: (pr) => asked.push(`ask ${pr.repo}#${pr.number}`),
      onConfirm: (pr) => asked.push(`confirm ${pr.repo}#${pr.number}`),
      onCancel: (pr) => asked.push(`cancel ${pr.repo}#${pr.number}`),
      onLook: (pr) => asked.push(`look ${pr.repo}#${pr.number}`)
    })
  )
  const buttons = findAll(nodes, (node) => node.type === 'button')
  const press = (label: string) => {
    const button = buttons.find((one) => textOf([one]).trim() === label)
    assert.ok(button, `no button ${label} in ${buttons.map((one) => textOf([one]).trim()).join(', ')}`)
    ;(button!.props.onClick as () => void)()
  }
  return { nodes, buttons, asked, press, text: textOf(nodes).replace(/\s+/g, ' ').trim() }
}

test('a card with no pull request ready to merge, and none merged here, shows no Merge', () => {
  assert.deepEqual(drawn([]).nodes, [])
})

test('each ready pull request has its own Merge button naming its repo and number, which only asks to confirm', () => {
  const { buttons, press, asked } = drawn([PR, OTHER])
  assert.deepEqual(
    buttons.map((one) => textOf([one]).trim()),
    ['Fusionner example/garden-app#42', 'Fusionner example/seed-api#7']
  )
  press('Fusionner example/seed-api#7')
  assert.deepEqual(asked, ['ask example/seed-api#7'])
})

test('confirming asks in one line, naming the base, and only its own button merges', () => {
  const { text, buttons, press, asked } = drawn([PR, OTHER], [{ pr: PR, asks: [null], state: 'confirming' }])
  assert.match(text, /Fusionner example\/garden-app#42 dans main \?/)
  assert.deepEqual(
    buttons.map((one) => textOf([one]).trim()),
    ['Fusionner', 'Annuler', 'Fusionner example/seed-api#7']
  )
  press('Annuler')
  press('Fusionner')
  assert.deepEqual(asked, ['cancel example/garden-app#42', 'confirm example/garden-app#42'])
})

test('a pull request no longer ready drops its confirm: nothing can merge it', () => {
  assert.deepEqual(drawn([], [{ pr: PR, asks: [null], state: 'confirming' }]).nodes, [])
})

test('a confirm names and sends what was pressed, not what the pull request became since', () => {
  const asked: MergeablePr[] = []
  const nodes = draw(
    MergeButtons({
      title: 'Garden planner',
      ready: [{ ...PR, base: 'release', head: 'ffff999' }],
      merges: [{ pr: PR, asks: [null], state: 'confirming' }],
      onAsk: () => undefined,
      onConfirm: (pr) => asked.push(pr),
      onCancel: () => undefined,
      onLook: () => undefined
    })
  )
  assert.match(textOf(nodes).replace(/\s+/g, ' '), /dans main \?/)
  const [yes] = findAll(nodes, (node) => node.type === 'button')
  ;(yes!.props.onClick as () => void)()
  assert.deepEqual(asked, [PR])
})

test('one that changed since the press says so, with no Merge, and offers to look again', () => {
  const state = { changed: 'Elle a de nouveaux commits.' }
  for (const ready of [[PR], []]) {
    const { text, buttons, press, asked } = drawn(ready, [{ pr: PR, asks: [null], state }])
    assert.match(text, /example\/garden-app#42 a changé .* Elle a de nouveaux commits\./)
    assert.equal(buttons.length, 1)
    press('Regarder à nouveau')
    assert.deepEqual(asked, ['look example/garden-app#42'])
  }
})

test('an open confirm closes when the last commit or the base changes, saying why, or when it is no longer ready', () => {
  const read = (merge: object = {}, fields: object = {}): PrQuality[] => [
    {
      repo: PR.repo,
      number: PR.number,
      state: 'none',
      checks: [],
      merge: { base: 'main', head: 'a1b2c3d', mergeable: 'MERGEABLE', changesRequested: false, ...merge },
      ...fields
    } as PrQuality
  ]
  const open = { 'example/garden-app#42': { pr: PR, asks: [null], state: 'confirming' as const } }
  const after = (qualities: PrQuality[], ready = [PR]) =>
    closeConfirms(open, qualities, ready, [null])['example/garden-app#42']?.state
  assert.equal(closeConfirms(open, read(), [PR], [null]), open, 'nothing changed')
  assert.deepEqual(after(read({ head: 'ffff999' })), { changed: 'Elle a de nouveaux commits.' })
  assert.deepEqual(after(read({ base: 'release' })), {
    changed: 'Elle serait maintenant fusionnée dans release, et non dans main.'
  })
  // the new commit's checks run: it is not ready, and still says what changed
  assert.deepEqual(after(read({ head: 'ffff999' }, { checks: [{ name: 'test', state: 'running' }] })), {
    changed: 'Elle a de nouveaux commits.'
  })
  // the same commit, not ready any more: the card's own line says why
  assert.equal(after(read({ changesRequested: true }), []), undefined)
  // its bot took its word back, or asks something else: GitHub alone keeps no confirm open
  assert.equal(after(read(), []), undefined)
  // another question, by the board or by its card alone: the press was not on that one, whatever else changed
  const pressed = { 'example/garden-app#42': { pr: PR, asks: ['q1', 'q1'], state: 'confirming' as const } }
  assert.equal(closeConfirms(pressed, read(), [PR], ['q1', 'q1']), pressed)
  for (const asking of [
    ['q2', 'q1'],
    ['q1', 'q2'],
    ['q2', 'q2']
  ])
    assert.deepEqual(closeConfirms(pressed, read({ head: 'ffff999' }), [PR], asking), {})
  // pressed on the question the card knew first: the board catching up changes nothing
  const ahead = { 'example/garden-app#42': { pr: PR, asks: ['q1', 'q2'], state: 'confirming' as const } }
  assert.equal(closeConfirms(ahead, read(), [PR], ['q2', 'q2']), ahead)
  // only an open confirm: a merge under way is the worker's to refuse
  const merging = { 'example/garden-app#42': { ...open['example/garden-app#42'], state: 'merging' as const } }
  assert.equal(closeConfirms(merging, read({ head: 'ffff999' }), [], ['q2']), merging)
})

test('while it merges the card says so, with nothing to press', () => {
  const { text, buttons } = drawn([PR], [{ pr: PR, asks: [null], state: 'merging' }])
  assert.match(text, /Fusion de example\/garden-app#42…/)
  assert.equal(buttons.length, 0)
})

test('a merge says merged, even once the pull request is no longer offered, and when its bot was not told', () => {
  const merged = drawn([], [{ pr: PR, asks: [null], state: { merged: true, note: null } }])
  assert.equal(merged.text, 'example/garden-app#42 fusionnée')
  assert.equal(merged.buttons.length, 0)
  const untold = drawn(
    [],
    [{ pr: PR, asks: [null], state: { merged: true, note: "Seed Keeper n'a pas été prévenu : bot not found" } }]
  )
  assert.match(untold.text, /fusionnée Seed Keeper n'a pas été prévenu : bot not found/)
})

test('a merge refused shows the exact error gh gave, and Merge again while the pull request is ready', () => {
  const error = 'X Pull request example/garden-app#42 is not mergeable: the base branch policy prohibits the merge.'
  const refused = drawn([PR], [{ pr: PR, asks: [null], state: { error } }])
  const [alert] = findAll(refused.nodes, (node: Drawn) => node.props.role === 'alert')
  assert.equal(textOf([alert!]).replace(/\s+/g, ' ').trim(), `example/garden-app#42 non fusionnée : ${error}`)
  assert.deepEqual(
    refused.buttons.map((one) => textOf([one]).trim()),
    ['Fusionner example/garden-app#42']
  )
  // no longer ready: the error stays, the button does not
  assert.equal(drawn([], [{ pr: PR, asks: [null], state: { error } }]).buttons.length, 0)
  assert.equal(
    findAll(drawn([], [{ pr: PR, asks: [null], state: { error } }]).nodes, withClass('merge-error')).length,
    1
  )
})

test('the confirmed merge asks the worker for that pull request of that item, and reads its answer', async () => {
  const sent: unknown[] = []
  const answer = (output: unknown) => async (input: unknown) => {
    sent.push(input)
    return output as never
  }
  const item = { number: 7, bot: 'Seed Keeper', server: 'NAS' }
  assert.deepEqual(await requestMerge(answer({ merged: true, told: true, answered: true }), item, PR, 'q1'), {
    state: { merged: true, note: null },
    answered: true
  })
  assert.deepEqual(sent, [
    {
      number: 7,
      bot: 'Seed Keeper',
      server: 'NAS',
      asked: 'q1',
      repo: 'example/garden-app',
      pr: 42,
      head: 'a1b2c3d',
      base: 'main'
    }
  ])
  assert.deepEqual(
    await requestMerge(answer({ merged: true, told: false, answered: false, reason: 'bot not found' }), item, PR, 'q1'),
    {
      state: { merged: true, note: "Seed Keeper n'a pas été prévenu : bot not found" },
      answered: false
    }
  )
  assert.deepEqual(await requestMerge(answer({ merged: false, reason: 'HTTP 502' }), item, PR, 'q1'), {
    state: { error: 'HTTP 502' },
    answered: false
  })
  const changed = answer({ merged: false, changed: true, reason: 'Elle a de nouveaux commits.' })
  assert.deepEqual(await requestMerge(changed, item, PR, 'q1'), {
    state: { changed: 'Elle a de nouveaux commits.' },
    answered: false
  })
  const failing = async () => {
    throw new Error('request timed out')
  }
  assert.deepEqual(await requestMerge(failing, item, PR, 'q1'), {
    state: { error: 'request timed out' },
    answered: false
  })
})

test('only a confirm the card shows merges: a press asks, cancel takes the ask back, a stray confirm does nothing', () => {
  assert.equal(nextMerge(undefined, 'ask'), 'confirming')
  assert.equal(nextMerge({ error: 'HTTP 502' }, 'ask'), 'confirming')
  assert.equal(nextMerge('confirming', 'cancel'), null)
  assert.equal(nextMerge('confirming', 'confirm'), 'merging')
  assert.equal(nextMerge({ changed: 'new commits' }, 'look'), null)
  assert.equal(nextMerge({ changed: 'new commits' }, 'ask'), undefined)
  for (const state of [
    undefined,
    'merging',
    { changed: 'new commits' },
    { error: 'HTTP 502' },
    { merged: true, note: null }
  ] as const)
    assert.equal(nextMerge(state, 'confirm'), undefined, JSON.stringify(state))
})
