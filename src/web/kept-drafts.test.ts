// Two panels, or one and its store, each with a copy of the drafts: what stays of both.
import { assert, test } from 'orca/testing'
import { begun, startDraft, type Draft, type Drafts } from './drafts'
import {
  isSameStored,
  joinDrafts,
  keptFrom,
  MAX_REMOVED,
  NO_KEPT,
  stampDrafts,
  storedForm,
  versionOf,
  type KeptDrafts
} from './kept-drafts'

const KEY = 'Cofounder#7'
const ASKS = [{ question: 'Path?', replies: [{ label: 'Yes', recommended: true }] }]
/** As an earlier panel left it at that time. */
const typed = (words: string, at: number, fields: Partial<Draft> = {}): Draft => ({
  ...startDraft('q1', ASKS, at),
  typed: { 'Path?': words },
  ...fields
})
const kept = (drafts: Drafts, fields: Partial<KeptDrafts> = {}): KeptDrafts => ({ ...NO_KEPT, drafts, ...fields })
const wordsIn = ({ drafts }: Pick<KeptDrafts, 'drafts'>, key = KEY) => drafts[key]?.typed['Path?']

let panels = 0
/** A panel on a store it shares: `change` is what the person does in it, `sync` its next read and write. */
function panelOn(store: { value: unknown }) {
  const me = `panel${panels++}`
  let mine = NO_KEPT
  let known: Drafts | null = null
  let syncedAt = 0
  let heard: string[] = []
  const leaving = new Map<string, number>()
  return {
    leaving,
    heard: () => heard,
    words: (key = KEY) => wordsIn(mine, key),
    draft: (key = KEY) => mine.drafts[key],
    change: (next: Draft | null, now: number, key = KEY) => {
      const { [key]: _, ...others } = mine.drafts
      mine = stampDrafts(mine, next ? { ...others, [key]: next } : others, now, me)
    },
    /** What the board says, which both panels hear. */
    told: (next: Drafts) => (mine = stampDrafts(mine, next, null, me)),
    /** `stored` is what it read, when another wrote since. */
    sync: (now: number, stored = store.value) => {
      const all = joinDrafts({ mine, theirs: keptFrom(stored), known, syncedAt, leaving })
      const next = storedForm(all.store)
      mine = all.here
      known = all.known
      heard = all.leavingThere
      syncedAt = now
      const isWritten = !isSameStored(next, store.value)
      store.value = JSON.parse(JSON.stringify(next))
      return isWritten
    }
  }
}
const two = (words?: string) => {
  const store = { value: {} as unknown }
  const [a, b] = [panelOn(store), panelOn(store)]
  if (words) a.change(typed(words, 0), 100)
  for (const one of [a, b]) one.sync(100)
  return { store, a, b, stored: () => keptFrom(store.value) }
}

test('what each panel writes on an item of its own is kept, whoever saves last', () => {
  const { a, b, stored } = two()
  a.change(typed('by A', 0), 200)
  b.change(typed('by B', 0), 210, 'Cofounder#8')
  for (const one of [a, b, a, b]) one.sync(300)
  assert.deepEqual([wordsIn(stored()), wordsIn(stored(), 'Cofounder#8')], ['by A', 'by B'])
  assert.deepEqual([a.words('Cofounder#8'), b.words()], ['by B', 'by A'])
})

test('words sent or removed stay gone, though another panel holds them, or an older half of them', () => {
  const { a, b, stored } = two('half a sen')
  a.change(typed('half a sentence', 0), 200)
  a.change(null, 300)
  a.sync(300)
  // the other slept: hours later it writes on something else
  b.change(typed('other', 0), 9_000_000, 'Cofounder#8')
  b.sync(9_000_000)
  a.sync(9_000_001)
  assert.deepEqual([wordsIn(stored()), a.words(), b.words()], [undefined, undefined, undefined])
  assert.ok(!JSON.stringify(stored()).includes('half'), 'no word of it is kept to remember that')
})

