import { assert, test } from 'orca/testing'
import { inLanguage } from '../test-fixtures'
import { draw, findAll, textOf, withClass } from './drawn'
import { LargePicture, PictureThumbs, loadPicture, loadPictures, stepPicture, type PictureState } from './pictures-view'

const BEDS = { id: 'e1-0', name: 'garden beds.png' }
const PATHS = { id: 'e1-1', name: 'paths.png' }
const SRC = 'data:image/png;base64,AAAA'
const ready: PictureState = { src: SRC }

function thumbs(
  pictures: { id: string; name: string }[],
  states: Record<string, PictureState>,
  current: string | null = null
) {
  const pressed: string[] = []
  const nodes = draw(
    PictureThumbs({
      pictures,
      states,
      current,
      onPick: (id: string) => pressed.push(`pick ${id}`),
      onOpen: (id: string) => pressed.push(`open ${id}`),
      onRetry: () => pressed.push('retry'),
      onBroken: (id: string) => pressed.push(`broken ${id}`)
    })
  )
  return { nodes, pressed, buttons: findAll(nodes, (node) => node.type === 'button') }
}

test('a question with no picture draws nothing', () => {
  assert.deepEqual(thumbs([], {}).nodes, [])
})

test('the large picture is a button named after its file, which opens it', () => {
  const { nodes, buttons, pressed } = thumbs([BEDS], { 'e1-0': ready })
  assert.deepEqual(
    buttons.map((one) => one.props['aria-label']),
    ["Agrandir l'image garden beds.png"]
  )
  assert.deepEqual(
    findAll(nodes, (node) => node.type === 'img').map((img) => img.props.src),
    [SRC]
  )
  assert.match(textOf(nodes), /garden beds\.png/)
  ;(buttons[0]!.props.onClick as () => void)()
  assert.deepEqual(pressed, ['open e1-0'])
})

