import { assert, test } from 'orca/testing'
import '../test-fixtures'
import { draw, findAll, textOf, withClass, type Drawn } from './drawn'
import { MergeButtons, nextMerge, requestMerge, type MergeEntry } from './merge-view'
import type { MergeablePr } from '../merge'

const PR: MergeablePr = {
  repo: 'example/garden-app',
  number: 42,
  url: 'https://github.com/example/garden-app/pull/42',
  title: 'Seed tray',
  base: 'main',
  passed: true
}
const OTHER: MergeablePr = {
  repo: 'example/seed-api',
  number: 7,
  url: 'https://github.com/example/seed-api/pull/7',
  title: null,
  base: 'trunk',
  passed: false
}

function drawn(ready: MergeablePr[], merges: MergeEntry[] = []) {
  const asked: string[] = []
  const nodes = draw(
    MergeButtons({
      ready,
      merges,
      onAsk: (pr) => asked.push(`ask ${pr.repo}#${pr.number}`),
      onConfirm: (pr) => asked.push(`confirm ${pr.repo}#${pr.number}`),
      onCancel: (pr) => asked.push(`cancel ${pr.repo}#${pr.number}`)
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
  const { text, buttons, press, asked } = drawn([PR, OTHER], [{ pr: PR, question: null, state: 'confirming' }])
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
  assert.deepEqual(drawn([], [{ pr: PR, question: null, state: 'confirming' }]).nodes, [])
})

test('while it merges the card says so, with nothing to press', () => {
  const { text, buttons } = drawn([PR], [{ pr: PR, question: null, state: 'merging' }])
  assert.match(text, /Fusion de example\/garden-app#42…/)
  assert.equal(buttons.length, 0)
})

test('a merge says merged, even once the pull request is no longer offered, and when its bot was not told', () => {
  const merged = drawn([], [{ pr: PR, question: null, state: { merged: true, note: null } }])
  assert.equal(merged.text, 'example/garden-app#42 fusionnée')
  assert.equal(merged.buttons.length, 0)
  const untold = drawn(
    [],
    [{ pr: PR, question: null, state: { merged: true, note: "Seed Keeper n'a pas été prévenu : bot not found" } }]
  )
  assert.match(untold.text, /fusionnée Seed Keeper n'a pas été prévenu : bot not found/)
})

test('a merge refused shows the exact error gh gave, and Merge again while the pull request is ready', () => {
  const error = 'X Pull request example/garden-app#42 is not mergeable: the base branch policy prohibits the merge.'
  const refused = drawn([PR], [{ pr: PR, question: null, state: { error } }])
  const [alert] = findAll(refused.nodes, (node: Drawn) => node.props.role === 'alert')
  assert.equal(textOf([alert!]).replace(/\s+/g, ' ').trim(), `example/garden-app#42 non fusionnée : ${error}`)
  assert.deepEqual(
    refused.buttons.map((one) => textOf([one]).trim()),
    ['Fusionner example/garden-app#42']
  )
  // no longer ready: the error stays, the button does not
  assert.equal(drawn([], [{ pr: PR, question: null, state: { error } }]).buttons.length, 0)
  assert.equal(
    findAll(drawn([], [{ pr: PR, question: null, state: { error } }]).nodes, withClass('merge-error')).length,
    1
  )
})

test('the confirmed merge asks the worker for that pull request of that item, and reads its answer', async () => {
  const sent: unknown[] = []
  const answer = (output: unknown) => async (input: unknown) => {
    sent.push(input)
    return output as never
  }
  const item = { number: 7, bot: 'Seed Keeper' }
  assert.deepEqual(await requestMerge(answer({ merged: true, told: true, answered: true }), item, PR), {
    state: { merged: true, note: null },
    answered: true
  })
  assert.deepEqual(sent, [{ number: 7, bot: 'Seed Keeper', repo: 'example/garden-app', pr: 42 }])
  assert.deepEqual(
    await requestMerge(answer({ merged: true, told: false, answered: false, reason: 'bot not found' }), item, PR),
    {
      state: { merged: true, note: "Seed Keeper n'a pas été prévenu : bot not found" },
      answered: false
    }
  )
  assert.deepEqual(await requestMerge(answer({ merged: false, reason: 'HTTP 502' }), item, PR), {
    state: { error: 'HTTP 502' },
    answered: false
  })
  const failing = async () => {
    throw new Error('request timed out')
  }
  assert.deepEqual(await requestMerge(failing, item, PR), { state: { error: 'request timed out' }, answered: false })
})

test('only a confirm the card shows merges: a press asks, cancel takes the ask back, a stray confirm does nothing', () => {
  assert.equal(nextMerge(undefined, 'ask'), 'confirming')
  assert.equal(nextMerge({ error: 'HTTP 502' }, 'ask'), 'confirming')
  assert.equal(nextMerge('confirming', 'cancel'), null)
  assert.equal(nextMerge('confirming', 'confirm'), 'merging')
  for (const state of [undefined, 'merging', { error: 'HTTP 502' }, { merged: true, note: null }] as const)
    assert.equal(nextMerge(state, 'confirm'), undefined, JSON.stringify(state))
})