test('words removed stay gone when the other panel marked its copy as of an item that left, and came back', () => {
  const { a, b, stored } = two('Words')
  a.change(typed('', 0), 200)
  a.sync(200)
  b.told({ [KEY]: { ...b.draft()!, gone: 300 } })
  b.told({ [KEY]: { ...b.draft()!, gone: undefined } })
  b.sync(400)
  assert.deepEqual([wordsIn(stored()), b.words()], [undefined, undefined])
})

test('words written anew after they were removed are words again in both', () => {
  const { a, b } = two('Words')
  a.change(null, 200)
  a.change(typed('Again', 0), 201)
  a.sync(201)
  b.sync(300)
  assert.equal(b.words(), 'Again')
})

test('what is taken back with Undo stays back, also once the other panel heard of what was undone', () => {
  const { a, b, stored } = two('Words')
  const before = a.draft()!
  a.change({ ...before, held: { 'Path?': 'Yes' } }, 200)
  for (const one of [a, b]) one.sync(200)
  a.change(before, 300)
  for (const one of [b, a, b]) one.sync(300)
  for (const one of [a.draft()!, b.draft()!, stored().drafts[KEY]!]) {
    const { by: _, ...draft } = one
    const { by: __, ...was } = before
    assert.deepEqual(draft, was)
  }
})

test('words missing in the store are not taken for removed: another save may have gone over them', () => {
  const { store, a, stored } = two('Words')
  store.value = {}
  a.sync(200)
  assert.equal(wordsIn(stored()), 'Words')
})

test('of a draft that both panels changed unseen, the words of both stay, the last written last', () => {
  const { a, b, stored } = two()
  a.change(typed('By the pond', 0), 200)
  b.change(typed('By the gate', 0), 210)
  for (const one of [a, b, a]) one.sync(300)
  assert.equal(wordsIn(stored()), 'By the pond\nBy the gate')
  assert.deepEqual([a.words(), b.words()], [wordsIn(stored()), wordsIn(stored())])
})

test('words that go on from the same ones are not there twice', () => {
  const texts: [string, string, string, string][] = [
    ['Only', 'Only by the pond', 'Only by', 'Only by the pond'],
    ['Only', 'Only by', 'Only by the pond', 'Only by the pond'],
    ['Gate', 'Pond\nGate', 'Gate and fence', 'Pond\nGate and fence'],
    ['Only the', 'Only the pond', 'Only the gate', 'Only the pond\nOnly the gate'],
    ['a', 'a cat on a mat', 'b', 'a cat on a mat\nb']
  ]
  for (const [before, mine, theirs, both] of texts) {
    const { a, b, stored } = two(before)
    a.change(typed(mine, 0), 200)
    b.change(typed(theirs, 0), 210)
    for (const one of [a, b, a, b]) one.sync(300)
    assert.equal(wordsIn(stored()), both)
  }
})

test('words typed on in one panel replace those the other shows', () => {
  const { a, b } = two('Only')
  b.change(typed('Only by', 0), 200)
  for (const one of [b, a]) one.sync(200)
  a.change(typed('On', 0), 300)
  for (const one of [a, b]) one.sync(300)
  assert.deepEqual([a.words(), b.words()], ['On', 'On'])
})

test('words for a question before the one the newer draft is on wait in its field, as no answer', () => {
  const store = { value: { [KEY]: typed('Early', 100) } as unknown }
  const a = panelOn(store)
  const now = [{ question: 'Gate?', replies: [] }]
  a.change({ ...startDraft('q2', now, 200), typed: { 'Gate?': 'Late' } }, 200)
  a.sync(300)
  assert.deepEqual([a.draft()!.typed, a.draft()!.moved], [{ 'Gate?': 'Early\nLate' }, 'Gate?'])
})

