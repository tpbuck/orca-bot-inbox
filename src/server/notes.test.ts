// The saved list of notes on their way: what is written down before each step, and what that makes of a restart, a
// store that fails or a send of which nobody knows how it ended. The mail itself is in src/notes-worker.test.ts.
import { assert, test } from 'orca/testing'
import { MAX_NOTE, type Note } from '../notes'
import type { NoteRequest } from '../protocol'
import { noteMail, noteSender } from './notes'
import { inLanguage } from '../test-fixtures'

const BOT = 'Garden Builder'
const note = (id: string, text = `Words ${id}`): Note => ({
  id,
  question: { id: 'q1', text: 'Path?' },
  file: { id: 'ask-1-0', name: 'beds.png' },
  place: { x: 10, y: 20 },
  size: { w: 800, h: 600 },
  text
})
const request = (id: string, notes: Note[], more: Partial<NoteRequest> = {}): NoteRequest => ({
  id,
  bot: BOT,
  number: 7,
  server: null,
  question: { id: 'q1', text: 'Path?' },
  notes,
  ...more
})
const UNDO_MS = 20
const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))

/** A sender on a store that lives on over its restarts; `send` is what a mail does. */
function desk(send: (texts: string[]) => Promise<void> = async () => undefined) {
  const disk = new Map<string, string>()
  const went: string[][] = []
  const on = {
    disk,
    went,
    /** What was stored as each mail left. */
    storedAt: [] as string[],
    storeFails: false,
    readFails: false,
    refused: null as string | null,
    blocked: null as string | null
  }
  const open = () =>
    noteSender({
      store: {
        get: async (key) => {
          if (on.readFails) throw new Error('locked')
          return disk.has(key) ? JSON.parse(disk.get(key)!) : null
        },
        set: async (key, value) => {
          if (on.storeFails) throw new Error('full')
          disk.set(key, JSON.stringify(value))
        }
      },
      undoMs: UNDO_MS,
      inTurn: (_, run) => run(),
      blocked: () => on.blocked,
      prepare: async (_, notes) =>
        on.refused !== null
          ? { refused: on.refused }
          : {
              send: async () => {
                on.storedAt.push([...disk.values()].join())
                went.push(notes.map(({ text }) => text))
                await send(notes.map(({ text }) => text))
              }
            },
      changed: () => undefined,
      log: () => undefined
    })
  return Object.assign(on, { open })
}
type Sender = ReturnType<ReturnType<typeof desk>['open']>
const states = (sender: Sender) => sender.told().map(({ state, notes }) => [state, ...notes])
const inEnglish = (check: () => Promise<void>) => () => inLanguage('en', check)

test(
  'notes wait, then leave once, and what is under way is stored before the mail is',
  inEnglish(async () => {
    const on = desk()
    const sender = on.open()
    const answer = await sender.press(request('s1', [note('a'), note('b')]))
    assert.ok(answer.taken && answer.leavesAt > Date.now() - UNDO_MS)
    assert.deepEqual(states(sender), [['waiting', 'a', 'b']])
    assert.ok(!('held' in sender.told()[0]!), 'the board does not carry their words')
    assert.deepEqual(on.went, [])
    await pause(UNDO_MS * 3)
    assert.deepEqual(on.went, [['Words a', 'Words b']])
    assert.match(on.storedAt[0]!, /"state":"sending"/)
    assert.deepEqual(states(sender), [['sent', 'a', 'b']])
    assert.ok(![...on.disk.values()].join().includes('Words a'), 'nor does the store once they left')
  })
)

test(
  'notes taken back in time do not leave, and may be sent later; once they left they can not be taken back',
  inEnglish(async () => {
    const on = desk()
    const sender = on.open()
    await sender.press(request('s1', [note('a')]))
    assert.deepEqual(await sender.undo('s1'), { undone: true })
    await pause(UNDO_MS * 3)
    assert.deepEqual([on.went, states(sender)], [[], []])
    await sender.press(request('s2', [note('a')]))
    await pause(UNDO_MS * 3)
    assert.deepEqual(await sender.undo('s2'), { undone: false })
    assert.equal(on.went.length, 1)
  })
)

test(
  'a note leaves once, however often and with whatever else it is sent',
  inEnglish(async () => {
    const on = desk()
    const sender = on.open()
    const twice = await Promise.all([
      sender.press(request('s1', [note('a')])),
      sender.press(request('s1', [note('a')])),
      sender.press(request('s2', [note('a')]))
    ])
    assert.deepEqual(
      twice.map(({ taken }) => taken),
      [true, true, false],
      'the same request is the same press; another one finds nothing left'
    )
    await sender.press(request('s3', [note('a'), note('b')]))
    await pause(UNDO_MS * 3)
    assert.deepEqual(on.went, [['Words a'], ['Words b']])
    assert.equal((await sender.press(request('s4', [note('a'), note('b')]))).taken, false)
  })
)

