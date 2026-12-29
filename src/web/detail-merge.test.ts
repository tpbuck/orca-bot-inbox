import { assert, test } from 'orca/testing'
import { parseBrief } from '../brief'
import { item } from '../test-fixtures'
import type { BotItem, ItemDetail, PrQuality } from '../protocol'
import { Detail } from './card-view'
import type { MergeEntry } from './merge-view'
import { mounted, type MountedNode } from './mounted'

const pr = (number: number) => ({
  repo: 'example/garden-app',
  number,
  url: `https://github.com/example/garden-app/pull/${number}`,
  title: `Seed tray ${number}`,
  state: 'open' as const,
  checks: 'success' as const
})
const ready = (number: number): PrQuality => ({
  repo: 'example/garden-app',
  number,
  state: 'none',
  checks: [],
  merge: { base: 'main', head: 'a1b2c3d', mergeable: 'MERGEABLE', changesRequested: false }
})
const ASK = {
  question: 'Merge the seed trays?',
  replies: [
    { label: 'Yes, merge', recommended: true },
    { label: 'Wait', recommended: false }
  ]
}
const BRIEF = parseBrief(`## Your decision
Scope: Garden app

Merge the seed trays?

## Risk
**Low**
- Undo: revert it.

## The situation
Seeds dry out.

## Evidence and links
- The tray log.`)!

/** The unfolded card of an item with ready pull requests: what it draws, and what each press asked for. */
function card(
  fields: { detail?: Partial<ItemDetail>; item?: Partial<BotItem>; prs?: number[]; merges?: MergeEntry[] },
  check: (root: MountedNode, asked: string[]) => void
) {
  const asked: string[] = []
  const prs = fields.prs ?? [42]
  const detail: ItemDetail = {
    questionId: 'q7',
    decisions: [ASK],
    moreDecisions: 0,
    explanation: null,
    description: 'Trays for the spring.',
    history: [],
    brief: null,
    pictures: [],
    ...fields.detail
  }
  mounted(
    Detail,
    {
      item: item({ number: 7, prs: prs.map(pr), ...fields.item }),
      room: null,
      state: { status: 'ready', detail },
      openNote: null,
      quick: undefined,
      answers: undefined,
      onAnswer: (answers: { reply: string }[]) => asked.push(`answer ${answers.map((one) => one.reply).join()}`),
      onUndo: () => asked.push('undo'),
      draft: undefined,
      onDraft: () => undefined,
      evidence: { beside: false, open: false, why: true, onToggle: () => undefined },
      onSnooze: () => undefined,
      onOpenChat: () => undefined,
      colors: {},
      quality: prs.map(ready),
      merge: {
        entries: fields.merges ?? [],
        onStep: (one: { number: number }, step: string) => asked.push(`${step} #${one.number}`)
      }
    },
    (root) => check(root, asked)
  )
}

/** The classes of the elements right inside the decision box, in the order they are read. */
const inBox = (root: MountedNode) =>
  root
    .all('.decision')[0]!
    .childNodes.filter((node) => node.nodeType === 1)
    .map((node) => node.attributes.class?.split(' ')[0])

test('Merge comes first in the card, before the question that waits for it, and nowhere else', () => {
  card({ detail: { brief: BRIEF } }, (root) => {
    assert.equal(root.all('.merge').length, 1)
    assert.deepEqual(inBox(root), ['who', 'merge', 'ask-block'])
  })
})

test('the merge is the one green press while a reply only reports it; a question about something else keeps its own', () => {
  const report = { question: 'Is it in?', replies: [{ label: 'I merged it', recommended: true }] }
  card({ detail: { decisions: [report] } }, (root) => assert.equal(root.all('.reply.recommended').length, 0))
  card({ prs: [], detail: { decisions: [report] } }, (root) => assert.equal(root.all('.reply.recommended').length, 1))
  const colour = { question: 'Which colour?', replies: [{ label: 'Green', recommended: true }] }
  card({ detail: { decisions: [colour] } }, (root) => assert.equal(root.all('.reply.recommended').length, 1))
})

