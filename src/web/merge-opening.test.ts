// A card that only asks for the merge its button makes: it leaves out the question and the text of "Your decision",
// and shows both as soon as that button is not there. What changes by itself moves no button from under the pointer.
import { assert, test } from 'orca/testing'
import { parseBrief } from '../brief'
import type { BotItem, ItemDetail, PrQuality } from '../protocol'
import { ask, BOT, inEnglish, panel, repliesSent, toMerge, words, type Panel, type World } from './whole-panel'
import { MountedNode } from './mounted'

const ASK = 'Merge the repair of the seed trays (Garden planner 1.4.2)?'
const WHY = 'It repairs the trays.'
const BRIEF = parseBrief(`## Your decision
Scope: Garden planner

Please press Merge on this card. ${WHY} I recommend merging now.

## Risk
**Low**
- If you say yes: damp trays.
- If you say no: dry trays.

## The situation
Seeds dry out.

## Evidence and links
- The tray log.`)!
const REPLIES = ['I merged it', 'Not yet: I write why'].map((label, at) => ({ label, recommended: at === 0 }))
const PLAN = { id: 'f1', name: 'plan.html', type: 'text/html' as const, size: 900 }
const KEY = `${BOT}#1`
const READY = toMerge(1).quality[KEY]![0]!
const READING: PrQuality = { repo: READY.repo, number: READY.number, state: 'reading' }

type Given = { item?: Partial<BotItem>; detail?: Partial<ItemDetail>; quality?: PrQuality; world?: World }
/** The open card of such an item; `reads` is what GitHub says of its pull request from then on. */
const card = (
  given: Given,
  check: (on: Panel, reads: (quality: PrQuality) => Promise<void>) => Promise<void>
): Promise<void> => {
  const one = toMerge(1, { question: ASK, title: 'Garden planner: seeds dry out', ...given.item }).item
  const quality: Record<string, PrQuality[]> = { [KEY]: [given.quality ?? READY] }
  return panel(
    [one],
    [],
    (on) =>
      check(on, async (now) => {
        quality[KEY] = [now]
        await on.change([one])
      }),
    quality,
    undefined,
    {
      opened: 1,
      details: () => ({
        decisions: [{ question: ASK, replies: REPLIES }],
        brief: BRIEF,
        files: { attached: [PLAN], names: [], on: null },
        ...given.detail
      }),
      ...given.world
    }
  )
}
const isHidden = (node: MountedNode) => node.matches('.visually-hidden')
/** The question and the text of "Your decision", as far as they are seen. */
const opening = ({ root }: Panel) => [
  ...root
    .all('.detail .q, .detail .aq')
    .filter((node) => !isHidden(node))
    .map((node) => node.text.trim()),
  ...words(root, '.detail .why')
]
const BOTH = [ASK, `Please press Merge on this card. ${WHY} I recommend merging now.`]
const sees = (on: Panel, seen: string[], message?: string) => assert.deepEqual(opening(on), seen, message)

test(
  'a card that only asks for its merge starts with its pictures and files, then the situation and the risk',
  inEnglish(() =>
    card({}, async (on) => {
      assert.equal(on.root.all('.merge-button').length, 1)
      sees(on, [])
      const text = on.root.all('.ask-block')[0]!.text
      assert.ok(!text.includes(WHY))
      const places = ['plan.html', 'Seeds dry out.', 'damp trays.', 'Not yet'].map((one) => text.indexOf(one))
      assert.ok(
        places.every((at, nth) => at > (places[nth - 1] ?? -1)),
        places.join()
      )
      const all = on.root.all('.small-pictures, .why-first').map((node) => node.attributes.class)
      assert.deepEqual(all, ['small-pictures', 'why-first'])
      assert.deepEqual(words(on.root, '.scope'), ['Scope: Garden planner'])
    })
  )
)

test(
  'the question left out is still read aloud at its place, and named by the replies, the row and the answer',
  inEnglish(() =>
    card({}, async (on) => {
      const [question] = on.root.all('.ask-block .q')
      assert.equal(question!.text.trim(), ASK)
      assert.ok(isHidden(question!))
      const [replies] = on.root.all('.replies')
      assert.equal(replies!.attributes['aria-label'], ASK)
      assert.equal(replies!.attributes.title, ASK)
      await on.press('Not yet: I write why')
      // beside the answer on its way it stands in full
      sees(on, [ASK])
      await on.settle(6_000)
      assert.deepEqual(repliesSent(on.asked), [['Not yet: I write why']])
      const [sent] = on.asked.filter(({ name }) => name === 'item.answer')
      assert.equal((sent!.input as { answers: { question: string }[] }).answers[0]!.question, ASK)
    })
  )
)

test(
  'without its Merge button the card shows both',
  inEnglish(async () => {
    const merge = READY.merge!
    for (const quality of [
      READING,
      { ...READY, state: 'draft' as const },
      { ...READY, merge: { ...merge, mergeable: 'CONFLICTING' as const } },
      { ...READY, merge: { ...merge, mergeable: 'UNKNOWN' as const }, checking: true },
      { ...READY, checks: [{ name: 'test', state: 'fail' as const }] },
      { ...READY, newCommits: true },
      { repo: READY.repo, number: READY.number, state: 'failed' as const, reason: 'GitHub not reachable' }
    ] as PrQuality[])
      await card({ quality }, async (on) => {
        assert.equal(on.root.all('.merge-button').length, 0)
        sees(on, BOTH, JSON.stringify(quality))
      })
    await card({ item: { saidReady: [] } }, async (on) => sees(on, BOTH))
    await card({ item: { merged: ['example/garden-app#42'] } }, async (on) => sees(on, BOTH))
  })
)

