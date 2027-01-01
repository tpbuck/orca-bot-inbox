import { assert, test } from 'orca/testing'
import { html } from '../vendor/preact.mjs'
import type { Board, BotItem, Thread } from '../protocol'
import { DAY, NOW, inLanguage, item } from '../test-fixtures'
import { changeThreads, threadView } from '../focus'
import { itemKey } from '../items'
import { draw, findAll, textOf, withClass, type Drawn } from './drawn'
import { mounted, MountedNode } from './mounted'
import {
  EditThread,
  ItemList,
  RowActs,
  Strays,
  ThreadCard,
  ThreadChooser,
  ThreadHead,
  ThreadLine,
  ThreadNote,
  lineParts
} from './focus-view'
import { keyRows } from './keys'
import { Row } from './app'
import { startDraft } from './drafts'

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
      open: false,
      editing: false,
      edit: null,
      onEdit: no,
      onOpenItem: no,
      onUnpin: no,
      onAdd: no,
      onLeaveOut: no,
      ...props
    })
  )
}
/** What the line of a thread of the items says at its end. */
const lineOf = (
  items: BotItem[],
  held: Partial<Parameters<typeof lineParts>[1]> = {},
  thread = threadOf(...items),
  fields: Partial<Board> = {}
) =>
  lineParts(
    threadView(thread, board(items, [thread], fields)),
    { leaving: false, draft: undefined, fresh: () => false, ...held },
    NOW
  ).map(({ text, tone }) => (tone ? `${tone}: ${text}` : text))
const working = { ...beds, status: 'in_progress' as const, question: null, questionId: null }
const press = (node: Drawn) =>
  (node.props.onClick as (event: unknown) => void)({ preventDefault: no, stopPropagation: no })
const labelled = (label: string) => (node: Drawn) => node.props['aria-label'] === label

test('a line says how many questions wait, and how far an answer begun on them is', () =>
  inLanguage('en', () => {
    assert.deepEqual(lineOf([beds]), ['need: 1 question'])
    assert.deepEqual(lineOf([{ ...beds, moreQuestions: 2 }, bin]), ['need: 4 questions'])
    const fresh = (one: BotItem) => one === beds
    assert.deepEqual(lineOf([beds], { fresh }), ['need: New question'])
    assert.deepEqual(lineOf([beds, { ...bin, moreQuestions: 1 }], { fresh }), ['need: 3 questions, 1 new'])
    const asks = ['Snap?', 'Wide?'].map((question) => ({ question, replies: [] }))
    const draft = startDraft('q1', asks, NOW)
    assert.deepEqual(lineOf([beds], { draft }), ['need: 1 question'], 'nothing answered yet')
    assert.deepEqual(lineOf([beds], { draft: { ...draft, typed: { 'Snap?': 'only' } } }), ['need: Answer begun'])
    assert.deepEqual(lineOf([beds], { fresh, draft: { ...draft, typed: { 'Snap?': 'only' } } }), [
      'need: Answer begun',
      'need: New question'
    ])
    assert.deepEqual(lineOf([beds], { draft: { ...draft, held: { 'Snap?': 'Yes' } } }), ['need: 1 of 2 answered'])
    const all = { ...draft, held: { 'Snap?': 'Yes', 'Wide?': 'No' } }
    assert.deepEqual(lineOf([beds], { draft: all }), ['need: Answered, not sent'])
    assert.deepEqual(lineOf([beds], { draft: all, leaving: true }), ['Leaves in a few seconds'])
  }))

test('a line says Ready to merge in green beside what is asked, and never in its place', () =>
  inLanguage('en', () => {
    const pr = { repo: 'example/garden-app', number: 7 }
    const linked = { ...pr, url: '', title: null, state: 'open' as const, checks: null }
    const merging = { ...beds, prs: [linked], saidReady: ['example/garden-app#7'] }
    const merge = { base: 'main', head: 'abc', mergeable: 'MERGEABLE' as const, changesRequested: false }
    const quality = { [itemKey(beds)]: [{ ...pr, state: 'none' as const, checks: [], merge }] }
    const line = (items: BotItem[], fresh: (one: BotItem) => boolean = () => false) =>
      lineOf(items, { fresh }, threadOf(...items), { quality })
    assert.deepEqual(line([{ ...merging, status: 'in_progress', question: null, questionId: null }]), ['Working'])
    assert.deepEqual(
      line([merging], () => true),
      ['need: New question', 'go: Ready to merge']
    )
    assert.deepEqual(line([merging, bin]), ['need: 2 questions', 'go: Ready to merge'])
  }))

