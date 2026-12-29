import { assert, test } from 'orca/testing'
import { html } from '../vendor/preact.mjs'
import type { Board, BotItem, Thread } from '../protocol'
import { DAY, NOW, inLanguage, item } from '../test-fixtures'
import { changeThreads, restLine, threadView } from '../focus'
import { itemKey } from '../items'
import { draw, findAll, textOf, withClass, type Drawn } from './drawn'
import { mounted, MountedNode } from './mounted'
import {
  ItemList,
  RenameForm,
  RestSummary,
  RowActs,
  Strays,
  ThreadCard,
  ThreadChooser,
  ThreadRowText
} from './focus-view'
import { keyRows } from './keys'
import { Row } from './app'

const board = (items: BotItem[], threads: Thread[] = [], fields: Partial<Board> = {}): Board => ({
  loadedAt: NOW,
  failures: [],
  unreached: [],
  items,
  groups: [],
  avatars: {},
  snoozedHere: [],
  areas: {},
  colors: {},
  watchdogs: [],
  codeHealth: [],
  quality: {},
  threads,
  closed: [],
  ...fields
})
const no = () => undefined
const GARDEN = 'Garden Builder'
/** A thread of the items, in order, as presses on the panel make it. */
const threadOf = (...items: BotItem[]): Thread => {
  const [pinned] = changeThreads([], { do: 'pin', ...items[0]! }, items, NOW - DAY, 'garden')
  return items
    .slice(1)
    .reduce(
      (threads, one) => changeThreads(threads, { do: 'add', thread: 'garden', ...one }, items, NOW - DAY, ''),
      [pinned!]
    )[0]!
}
const beds = item({
  number: 42,
  bot: GARDEN,
  title: 'Arrange beds',
  question: 'Snap to the grid?',
  questionId: 'q1',
  request: { stage: 'designed', steps: { done: 12, total: 17 } },
  uid: 'u42'
})
const bin = item({
  number: 60,
  bot: GARDEN,
  title: 'Pick a bin icon',
  question: 'Leaf or bucket?',
  questionId: 'q2',
  createdAt: NOW - 60_000
})

const cardOf = (
  items: BotItem[],
  thread = threadOf(...items),
  props: Partial<Parameters<typeof ThreadCard>[0]> = {}
) => {
  const view = threadView(thread, board(items, [thread]))
  return draw(
    ThreadCard({
      view,
      now: NOW,
      colors: {},
      row: null,
      listOpen: false,
      renaming: false,
      onOpen: no,
      onOpenItem: no,
      onToggleList: no,
      onRename: no,
      onRenamed: no,
      onUnpin: no,
      onTakeOut: no,
      onAdd: no,
      onLeaveOut: no,
      ...props
    })
  )
}
const rowText = (items: BotItem[], fields: Partial<Thread> = {}, expanded = false) => {
  const thread = { ...threadOf(...items), ...fields }
  const view = threadView(thread, board(items, [thread]))
  return draw(ThreadRowText({ view, item: view.shown!, room: null, expanded, now: NOW, colors: {} }))
}
const press = (node: Drawn) =>
  (node.props.onClick as (event: unknown) => void)({ preventDefault: no, stopPropagation: no })
const labelled = (label: string) => (node: Drawn) => node.props['aria-label'] === label

test('a card says its name, whose turn it is, how many questions follow and how many items it holds', () =>
  inLanguage('en', () => {
    const drawn = cardOf([beds, bin])
    assert.equal(textOf(findAll(drawn, withClass('f-title'))), 'Arrange beds')
    assert.equal(textOf(findAll(drawn, withClass('turn'))), 'Needs your answer · 1 more after this')
    assert.equal(textOf(findAll(drawn, withClass('items-toggle'))), '2 items')
    assert.equal(textOf(findAll(cardOf([beds]), withClass('items-toggle'))), '1 item')
  }))

