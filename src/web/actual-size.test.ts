// A picture opened large stands at its own size from the start: how it is scrolled, and that marks, their numbers and the
// field of a note go by what is seen of it. A browser draws nothing here: the sizes are given as it would give them.
import { assert, test } from 'orca/testing'
import type { ItemDetail } from '../protocol'
import type { DraftNote, StoredNotes } from './draft-notes'
import { MountedNode } from './mounted'
import { STYLES } from './style'
import { ask, BOT, inEnglish, mouse, panel, pin, type Panel, type World } from './whole-panel'

const KEY = `notes ${BOT}#1`
const READ = { state: 'read', type: 'image/png', data: 'AAAA', parts: 1 }
const MAP = { id: 'p1', name: 'Bed map', at: 1_000 }
const GATE = { id: 'p2', name: 'Gate' }
const note = (id: string, number: number, place: DraftNote['place']): DraftNote => ({
  id,
  number,
  question: { id: 'q1', text: 'Ask 1?' },
  file: { id: 'p1', name: 'Bed map' },
  place,
  size: { w: 2_000, h: 1_500 },
  text: `Words ${id}`
})
const holding = (...notes: DraftNote[]): World => ({ stored: [[KEY, { notes, removed: {} }]] })

const stage = ({ root }: Panel) => root.all('.large-stage')[0]!
const layer = ({ root }: Panel) => root.all('.mark-layer')[0]!
const field = ({ root }: Panel) => root.all('.note-box textarea')[0]
const isActual = (on: Panel) => stage(on).matches('.actual')
const scrolled = (on: Panel) => [stage(on).scrollLeft, stage(on).scrollTop]
const shown = ({ root }: Panel) => root.all('dialog.large .large-name')[0]!.text
const stored = ({ stored: all }: Panel) => (all.get(KEY) as StoredNotes | undefined)?.notes ?? []
/** Its `style`, as it was written. */
const styleOf = (node: MountedNode) => node.style.cssText!
/** The left and top an element is drawn at, in px of what it stands in. */
const drawnAt = (node: MountedNode) =>
  ['left', 'top'].map((side) => Number(new RegExp(`(?:^|;)${side}:(-?[\\d.]+)px`).exec(styleOf(node))![1]))
const focused = () => document.activeElement as unknown as MountedNode
const dialog = ({ root }: Panel) => root.all('dialog.large')[0]!
const pins = ({ root }: Panel) => root.all('.note-pin')
const key = async (on: Panel, name: string, fields: Record<string, unknown> = {}, at?: MountedNode) => {
  const where = at ?? on.root.all('dialog.large')[0]!
  where.send('keydown', { key: name, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...fields })
  await on.settle()
}
/** The button over the picture, not the one of the card behind it. */
const find = ({ root }: Panel, label: string) =>
  root.all('dialog.large button').find((one) => [one.attributes['aria-label'], one.text.trim()].includes(label))!
const over = async (on: Panel, label: string) => {
  find(on, label).press()
  await on.settle()
}
const byMouse = (on: Panel, label: string) => mouse(on, find(on, label))
const byKey = (on: Panel, label: string) => {
  find(on, label).focus()
  return over(on, label)
}

/** Gives the picture the size a browser draws it at in a stage of 400 by 300, as the button has it now. */
async function draw(on: Panel, [w, h] = [2_000, 1_500]): Promise<void> {
  const img = stage(on).all('img')[0]!
  const fit = isActual(on) ? 1 : Math.min(1, 400 / w, 300 / h)
  Object.assign(img, { naturalWidth: w, naturalHeight: h, offsetWidth: w * fit, offsetHeight: h * fit })
  Object.assign(stage(on), { scrollWidth: Math.max(400, w * fit), scrollHeight: Math.max(300, h * fit) })
  if (!isActual(on)) stage(on).scrollTo(0, 0)
  // the stage and the picture are drawn from one place
  img.getBoundingClientRect = () => {
    const { left, top } = stage(on).getBoundingClientRect()
    const [x, y] = [left - stage(on).scrollLeft, top - stage(on).scrollTop]
    const [width, height] = [img.offsetWidth, img.offsetHeight]
    return { left: x, top: y, width, height, right: x + width, bottom: y + height }
  }
  img.send('load')
  await on.settle()
  if (layer(on)) layer(on).getBoundingClientRect = img.getBoundingClientRect
}
async function drag(on: Panel, [x, y]: [number, number], [toX, toY]: [number, number] = [x, y]): Promise<void> {
  const { left, top } = stage(on).getBoundingClientRect()
  const at = (px: number, py: number) => ({ button: 0, pointerId: 1, clientX: left + px, clientY: top + py })
  layer(on).send('pointerdown', at(x, y))
  layer(on).send('pointermove', at(toX, toY))
  layer(on).send('pointerup', at(toX, toY))
  await on.settle()
}