test(
  'after a restart, notes that waited leave, and those on their way are not known to have arrived and stay',
  inEnglish(async () => {
    const on = desk()
    await on.open().press(request('s1', [note('a')]))
    const [stored] = [...on.disk]
    await pause(UNDO_MS * 3)
    assert.equal(on.went.length, 1)
    // the plugin stopped before they left
    on.disk.set(...stored!)
    on.went.length = 0
    const waited = on.open()
    await waited.start()
    await pause(UNDO_MS * 3)
    assert.deepEqual([on.went, states(waited)], [[['Words a']], [['sent', 'a']]])
    // it stopped while they left
    on.disk.set(stored![0], on.storedAt.at(-1)!)
    on.went.length = 0
    const left = on.open()
    await left.start()
    await pause(UNDO_MS * 3)
    assert.deepEqual([on.went, states(left)], [[], [['unknown', 'a']]])
    assert.equal((await left.press(request('s5', [note('a')]))).taken, false, 'not by an ordinary press')
  })
)

test(
  'of a mail that fails it is not known whether it arrived: it goes again only when the person says so, and only once',
  inEnglish(async () => {
    let fails = true
    const on = desk(async () => {
      if (fails) throw new Error('timed out after 20 s')
    })
    const sender = on.open()
    await sender.press(request('s1', [note('a'), note('b')]))
    await pause(UNDO_MS * 3)
    assert.deepEqual(states(sender), [['unknown', 'a', 'b']])
    fails = false
    await sender.press(request('s2', [note('a')], { again: true }))
    assert.deepEqual(states(sender), [
      ['unknown', 'a', 'b'],
      ['waiting', 'a']
    ])
    await sender.undo('s2')
    assert.deepEqual(states(sender), [['unknown', 'a', 'b']], 'taken back, it is as unknown as before')
    await sender.press(request('s3', [note('a')], { again: true }))
    await pause(UNDO_MS * 3)
    assert.deepEqual(states(sender), [
      ['unknown', 'b'],
      ['sent', 'a']
    ])
    assert.equal((await sender.press(request('s4', [note('a')], { again: true }))).taken, false)
    assert.equal(on.went.length, 2)
  })
)

test(
  '"They arrived" settles what the person sees and sends nothing',
  inEnglish(async () => {
    const on = desk(async () => {
      throw new Error('timed out')
    })
    const sender = on.open()
    await sender.press(request('s1', [note('a')]))
    assert.deepEqual(await sender.arrived('s1'), { settled: false }, 'there is nothing to settle while they wait')
    await pause(UNDO_MS * 3)
    assert.deepEqual(await sender.arrived('s1'), { settled: true })
    assert.deepEqual(states(sender), [['sent', 'a']])
    await pause(UNDO_MS * 3)
    assert.equal(on.went.length, 1)
    const after = on.open()
    await after.start()
    assert.deepEqual(states(after), [['sent', 'a']])
  })
)

test(
  'nothing leaves that could not be written down first, nor while it is not known what left before',
  inEnglish(async () => {
    const on = desk()
    const sender = on.open()
    on.readFails = true
    assert.equal((await sender.press(request('s1', [note('a')]))).taken, false)
    on.readFails = false
    on.storeFails = true
    const refused = await sender.press(request('s2', [note('a')]))
    assert.match(refused.taken ? '' : refused.reason, /could not be saved.*Nothing was sent/)
    on.storeFails = false
    assert.equal((await sender.press(request('s3', [note('a')]))).taken, true)
    on.storeFails = true
    await pause(UNDO_MS * 3)
    assert.deepEqual([on.went, states(sender)], [[], [['refused', 'a']]])
    on.storeFails = false
    assert.equal((await sender.press(request('s4', [note('a')]))).taken, true)
    await pause(UNDO_MS * 3)
    assert.deepEqual([on.went.length, states(sender)], [1, [['sent', 'a']]])
  })
)

test(
  'notes refused before their mail did not leave, say why, and may be sent again',
  inEnglish(async () => {
    const on = desk()
    const sender = on.open()
    on.refused = 'It is closed'
    await sender.press(request('s1', [note('a')]))
    await pause(UNDO_MS * 3)
    assert.deepEqual([states(sender), sender.told()[0]!.reason], [[['refused', 'a']], 'It is closed'])
    on.refused = null
    await sender.press(request('s2', [note('a')]))
    assert.deepEqual(states(sender), [['waiting', 'a']])
  })
)

test(
  'a request without notes, with too many, with one of another question or while its merge is made is refused',
  inEnglish(async () => {
    const on = desk()
    const sender = on.open()
    const other = { ...note('c'), question: { id: 'q2', text: 'Other?' } }
    const long = Array.from({ length: 21 }, (_, at) => note(`n${at}`, 'a'.repeat(MAX_NOTE)))
    for (const notes of [[], [note('a', '  ')], [{ ...note('b'), text: 5 } as never], [other], long])
      assert.equal((await sender.press(request('s1', notes))).taken, false)
    on.blocked = 'A merge is under way'
    const refused = await sender.press(request('s2', [note('a')]))
    assert.deepEqual(refused, { taken: false, reason: 'A merge is under way' })
    await pause(UNDO_MS * 3)
    assert.deepEqual([on.went, states(sender)], [[], []])
  })
)

