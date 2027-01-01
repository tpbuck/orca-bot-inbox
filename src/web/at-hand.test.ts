// A press that answers counts only on the button the pointer was moved on, while it answers the same: the whole panel
// on made-up boards, with what a bot changes between the pointer's last move and the press.
import { assert, test } from 'orca/testing'
import type { BotItem, ItemDetail } from '../protocol'
import type { MountedNode } from './mounted'
import {
  ask,
  BOT,
  choice,
  inEnglish,
  openFirst,
  panel,
  pin,
  REPLIES,
  repliesSent,
  SEEDS,
  THREE,
  three,
  words,
  type Panel,
  type World
} from './whole-panel'

const LEAVES = 6_000
const reply = ({ root }: Panel, label: string) =>
  root.all('.reply').find((one) => one.all('.label')[0]?.text.trim() === label)!
const refused = ({ root }: Panel) => root.all('[data-refused]')
const one = (check: (on: Panel) => Promise<void>, world: World = {}, items: BotItem[] = [ask(1)]) =>
  inEnglish(() => panel(items, [pin(1)], async (on) => (await openFirst(on), await check(on)), {}, {}, world))

test(
  'a reply that slid under the resting pointer is not given, and the button shows it, until the pointer moves',
  one(async (on) => {
    await on.rest(reply(on, 'No'))
    await on.pressAt(reply(on, 'Yes'), { slid: true })
    await on.settle(LEAVES)
    assert.deepEqual(repliesSent(on.asked), [])
    assert.deepEqual(refused(on), [reply(on, 'Yes')])
    await on.rest(reply(on, 'Yes'))
    assert.deepEqual(refused(on), [], 'the mark goes as the pointer moves')
    await on.pressAt(reply(on, 'Yes'), { slid: true })
    await on.settle(LEAVES)
    assert.deepEqual(repliesSent(on.asked), [['Yes']])
  })
)

test(
  'a reply whose edge slid up to the pointer is not given by the tremble of a hand over that edge',
  one(async (on) => {
    const [no, yes] = [reply(on, 'No'), reply(on, 'Yes')]
    await on.rest(no)
    await on.fire('document pointermove', { clientX: 900, clientY: 50, target: no })
    const was = no.getBoundingClientRect()
    no.getBoundingClientRect = () => ({ ...was, top: was.top + 9 })
    await on.fire('document pointermove', { clientX: 900, clientY: 51, target: yes })
    assert.equal(yes.attributes['data-at-hand'], undefined)
    await on.fire('document pointermove', { clientX: 900, clientY: 56, target: yes })
    assert.equal(yes.attributes['data-at-hand'], '', 'a real move takes it')
  })
)

test(
  'the pointer goes from one reply to the next by a single px while both stand still',
  one(async (on) => {
    await on.rest(reply(on, 'No'))
    await on.fire('document pointermove', { clientX: 900, clientY: 50, target: reply(on, 'No') })
    await on.fire('document pointermove', { clientX: 900, clientY: 51, target: reply(on, 'Yes') })
    assert.equal(reply(on, 'Yes').attributes['data-at-hand'], '')
  })
)

for (const changed of ['the question', 'the other reply'])
  test(
    `a reply under the resting pointer is not given once ${changed} changed`,
    inEnglish(() => {
      let decisions: ItemDetail['decisions'] = [{ question: 'Green?', replies: REPLIES }]
      return panel(
        [ask(1)],
        [pin(1)],
        async (on) => {
          await openFirst(on)
          await on.rest(reply(on, 'Yes'))
          decisions =
            changed === 'the question'
              ? [{ question: 'Red?', replies: REPLIES }]
              : [{ question: 'Green?', replies: [REPLIES[0]!, { label: 'Not yet', recommended: false }] }]
          await on.change([ask(1, { questionId: 'q1b', activityAt: Date.now() })])
          await on.settle()
          const now = changed === 'the question' ? 'Red?' : 'Not yet'
          assert.ok(on.root.all('.detail')[0]!.text.includes(now), 'the card shows what is asked now')
          await on.pressAt(reply(on, 'Yes'), { slid: true })
          await on.settle(LEAVES)
          assert.deepEqual(repliesSent(on.asked), [])
          await on.pressAt(reply(on, 'Yes'))
          await on.settle(LEAVES)
          assert.deepEqual(repliesSent(on.asked), [['Yes']])
        },
        {},
        {},
        { details: () => ({ decisions }) }
      )
    })
  )

test(
  'the keyboard gives a reply wherever the pointer rests',
  one(async (on) => {
    await on.rest(reply(on, 'No'))
    reply(on, 'Yes').send('click', { detail: 0 })
    await on.settle(LEAVES)
    assert.deepEqual(repliesSent(on.asked), [['Yes']])
  })
)