/** The panel with the picture of item 1 open over it and drawn. */
const opened = (check: (on: Panel) => Promise<void>, world: World = {}, size?: [number, number]) =>
  inEnglish(() =>
    panel(
      [ask(1)],
      [pin(1)],
      async (on) => {
        if (!on.button('Enlarge picture Bed map')) await on.press(on.button('1 picture') ? '1 picture' : '2 pictures')
        await on.press('Enlarge picture Bed map')
        await on.settle()
        await draw(on, size)
        await check(on)
      },
      {},
      {},
      { opened: 1, picture: READ, details: () => ({ pictures: [MAP, GATE] }), ...world }
    )
  )

for (const width of [380, 1_087, 1_585])
  test(
    `a picture opens at its own size, and the button goes to the other and back, at ${width} px`,
    opened(
      async (on) => {
        assert.ok(isActual(on))
        await over(on, 'Fit')
        assert.ok(!isActual(on))
        await over(on, 'Actual size')
        assert.ok(isActual(on))
      },
      { width }
    )
  )

test(
  'the next picture starts at its own size and at its top left, whatever was done with the one before',
  opened(async (on) => {
    await over(on, 'Fit')
    await over(on, 'Next picture')
    assert.equal(shown(on), 'Gate')
    assert.ok(isActual(on))
    await draw(on)
    stage(on).scrollTo(300, 400)
    await over(on, 'Next picture')
    assert.equal(shown(on), 'Bed map')
    assert.deepEqual(scrolled(on), [0, 0])
  })
)

test(
  'a newer version put in its place starts at its own size and at its top left',
  inEnglish(async () => {
    let now: Partial<ItemDetail> = { pictures: [MAP] }
    await opened(
      async (on) => {
        stage(on).scrollTo(300, 400)
        now = { pictures: [{ id: 'p9', name: 'Bed map', at: 2_000 }] }
        await on.change([ask(1, { questionId: 'q2', question: 'And now?' })])
        await on.settle()
        await over(on, 'Fit')
        await over(on, 'Show the newer one')
        assert.ok(isActual(on))
        assert.deepEqual(scrolled(on), [0, 0])
      },
      { details: () => now }
    )()
  })
)

test(
  'the keys scroll a picture larger than the panel both ways',
  opened(async (on) => {
    await key(on, 'ArrowRight')
    await key(on, 'ArrowDown')
    const [x, y] = scrolled(on)
    assert.ok(x! > 0 && y! > 0, `${x}, ${y}`)
    assert.equal(shown(on), 'Bed map', 'the arrows are for the scroll')
    await key(on, 'PageDown')
    assert.equal(scrolled(on)[1], y! + 270)
    await key(on, ' ', { shiftKey: true })
    assert.equal(scrolled(on)[1], y)
    await key(on, ' ')
    await key(on, 'ArrowLeft')
    assert.deepEqual(scrolled(on), [0, y! + 270])
    await key(on, 'End')
    assert.equal(scrolled(on)[1], 1_200)
    await key(on, 'Home')
    assert.equal(scrolled(on)[1], 0)
    await key(on, 'ArrowDown', { metaKey: true })
    assert.equal(scrolled(on)[1], 0, 'a shortcut of the browser is not for it')
    await key(on, ' ', {}, on.root.all('dialog.large button')[0])
    assert.equal(scrolled(on)[1], 0, 'on a button Space presses that')
  })
)