test('while an answer leaves, what is written in another panel waits: for Undo, or for what is left', () => {
  for (const isUndone of [true, false]) {
    const { a, b, stored } = two('Words')
    a.change({ ...a.draft()!, held: { 'Path?': 'Words' } }, 200)
    a.leaving.set(KEY, 5_000)
    b.change(typed('By the gate', 0), 210)
    for (const one of [a, b, a]) one.sync(300)
    assert.equal(a.words(), 'Words', 'the card that sends it is left alone')
    assert.match(wordsIn(stored())!, /By the gate/)
    a.leaving.delete(KEY)
    a.change(isUndone ? typed('Words', 0) : null, 400)
    for (const one of [a, b]) one.sync(500)
    assert.equal(a.words()!.includes('By the gate'), true)
    assert.equal(b.words(), a.words())
    if (isUndone) assert.match(a.words()!, /Words/)
  }
})

test('that an answer is leaving is told to the other panels, and not to one opened since', () => {
  const { store, a, b } = two('Words')
  a.leaving.set(KEY, 5_000)
  a.sync(200)
  b.sync(200)
  assert.deepEqual([b.heard(), b.draft()!.leaving], [[KEY], 5_000])
  const late = panelOn(store)
  late.sync(300)
  assert.deepEqual(late.heard(), [], 'the panel that gave it may have closed')
  a.leaving.delete(KEY)
  for (const one of [a, b, late]) one.sync(400)
  assert.deepEqual([b.draft()!.leaving, late.draft()!.leaving, b.heard()], [undefined, undefined, []])
})

test('once all is the same nothing more is written, however often each looks', () => {
  const { a, b } = two('Words')
  a.change({ ...typed('One', 0), at: 100 }, 200, 'Cofounder#8')
  b.change({ ...typed('Two', 0), at: 100 }, 200, 'Cofounder#9')
  a.told({ ...Object.fromEntries([8, 7].map((n) => [`Cofounder#${n}`, a.draft(`Cofounder#${n}`)!])) })
  for (let at = 0; at < 4; at++) for (const one of [a, b]) one.sync(300 + at)
  assert.deepEqual([a.sync(400), b.sync(400), a.sync(401)], [false, false, false])
})

test('what was removed is remembered for the latest ones only, and a panel that slept longer brings none back', () => {
  const { store, a, b, stored } = two('Words')
  b.change(typed('Of B', 0), 150, 'Cofounder#8')
  a.change(null, 200)
  a.sync(200)
  for (let at = 1; at <= MAX_REMOVED + 20; at++) {
    a.change(typed('x', 0), 1_000 + at, `Cofounder#${100 + at}`)
    a.change(null, 1_000 + at, `Cofounder#${100 + at}`)
    a.sync(1_000 + at)
  }
  assert.equal(Object.keys(stored().removed).length, MAX_REMOVED)
  assert.ok(JSON.stringify(store.value).length < 8_000)
  b.sync(5_000)
  assert.deepEqual([b.words(), b.words('Cofounder#8')], [undefined, 'Of B'], 'what only it had is not lost by that')
})

test('a note changed on a draft leaves its words as old as they were', () => {
  const words = typed('Words', 100)
  const notes = [{ id: 'a' }] as never
  const noted = stampDrafts(kept({ [KEY]: words }), { [KEY]: { ...words, notes } }, 900, 'me')
  assert.deepEqual(versionOf(noted.drafts[KEY]!), versionOf(words))
  const gone = stampDrafts(noted, { [KEY]: { ...startDraft(null, [], 900), notes } }, 950, 'me')
  assert.deepEqual(gone.removed[KEY]!.by, versionOf(words))
  const all = joinDrafts({
    mine: gone,
    theirs: kept({ [KEY]: words }),
    known: { [KEY]: words },
    syncedAt: 0,
    leaving: new Map()
  })
  assert.equal(begun(all.here.drafts[KEY]), false)
  assert.deepEqual(all.here.drafts[KEY]!.notes, notes, 'and its notes stay')
  assert.deepEqual(all.store.drafts, {})
})

test('the store of before is read, and what is odd in it is left out', () => {
  assert.equal(wordsIn(keptFrom({ [KEY]: typed('Words', 100) })), 'Words')
  for (const by of [3, { a: 'x' }]) assert.deepEqual(keptFrom({ [KEY]: { ...typed('Words', 100), by } }).drafts, {})
  for (const removed of [null, 3, { [KEY]: 4 }, { [KEY]: { by: { a: 'x' }, at: 1 } }, { [KEY]: { by: null, at: 1 } }])
    assert.deepEqual(keptFrom({ removed }).removed, {})
  assert.deepEqual(keptFrom(null), NO_KEPT)
})