test('one picture is large, the others in a strip under it, whose press makes them the large one', () =>
  inLanguage('en', () => {
    const read = { 'e1-0': ready, 'e1-1': ready }
    const labels = (current: string | null) =>
      thumbs([BEDS, PATHS], read, current).buttons.map((one) => one.props['aria-label'])
    assert.deepEqual(labels(null), ['Enlarge picture garden beds.png', 'garden beds.png', 'paths.png'])
    assert.deepEqual(labels('e1-1'), ['Enlarge picture paths.png', 'garden beds.png', 'paths.png'])
    const { nodes, buttons, pressed } = thumbs([BEDS, PATHS], read)
    assert.match(textOf(nodes), /1 of 2/)
    ;(buttons[2]!.props.onClick as () => void)()
    ;(buttons[0]!.props.onClick as () => void)()
    assert.deepEqual(pressed, ['pick e1-1', 'open e1-0'])
    assert.equal(thumbs([BEDS], read).buttons.length, 1, 'alone, no strip')
    const lost = thumbs([BEDS, PATHS], { 'e1-0': 'failed', 'e1-1': ready })
    assert.match(textOf(lost.nodes), /garden beds\.png: this picture couldn't be read/)
  }))

test('a picture being read holds its place, with nothing to press', () => {
  const { nodes, buttons } = thumbs([BEDS], {})
  assert.equal(buttons.length, 0)
  assert.equal(findAll(nodes, (node) => node.props['aria-busy'] === 'true').length, 1)
})

test('a picture that cannot be read says why in one line naming it, and can be tried again when that may help', () =>
  inLanguage('en', () => {
    const line = (state: PictureState) => {
      const { nodes, buttons, pressed } = thumbs([BEDS], { 'e1-0': state })
      if (buttons.length) (buttons[0]!.props.onClick as () => void)()
      return [
        textOf(findAll(nodes, withClass('picture-why')))
          .replace(/\s+/g, ' ')
          .trim()
          .replace(/ Try again$/, ''),
        pressed.join()
      ]
    }
    assert.deepEqual(line('waiting'), ['garden beds.png: not copied from the NAS yet. Try again in a minute.', 'retry'])
    assert.deepEqual(line('unreachable'), ["garden beds.png: the NAS can't be reached.", 'retry'])
    assert.deepEqual(line('failed'), ["garden beds.png: this picture couldn't be read.", 'retry'])
    assert.deepEqual(line('size'), ["garden beds.png: this picture can't be shown, it is over 10 MB.", ''])
    assert.deepEqual(line('type'), [
      "garden beds.png: this picture can't be shown, only PNG, JPEG, GIF and WebP are.",
      ''
    ])
    assert.deepEqual(line('missing'), ["garden beds.png: this picture can't be shown, its file can't be read.", ''])
    assert.deepEqual(line('server'), ["garden beds.png: this picture can't be shown, it is on another computer.", ''])
    assert.deepEqual(line('broken'), ["garden beds.png: this picture can't be shown, its file is damaged.", ''])
  }))

test('a file that is no picture after all is reported as broken by its image', () => {
  const { nodes, pressed } = thumbs([BEDS], { 'e1-0': ready })
  const [img] = findAll(nodes, (node) => node.type === 'img')
  ;(img!.props.onError as () => void)()
  assert.deepEqual(pressed, ['broken e1-0'])
})

test('the large view names the picture, says which of how many, and steps, sizes and closes by its buttons', () => {
  const pressed: string[] = []
  const large = (pictures: { id: string; name: string }[], index: number, actual = false) =>
    draw(
      LargePicture({
        pictures,
        index,
        src: SRC,
        actual,
        onStep: (by: number) => pressed.push(`step ${by}`),
        onActual: () => pressed.push('size'),
        onClose: () => pressed.push('close')
      })
    )
  const nodes = large([BEDS, PATHS], 0)
  assert.match(textOf(nodes).replace(/\s+/g, ' '), /garden beds\.png 1 sur 2/)
  assert.equal(findAll(nodes, (node) => node.type === 'img')[0]!.props.alt, 'garden beds.png')
  for (const button of findAll(nodes, (node) => node.type === 'button')) {
    assert.ok(button.props['aria-label'] || textOf([button]).trim(), 'every button has a name')
    ;(button.props.onClick as (event: object) => void)({ detail: 0 })
  }
  assert.deepEqual(pressed, ['size', 'close', 'step -1', 'step 1'])
  // alone, there is nothing to step to
  assert.equal(findAll(large([BEDS], 0), withClass('large-step')).length, 0)
  assert.equal(findAll(large([BEDS], 0, true), withClass('actual')).length, 1)
})

test('stepping goes around the pictures that can be seen, past those that cannot', () => {
  const states = { a: ready, b: 'waiting', c: ready } as Record<string, PictureState>
  const pictures = ['a', 'b', 'c'].map((id) => ({ id, name: id }))
  assert.equal(stepPicture(pictures, states, 'a', 1), 'c')
  assert.equal(stepPicture(pictures, states, 'c', 1), 'a')
  assert.equal(stepPicture(pictures, states, 'a', -1), 'c')
  assert.equal(stepPicture(pictures, { a: ready }, 'a', 1), 'a')
})

test('a picture is asked for part by part, and joined', async () => {
  const asked: unknown[] = []
  const state = await loadPicture(
    async (input) => {
      asked.push(input)
      return { state: 'read', type: 'image/png', data: ['AAAA', 'BBBB'][input.part]!, parts: 2 }
    },
    { number: 7, bot: 'Seed Keeper', server: 'NAS' },
    'e1-0'
  )
  assert.deepEqual(state, { src: 'data:image/png;base64,AAAABBBB' })
  assert.deepEqual(asked, [
    { number: 7, bot: 'Seed Keeper', server: 'NAS', id: 'e1-0', part: 0 },
    { number: 7, bot: 'Seed Keeper', server: 'NAS', id: 'e1-0', part: 1 }
  ])
})

test('a refusal, or a request that fails, is a state of the picture and never an error', async () => {
  const item = { number: 7, bot: 'Seed Keeper', server: 'NAS' }
  assert.equal(await loadPicture(async () => ({ state: 'waiting' }), item, 'e1-0'), 'waiting')
  assert.equal(await loadPicture(async () => ({ state: 'unshown', reason: 'size' }), item, 'e1-0'), 'size')
  const failing = async () => {
    throw new Error('request timed out')
  }
  assert.equal(await loadPicture(failing, item, 'e1-0'), 'failed')
})

test('pictures load one after the other; an unreachable NAS is not asked again for the rest; a closed card stops', async () => {
  const got: string[] = []
  const run = (answers: Record<string, PictureState>, going: () => boolean = () => true) =>
    loadPictures(
      ['a', 'b', 'c'],
      async (id) => {
        got.push(`load ${id}`)
        return answers[id]!
      },
      (id, state) => got.push(`${id} ${typeof state === 'string' ? state : 'read'}`),
      going
    )
  await run({ a: ready, b: 'missing', c: ready })
  assert.deepEqual(got.splice(0), ['load a', 'a read', 'load b', 'b missing', 'load c', 'c read'])
  await run({ a: 'unreachable' })
  assert.deepEqual(got.splice(0), ['load a', 'a unreachable', 'b unreachable', 'c unreachable'])
  await run({ a: 'slow' })
  assert.deepEqual(got.splice(0), ['load a', 'a slow', 'b slow', 'c slow'])
  let open = true
  await run({ a: ready }, () => {
    const was = open
    open = false
    return was
  })
  assert.deepEqual(got.splice(0), ['load a'])
})