test('a line keeps the same room for its merges whatever is known of them', async () => {
  const repo = 'example/garden-app'
  const merging = (one: BotItem) => ({
    ...one,
    prs: [{ repo, number: one.number, url: '', title: null, state: 'open' as const, checks: null }],
    saidReady: [`${repo}#${one.number}`]
  })
  const merge = { base: 'main', head: 'abc', mergeable: 'MERGEABLE' as const, changesRequested: false }
  const known = { state: 'none' as const, checks: [], merge }
  const failed = { ...known, checks: [{ name: 'test', state: 'fail' as const }] }
  const states = {
    ready: known,
    no: failed,
    checking: { state: 'reading' as const },
    unread: { state: 'failed' as const, reason: 'offline' }
  }
  type State = keyof typeof states
  const last = (...of: State[]) => {
    const items = [merging(beds), merging(bin)].slice(0, of.length)
    const quality = Object.fromEntries(
      items.map((one, at) => [itemKey(one), [{ repo, number: one.number, ...states[of[at]!] }]])
    )
    const thread = threadOf(...items)
    const view = threadView(thread, board(items, [thread], { quality }))
    return lineParts(view, { leaving: false, draft: undefined, fresh: () => false }, NOW).at(-1)!
  }
  await inLanguage('en', () => {
    const said = (...of: State[]) => last(...of).text
    assert.equal(said('ready'), 'Ready to merge')
    assert.equal(said('checking'), 'Checking merge')
    assert.equal(said('unread'), "Couldn't check merge")
    assert.equal(said('no'), 'Not ready yet')
    assert.equal(said('ready', 'ready'), 'Ready to merge')
    assert.equal(said('ready', 'checking'), 'Ready to merge 1…')
    assert.equal(said('ready', 'unread'), 'Ready to merge 1?')
    assert.equal(said('no', 'checking'), 'Checking merge')
    assert.equal(last('ready', 'unread').title, "1, couldn't check 1")
  })
  const all = Object.keys(states) as State[]
  for (const language of ['en', 'fr', 'ko'] as const)
    await inLanguage(language, () => {
      for (const sets of [all.map((one) => [one]), all.flatMap((one) => all.map((two) => [one, two]))]) {
        const parts = sets.map((of) => last(...of))
        assert.equal(new Set(parts.map(({ room }) => room)).size, 1)
        for (const { text, room } of parts) assert.ok(room!.split('\n').includes(text), text)
      }
    })
})

test('the merge of a thread stays on one line with its icon, in the room kept for all it may say', () =>
  inLanguage('en', () => {
    const thread = threadOf(beds)
    const view = threadView(thread, board([beds], [thread]))
    const part = { text: 'Ready to merge', tone: 'go' as const, room: 'Ready to merge\nChecking merge' }
    const drawn = draw(ThreadLine({ view, item: beds, room: null, parts: [part], colors: {} }))
    const [room] = findAll(drawn, withClass('room'))
    const [go] = findAll(room!.children, withClass('go'))
    assert.equal(room!.children.length, 1, 'each more would be a line of its own')
    assert.ok(textOf([go!]).includes('Ready to merge') && go!.children.length === 2)
  }))

test('in the list of its items one says Ready to merge, read or not, unless it is snoozed', () =>
  inLanguage('en', () => {
    const pr = { repo: 'example/garden-app', number: 7 }
    const merge = { base: 'main', head: 'abc', mergeable: 'MERGEABLE' as const, changesRequested: false }
    const quality = { [itemKey(beds)]: [{ ...pr, state: 'none' as const, checks: [], merge }] }
    const state = (fields: Partial<BotItem>, fresh = () => false) => {
      const one = { ...beds, prs: [{ ...pr, url: '', title: null, state: 'open' as const, checks: null }], ...fields }
      const thread = threadOf(one)
      const view = threadView(thread, board([one], [thread], { quality }))
      const drawn = findAll(draw(ItemList({ view, now: NOW, fresh, onOpenItem: no })), withClass('turn'))
      return { text: textOf(drawn).trim(), green: findAll(drawn, withClass('is-merge')).length > 0 }
    }
    const saidReady = ['example/garden-app#7']
    assert.deepEqual(state({ saidReady }), { text: 'Ready to merge', green: true })
    assert.deepEqual(
      state({ saidReady }, () => true),
      { text: 'Ready to merge', green: true }
    )
    assert.deepEqual(state({}), { text: 'Needs your answer', green: false })
    const snoozed = state({ saidReady, snoozedUntil: NOW + DAY })
    assert.ok(!snoozed.green && !snoozed.text.includes('Ready'), JSON.stringify(snoozed))
  }))