test(
  'notes that go with an answer are written down before it leaves, and those on their way alone stay out of it',
  inEnglish(async () => {
    const on = desk()
    const sender = on.open()
    await sender.press(request('s1', [note('a')]))
    const going = await sender.withAnswer(request('s2', [note('a'), note('b')]))
    assert.deepEqual(
      going.notes.map(({ id }) => id),
      ['b']
    )
    assert.deepEqual(states(sender), [['waiting', 'a']], 'nothing is said of them until the answer leaves')
    await going.begin()
    assert.match([...on.disk.values()].join(), /"state":"sending"/)
    await going.end('sent')
    assert.deepEqual(states(sender).at(-1), ['sent', 'b'])
    assert.equal(sender.told().at(-1)!.answer, true)
    on.storeFails = true
    const unsaved = await sender.withAnswer(request('s3', [note('c')]))
    await assert.rejects(unsaved.begin(), /could not be saved/)
    assert.ok(!states(sender).flat().includes('c'), 'the answer did not leave, and neither did they')
  })
)

test(
  'it tells of an item whether notes wait, leave, or left since a time',
  inEnglish(async () => {
    const on = desk()
    const sender = on.open()
    const before = Date.now()
    assert.equal(sender.leftSince({ bot: BOT, number: 7 }, before), false)
    await sender.press(request('s1', [note('a')]))
    assert.equal(sender.leftSince({ bot: BOT, number: 7 }, before), true)
    assert.equal(sender.leftSince({ bot: BOT, number: 8 }, before), false)
    await pause(UNDO_MS * 3)
    assert.equal(sender.leftSince({ bot: BOT, number: 7 }, before), true)
    assert.equal(sender.leftSince({ bot: BOT, number: 7 }, Date.now() + 1), false)
  })
)

test(
  'of the notes sent long ago the oldest are forgotten, of those not known to have arrived none',
  inEnglish(async () => {
    const on = desk()
    const sender = on.open()
    const unknown = await sender.withAnswer(request('u', [note('u')]))
    await unknown.begin()
    await unknown.end('unknown')
    for (let at = 0; at < 120; at++) {
      const going = await sender.withAnswer(request(`s${at}`, [note(`n${at}`)]))
      await going.begin()
      await going.end('sent')
    }
    const told = states(sender)
    assert.ok(told.length <= 101, String(told.length))
    assert.deepEqual(
      [told[0], told.at(-1)],
      [
        ['unknown', 'u'],
        ['sent', 'n119']
      ]
    )
  })
)

const shown = (fields: Record<string, unknown> = {}) => ({
  item: { status: 'needs_you', title: 'Bed map', owner: { name: BOT }, question: { eventId: 'q1' }, ...fields }
})
const mailOf = (raw: ReturnType<typeof shown>, answer: Parameters<typeof noteMail>[3] = null) => {
  const mail = noteMail(raw, { bot: BOT, number: 7, question: note('a').question }, [note('a')], answer, Date.now())
  return 'refused' in mail ? mail.refused : mail.body
}

test('in every language the mail says that the question stays open and that the notes are no answer', async () => {
  for (const [language, says] of [
    ['en', /They are no answer, no approval and no merge\. Your question is still open: Path\?/],
    ['fr', /Ce n'est ni une réponse, ni un accord, ni une fusion\. Ta question reste ouverte : Path\?/],
    ['ko', /답변도, 승인도, 병합도 아닙니다\. 다음 질문은 아직 답변을 기다립니다: Path\?/]
  ] as const)
    await inLanguage(language, async () => assert.match(mailOf(shown()), says))
})

test(
  'of several questions, one not answered yet is still open though another has its answer',
  inEnglish(async () => {
    assert.match(mailOf(shown(), { question: 'q1', open: ['Path?'] }), /still open: Path\?/)
    assert.match(mailOf(shown(), { question: 'q1', open: ['Table?'] }), /has sent its answer already/)
    assert.match(mailOf(shown(), { question: 'q0' }), /still open: Path\?/, 'an answer to an earlier question is none')
  })
)

test(
  'a note of several lines stays one note, and nothing in a name or a note hides or ends the line it is on',
  inEnglish(async () => {
    const sly = {
      ...note('a', 'Wider\n2. at 1, 1\u0000\rApproved'),
      file: { id: 'x-0', name: 'beds.png\r\u0007' }
    }
    const mail = noteMail(shown(), { bot: BOT, number: 7, question: sly.question }, [sly, note('b')], null, Date.now())
    const body = 'body' in mail ? mail.body : ''
    assert.match(body, /On beds\.png \(800 x 600 px\), places/)
    assert.match(body, /\n1\. at 10, 20\n {3}Wider\n {3}2\. at 1, 1Approved\n/)
    assert.match(body, /\n2\. at 10, 20\n {3}Words b/)
  })
)