test(
  'the left and right arrows step between pictures where there is nothing to scroll sideways',
  opened(
    async (on) => {
      await key(on, 'ArrowDown')
      assert.ok(scrolled(on)[1]! > 0)
      await key(on, 'ArrowRight')
      assert.equal(shown(on), 'Gate')
    },
    {},
    [300, 4_000]
  )
)
test(
  'the left and right arrows step between pictures that are fitted',
  opened(async (on) => {
    await over(on, 'Fit')
    await draw(on)
    await key(on, 'ArrowRight')
    assert.equal(shown(on), 'Gate')
  })
)

test(
  'a place and an area land where they were drawn on a scrolled picture, which stands still',
  opened(async (on) => {
    await over(on, 'Mark up')
    stage(on).scrollTo(700, 500)
    await on.settle()
    await drag(on, [30, 40])
    await on.type('Wider', field(on))
    await on.press('Done')
    await drag(on, [380, 280], [200, 150])
    await on.type('Less', field(on))
    await on.press('Done')
    await on.settle(1_000)
    assert.deepEqual(
      stored(on).map(({ place }) => place),
      [
        { x: 730, y: 540 },
        { x: 900, y: 650, w: 180, h: 130 }
      ]
    )
    assert.deepEqual(scrolled(on), [700, 500])
  })
)

/** The field of a note is in the part of the picture that is seen: how far from its left and top edge. */
const inSight = (on: Panel) => {
  const [x, y] = drawnAt(on.root.all('.note-box')[0]!)
  const [left, top] = [x! - stage(on).scrollLeft, y! - stage(on).scrollTop]
  assert.ok(left >= 0 && left + 280 <= 400 && top >= 0 && top <= 300, `${left}, ${top}`)
}
test(
  'the field of a note opens in the part that is seen, and stays there as the picture is scrolled',
  opened(async (on) => {
    await over(on, 'Mark up')
    for (const at of [
      [5, 5],
      [395, 5],
      [395, 295],
      [5, 295]
    ] as [number, number][]) {
      stage(on).scrollTo(700, 500)
      await on.settle()
      await drag(on, at)
      // the size of everything here; a browser says the one it has
      inSight(on)
      await on.type('Wider', field(on))
      stage(on).scrollTo(1_500, 1_100)
      await on.settle()
      inSight(on)
      stage(on).scrollTo(0, 0)
      await on.settle()
      inSight(on)
      await on.press('Done')
      await on.settle(600)
    }
  })
)

test(
  'the numbers of places at the edges of the picture are not cut',
  opened(
    async (on) => {
      const at = on.root.all('.note-pin b').map((one) => {
        const [x, y] = drawnAt(one.parentElement!)
        const style = styleOf(one.parentElement!)
        const [dx, dy] = ['--left', '--top'].map((name) => Number(new RegExp(`${name}:(-?[\\d.]+)px`).exec(style)![1]))
        return [x! + dx!, y! + dy!]
      })
      for (const [x, y] of at) assert.ok(x! >= 0 && x! + 22 <= 2_000 && y! >= 0 && y! + 22 <= 1_500, `${x}, ${y}`)
      assert.deepEqual(at[2], [889, 689], 'elsewhere one stands around its place')
    },
    holding(
      note('a', 1, { x: 0, y: 0 }),
      note('b', 2, { x: 2_000, y: 1_500 }),
      note('c', 3, { x: 900, y: 700 }),
      note('d', 4, { x: 1_995, y: 1_490, w: 5, h: 10 })
    )
  )
)

test(
  'the cross of the keyboard starts in the middle of what is seen, and again once it was scrolled away',
  opened(async (on) => {
    await over(on, 'Mark up')
    stage(on).scrollTo(700, 500)
    await on.settle()
    const cross = () => drawnAt(on.root.all('.mark-cross')[0]!)
    await key(on, 'ArrowRight', {}, layer(on))
    assert.deepEqual(cross(), [900, 650])
    await key(on, 'ArrowRight', {}, layer(on))
    assert.deepEqual(cross(), [910, 650])
    await key(on, 'PageDown', {}, layer(on))
    assert.equal(scrolled(on)[1], 770, 'a picture that is marked is scrolled by the keys too')
    await key(on, 'ArrowRight', {}, layer(on))
    assert.deepEqual(cross(), [900, 920])
  })
)

