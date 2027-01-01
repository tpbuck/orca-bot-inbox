// The pictures of one of several questions on a narrow panel, where its details open in the card.
import { assert, test } from 'orca/testing'
import { inEnglish, openFirst, panel, part, pin, THREE, three, words, type Panel, type World } from './whole-panel'

const PICTURES = ['gate.png', 'map.png'].map((name, at) => ({ id: `p${at + 1}`, name }))
const narrow: World = {
  width: 380,
  picture: { state: 'read', type: 'image/png', data: 'AAAA', parts: 1 },
  details: () => ({
    decisions: THREE,
    parts: {
      scope: null,
      shared: '',
      brief: null,
      parts: [part({ pictures: ['p1'] }), part({ pictures: ['p2'] }), part()]
    },
    pictures: PICTURES
  })
}
const onCard = (check: (on: Panel) => Promise<void>) =>
  inEnglish(() =>
    panel(
      [three()],
      [pin(1)],
      async (on) => {
        await openFirst(on)
        await check(on)
      },
      {},
      {},
      narrow
    )
  )

test(
  'a small picture of one of several questions opens its own large in the card, and over the panel from there',
  onCard(async (on) => {
    const { root } = on
    assert.equal(root.all('dialog').length, 0)
    await on.press('Show picture gate.png')
    const large = root.all('.qb')[0]!.all('.later .pictures')
    assert.equal(large.length, 1)
    assert.ok(!on.button('Enlarge picture map.png'), 'only its own')
    await on.press('Enlarge picture gate.png')
    assert.deepEqual(words(root, 'dialog .large-name'), ['gate.png'])
  })
)

test(
  'a question without a picture shows none among its details',
  onCard(async (on) => {
    await on.press("How we'd notice, undo and evidence for question 3")
    assert.equal(on.root.all('.later').length, 1)
    assert.equal(on.root.all('.later .pictures').length, 0)
  })
)