test('the pencil is a labelled button beside the name, there without a hover, and the form takes its place', () =>
  inLanguage('en', () => {
    let renamed = 0
    const drawn = cardOf([beds], undefined, { onRename: () => renamed++ })
    const [pencil] = findAll(drawn, labelled('Rename Arrange beds'))
    assert.equal(pencil?.type, 'button')
    press(pencil!)
    assert.equal(renamed, 1)
  }))

test('renaming: Save gives what was typed, the bot title gives null, and both show in the form', () =>
  inLanguage('en', () => {
    const given: (string | null)[] = []
    const props = {
      name: 'Bed map',
      botTitle: 'Arrange beds',
      onSave: (name: string | null) => given.push(name),
      onCancel: no
    }
    mounted(RenameForm, props, (root) => {
      const [input] = root.all('input')
      assert.equal(input!.attributes['aria-label'], 'Name of this card')
      assert.equal(input!.attributes.maxlength, '200')
      assert.match(root.text, /Only changes the name here\. Bot's title: Arrange beds/)
      const button = (text: string) => root.all('button').find((one) => one.text === text)!
      button('Save').press()
      button("Use the bot's title").press()
      assert.deepEqual(given, ['Bed map', null])
    })
  }))

test('the progress of the request hides while the card asks, and shows otherwise', () =>
  inLanguage('en', () => {
    assert.equal(findAll(rowText([beds]), withClass('stage-strip')).length, 0)
    const working = { ...beds, status: 'in_progress' as const, question: null, questionId: null }
    const drawn = rowText([working])
    assert.equal(findAll(drawn, withClass('stage-strip')).length, 1)
    assert.match(textOf(drawn), /12 of 17 steps done/)
    assert.equal(findAll(rowText([working], {}, true), withClass('stage-strip')).length, 1, 'unfolded too')
  }))

test('a card shows the question, and the item it is from only when the card has another name', () =>
  inLanguage('en', () => {
    assert.match(textOf(rowText([beds])), /Snap to the grid\?/)
    assert.equal(findAll(rowText([beds]), withClass('from')).length, 0)
    assert.equal(textOf(findAll(rowText([beds], { name: 'Bed map' }), withClass('from'))), 'Item: Arrange beds')
  }))

test('an answer just sent shows when it left and what you said', () =>
  inLanguage('en', () => {
    const at = NOW - 60_000
    const sent = {
      ...beds,
      status: 'waiting' as const,
      answeredAt: at,
      yourAnswer: { at, answers: [{ question: 'Snap?', reply: 'Snap to the grid' }], noReply: false }
    }
    assert.match(textOf(findAll(cardOf([sent]), withClass('turn'))), /^Answer sent at .+, not read yet$/)
    assert.match(textOf(rowText([sent])), /You said: Snap to the grid/)
  }))

test('a card with nothing left open says so, and is cleared by a press; one that cannot be read does not', () =>
  inLanguage('en', () => {
    const thread = threadOf(beds, bin)
    const closed = { status: 'done' as const, at: NOW - 60_000 }
    const done = { ...thread, items: thread.items.map((one) => ({ ...one, closed })) }
    let cleared = 0
    const drawn = cardOf([], done, { onUnpin: () => cleared++ })
    assert.match(textOf(findAll(drawn, withClass('turn'))), /^All 2 items done, the last at /)
    press(findAll(drawn, labelled('Clear Arrange beds'))[0]!)
    assert.equal(cleared, 1)
    const lost = cardOf([], thread)
    assert.equal(textOf(findAll(lost, withClass('turn'))), "Can't be read now")
    assert.equal(findAll(lost, labelled('Clear Arrange beds')).length, 0)
    const half = cardOf([beds], { ...thread, items: thread.items })
    assert.match(textOf(findAll(half, withClass('turn'))), /· 1 can't be read$/)
    const canceled = {
      ...done,
      items: done.items.map((one) => ({ ...one, closed: { ...closed, status: 'canceled' as const } }))
    }
    assert.match(textOf(findAll(cardOf([], canceled), withClass('turn'))), /^All 2 items closed, the last at /)
  }))

test('a snoozed item stays in its card and says until when', () =>
  inLanguage('en', () => {
    const asleep = { ...beds, snoozedUntil: NOW + 2 * DAY }
    assert.equal(textOf(findAll(cardOf([asleep]), withClass('turn'))), 'Snoozed until Fri, Nov 27')
  }))

test('the item list opens an item, takes one out, and names the bots when there are several', () =>
  inLanguage('en', () => {
    const other = { ...bin, bot: 'Seed Keeper' }
    const thread = threadOf(beds, other)
    const view = threadView(thread, board([beds, other], [thread]))
    const pressed: string[] = []
    const drawn = draw(
      ItemList({
        view,
        now: NOW,
        onOpenItem: (one) => pressed.push(`open ${itemKey(one)}`),
        onTakeOut: (one) => pressed.push(`out ${itemKey(one)}`)
      })
    )
    assert.match(textOf(drawn), /42.*Arrange beds.*Garden Builder.*60.*Pick a bin icon.*Seed Keeper/s)
    press(findAll(drawn, withClass('link')).find((one) => textOf([one]) === 'Pick a bin icon')!)
    press(findAll(drawn, labelled('Take Arrange beds out of this thread'))[0]!)
    assert.deepEqual(pressed, ['open Seed Keeper#60', 'out Garden Builder#42'])
    const alone = draw(
      ItemList({
        view: threadView(threadOf(beds), board([beds], [threadOf(beds)])),
        now: NOW,
        onOpenItem: no,
        onTakeOut: no
      })
    )
    assert.ok(!/Garden Builder/.test(textOf(alone)))
  }))

test('what a bot of the thread opened since is offered: Add, Leave out, one line per bot', () =>
  inLanguage('en', () => {
    const fresh = [1, 2, 3, 4].map((n) =>
      item({ number: 70 + n, bot: GARDEN, title: `Colour ${n}`, createdAt: NOW - n })
    )
    const thread = threadOf(beds)
    const show = (items: BotItem[], pressed: string[] = []) => {
      const view = threadView(thread, board([beds, ...items], [thread]))
      return draw(
        Strays({
          strays: view.strays,
          now: NOW,
          onOpenItem: no,
          onAdd: (one) => pressed.push(`add ${one.number}`),
          onLeaveOut: (one) => pressed.push(`leave ${one.number}`)
        })
      )
    }
    const pressed: string[] = []
    const one = show([fresh[0]!], pressed)
    assert.match(textOf(one), /1 new from Garden Builder, not in this thread: Colour 1\s*Needs your answer/)
    press(findAll(one, labelled('Add Colour 1 to this thread'))[0]!)
    press(findAll(one, labelled('Leave Colour 1 out of this thread'))[0]!)
    assert.deepEqual(pressed, ['add 71', 'leave 71'])
    const many = show(fresh)
    assert.match(textOf(many), /4 new from Garden Builder, not in this thread/)
    assert.equal(findAll(many, withClass('stray-item')).length, 3)
    assert.match(textOf(many), /1 more in the list/)
    assert.deepEqual(show([]), [])
  }))

test('every row offers the pin, and the plus once there is a thread to add to', () =>
  inLanguage('en', () => {
    const acts = (threads: number) =>
      findAll(
        draw(RowActs({ title: 'Beds', threads, choosing: null, onAdd: no, onPin: no })),
        (node) => node.type === 'button'
      ).map((node) => node.props['aria-label'])
    assert.deepEqual(acts(0), ['Pin Beds as a new thread'])
    assert.deepEqual(acts(2), ['Add Beds to a thread', 'Pin Beds as a new thread'])
  }))

test('the thread is chosen by a press or its digit, and the keys stay inside the chooser', () =>
  inLanguage('en', () => {
    const chosen: string[] = []
    const threads = [threadOf(beds), { ...threadOf(bin), id: 'bin', name: 'Bin' }].map((thread) =>
      threadView(thread, board([beds, bin]))
    )
    const drawn = draw(
      ThreadChooser({ kind: 'pin', threads, onPick: (id) => chosen.push(id), onCancel: () => chosen.push('cancel') })
    )
    assert.match(
      textOf(drawn),
      /Focus holds three threads\..*in place of:.*1.*Arrange beds.*2.*Bin.*go back to the list/s
    )
    const [box] = findAll(drawn, withClass('chooser'))
    let stopped = 0
    const type = (key: string) =>
      (box!.props.onKeyDown as (event: unknown) => void)({ key, preventDefault: no, stopPropagation: () => stopped++ })
    type('2')
    type('3')
    type('j')
    type('Escape')
    press(findAll(drawn, withClass('chooser-thread'))[0]!)
    assert.deepEqual(chosen, ['bin', 'cancel', 'garden'])
    assert.equal(stopped, 4)
  }))

test('the folded line counts everything in no thread and names what is overdue or due today', () =>
  inLanguage('en', () => {
    const due = {
      ...bin,
      title: 'Pay the bill',
      deadline: { label: 'Overdue since Nov 20', at: NOW - 5 * DAY, overdue: true }
    }
    const asleep = item({ number: 5, snoozedUntil: NOW + DAY })
    const thread = threadOf(beds)
    const opened: number[] = []
    const line = restLine(board([beds, due, asleep], [thread]), (one) => one.number === 60)
    const drawn = draw(RestSummary({ line, open: false, onToggle: no, onOpenItem: (one) => opened.push(one.number) }))
    assert.match(textOf(drawn), /2 other items.*1 needs you · 1 snoozed.*1 new.*Overdue since Nov 20: Pay the bill/s)
    press(findAll(drawn, withClass('rest-due'))[0]!)
    assert.deepEqual(opened, [60])
    const open = draw(RestSummary({ line, open: true, onToggle: no, onOpenItem: no }))
    assert.ok(!/Pay the bill|1 new/.test(textOf(open)))
    assert.match(
      textOf(
        draw(
          RestSummary({
            line: { ...line, count: 0, needsYou: 0, snoozed: 0, dues: [], fresh: 0 },
            open: false,
            onToggle: no,
            onOpenItem: no
          })
        )
      ),
      /No other items/
    )
  }))

/** The card of a thread with its row in it, as the panel draws it. */
function drawnThread(
  items: BotItem[],
  expanded: boolean,
  row: Record<string, unknown>,
  check: (root: MountedNode) => void
): void {
  const thread = threadOf(...items)
  const view = threadView(thread, board(items, [thread]))
  const merge = { entries: [], onStep: no }
  const props = {
    item: view.shown,
    thread: view,
    room: null,
    topic: '',
    partOf: null,
    showStatus: false,
    now: NOW,
    expanded,
    quality: [],
    fresh: false,
    selected: false,
    snoozedHere: false,
    openNote: null,
    folds: null,
    merge,
    colors: {},
    onToggle: no,
    onOpenChat: no,
    onSnooze: no,
    onQuick: no,
    onAnswer: no,
    onUndo: no,
    onNudge: no,
    ...row
  }
  const card = {
    view,
    now: NOW,
    colors: {},
    listOpen: true,
    renaming: false,
    onOpen: no,
    onOpenItem: no,
    onToggleList: no,
    onRename: no,
    onRenamed: no,
    onUnpin: no,
    onTakeOut: no,
    onAdd: no,
    onLeaveOut: no
  }
  mounted(ThreadCard, { ...card, row: html`<${Row} ...${props} />` }, check)
}
const button = (root: MountedNode, label: string) =>
  root.all('button').find((one) => one.attributes['aria-label'] === label)

test('an item in a thread is answered, snoozed and nudged from its row there, as in the list', () =>
  inLanguage('en', () => {
    const pressed: string[] = []
    const quick = {
      ...beds,
      quickReply: { question: 'Snap to the grid?', label: 'Yes' },
      stalled: { kind: 'quiet' as const, at: NOW - DAY, nudgedAt: null, autoNudged: false }
    }
    drawnThread(
      [quick],
      false,
      {
        onQuick: () => pressed.push('answer'),
        onSnooze: () => pressed.push('snooze'),
        onNudge: () => pressed.push('nudge')
      },
      (root) => {
        button(root, 'Reply Yes to Garden Builder')!.press()
        button(root, 'Snooze until tomorrow, 9 AM')!.press()
        button(root, 'Nudge Garden Builder to pick the work back up')!.press()
      }
    )
    assert.deepEqual(pressed, ['answer', 'snooze', 'nudge'])
  }))

test('an item unfolded in a thread takes a reply and merges, as in the list', () =>
  inLanguage('en', () => {
    const answers: unknown[] = []
    const steps: string[] = []
    const detail = {
      decisions: [{ question: 'Snap to the grid?', replies: [{ label: 'Yes', recommended: true }] }],
      moreDecisions: 0,
      explanation: null,
      description: null,
      history: [],
      brief: null,
      pictures: []
    }
    const pr = {
      repo: 'example/garden-app',
      number: 7,
      url: 'https://github.com/example/garden-app/pull/7',
      title: 'Beds',
      state: 'open' as const,
      checks: 'success' as const
    }
    const quality = {
      repo: pr.repo,
      number: 7,
      state: 'none',
      checks: [],
      merge: { base: 'main', head: 'a1b2c3d', mergeable: 'MERGEABLE', changesRequested: false }
    }
    drawnThread(
      [{ ...beds, prs: [pr] }],
      true,
      {
        detail: { status: 'ready', detail },
        quality: [quality],
        onAnswer: (given: unknown) => answers.push(given),
        merge: { entries: [], onStep: (_: unknown, step: string) => steps.push(step) }
      },
      (root) => {
        root.all('.merge-button')[0]!.press()
        root.all('.reply')[0]!.press()
      }
    )
    assert.deepEqual(answers, [[{ question: 'Snap to the grid?', reply: 'Yes' }]])
    assert.deepEqual(steps, ['ask'])
  }))

test('a key acts on the row it is pressed on; from the parts of a card, J and K go on from its row', () =>
  inLanguage('en', () =>
    drawnThread([beds, bin], false, {}, (root) => {
      const [row] = root.all('.item')
      const rows = (node: MountedNode) => keyRows(node as unknown as HTMLElement) as unknown as Record<string, unknown>
      assert.deepEqual(rows(row!), { own: row, from: row, onRow: true })
      const pencil = button(root, 'Rename Arrange beds')!
      assert.deepEqual(rows(pencil), { own: null, from: row, onRow: false }, 'nor on the item under another part')
      const reply = root.all('.quickbar')[0]!.all('button')[0]!
      assert.deepEqual(
        rows(reply),
        { own: row, from: row, onRow: false },
        'Enter on a button beside the row presses it'
      )
      const out = button(root, 'Take Pick a bin icon out of this thread')!
      assert.deepEqual(rows(out), { own: null, from: row, onRow: false }, 'the keys never act on another item')
    })
  ))

test('a press on the name or the turn opens the item of the card; one on the pencil does not', () =>
  inLanguage('en', () => {
    let opened = 0
    const drawn = cardOf([beds], undefined, { row: 'row', onOpen: () => opened++ })
    const presses = findAll(drawn, (node) => typeof node.props.onClick === 'function' && node.type !== 'button')
    assert.deepEqual(
      presses.map((node) => textOf([node])),
      ['Arrange beds', 'Needs your answer']
    )
    presses.forEach(press)
    assert.equal(opened, 2)
    assert.equal(findAll(presses, (node) => node.type === 'button').length, 0)
  }))