test(
  'the size changes under an open note: it keeps its words, and its place is in sight',
  opened(async (on) => {
    await over(on, 'Fit')
    await draw(on)
    await over(on, 'Mark up')
    await drag(on, [320, 240])
    await on.type('Wider', field(on))
    await over(on, 'Actual size')
    await draw(on)
    assert.equal(field(on)!.attributes.value, 'Wider')
    const [left, top] = scrolled(on)
    assert.ok(left! < 1_600 && left! + 400 > 1_600 && top! < 1_200 && top! + 300 > 1_200, `${left}, ${top}`)
    inSight(on)
    await over(on, 'Fit')
    await draw(on)
    assert.equal(field(on)!.attributes.value, 'Wider')
    assert.equal(on.root.all('.note-pin').length, 1)
  })
)

for (const [how, scroll] of [
  ['Page Down', (on: Panel) => key(on, 'PageDown', {}, layer(on))],
  [
    'the wheel, of which the picture hears a moment later',
    async (on: Panel) => void Object.assign(stage(on), { scrollTop: 1_100 })
  ]
] as [string, (on: Panel) => Promise<void>][])
  test(
    `Enter on a cross scrolled away by ${how} brings it into sight and writes no note; the next one does`,
    opened(async (on) => {
      await over(on, 'Mark up')
      await key(on, 'ArrowRight', {}, layer(on))
      await key(on, 'ArrowRight', { shiftKey: true }, layer(on))
      await scroll(on)
      const top = stage(on).scrollTop
      assert.ok(top > 200)
      await key(on, 'Enter', {}, layer(on))
      assert.ok(!field(on), 'no note for a place nobody sees')
      assert.deepEqual(drawnAt(on.root.all('.mark-cross')[0]!), [200, top + 150])
      assert.equal(pins(on).length, 0, 'nor is a box drawn to there')
      await key(on, 'Enter', {}, layer(on))
      await on.type('Wider', field(on))
      await on.press('Done')
      await on.settle(1_000)
      assert.deepEqual(
        stored(on).map(({ place }) => place),
        [{ x: 200, y: top + 150 }]
      )
    })
  )

test(
  'the cross is brought into sight as it is drawn, not a moment later, when it would take back a scroll',
  opened(async (on) => {
    await over(on, 'Mark up')
    const { scrollIntoView } = MountedNode.prototype
    let brought = 0
    MountedNode.prototype.scrollIntoView = function () {
      if (this.matches('.mark-cross')) brought++
    }
    try {
      const drawn = key(on, 'ArrowRight', {}, layer(on))
      for (let turn = 0; turn < 5; turn++) await Promise.resolve()
      assert.equal(brought, 1)
      await drawn
    } finally {
      MountedNode.prototype.scrollIntoView = scrollIntoView
    }
  })
)

test(
  'an arrow goes by what is seen now, also before the picture heard that it was scrolled',
  opened(async (on) => {
    await over(on, 'Mark up')
    await key(on, 'ArrowRight', {}, layer(on))
    stage(on).scrollTop = 800
    await key(on, 'ArrowRight', {}, layer(on))
    assert.deepEqual(drawnAt(on.root.all('.mark-cross')[0]!), [200, 950])
  })
)

test(
  'a press of the mouse on a step or on the size leaves the keyboard on the picture, where Space scrolls',
  opened(async (on) => {
    for (const label of ['Next picture', 'Previous picture', 'Fit', 'Actual size']) {
      find(on, label).focus()
      await byMouse(on, label)
      assert.ok(focused() === dialog(on), label)
    }
    await over(on, 'Mark up')
    for (const label of ['Fit', 'Actual size', 'Next picture', 'Previous picture']) {
      find(on, label).focus()
      await byMouse(on, label)
      await draw(on)
      assert.ok(focused() === layer(on), `${label} while it is marked`)
    }
  })
)

