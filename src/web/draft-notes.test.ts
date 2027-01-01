// The notes in the saved drafts: whatever becomes of the draft around them, they stay until they are sent or removed.
import { assert, test } from 'orca/testing'
import type { Board, BotItem } from '../protocol'
import { MAX_NOTE, MAX_NOTES, type Note } from '../notes'
import { carryStored } from '../orca-bridge'
import { NOW, item } from '../test-fixtures'
import {
  changedDrafts,
  hasRoom,
  joinedNotes,
  lockedNotes,
  mergedDrafts,
  putNote,
  removeNote,
  stillKept,
  storedFrom,
  storedNotes,
  unsentNotes,
  withoutNotes
} from './draft-notes'
import { startDraft, type Draft, type Drafts } from './drafts'

const KEY = 'Cofounder#7'
const note = (id: string, text = `Words ${id}`, fields: Partial<Note> = {}): Note => ({
  id,
  question: { id: 'q1', text: 'Path?' },
  file: { id: 'ask-1-0', name: 'beds.png' },
  place: { x: 10, y: 20 },
  size: { w: 800, h: 600 },
  text,
  ...fields
})
const drafted = (fields: Partial<Draft> = {}): Draft => ({
  ...startDraft('q1', [{ question: 'Path?', replies: [] }], NOW),
  ...fields
})
const asking = (fields: Partial<BotItem> = {}) =>
  item({ number: 7, bot: 'Cofounder', questionId: 'q1', question: 'Path?', ...fields })
const board = (items: BotItem[], sendings: Board['sendings'] = []) => ({
  items,
  failures: [],
  readAt: { Cofounder: NOW },
  sendings
})
const textsIn = (drafts: Drafts) => unsentNotes(drafts[KEY]).map(({ text }) => text)
const sending = (state: 'sent' | 'unknown' | 'waiting', ...notes: string[]) => ({
  id: 's1',
  bot: 'Cofounder',
  number: 7,
  server: null,
  question: { id: 'q1', text: 'Path?' },
  notes,
  state,
  at: NOW
})

test('a note is added, changed and removed by its id, in the order they were put', () => {
  let drafts: Drafts = {}
  drafts = putNote(drafts, KEY, note('a'), NOW)
  drafts = putNote(drafts, KEY, note('b'), NOW)
  drafts = putNote(drafts, KEY, note('a', 'Wider'), NOW)
  assert.deepEqual(textsIn(drafts), ['Wider', 'Words b'])
  drafts = removeNote(drafts, KEY, 'a')
  assert.deepEqual(textsIn(drafts), ['Words b'])
  assert.deepEqual(removeNote(drafts, KEY, 'b'), {}, 'nothing else was begun')
})

test('a note without words is none to send', () => {
  assert.deepEqual(textsIn(putNote({}, KEY, note('a', '  '), NOW)), [])
})

test('whatever a draft becomes, its notes stay, as they are now', () => {
  const before = { [KEY]: drafted({ typed: { 'Path?': 'May' }, notes: [note('a')] }) }
  for (const next of [null, startDraft('q2', [], NOW), drafted({ notes: [note('old')] })])
    assert.deepEqual(textsIn(changedDrafts(before, KEY, () => next, NOW)), ['Words a'])
  const gone = changedDrafts({ [KEY]: drafted() }, KEY, () => null, NOW)
  assert.deepEqual(gone, {})
})

test('the notes stay as their item is answered, moves on, is asked anew or closes, and their draft goes', () => {
  const answered = { yourAnswer: { at: NOW + 1, asked: 'q1', answers: [], noReply: false }, answeredAt: NOW + 1 }
  const boards = {
    answered: board([asking(answered)]),
    'at work': board([asking({ status: 'in_progress', question: null, questionId: null })]),
    'asked anew': board([asking({ questionId: 'q2' })]),
    closed: board([])
  }
  for (const [what, now] of Object.entries(boards)) {
    const drafts = { [KEY]: drafted({ held: { 'Path?': 'Yes' }, notes: [note('a'), note('b')] }) }
    const kept = stillKept(drafts, now)
    assert.deepEqual(textsIn(kept), ['Words a', 'Words b'], what)
    assert.equal(stillKept(kept, now), kept, `${what}: the same object once nothing goes`)
  }
  const held = stillKept({ [KEY]: drafted({ held: { 'Path?': 'Yes' }, notes: [note('a')] }) }, boards.closed)
  assert.deepEqual(held[KEY]!.held, {}, 'the answer begun goes with its item, as without notes')
})