test(
  'a card that asks more, or whose detail is of another question than its button, shows both',
  inEnglish(async () => {
    const more = 'Merge the trays and empty the shed?'
    await card({ detail: { decisions: [{ question: more, replies: REPLIES }] } }, async (on) => {
      assert.equal(on.root.all('.merge-button').length, 1)
      sees(on, [more, BOTH[1]!])
      assert.equal(on.root.all('.replies')[0]!.attributes.title, undefined)
      const all = on.root.all('.small-pictures, .why-first').map((node) => node.attributes.class)
      assert.deepEqual(all, ['why-first', 'small-pictures'])
    })
    const list = { ...BRIEF, decision: '- Empty the shed.' }
    await card({ detail: { brief: list } }, async (on) => sees(on, [ASK, 'Empty the shed.']))
    await card({ detail: { brief: null, explanation: WHY } }, async (on) => {
      sees(on, [ASK])
      assert.deepEqual(words(on.root, '.explanation'), [WHY])
    })
    await card({ detail: { questionId: 'q0' } }, async (on) => sees(on, BOTH))
  })
)

test(
  'both come back as the button goes and leave as it comes, and the words being typed stay in their field',
  inEnglish(() =>
    card({ quality: READING }, async (on, reads) => {
      sees(on, BOTH)
      const [field] = on.root.all('.own')
      field!.focus()
      await on.type('Too wet', field)
      await reads(READY)
      sees(on, [])
      assert.equal(on.root.all('.own')[0], field)
      assert.equal(document.activeElement, field as never)
      await reads({ ...READY, newCommits: true })
      sees(on, BOTH)
      assert.equal(on.root.all('.own')[0], field)
      assert.equal(document.activeElement, field as never)
    })
  )
)

test(
  'they stay out while the merge is confirmed and made, and once it is made the card says what was asked',
  inEnglish(async () => {
    let made = () => {}
    const mergeTakes = new Promise<void>((done) => (made = done))
    await card({ world: { mergeTakes } }, async (on) => {
      on.root.all('.merge-button')[0]!.press()
      await on.settle()
      assert.equal(on.root.all('.merge-confirm').length, 1)
      sees(on, [])
      on.root.all('.merge-button')[0]!.press()
      await on.settle()
      assert.equal(on.root.all('.merge-button').length, 0)
      sees(on, [])
      made()
      await on.settle()
      assert.equal(on.root.all('.merge-done').length, 1)
      sees(on, BOTH)
    })
  })
)

/** A row under the card, with its button. */
const rowBelow = ({ root }: Panel): MountedNode => {
  const row = root.all('.left')[0]!.appendChild(new MountedNode('li'))
  row.setAttribute('id', 'item-Seed Keeper#9')
  row.appendChild(new MountedNode('button'))
  return row
}
/** Gives an element a height on screen that follows the scroll of the page, and what is drawn over it. */
const standsAt = (element: MountedNode, top: () => number, height = 10) => {
  element.getBoundingClientRect = () => {
    const at = top() - document.documentElement.scrollTop
    return { left: 0, top: at, width: 100, height, right: 100, bottom: at + height }
  }
}

test(
  'a button the pointer rests on stays where it is as the opening comes or goes; with the pointer elsewhere the card does',
  inEnglish(async () => {
    for (const where of ['a reply', 'nothing', 'a row below'] as const)
      await card({}, async (on, reads) => {
        const [body] = on.root.all('.detail')
        const [listed] = on.root.all('li.expanded')
        const [reply] = on.root.all('.reply')
        const row = rowBelow(on)
        const more = () => (opening(on).length ? 90 : 0)
        standsAt(listed!, () => 300, 400)
        listed!.getBoundingClientRect = () => {
          const top = 300 - document.documentElement.scrollTop
          const height = 400 + more()
          return { left: 0, top, width: 100, height, right: 100, bottom: top + height }
        }
        standsAt(body!, () => 340)
        standsAt(reply!, () => 500 + more())
        standsAt(row, () => 720 + more())
        MountedNode.hovered = { 'a reply': reply!, nothing: null, 'a row below': row.firstChild }[where]
        try {
          const page = document.documentElement
          page.scrollTop = 200
          await reads({ ...READY, newCommits: true })
          sees(on, BOTH)
          assert.equal(page.scrollTop, where === 'nothing' ? 200 : 290, where)
          await reads(READY)
          sees(on, [])
          assert.equal(page.scrollTop, 200, where)
        } finally {
          MountedNode.hovered = null
          row.parentNode!.removeChild(row)
        }
      })
  })
)

test(
  'a row the pointer rests on below the card is not followed to another place among the rows',
  inEnglish(() =>
    card({}, async (on, reads) => {
      const row = rowBelow(on)
      const isOver = () => opening(on).length === 0
      standsAt(row, () => (isOver() ? 5_000_000 : 5_000_060))
      // what is drawn with the opening puts another row before it
      const first = on.root.all('.left li')[0]!
      const own = first.attributes.id!
      Object.defineProperty(first.attributes, 'id', { get: () => (isOver() ? own : `${own}0`), configurable: true })
      MountedNode.hovered = row.firstChild
      try {
        document.documentElement.scrollTop = 200
        await reads({ ...READY, newCommits: true })
        sees(on, BOTH)
        assert.equal(document.documentElement.scrollTop, 200)
      } finally {
        MountedNode.hovered = null
        row.parentNode!.removeChild(row)
      }
    })
  )
)
