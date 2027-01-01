// What the panel and the status bar say of the pull requests ready to merge until GitHub was asked about them, through
// the whole worker on a stand-in `orca` CLI and `gh` (src/stand-in-worker.ts): a number not known yet is never a 0.
import { afterEach, assert, test, type TestWorker } from 'orca/testing'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Board } from './protocol'
import { changeThreads, mergesOf, threadView } from './focus'
import { inLanguage } from './test-fixtures'
import { answersAs, ghCalls, listBots, listItems, LOGS_GH, showsItem, startWorker, stopWorker } from './stand-in-worker'
import { draw, findAll, textOf, withClass } from './web/drawn'
import { threadLabel } from './web/turn-label'
import { NO_FILTER, listOf } from './web/list'
import { FilterBar, ItemsList } from './web/list-view'

const BOT = 'Garden Builder'
const REPO = 'example/garden-app'
const START = Date.now()

/** An item that links the pull request of its own number, whose question calls it ready or only asks something. */
const row = (number: number, ready = true, bot = BOT) => ({
  number,
  uid: `uid-${number}`,
  status: 'needs_you',
  title: `Bed ${number}`,
  createdAt: START - 60_000,
  lastActivityAt: START - 60_000,
  question: {
    eventId: `ask-${number}`,
    text: ready ? `Ready to merge: https://github.com/${REPO}/pull/${number}` : 'Which bed first?',
    decisions: [{ question: ready ? 'May it go live?' : 'Which bed first?', replies: [{ label: 'Yes' }] }]
  },
  links: [{ kind: 'pr', ref: `${REPO}#${number}`, pr: { state: 'open', title: `Part ${number}` } }],
  owner: { name: bot }
})
const VIEW = JSON.stringify({
  baseRefName: 'main',
  headRefOid: 'a1b2c3d',
  isDraft: false,
  mergeable: 'MERGEABLE',
  reviewDecision: '',
  state: 'OPEN',
  statusCheckRollup: []
})
const holds = mkdtempSync(join(tmpdir(), 'bot-inbox-holds-'))
process.once('exit', () => rmSync(holds, { recursive: true, force: true }))
/** Keeps GitHub from answering about that pull request until it is released. */
const hold = (...numbers: number[]) => numbers.forEach((number) => writeFileSync(join(holds, String(number)), ''))
const release = (number: number) => rmSync(join(holds, String(number)), { force: true })
/** `gh` that answers about a pull request once nothing holds it, and fails on those of `failing`. */
const gh = (...failing: number[]) => `${LOGS_GH}
[ "$1 $2" = 'pr view' ] || exit 1
while [ -f "${holds}/$3" ]; do sleep 0.03; done
case " ${failing.join(' ')} " in *" $3 "*) echo 'error connecting to api.github.com' >&2; exit 1 ;; esac
echo '${VIEW}'`

let worker: TestWorker | undefined
afterEach(async () => {
  for (let number = 1; number <= 9; number++) release(number)
  await stopWorker(worker)
  worker = undefined
})
type Row = ReturnType<typeof row>
async function start(items: Row[], script = gh(), storage: Record<string, unknown> = {}): Promise<Board> {
  const bots = [...new Set(items.map((one) => one.owner.name))]
  listBots(bots.map((name) => ({ name })))
  for (const bot of bots)
    listItems(
      bot,
      items.filter((one) => one.owner.name === bot)
    )
  for (const item of items) showsItem(item.number, item)
  worker = await startWorker({ gh: script, storage, settings: { language: 'en' } } as never)
  return worker.request('board.load')
}