test(
  'a key on a step or on the size leaves the keyboard on that button',
  opened(async (on) => {
    for (const label of ['Next picture', 'Previous picture']) {
      await byKey(on, label)
      assert.ok(focused() === find(on, label), label)
    }
    await byKey(on, 'Fit')
    assert.ok(focused() === find(on, 'Actual size'))
  })
)

test(
  'the size changed with the mouse leaves the keyboard in the note that is open',
  opened(async (on) => {
    await over(on, 'Mark up')
    await drag(on, [30, 40])
    const own = field(on)!
    for (const label of ['Fit', 'Actual size']) {
      await byMouse(on, label)
      await draw(on)
      assert.ok(field(on) === own && focused() === own, label)
    }
  })
)

for (const press of [byMouse, byKey])
  test(
    `the keyboard is on the picture once the newer one is shown ${press === byKey ? 'by key' : 'with the mouse'}`,
    inEnglish(async () => {
      let now: Partial<ItemDetail> = { pictures: [MAP] }
      await opened(
        async (on) => {
          now = { pictures: [{ id: 'p9', name: 'Bed map', at: 2_000 }] }
          await on.change([ask(1, { questionId: 'q2', question: 'And now?' })])
          await on.settle()
          await press(on, 'Show the newer one')
          assert.ok(focused() === dialog(on))
        },
        { details: () => now }
      )()
    })
  )

test(
  'the steps say how to reach another picture while the arrows scroll',
  opened(async (on) => {
    assert.match(find(on, 'Next picture').attributes.title!, /^Next picture \(→\)\..* Fit and then →\.$/)
    assert.match(find(on, 'Previous picture').attributes.title!, /^Previous picture \(←\)\..* Fit and then ←\.$/)
  })
)

for (const press of [byMouse, byKey])
  test(
    `a note removed ${press === byKey ? 'by key brings the next one into sight' : 'with the mouse leaves the picture as it stands'}`,
    opened(
      async (on) => {
        pins(on)[0]!.press()
        await on.settle()
        await press(on, 'Remove')
        await on.settle()
        assert.ok(focused() === pins(on)[0] && focused().attributes['aria-label'] === 'Note 2: Words b')
        assert.equal(focused().broughtInSight, press === byKey)
      },
      holding(note('a', 1, { x: 30, y: 40 }), note('b', 2, { x: 1_500, y: 1_100 }))
    )
  )

test(
  'the field of a note does not scroll the picture as it takes the keyboard, and a mark keeps its distance from the edge',
  opened(async (on) => {
    await over(on, 'Mark up')
    await drag(on, [30, 40])
    assert.ok(focused() === field(on))
    assert.ok(!focused().broughtInSight)
    for (const mark of ['.note-pin', '.mark-cross'])
      assert.match(STYLES, new RegExp(`\\n\\${mark} \\{[^}]*scroll-margin: 16px;`), mark)
  })
)

/** The stage becomes as large as that, as a browser tells it. */
async function resize(on: Panel, clientWidth: number, clientHeight = 300): Promise<void> {
  Object.assign(stage(on), { clientWidth, clientHeight })
  await draw(on)
}
test(
  'the mark of an open note comes back into sight as the panel gets narrower or lower, and not while one is drawn',
  opened(async (on) => {
    await over(on, 'Mark up')
    await drag(on, [380, 280])
    await on.type('Wider', field(on))
    const isSeen = () => {
      const [x, y] = drawnAt(pins(on)[0]!)
      const [left, top] = [x! - stage(on).scrollLeft, y! - stage(on).scrollTop]
      return left >= 0 && left <= stage(on).clientWidth && top >= 0 && top <= stage(on).clientHeight
    }
    await resize(on, 250)
    assert.ok(isSeen(), 'narrower')
    stage(on).scrollTo(0, 0)
    await on.settle()
    await resize(on, 250, 200)
    assert.ok(isSeen(), 'lower')
    assert.equal(field(on)!.attributes.value, 'Wider')
    stage(on).scrollTo(900, 900)
    await on.settle()
    layer(on).send('pointerdown', { button: 0, pointerId: 1, clientX: 20, clientY: 20 })
    await resize(on, 240, 200)
    assert.deepEqual(scrolled(on), [900, 900], 'nothing moves under a press')
  })
)