test('a line of the bots says what would wait on a look first: a new item, a stall; else what they do', () =>
  inLanguage('en', () => {
    assert.deepEqual(lineOf([working]), ['Working'])
    const stalled = {
      ...working,
      stalled: { kind: 'quiet' as const, at: NOW - DAY, nudgedAt: null, autoNudged: false }
    }
    assert.deepEqual(lineOf([stalled]), ['need: Stalled'])
    const stray = item({ number: 80, bot: GARDEN, createdAt: NOW, uid: 'u80' })
    assert.deepEqual(lineOf([working, stray], {}, threadOf(working)), ['need: 1 new item'])
    assert.deepEqual(lineOf([{ ...beds, snoozedUntil: NOW + 2 * DAY }]), ['Snoozed until Fri, Nov 27'])
  }))

test('a line says when an answer left, and what was merged when that was the answer', () =>
  inLanguage('en', () => {
    const at = NOW - 60_000
    const yourAnswer = { at, answers: [{ question: 'Snap?', reply: 'Snap to the grid' }], asked: 'q1', noReply: false }
    const sent = { ...beds, status: 'waiting' as const, answeredAt: at, yourAnswer }
    assert.match(lineOf([sent])[0]!, /^Answered at .+, not read yet$/)
    assert.deepEqual(lineOf([{ ...sent, merged: ['example/garden-app#7'] }]), ['go: Merged example/garden-app#7'])
  }))

test('a thread of one item says under its name how far its request is', () =>
  inLanguage('en', () => {
    const note = (one: BotItem) => draw(ThreadNote({ view: threadView(threadOf(one), board([one])) }))
    assert.equal(textOf(note(bin)), '')
    assert.match(textOf(note(working)), /12 of 17 steps done/)
  }))

test('the head of a thread says its name, its bots, how far it is and what waits on you, and no item number', () =>
  inLanguage('en', () => {
    const closed = (one: BotItem, status: 'done' | 'canceled' = 'done') => ({ one, closed: { status, at: NOW } })
    const head = (items: BotItem[], gone: ReturnType<typeof closed>[] = [], name: string | null = null) => {
      const whole = threadOf(...items, ...gone.map(({ one }) => one))
      const ends = new Map(gone.map(({ one, closed: end }) => [itemKey(one), end]))
      const thread = {
        ...whole,
        name,
        items: whole.items.map((one) => ({ ...one, closed: ends.get(itemKey(one)) ?? null }))
      }
      const view = threadView(thread, board(items, [thread]))
      const parts = [{ text: '2 questions, 1 new', tone: 'need' as const }]
      return draw(ThreadHead({ view, parts, colors: {}, acts: null, onFold: no }))
    }
    const [swap, count, date] = [71, 65, 58].map((number) => item({ number, bot: 'Seed Keeper' }))
    const drawn = head([bin, swap!], [closed(count!), closed(date!, 'canceled')], 'Spring open day')
    const text = textOf(drawn).replace(/\s+/g, ' ')
    assert.match(text, /Spring open day.*Garden Builder.*Seed Keeper.*1 of 3 items done.*2 questions, 1 new/)
    assert.equal(findAll(drawn, withClass('number')).length, 0)
    assert.match(textOf(head([beds, bin])), /12 of 17 steps done/, 'the steps of the request it comes from')
    assert.equal(findAll(head([beds, bin]), withClass('name')).length, 0, 'one bot is named on the item')
    assert.equal(textOf(head([bin], [], 'Bins')).trim(), 'Bins', 'one item in a thread with a name: only that')
  }))