test('a note goes from those to send only once the worker says it was sent', () => {
  const drafts = { [KEY]: drafted({ notes: [note('a'), note('b')] }) }
  assert.equal(stillKept(drafts, board([asking()], [sending('waiting', 'a')])), drafts)
  assert.equal(stillKept(drafts, board([asking()], [sending('unknown', 'a')])), drafts)
  const sent = stillKept(drafts, board([asking()], [sending('sent', 'a')]))
  assert.deepEqual(textsIn(sent), ['Words b'])
  assert.deepEqual(
    sent[KEY]!.notes!.map(({ id, sent }) => [id, sent]),
    [
      ['a', NOW],
      ['b', undefined]
    ],
    'it still shows beside its question'
  )
  const asked = stillKept(sent, board([asking({ questionId: 'q2' })], [sending('sent', 'a')]))
  assert.deepEqual(
    asked[KEY]!.notes!.map(({ id }) => id),
    ['b'],
    'until the bot asks something else'
  )
})

test('notes of a bot that could not be read stay as they are', () => {
  const drafts = { [KEY]: drafted({ notes: [{ ...note('a'), sent: NOW }] }) }
  assert.equal(stillKept(drafts, { items: [], failures: [{ bot: 'Cofounder', reason: 'away' }] }), drafts)
})

test('an item takes 20 long notes, in Korean as many as one message carries, and says so before one is begun', () => {
  for (const [letter, most] of [
    ['a', MAX_NOTES],
    ['길', 15]
  ] as const) {
    let drafts: Drafts = {}
    let count = 0
    while (hasRoom(drafts[KEY]) && count < 50)
      drafts = putNote(drafts, KEY, note(`n${count++}`, letter.repeat(MAX_NOTE)), NOW)
    assert.ok(count >= most, `${letter}: ${count}`)
    assert.equal(unsentNotes(drafts[KEY]).length, count, 'none that had room is refused')
    const before = drafts
    for (let more = 0; more < 10; more++)
      drafts = putNote(drafts, KEY, note(`more${more}`, letter.repeat(MAX_NOTE)), NOW)
    assert.ok(unsentNotes(drafts[KEY]).length <= MAX_NOTES)
    assert.deepEqual(unsentNotes(drafts[KEY]).slice(0, count), unsentNotes(before[KEY]), 'and none kept is lost')
  }
})

test('notes that were sent take no room from new ones', () => {
  const sent = Array.from({ length: 40 }, (_, at) => ({ ...note(`s${at}`, '길'.repeat(MAX_NOTE)), sent: NOW + at }))
  const drafts = putNote({ [KEY]: drafted({ notes: sent }) }, KEY, note('a'), NOW)
  assert.deepEqual(textsIn(drafts), ['Words a'])
  const stored = storedNotes(drafts[KEY]!.notes!)
  carryStored({ key: 'notes', value: stored })
  assert.ok(new TextEncoder().encode(JSON.stringify(stored)).length < 60 * 1024, 'a panel message carries them')
  assert.ok(stored.some(({ id }) => id === 'a') && stored.some(({ id }) => id === 's39'), 'the oldest sent go first')
})

test('what was read back joins what was begun meanwhile, and takes nothing from it', () => {
  const words = drafted({ typed: { 'Path?': 'May' } })
  const onlyNotes = putNote({}, KEY, note('a'), NOW)
  const both = mergedDrafts({ [KEY]: words }, onlyNotes)
  assert.deepEqual(both[KEY], { ...words, notes: [note('a')] })
  const newer = drafted({ typed: { 'Path?': 'June' } })
  assert.equal(mergedDrafts({ [KEY]: words }, { [KEY]: newer })[KEY], newer)
})