const plain = (text: string) => text.replace(/\s+/g, ' ').trim()
/** Every place that gives the number of what is ready to merge, in words, all from one board. */
async function said() {
  const board: Board = await worker!.request('board.latest')
  let places!: { chip: string; words: string; bar: string; empty: string; thread: string; tooltip: string }
  await inLanguage('en', () => {
    const now = Date.now()
    const filter = { ...NO_FILTER, kind: 'ready' as const }
    const listed = listOf(board, filter, now, null)
    const bar = FilterBar({ listed, name: 'Ready to merge', fresh: 0, onClear: () => undefined })
    const drawn = draw(
      ItemsList({ listed, filter, name: 'Ready to merge', bar, onFilter: () => undefined, children: null })
    )
    const [first, ...others] = board.items
    const threads = others.reduce(
      (all, one) => changeThreads(all, { do: 'add', thread: 't', ...one }, board.items, now, ''),
      changeThreads([], { do: 'pin', ...first! }, board.items, now, 't')
    )
    const view = threadView(threads[0]!, { ...board, threads })
    places = {
      chip: plain(textOf([findAll(drawn, withClass('chip'))[0]!])),
      words: plain(textOf(findAll(drawn, withClass('to-merge')))),
      bar: plain(textOf(findAll(findAll(drawn, withClass('filter-bar')), (node) => node.type === 'b'))),
      empty: plain(textOf(findAll(drawn, withClass('empty')))),
      thread: threadLabel(
        view,
        (one) => ({
          leaving: false,
          unsent: null,
          draft: undefined,
          notes: { unsent: 0, unknown: 0 },
          fresh: false,
          merges: mergesOf([one], { ...board, loadedAt: now }),
          readAt: null,
          nudge: undefined
        }),
        now
      ).text,
      tooltip: (worker!.host.callsOf('statusBar.update') as { tooltip: string }[]).at(-1)?.tooltip ?? ''
    }
  })
  return places
}
type Said = Awaited<ReturnType<typeof said>>
async function until(check: (now: Said) => boolean, what: string): Promise<Said> {
  let last: Said | undefined
  for (let tries = 0; tries < 200; tries++) {
    last = await said()
    if (check(last)) return last
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  throw new Error(`never: ${what}; last: ${JSON.stringify(last)}`)
}
const views = () =>
  ghCalls()
    .filter((call) => call.startsWith('pr view'))
    .map((call) => Number(call.split(' ')[2]))
const CHECKING: Said = {
  chip: 'Ready to merge…',
  words: 'checking 2 merges',
  bar: '… of 3',
  empty: 'Still checking what can be mergedThe filter stays on until you clear it.',
  thread: 'You: 3 questions, checking merge',
  tooltip: 'Bot Inbox: 3 items need you, checking whether 2 of them can be merged'
}
const TWO_READY: Said = {
  chip: 'Ready to merge2',
  words: '',
  bar: '2 of 3',
  empty: '',
  thread: 'You: 3 questions, 2 to merge',
  tooltip: 'Bot Inbox: 3 items need you, 2 of them to merge'
}

test('until GitHub was asked, every place says it is still checking, and none says 0', async () => {
  hold(1, 2)
  await start([row(1), row(2), row(3, false)])
  assert.deepEqual(await until(({ tooltip }) => tooltip.includes('need you'), 'a count'), CHECKING)
  // one is known: its number shows, and that there is more to come
  release(1)
  assert.deepEqual(await until(({ chip }) => chip !== CHECKING.chip, 'the first known'), {
    chip: 'Ready to merge1…',
    words: 'checking 1 merge',
    bar: '1… of 3',
    empty: '',
    thread: 'You: 3 questions, 1… to merge',
    tooltip: 'Bot Inbox: 3 items need you, 1 of them to merge, checking whether 1 more can be merged'
  })
  release(2)
  assert.deepEqual(await until(({ chip }) => !chip.includes('…'), 'both known'), TWO_READY)
})

test('a first read that fails says so: it is neither checking for good nor a 0', async () => {
  await start([row(1), row(2, false)], gh(1))
  assert.deepEqual(await until(({ chip }) => !chip.includes('…'), 'the read ended'), {
    chip: 'Ready to merge?',
    words: '1 merge not checked',
    bar: '? of 2',
    empty: 'Could not check what can be mergedIt is tried again every few minutes.',
    thread: 'You: 2 questions, merge not checked',
    tooltip: 'Bot Inbox: 2 items need you, could not check whether 1 of them can be merged'
  })
})

test('one ready, one still read and one that failed are each said', async () => {
  hold(3)
  await start([row(1), row(2), row(3)], gh(2))
  const now = await until(
    ({ words }) => words.includes('checking') && words.includes('not checked'),
    'two of three known'
  )
  assert.deepEqual(now, {
    chip: 'Ready to merge1…',
    words: 'checking 1 merge 1 merge not checked',
    bar: '1… of 3',
    empty: '',
    thread: 'You: 3 questions, 1… to merge',
    tooltip:
      'Bot Inbox: 3 items need you, 1 of them to merge, checking whether 1 more can be merged, could not check whether 1 of them can be merged'
  })
})

test('when no bot calls a pull request ready, the 0 shows at once, whatever GitHub takes', async () => {
  hold(1, 2)
  await start([row(1, false), row(2, false)])
  assert.deepEqual(await until(({ tooltip }) => tooltip.includes('need you'), 'a count'), {
    chip: 'Ready to merge0',
    words: '',
    bar: '0 of 2',
    empty: 'Nothing matches Ready to mergeThe filter stays on until you clear it.',
    thread: 'You: 2 questions',
    tooltip: 'Bot Inbox: 2 items need you'
  })
})

test('after a restart what was ready is checked again, not shown from before', async () => {
  const items = [row(1), row(2), row(3, false)]
  await start(items)
  await until(({ chip }) => chip === TWO_READY.chip, 'both ready')
  const storage = JSON.parse(JSON.stringify(worker!.host.data().storage))
  await stopWorker(worker)
  hold(1, 2)
  const board = await start(items, gh(), storage)
  assert.ok(Object.values(board.quality).every(([one]) => one!.state === 'reading'))
  assert.equal((await said()).chip, 'Ready to merge…')
  assert.deepEqual(await until(({ words }) => !words.includes('bots'), 'the bots read'), CHECKING)
  release(1)
  release(2)
  assert.deepEqual(await until(({ chip }) => !chip.includes('…'), 'both known'), TWO_READY)
})

test('a bot that cannot be read leaves no pull request of its items checking for good', async () => {
  const items = [row(1)]
  await start(items)
  await until(({ chip }) => chip === 'Ready to merge1', 'ready')
  const { askedCommits, ...storage } = JSON.parse(JSON.stringify(worker!.host.data().storage))
  assert.ok(askedCommits)
  await stopWorker(worker)
  // its items are those saved before, and which commit it asked about is not known
  listItems(BOT, null)
  worker = await startWorker({ gh: gh(), storage, settings: { language: 'en' } } as never)
  assert.equal((await said()).chip, 'Ready to merge…')
  const { words } = await until(({ chip }) => chip === 'Ready to merge?', 'the bot given up')
  assert.equal(words, "1 merge not checked couldn't read all bots")
})

/** Stops the worker and starts it again on what it stored, less what `drop` names, with `first` run before each command. */
async function restarts(first: string, change: () => void, drop?: string): Promise<void> {
  const storage = JSON.parse(JSON.stringify(worker!.host.data().storage))
  if (drop) delete storage[drop]
  await stopWorker(worker)
  answersAs(first)
  change()
  worker = await startWorker({ gh: gh(), storage, settings: { language: 'en' } } as never)
  await worker.request('board.load')
}
const reads = (bot: string, body: string) => `case "$*" in *"item list"*"${bot}"*) ${body} ;; esac`

test('until its bots are read, a board kept from before never says 0: what they asked since may be ready', async () => {
  await start([row(1, false), row(2, false)])
  await until(({ chip }) => chip === 'Ready to merge0', 'none ready')
  await restarts(reads(BOT, 'sleep 0.6'), () => listItems(BOT, [row(1), row(2, false)]))
  assert.deepEqual(await until(({ tooltip }) => tooltip.includes('need you'), 'a count'), {
    chip: 'Ready to merge…',
    words: 'still reading bots',
    bar: '… of 2',
    empty: 'Still checking what can be mergedThe filter stays on until you clear it.',
    thread: 'You: 2 questions',
    tooltip: 'Bot Inbox: 2 items need you, still reading bots'
  })
  const seen = new Set<string>()
  await until(({ chip }) => (seen.add(chip), chip === 'Ready to merge1'), 'ready once its bot was read')
  assert.deepEqual([...seen], ['Ready to merge…', 'Ready to merge1'])
})

test('a bot that cannot be read is said beside the number, and no longer as being checked', async () => {
  await start([row(1, false), row(2, false)])
  await until(({ chip }) => chip === 'Ready to merge0', 'none ready')
  await restarts('', () => listItems(BOT, null))
  assert.equal((await said()).words, 'still reading bots')
  assert.deepEqual(await until(({ words }) => !words.includes('still'), 'the bot given up'), {
    chip: 'Ready to merge?',
    words: "couldn't read all bots",
    bar: '? of 2',
    empty: 'Not all bots could be readIt is tried again every few minutes.',
    thread: 'You: 2 questions',
    tooltip: `Bot Inbox: 2 items need you\n${BOT} unreadable`
  })
})

test('a pull request read before its bot is still being checked, not one that could not be', async () => {
  const other = 'Seed Keeper'
  await start([row(1), row(2, false, other)])
  await until(({ chip }) => chip === 'Ready to merge1', 'ready')
  // which commit it was asked about is not known, and is once its slower bot is read
  await restarts(reads(BOT, 'sleep 1'), () => undefined, 'askedCommits')
  const seen = new Set<string>()
  let readBefore = false
  await until(({ chip, words }) => {
    seen.add(words)
    readBefore ||= views().length > 0 && words.includes('still')
    return chip === 'Ready to merge1'
  }, 'ready')
  assert.ok(readBefore, 'GitHub answered before the bot did')
  assert.ok(![...seen].some((words) => /couldn't|not checked/.test(words)), [...seen].join(' | '))
})

test('GitHub is asked first about the pull requests a bot calls ready', async () => {
  await start([row(1, false), row(2, false), row(3), row(4, false), row(5)])
  await until(() => views().length === 5, 'all read')
  assert.deepEqual(views(), [3, 5, 1, 2, 4])
})

test('those a bot calls ready go ahead of a list being read already', async () => {
  const other = 'Seed Keeper'
  const items = [row(1, false), row(2, false), row(3, false), row(4, false)]
  hold(1)
  await start(items)
  await until(() => views().length === 1, 'the first of the list asked')
  listBots([{ name: BOT }, { name: other }])
  listItems(other, [row(9, true, other)])
  const realNow = Date.now
  Date.now = () => realNow() + 60_000
  try {
    await worker!.request('board.load')
  } finally {
    Date.now = realNow
  }
  await until(({ chip }) => chip === 'Ready to merge1', 'ready while the first is still held')
  assert.deepEqual(views(), [1, 9])
  release(1)
  await until(() => views().length === 5, 'the rest read')
})