test('on a card that asks nothing, Merge comes first, right under who it is from', () => {
  card({ detail: { decisions: [] }, item: { status: 'waiting', waitsOn: 'The next tray' } }, (root) => {
    assert.equal(root.all('.merge').length, 1)
    assert.deepEqual(inBox(root).slice(0, 3), ['who', 'merge', 'q'])
  })
})

test('the confirm, the merging, the merged and the error lines take the place of the button', () => {
  const merge = { ...pr(42), base: 'main', passed: true }
  for (const [state, shown] of [
    ['confirming', '.merge-confirm'],
    ['merging', '.muted'],
    [{ merged: true, note: null }, '.merge-done'],
    [{ error: 'HTTP 502' }, '.merge-error']
  ] as const)
    card({ merges: [{ pr: merge, question: null, state }] }, (root) => {
      const [box] = root.all('.decision')
      assert.equal(root.all('.merge').length, 1)
      assert.equal(box!.all('.merge')[0]?.all(shown).length, 1, shown)
    })
})

test('pressing Merge, its confirm or its Cancel never sends a reply, and picking a reply never merges', () => {
  card({}, (root, asked) => {
    root.all('.merge-button')[0]!.press()
    assert.deepEqual(asked, ['ask #42'])
  })
  card(
    { merges: [{ pr: { ...pr(42), base: 'main', passed: true }, question: null, state: 'confirming' }] },
    (root, asked) => {
      for (const button of root.all('.merge')[0]!.all('button')) button.press()
      assert.deepEqual(asked, ['confirm #42', 'cancel #42'])
    }
  )
  card({}, (root, asked) => {
    root.all('.reply')[0]!.press()
    assert.deepEqual(asked, ['answer Yes, merge'])
  })
})

test('each ready pull request of the card has its own button, naming it', () => {
  card({ prs: [42, 43] }, (root) => {
    assert.deepEqual(
      root.all('.merge-button').map((button) => button.text.trim()),
      ['Fusionner example/garden-app#42', 'Fusionner example/garden-app#43']
    )
  })
})

test('a merge made here stays said on the card once the panel forgot the press', () => {
  card({ prs: [], item: { merged: ['example/garden-app#42'] } }, (root) => {
    assert.equal(root.all('.merge-done')[0]!.text.trim(), 'example/garden-app#42 fusionnée')
  })
  // said once while the panel still remembers it
  const done = {
    pr: { ...pr(42), base: 'main', passed: true },
    question: null,
    state: { merged: true as const, note: null }
  }
  card({ prs: [], merges: [done], item: { merged: ['Example/Garden-App#42'] } }, (root) => {
    assert.equal(root.all('.merge-done').length, 1)
  })
  // and over a press whose answer was lost, once the worker knows it was made
  const lost = { ...done, state: { error: 'request timed out' } }
  card({ prs: [], merges: [lost], item: { merged: ['example/garden-app#42'] } }, (root) => {
    assert.equal(root.all('.merge-done').length, 1)
    assert.equal(root.all('.merge-error').length, 0)
  })
})

test('a merge that may not be the answer offers it in one press, unless a reply already says it', () => {
  const merged = { merged: ['example/garden-app#42'] }
  const colour = { question: 'Which colour?', replies: [{ label: 'Green', recommended: true }] }
  card({ prs: [], item: merged, detail: { decisions: [colour] } }, (root, asked) => {
    const [press] = root.all('.merged-reply')
    assert.equal(press!.text.trim(), "Je l'ai fusionnée")
    press!.press()
    assert.deepEqual(asked, ["answer Je l'ai fusionnée"])
  })
  card({ prs: [], detail: { decisions: [colour] } }, (root) => assert.equal(root.all('.merged-reply').length, 0))
  // "Yes, merge" is among the replies
  card({ prs: [], item: merged }, (root) => assert.equal(root.all('.merged-reply').length, 0))
})