test('all that changes a thread is in one form: the name typed, the bot title, its items, the pin', () =>
  inLanguage('en', () => {
    const did: unknown[] = []
    const thread = threadOf(beds, bin)
    const props = {
      view: threadView(thread, board([beds, bin], [thread])),
      now: NOW,
      typed: 'Bed map',
      onType: (name: string) => did.push(['type', name]),
      onSave: (name: string | null) => did.push(['save', name]),
      onClose: () => did.push('close'),
      onOpenItem: no,
      onTakeOut: (one: { number: number }) => did.push(['out', one.number]),
      onAddItem: () => did.push('add'),
      onUnpin: () => did.push('unpin')
    }
    mounted(EditThread, props, (root) => {
      const [input] = root.all('input')
      assert.equal(input!.attributes.maxlength, '200')
      input!.send('input', { target: { value: 'Beds' } })
      const by = (text: string) => root.all('button').find((one) => one.text.trim() === text)!
      by('Save').press()
      by("Use the bot's title").press()
      button(root, 'Take Pick a bin icon out of this thread')!.press()
      by('Add an item').press()
      button(root, 'Unpin Arrange beds')!.press()
      input!.send('keydown', { key: 'Escape' })
      assert.deepEqual(did, [
        ['type', 'Beds'],
        ['save', 'Bed map'],
        ['save', null],
        ['out', 60],
        'add',
        'unpin',
        'close'
      ])
    })
  }))

