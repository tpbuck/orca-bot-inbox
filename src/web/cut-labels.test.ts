// What a label of who has to act leaves out where room is short, on the whole panel with labels of a given width.
import { assert, test } from 'orca/testing'
import type { BotItem } from '../protocol'
import { inLanguage } from '../test-fixtures'
import { givingWay } from './cut-labels'
import type { MountedNode } from './mounted'
import { ask, BOT, inEnglish, NOW, panel, pin, words } from './whole-panel'

const LETTER = 7
/** Lays the parts of every label out in lines as wide as `room`, as the browser wraps them. */
const laidOut = (root: MountedNode, room: () => number) => {
  for (const said of root.all('.whose-said')) {
    said.getBoundingClientRect = () => ({ left: 0, top: 0, width: room(), height: 20, right: room(), bottom: 20 })
    for (const part of said.children)
      part.getBoundingClientRect = () => {
        let [line, x] = [0, 0]
        for (const one of said.children) {
          const text = 'data-more' in one.attributes ? '…' : one.text
          const width = 'data-left-out' in one.attributes ? 0 : text.length * LETTER
          if (width && x && x + width > room()) [line, x] = [line + 1, 0]
          x += width
          const top = line * 20
          const height = width ? 20 : 0
          if (one === part) return { left: 0, top, width, height, right: width, bottom: top + height }
        }
        throw new Error('no such part')
      }
  }
}
const shown = (root: MountedNode) =>
  root
    .all('.threads .whose-said')[0]!
    .children.filter((part) => !('data-left-out' in part.attributes))
    .map((part) => ('data-more' in part.attributes ? '…' : part.text))
    .join('')

test('the parts give way from the end, the first never, and the one that stays last', () => {
  assert.deepEqual(
    givingWay(['a', 'b', 'c', 'd'], (one) => one === 'd'),
    ['c', 'b', 'd']
  )
})

test(
  'a row with no room for all its label says so, and leaves a silent bot out last',
  inEnglish(() => {
    const pr = {
      repo: 'example/garden-app',
      number: 42,
      url: 'https://github.com/example/garden-app/pull/42',
      title: 'Trays',
      state: 'open',
      checks: 'failure'
    } as const
    const silent: Partial<BotItem> = {
      status: 'waiting',
      question: null,
      questionId: null,
      quickReply: null,
      stalled: { kind: 'missed_wake', at: NOW - 3_600_000, nudgedAt: null, autoNudged: false, yours: true }
    }
    return panel(
      [ask(1, { prs: [pr], saidReady: [`${pr.repo}#42`] }), ask(2), ask(3, silent)],
      [pin(1), ...[2, 3].map((number) => ({ do: 'add' as const, thread: 't0-0', bot: BOT, number }))],
      async ({ root, fire }) => {
        let room = 1_000
        laidOut(root, () => room)
        const at = async (width: number) => {
          room = width
          await fire('window resize', {})
          return shown(root)
        }
        const all = await at(1_000)
        assert.match(all, /^You: 2 questions, .+, 1 to nudge$/)
        assert.equal(await at(all.length * LETTER - 1), 'You: 2 questions, 1 to nudge…')
        assert.equal(await at(20 * LETTER), 'You: 2 questions…')
        const tight = () => 'data-tight' in root.all('.threads .whose-said')[0]!.attributes
        assert.ok(!tight())
        // no room for the first part with the sign behind it: both stay on the line, and the part is cut
        await at('You: 2 questions'.length * LETTER)
        assert.ok(tight(), 'the sign is never lost')
        assert.equal(await at(1_000), all, 'with room again all of it is back')
        assert.ok(!tight())
        assert.ok(words(root, '.threads .whose')[0]!.includes('1 to nudge'))
      }
    )
  })
)

test(
  'a label left with one part keeps nothing of how it was cut: the parts it gets next are measured anew',
  inEnglish(() =>
    panel([ask(1)], [pin(1)], async ({ root, fire }) => {
      const [label] = root.all('.threads .whose-said')
      assert.equal(label!.all('.whose-more').length, 0)
      label!.setAttribute('data-tight', '')
      await fire('window resize', {})
      assert.ok(!('data-tight' in label!.attributes))
    })
  )
)

test(
  "a bot's own note is one part, whatever commas are in it",
  inEnglish(() =>
    panel(
      [ask(1, { status: 'waiting', question: null, questionId: null, waitsOn: 'the rain, then the frost, then you' })],
      [pin(1)],
      async ({ root }) => {
        const label = root.all('.threads .whose')[0]!
        assert.deepEqual(words(label, '.whose-part'), ['Waits for: the rain, then the frost, then you'])
      }
    )
  )
)

for (const [language, all, brief] of [
  ['en', 'You: 2 notes not sent', 'You: 2 notes…'],
  ['fr', 'À toi : 2 notes pas envoyées', 'À toi : 2 notes…'],
  ['ko', '내 차례: 메모 2개 보내지 않음', '내 차례: 메모 2개…']
] as const)
  test(`a label of notes alone is cut between its words where all has no room (${language})`, () =>
    inLanguage(language, () => {
      const note = (id: string, number: number) => ({
        id,
        number,
        question: { id: 'q0', text: 'Ask 1?' },
        file: { id: 'p1', name: 'Bed map' },
        place: { x: 10, y: 20 },
        size: { w: 800, h: 600 },
        text: id
      })
      return panel(
        [ask(1, { status: 'in_progress', question: null, questionId: null, quickReply: null, waitsOn: null })],
        [pin(1)],
        async ({ root, fire }) => {
          let room = 1_000
          laidOut(root, () => room)
          await fire('window resize', {})
          assert.equal(shown(root), all)
          room = all.length * LETTER - 1
          await fire('window resize', {})
          assert.equal(shown(root), brief)
        },
        {},
        {},
        { stored: [[`notes ${BOT}#1`, { notes: [note('a', 1), note('b', 2)], removed: {} }]] }
      )
    }))