test('the notes stored and those begun before they were read are both kept', () => {
  const both = mergedDrafts({ [KEY]: drafted({ notes: [note('a')] }) }, putNote({}, KEY, note('b'), NOW))
  assert.deepEqual(textsIn(both), ['Words a', 'Words b'])
})

test('notes of two panels are joined by their id: of each the words written since, less those either removed', () => {
  const join = (
    base: Note[],
    mine: Note[],
    theirs: Note[],
    removed: { mine?: Record<string, number>; theirs?: Record<string, number> } = {}
  ) =>
    joinedNotes(
      base,
      { notes: mine, removed: removed.mine ?? {} },
      { notes: theirs, removed: removed.theirs ?? {} }
    ).notes.map(({ text }) => text)
  const [a, b, c] = [note('a'), note('b'), note('c')]
  assert.deepEqual(join([a], [a, c], [a, b]), ['Words a', 'Words b', 'Words c'])
  assert.deepEqual(join([a], [note('a', 'Mine')], [a]), ['Mine'])
  assert.deepEqual(join([a], [a], [note('a', 'Theirs')]), ['Theirs'])
  assert.deepEqual(join([a, b], [b], [a, b], { mine: { a: NOW } }), ['Words b'])
  assert.deepEqual(join([a, b], [a, b], [b], { theirs: { a: NOW } }), ['Words b'])
  assert.deepEqual(join([a], [note('a', 'Mine')], [], { theirs: { a: NOW } }), ['Mine'], 'typed since')
  assert.deepEqual(join([a], [a], []), ['Words a'], 'missing is not removed')
})

test('a note is locked from its press until it is taken back or refused, and for good once it was sent', () => {
  const locked = (state: 'waiting' | 'sending' | 'unknown' | 'sent' | 'refused') =>
    lockedNotes([{ ...sending('sent', 'a'), state }]).has('a')
  assert.deepEqual((['waiting', 'sending', 'unknown', 'sent', 'refused'] as const).map(locked), [
    true,
    true,
    true,
    true,
    false
  ])
  const drafts = { [KEY]: drafted({ notes: [note('a'), { ...note('b'), sent: NOW }] }) }
  const locks = new Set(['a'])
  assert.equal(putNote(drafts, KEY, note('a', 'Other'), NOW, locks), drafts)
  assert.equal(removeNote(drafts, KEY, 'a', locks), drafts)
  assert.equal(putNote(drafts, KEY, note('b', 'Other'), NOW), drafts, 'the bot has the words it was sent with')
  assert.deepEqual(textsIn(putNote(drafts, KEY, note('a', 'Other'), NOW)), ['Other'])
})

test('the drafts are stored without their notes, which have a place of their own', () => {
  const words = drafted({ typed: { 'Path?': 'May' } })
  assert.deepEqual(withoutNotes({ [KEY]: { ...words, notes: [note('a')] } }), { [KEY]: words })
})

test('only notes in the shape they are written in are read back', () => {
  const good = { ...note('a', 'x', { place: { x: 1, y: 2, w: 3, h: 4 } }), sent: NOW }
  const bad = [
    null,
    'a',
    { ...note('b'), text: 5 },
    { ...note('c'), place: { x: -1, y: 0 } },
    { ...note('d'), question: null },
    { ...note('e'), sent: 'yes' },
    { ...note('f'), size: { w: Infinity, h: 1 } },
    note('g', 'a'.repeat(MAX_NOTE + 1))
  ]
  const removed = { x: NOW, old: NOW - 30 * 86_400_000, odd: 'yes' }
  assert.deepEqual(storedFrom({ notes: [good, ...bad], removed }, NOW), { notes: [good], removed: { x: NOW } })
  for (const nothing of [null, {}, 'x', 5, []]) assert.deepEqual(storedFrom(nothing, NOW), { notes: [], removed: {} })
})
