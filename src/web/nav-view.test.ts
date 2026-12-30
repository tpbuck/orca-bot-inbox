import { assert, test } from 'orca/testing'
import { inLanguage } from '../test-fixtures'
import { draw, findAll, textOf, withClass, type Drawn } from './drawn'
import { BotMenu, TopicChips, ViewSwitch } from './nav-view'

test('Inbox and Requests are one two-part switch, each with its count', async () => {
  await inLanguage('en', () => {
    const picked: string[] = []
    const drawn = draw(ViewSwitch({ tab: 'inbox', inbox: 18, requests: 1, onPick: (tab) => picked.push(tab) }))
    const parts = findAll(drawn, (node) => node.type === 'button')
    assert.deepEqual(
      parts.map((part) => [textOf([part]), part.props['aria-selected']]),
      [
        ['Inbox18', true],
        ['Requests1', false]
      ]
    )
    ;(parts[1]!.props.onClick as () => void)()
    assert.deepEqual(picked, ['requests'])
    // the number says how it adds up: with nothing pinned there is nothing to add
    const says = (pinned: number | null) =>
      findAll(
        draw(ViewSwitch({ tab: 'inbox', inbox: 1, pinned, requests: 1, onPick: () => undefined })),
        withClass('view')
      ).map((part) => [part.props.title, part.props['aria-label']])
    assert.deepEqual(says(0), [
      ['1 needs you: 0 pinned, 1 not pinned', 'Inbox, 1 needs you: 0 pinned, 1 not pinned'],
      [undefined, undefined]
    ])
    assert.equal(says(null)[0]![0], '1 needs you')
    // no count when nothing is there
    const empty = draw(ViewSwitch({ tab: 'requests', inbox: 0, requests: 0, onPick: () => undefined }))
    assert.equal(findAll(empty, withClass('n')).length, 0)
  })
})

test('the bot menu is the last topic chip, "Any bot", and names the bot or group picked', async () => {
  await inLanguage('en', () => {
    const menu = (current: { bot: string | null; group: string | null }) =>
      BotMenu({
        bots: [{ name: 'Seed Keeper', needsYou: 1, open: 2 }],
        teams: [{ id: 'g1', name: 'Garden Group', members: ['Seed Keeper'], needsYou: 1, open: 2 }],
        current,
        onPick: () => undefined
      })
    const chips = draw(
      TopicChips({
        topics: [{ name: 'Seeds', count: 2 }],
        total: 2,
        current: null,
        onPick: () => undefined,
        last: menu({ bot: null, group: null })
      })
    )
    const [row] = chips as Drawn[]
    const last = row!.children.at(-1) as Drawn
    assert.ok(withClass('bot-chip')(last))
    assert.equal(textOf(findAll([last], withClass('chip-label'))), 'Any bot')
    assert.equal(last.props['aria-pressed'], undefined)
    const picked = draw(menu({ bot: 'Seed Keeper', group: null }))[0] as Drawn
    assert.equal(textOf(findAll([picked], withClass('chip-label'))), 'Seed Keeper')
    assert.ok(withClass('on')(picked))
    assert.equal(textOf(findAll(draw(menu({ bot: null, group: 'g1' })), withClass('chip-label'))), 'Garden Group')
  })
})