test(
  'words typed after a refused press are sent as typed',
  one(async (on) => {
    await on.rest(reply(on, 'No'))
    await on.pressAt(reply(on, 'Yes'), { slid: true })
    const field = on.root.all('li.expanded .own')[0]!
    await on.type('After the rain', field)
    await on.key('Enter', on.root.all('li.expanded .own')[0]!)
    await on.settle(LEAVES)
    assert.deepEqual(repliesSent(on.asked), [['After the rain']])
  })
)

test(
  'an Undo that comes under the resting pointer takes nothing back until the pointer moves',
  one(async (on) => {
    const undo = () => on.root.all('.pending button')[0]!
    await on.pressAt(reply(on, 'Yes'))
    await on.pressAt(undo(), { slid: true, count: 2 })
    assert.ok(undo(), 'it still leaves')
    await on.pressAt(undo())
    await on.settle(LEAVES)
    assert.deepEqual(repliesSent(on.asked), [])
  })
)

test(
  'a choice to tick, and the button that sends the ticked, take no press when they slid under the resting pointer',
  one(
    async (on) => {
      const send = () => on.root.all('.send-picks')[0]!
      const ticked = () => words(on.root, '.reply.picked .label')
      const tick = async (label: string, slid = false) => {
        // what the page does with a click on the label of a box, unless the click is stopped
        let goes = false
        const box = reply(on, label)
        box.addEventListener('click', () => (goes = true))
        await on.pressAt(box, { slid })
        if (goes) box.all('input')[0]!.send('change')
        await on.settle()
      }
      await tick('Beans')
      await tick('Peas', true)
      assert.deepEqual(ticked(), ['Beans'])
      await on.pressAt(send(), { slid: true })
      await on.settle(LEAVES)
      assert.deepEqual(repliesSent(on.asked), [])
      await on.pressAt(send())
      await on.settle(LEAVES)
      assert.deepEqual(repliesSent(on.asked), [['Beans']])
    },
    { details: () => ({ decisions: [SEEDS] }) }
  )
)

test(
  'of several questions, a choice and Send take no press when they slid under the resting pointer, in the same box too',
  one(
    async (on) => {
      const { root, pressAt, rest } = on
      const picked = () => words(root, '.reply.chosen .label')
      const send = () => root.all('.send')[0]!
      await rest(choice(root, 0, 'No'))
      await pressAt(choice(root, 0, 'Yes'), { slid: true })
      assert.deepEqual(picked(), [])
      await rest(choice(root, 2, 'Beans'))
      await pressAt(choice(root, 2, 'Peas'), { slid: true })
      assert.deepEqual(picked(), [])
      await pressAt(choice(root, 2, 'Peas'))
      assert.deepEqual(picked(), ['Peas'])
      await pressAt(send(), { slid: true })
      await on.settle(LEAVES)
      assert.deepEqual(repliesSent(on.asked), [])
      await pressAt(send())
      await on.settle(LEAVES)
      assert.deepEqual(repliesSent(on.asked), [['Peas']])
    },
    { details: () => ({ decisions: THREE }) },
    [three()]
  )
)

test(
  'Merge and its confirmation take no press when they came under the resting pointer, or for another commit',
  inEnglish(() => {
    const url = 'https://github.com/example/garden-app/pull/42'
    const pr = {
      repo: 'example/garden-app',
      number: 42,
      url,
      title: 'Trays',
      state: 'open',
      checks: 'success'
    } as const
    const at = (head: string) => ({
      [`${BOT}#1`]: [
        {
          repo: pr.repo,
          number: 42,
          state: 'none' as const,
          checks: [],
          merge: { base: 'main', head, mergeable: 'MERGEABLE' as const, changesRequested: false }
        }
      ]
    })
    const quality = at('a1b2c3d')
    const items = [ask(1, { prs: [pr], saidReady: [`${pr.repo}#42`] })]
    return panel(
      items,
      [pin(1)],
      async (on) => {
        await openFirst(on)
        const merges = () => on.asked.filter(({ name }) => name === 'pr.merge').length
        const button = (): MountedNode => on.root.all('li.expanded .merge-button')[0]!
        const asking = () => on.root.all('.merge-confirm').length
        await on.rest(reply(on, 'No'))
        await on.pressAt(button(), { slid: true })
        assert.equal(asking(), 0)
        await on.rest(button())
        Object.assign(quality, at('e4f5a6b'))
        await on.change(items)
        await on.pressAt(button(), { slid: true })
        assert.equal(asking(), 0, 'another commit than the one it was moved to')
        await on.pressAt(button())
        assert.equal(asking(), 1)
        await on.pressAt(button(), { slid: true })
        assert.deepEqual([asking(), merges()], [1, 0], 'the confirmation stands where Merge did')
        await on.pressAt(button())
        assert.equal(merges(), 1)
      },
      quality
    )
  })
)
