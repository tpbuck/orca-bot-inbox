import { assert, test } from 'orca/testing'
import { MAX_PICTURE_BYTES, attachmentOf, pictureType, questionPictures } from './pictures'

const ID = '11111111-2222-4333-8444-555555555555'
const picture = (name: string, bytes: unknown = 2048) => ({
  path: `/home/gardener/agent-session-attachments/${ID}/${name}`,
  name,
  bytes
})
const T0 = 1_700_000_000_000
const comment = (id: string, seconds: number, data: Record<string, unknown>, who = 'bot') => ({
  id,
  kind: 'commented',
  at: T0 + seconds * 1000,
  actor: { kind: who },
  data: { text: 'Garden beds', ...data }
})
const moved = (id: string, seconds: number, from: string, to: string, who = 'bot') => ({
  id,
  kind: 'status',
  at: T0 + seconds * 1000,
  actor: { kind: who },
  data: { from, to }
})
const shown = (events: unknown[], eventId: string | null, status = 'needs_you') =>
  questionPictures({ item: { status, question: eventId ? { eventId } : null }, events } as never).map((one) => one.name)

test('the pictures on the comment that asks the current question are its pictures, in order', () => {
  const events = [
    comment('e1', 0, { ask: {}, images: [picture('beds.png'), picture('paths.webp')] }),
    moved('e2', 0, 'in_progress', 'needs_you')
  ]
  assert.deepEqual(questionPictures({ item: { status: 'needs_you', question: { eventId: 'e1' } }, events }), [
    { id: 'e1-0', name: 'beds.png', bytes: 2048, path: picture('beds.png').path, at: T0 },
    { id: 'e1-1', name: 'paths.webp', bytes: 2048, path: picture('paths.webp').path, at: T0 }
  ])
})

test('pictures a bot posts in a comment of its own just before or after the question are its pictures too', () => {
  const events = [
    comment('e1', 0, { images: [picture('before.png')] }),
    comment('e2', 0.4, { ask: {}, images: [picture('asked.png')] }),
    moved('e3', 0.4, 'in_progress', 'needs_you'),
    comment('e4', 300, { images: [picture('after.png')] })
  ]
  // the question's own pictures lead
  assert.deepEqual(shown(events, 'e2'), ['asked.png', 'before.png', 'after.png'])
})

test('a picture of the work, posted long before the question, is not one of its pictures', () => {
  const events = [comment('e1', 0, { images: [picture('progress.png')] }), comment('e2', 121, { ask: {} })]
  assert.deepEqual(shown(events, 'e2'), [])
})

test('pictures of an earlier question never show, answered, taken back or replaced', () => {
  const old = comment('e1', 0, { ask: {}, images: [picture('old.png')] })
  const loose = comment('e2', 1, { images: [picture('old-loose.png')] })
  const next = comment('e9', 30, { ask: {}, images: [picture('new.png')] })
  assert.deepEqual(shown([old, loose, comment('e3', 10, {}, 'owner'), next], 'e9'), ['new.png'], 'answered')
  assert.deepEqual(shown([old, loose, moved('e3', 10, 'needs_you', 'in_progress'), next], 'e9'), ['new.png'], 'left')
  assert.deepEqual(shown([old, next], 'e9'), ['new.png'], 'replaced')
  assert.deepEqual(shown([old, comment('e9', 30, { ask: {} })], 'e9'), [], 'the new question has none')
})

test("the person's own pictures are not the question's", () => {
  const events = [comment('e1', 0, { ask: {} }), comment('e2', 5, { images: [picture('mine.png')] }, 'owner')]
  assert.deepEqual(shown(events, 'e1'), [])
})

test('an item that no longer needs you has no question, so no pictures', () => {
  const events = [comment('e1', 0, { ask: {}, images: [picture('beds.png')] })]
  for (const status of ['in_progress', 'waiting', 'planned', 'done']) assert.deepEqual(shown(events, 'e1', status), [])
})

test("with no question recorded, the bot's latest comment, which the card shows as the ask, stands for it", () => {
  const events = [
    comment('e1', 0, { images: [picture('old.png')] }),
    comment('e2', 500, { images: [picture('beds.png')] }),
    moved('e3', 500, 'in_progress', 'needs_you')
  ]
  assert.deepEqual(shown(events, null), ['beds.png'])
  assert.deepEqual(shown([], null), [])
  // a question whose comment is not among the events shows none rather than another's
  assert.deepEqual(shown(events, 'e77'), [])
})

test('malformed pictures do no harm: what has no path is dropped, and a size that is no size reads as unknown', () => {
  const events = [
    comment('e1', 0, {
      ask: {},
      images: [null, 'x', { name: 'no-path.png' }, picture('beds.png', '12'), { path: `/a/${ID}/x.png`, bytes: 1 }]
    })
  ]
  const found = questionPictures({ item: { status: 'needs_you', question: { eventId: 'e1' } }, events } as never)
  assert.deepEqual(
    found.map(({ id, name, bytes }) => ({ id, name, bytes })),
    [
      { id: 'e1-3', name: 'beds.png', bytes: null },
      { id: 'e1-4', name: 'x.png', bytes: 1 }
    ]
  )
  assert.deepEqual(shown([comment('e1', 0, { ask: {}, images: 'beds.png' })], 'e1'), [])
})

test('a name cannot reorder or hide the words around it', () => {
  const events = [comment('e1', 0, { ask: {}, images: [{ ...picture('a.png'), name: 'beds\u202egnp.exe\n.png' }] })]
  assert.deepEqual(shown(events, 'e1'), ['bedsgnp.exe.png'])
})

test("an attachment is its folder's id and its file name, both plain", () => {
  assert.deepEqual(attachmentOf(`/home/gardener/agent-session-attachments/${ID}/the gardener's beds.png`), {
    id: ID,
    file: "the gardener's beds.png"
  })
  assert.deepEqual(attachmentOf(`C:\\orca\\agent-session-attachments\\${ID}\\beds.png`, '\\'), {
    id: ID,
    file: 'beds.png'
  })
  for (const path of [
    '',
    'beds.png',
    `/x/${ID}/`,
    `/x/${ID}/..`,
    `/x/${ID}/.`,
    `/x/${ID}/a\nb.png`,
    `/x/${ID}/a\u0000.png`,
    `/x/${ID}/a\u007f.png`,
    `/x/${ID}/a\\b.png`,
    '/x/not-a-uuid/beds.png',
    `/x/${ID}x/beds.png`,
    `/x/$(id)${ID}/beds.png`,
    '/x/../beds.png'
  ])
    assert.equal(attachmentOf(path), null, JSON.stringify(path))
})

test('only plain bitmap types show, whatever the case; SVG and the rest never do', () => {
  assert.equal(pictureType('beds.PNG'), 'image/png')
  assert.equal(pictureType('beds.jpg'), 'image/jpeg')
  assert.equal(pictureType('beds.jpeg'), 'image/jpeg')
  assert.equal(pictureType('beds.gif'), 'image/gif')
  assert.equal(pictureType('beds.webp'), 'image/webp')
  for (const name of ['beds.svg', 'beds.png.svg', 'beds.html', 'beds', 'png', 'beds.constructor'])
    assert.equal(pictureType(name), null, name)
  assert.equal(MAX_PICTURE_BYTES, 10 * 1024 * 1024)
})