test('an answer that is sent, or words that are removed, take nothing that was not seen here', () => {
  // the other typed before, and could not save until after
  for (const first of ['a', 'b'] as const) {
    const { a, b, stored } = two('Words')
    b.change(typed('Words of B', 0), 200)
    if (first === 'b') b.sync(200)
    a.change(typed('Words of A', 0), 300)
    a.change(null, 310)
    for (const one of [a, b, a, b]) one.sync(400)
    assert.deepEqual([wordsIn(stored()), a.words(), b.words()], Array(3).fill('Words of B'), first)
  }
})

test('what is typed and sent or cleared before the first read takes none of the words kept', () => {
  const clears = (a: ReturnType<typeof panelOn>) => (a.change(null, 210), a.sync(220))
  const sends = (a: ReturnType<typeof panelOn>) => {
    a.leaving.set(KEY, 5_000)
    a.sync(220)
    a.leaving.delete(KEY)
    a.change(null, 230)
    a.sync(240)
  }
  for (const go of [clears, sends]) {
    const store = { value: { [KEY]: typed('Kept', 100) } as unknown }
    const a = panelOn(store)
    a.change(typed('Early', 0), 200)
    go(a)
    assert.deepEqual([wordsIn(keptFrom(store.value)), a.words()], ['Kept', 'Kept'])
  }
})

test('of two saves in the same instant the one written over is not lost, however much was written since', () => {
  const { store, a, b, stored } = two('By the')
  const read = store.value
  b.change(typed('By the pond', 0), 300)
  b.sync(300, read)
  // the other had read the store before that, and changed its own copy by itself
  a.change({ ...a.draft()!, stays: true }, 400)
  a.sync(400, read)
  a.change({ ...a.draft()!, changed: ['Path?'] }, 410)
  a.sync(410)
  for (const one of [b, a, b]) one.sync(500)
  assert.deepEqual([wordsIn(stored()), a.words(), b.words()], Array(3).fill('By the pond'))
})

test('a draft that many panels wrote in knows the latest of them, and is still newer than all before', () => {
  const store = { value: {} as unknown }
  const first = panelOn(store)
  first.change(typed('One', 0), 100)
  first.sync(100)
  for (let at = 1; at <= 12; at++) {
    const next = panelOn(store)
    next.sync(100 * at)
    next.change(typed(`Panel ${at}`, 0), 100 * at + 50)
    next.sync(100 * at + 60)
  }
  assert.ok(Object.keys(keptFrom(store.value).drafts[KEY]!.by!).length <= 5)
  first.sync(9_000)
  assert.equal(first.words(), 'Panel 12')
})

test('words typed after a removal are newer than it, whatever the clocks of the panels say', () => {
  for (const [what, ofA, ofB] of [
    ['set back in both', 0, 0],
    ['an hour behind in the one that types', 0, 3_600_000],
    ['an hour behind in the one that removed', 3_600_000, 0]
  ] as const) {
    const { a, b, stored } = two()
    const HOURS = 10_000_000
    a.change(typed('first', 0), HOURS + ofA)
    for (const one of [a, b]) one.sync(0)
    a.change(null, 5_000 + ofA)
    for (const one of [a, b]) one.sync(0)
    for (const [at, one] of [a, a, b, b, a].entries()) {
      one.change(typed(`again ${at}`, 0), 6_000 + (one === a ? ofA : ofB))
      for (const each of [one, a, b]) each.sync(0)
      assert.deepEqual([a.words(), b.words(), wordsIn(stored())], Array(3).fill(`again ${at}`), `${what}, ${at}`)
      one.change(null, 7_000 + (one === a ? ofA : ofB))
      for (const each of [one, a, b]) each.sync(0)
      assert.deepEqual([a.words(), b.words(), wordsIn(stored())], Array(3).fill(undefined), `${what}, ${at} removed`)
    }
  }
})
