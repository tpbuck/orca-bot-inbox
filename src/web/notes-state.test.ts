// What became of each note goes by its id, whatever it was sent with.
import { assert, test } from 'orca/testing'
import { letterAt, wordsSent } from '../test-fixtures'
import type { NoteSending } from '../protocol'
import type { DraftNote } from './draft-notes'
import { asSent, elsewhere, goingWith, groupsOf, nextNumber, notesLeft, standOf, withPressed } from './notes-state'

const question = { id: 'q1', text: 'Which bed?' }
const note = (id: string, fields: Partial<DraftNote> = {}): DraftNote => ({
  id,
  number: letterAt(id),
  question,
  file: { id: 'p1', name: 'Bed map' },
  place: { x: 1, y: 2 },
  size: { w: 8, h: 6 },
  text: `Words ${id}`,
  ...fields
})
const sending = (id: string, notes: string[], fields: Partial<NoteSending> = {}): NoteSending => ({
  id,
  number: 1,
  bot: 'Gardener',
  question,
  notes,
  words: wordsSent(...notes),
  state: 'waiting',
  at: 1,
  ...fields
})

test('a note that moved from a press to an answer stands as the answer has it', () => {
  const all = [
    sending('s1', ['a'], { state: 'refused', reason: 'The bot asked something else' }),
    sending('s2', ['a', 'b'], { state: 'sent', answer: true })
  ]
  assert.equal(standOf(note('a'), all).is, 'sent')
  assert.deepEqual(standOf(note('a'), all.slice(0, 1)), { is: 'unsent', reason: 'The bot asked something else' })
  assert.deepEqual(standOf(note('c'), all), { is: 'unsent', reason: null })
  assert.deepEqual(standOf(note('c', { sent: 5 }), all), { is: 'sent', sending: null })
})

test('a note in doubt that is sent anew is on its way, not in doubt', () => {
  const all = [sending('s1', ['a'], { state: 'unknown' }), sending('s2', ['a'])]
  assert.equal(standOf(note('a'), all).is, 'waiting')
})

test('notes are grouped by what became of them, those to send first, each numbered in its group', () => {
  const notes = [note('a'), note('b'), note('c'), note('d')]
  const all = [sending('s1', ['a'], { state: 'sent' }), sending('s2', ['c'], { state: 'unknown' })]
  assert.deepEqual(
    groupsOf(notes, all).map(({ stand, notes: own }) => [stand.is, own.map(({ id }) => id).join('')]),
    [
      ['unsent', 'bd'],
      ['unknown', 'c'],
      ['sent', 'a']
    ]
  )
})

test('each sending keeps a part of its own, the latest first, from the moment it waits till it is sent', () => {
  const notes = [note('a'), note('b'), note('c')]
  const keysOf = (...states: NoteSending['state'][]) =>
    groupsOf(
      notes,
      states.map((state, at) => sending(`s${at}`, [notes[at]!.id], { state }))
    ).map(({ key, notes: own }) => [key, own.map(({ id }) => id).join('')])
  const parts = [
    ['unsent', 'c'],
    ['s1', 'b'],
    ['s0', 'a']
  ]
  assert.deepEqual(keysOf('sent', 'waiting'), parts)
  assert.deepEqual(keysOf('sent', 'sent'), parts)
})

test('a new note has the number after the highest the item has, whatever was removed or sent', () => {
  assert.equal(nextNumber([]), 1)
  assert.equal(nextNumber([note('a', { sent: 5 }), note('d')]), 5)
})

test('words written since a note was sent did not go with it: it stands as not sent', () => {
  const all = [sending('s1', ['a'], { state: 'sent' })]
  assert.equal(standOf(note('a'), all).is, 'sent')
  assert.equal(standOf(note('a', { text: 'Wider, and lower' }), all).is, 'unsent')
})

test('the same question asked again is another question, and so is another of several asked at once', () => {
  const again = { id: 'q2', text: question.text }
  const other = { id: 'q1', text: 'Which path?' }
  const notes = [note('a'), note('b', { question: again }), note('c', { question: other })]
  assert.deepEqual(
    elsewhere(notes, [question]).map((one) => [one.question, one.notes.map(({ id }) => id)]),
    [
      [again, ['b']],
      [other, ['c']]
    ]
  )
})

test('with an answer go the notes still to send on the questions it answers, and no other', () => {
  const notes = [
    note('a'),
    note('empty', { text: ' ' }),
    note('sent'),
    note('doubt'),
    note('other', { question: { id: 'q1', text: 'Which path?' } }),
    note('earlier', { question: { id: 'q0', text: question.text } })
  ]
  const all = [sending('s1', ['sent'], { state: 'sent' }), sending('s2', ['doubt'], { state: 'unknown' })]
  const going = (answered: string[]) => goingWith(notes, all, 'q1', answered).map(({ id }) => id)
  assert.deepEqual(going([question.text]), ['a'])
  assert.deepEqual(going([question.text, 'Which path?']), ['a', 'other'])
  assert.deepEqual(going([]), [])
})

test('notes left are those with words that are not sent, and those in doubt by themselves', () => {
  const notes = [note('a'), note('b'), note('c'), note('d', { text: '' })]
  const all = [sending('s1', ['b'], { state: 'unknown' }), sending('s2', ['c'])]
  assert.deepEqual(notesLeft(notes, all), { unsent: 1, unknown: 1 })
})

test('a note is sent without what only the panel keeps of it', () => {
  assert.deepEqual(asSent(note('a', { sent: 3, changed: 2, removing: 4 })), note('a'))
})

test('a press counts until the board tells of it, one with an answer until the board says its notes went', () => {
  const press = sending('s1', ['a'])
  assert.deepEqual(withPressed([], [press]), [press])
  assert.deepEqual(withPressed([{ ...press, state: 'sent' }], [press]), [{ ...press, state: 'sent' }])
  const answer = sending('here', ['a'], { answer: true, state: 'sent' })
  const told = sending('there', ['a'], { answer: true, state: 'sent' })
  assert.deepEqual(withPressed([], [answer]), [answer])
  assert.deepEqual(withPressed([told], [answer]), [told])
  // while it waits, an older sending of the same note is not it
  assert.equal(withPressed([told], [{ ...answer, state: 'waiting' }]).length, 2)
})