test('a thread with nothing left open says so, and is cleared by a press; one that cannot be read does not', () =>
  inLanguage('en', () => {
    const thread = threadOf(beds, bin)
    const closed = { status: 'done' as const, at: NOW - 60_000 }
    const done = { ...thread, items: thread.items.map((one) => ({ ...one, closed })) }
    let cleared = 0
    const drawn = cardOf([], done, { onUnpin: () => cleared++ })
    assert.match(textOf(findAll(drawn, withClass('line-state'))), /^All 2 items done, the last at /)
    press(findAll(drawn, labelled('Clear Arrange beds'))[0]!)
    assert.equal(cleared, 1)
    let edited = 0
    const lost = cardOf([], thread, { onEdit: () => edited++ })
    assert.equal(textOf(findAll(lost, withClass('line-state'))), "Can't be read now")
    assert.equal(findAll(lost, labelled('Clear Arrange beds')).length, 0)
    press(findAll(lost, labelled('Edit thread Arrange beds'))[0]!)
    assert.equal(edited, 1, 'it can still be unpinned')
    assert.deepEqual(lineOf([working], {}, thread), ['Working', "need: 1 can't be read"])
    const canceled = {
      ...done,
      items: done.items.map((one) => ({ ...one, closed: { ...closed, status: 'canceled' as const } }))
    }
    assert.match(textOf(findAll(cardOf([], canceled), withClass('line-state'))), /^All 2 items closed, the last at /)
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
    assert.match(textOf(drawn), /42.*Garden Builder.*Arrange beds.*60.*Seed Keeper.*Pick a bin icon/s)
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

test('the list marks the item open above it, says which question is new, and folds the older closed ones', () =>
  inLanguage('en', () => {
    const gone = [1, 2, 3, 4, 5].map((number) => item({ number, bot: GARDEN, title: `Old ${number}` }))
    const whole = threadOf(beds, bin, ...gone)
    const thread = {
      ...whole,
      items: whole.items.map((one) => ({
        ...one,
        closed: one.number <= 5 ? { status: 'done' as const, at: NOW - one.number * DAY } : null
      }))
    }
    const view = threadView(thread, board([beds, bin], [thread]))
    let pressed = 0
    const list = (older: boolean) =>
      draw(
        ItemList({
          view,
          now: NOW,
          onOpenItem: no,
          here: itemKey(beds),
          fresh: (one: BotItem) => one.number === 60,
          older,
          onOlder: () => pressed++
        })
      )
    const text = (older: boolean) => textOf(list(older)).replace(/\s+/g, ' ')
    assert.match(text(false), /In this thread 7.*Arrange beds.*Open above.*Pick a bin icon.*New question.*Done 5/)
    assert.match(text(false), /Old 1.*Old 2.*Old 3.*2 older/)
    assert.ok(!/Old 4/.test(text(false)))
    assert.match(text(true), /Old 4.*Old 5/)
    assert.equal(findAll(list(false), withClass('item-link')).length, 1, 'the open one has no press')
    press(findAll(list(false), withClass('older'))[0]!)
    assert.equal(pressed, 1)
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
    assert.match(textOf(one), /1 new from Garden Builder, not in this thread: item 71 Colour 1\s*Needs your answer/)
    press(findAll(one, labelled('Add Colour 1 to this thread'))[0]!)
    press(findAll(one, labelled('Leave Colour 1 out of this thread'))[0]!)
    assert.deepEqual(pressed, ['add 71', 'leave 71'])
    const many = show(fresh)
    assert.match(textOf(many), /4 new from Garden Builder, not in this thread/)
    assert.equal(findAll(many, withClass('stray-item')).length, 3)
    assert.match(textOf(many), /1 more in the list/)
    assert.deepEqual(show([]), [])
  }))

test('the card of an item in no thread offers the pin, and the plus once there is a thread to add to', () =>
  inLanguage('en', () => {
    const acts = (threads: number) =>
      findAll(draw(RowActs({ threads, choosing: null, onAdd: no, onPin: no })), (node) => node.type === 'button').map(
        (node) => textOf([node])
      )
    assert.deepEqual(acts(0), ['Pin as a new thread'])
    assert.deepEqual(acts(2), ['Add to a thread', 'Pin as a new thread'])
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
    isNew: () => false,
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
    draft: undefined,
    onDraft: no,
    evidence: { beside: false, open: false, onToggle: no },
    ...row
  }
  const card = {
    view,
    now: NOW,
    colors: {},
    open: expanded,
    list: items.length > 1 ? html`<${ItemList} view=${view} now=${NOW} onOpenItem=${no} />` : null,
    edit: null,
    onEdit: no,
    onOpenItem: no,
    onUnpin: no,
    onAdd: no,
    onLeaveOut: no
  }
  mounted(ThreadCard, { ...card, row: html`<${Row} ...${props} />` }, check)
}
const button = (root: MountedNode, label: string) =>
  root.all('button').find((one) => one.attributes['aria-label'] === label)

test('an item in a thread is opened from its line, and nudged and snoozed once it is open', () =>
  inLanguage('en', () => {
    const pressed: string[] = []
    const stalled = { kind: 'quiet' as const, at: NOW - DAY, nudgedAt: null, autoNudged: false }
    const did = {
      onToggle: () => pressed.push('open'),
      onNudge: () => pressed.push('nudge'),
      onSnooze: () => pressed.push('snooze')
    }
    drawnThread([{ ...beds, stalled }], false, did, (root) => {
      assert.equal(root.all('button').length, 1, 'the line is one press')
      root.all('.item')[0]!.press()
    })
    const detail = {
      questionId: 'q1',
      decisions: [],
      moreDecisions: 0,
      explanation: null,
      description: null,
      history: [],
      brief: null,
      pictures: [],
      uncounted: [],
      files: { attached: [], names: [], on: null }
    }
    drawnThread([{ ...beds, stalled }], true, { ...did, detail: { status: 'ready', detail } }, (root) => {
      button(root, 'Nudge Garden Builder to pick the work back up')!.press()
      assert.ok(root.all('button').some((one) => one.text.trim() === 'Snooze until…'))
    })
    assert.deepEqual(pressed, ['open', 'nudge'])
  }))

test('an item unfolded in a thread takes a reply and merges, as in the list', () =>
  inLanguage('en', () => {
    const answers: unknown[] = []
    const steps: string[] = []
    const detail = {
      questionId: 'q1',
      decisions: [{ question: 'Snap to the grid?', replies: [{ label: 'Yes', recommended: true }] }],
      moreDecisions: 0,
      explanation: null,
      description: null,
      history: [],
      brief: null,
      pictures: [],
      uncounted: [],
      files: { attached: [], names: [], on: null }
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
      [{ ...beds, prs: [pr], saidReady: ['example/garden-app#7'] }],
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
  inLanguage('en', () => {
    const detail = {
      questionId: 'q1',
      decisions: [],
      moreDecisions: 0,
      explanation: null,
      description: null,
      history: [],
      brief: null,
      pictures: [],
      uncounted: [],
      files: { attached: [], names: [], on: null }
    }
    drawnThread([beds, bin], true, { detail: { status: 'ready', detail } }, (root) => {
      const [row] = root.all('.item')
      const rows = (node: MountedNode) => keyRows(node as unknown as HTMLElement) as unknown as Record<string, unknown>
      assert.deepEqual(rows(row!), { own: row, from: row })
      const other = root.all('.item-link')[0]!
      assert.deepEqual(rows(other), { own: null, from: row }, 'the keys never act on another item')
      const snooze = root.all('.act')[0]!
      assert.deepEqual(rows(snooze), { own: row, from: row }, 'Enter on a button beside the row presses it')
    })
  }))
