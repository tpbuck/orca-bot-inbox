// When the panel learns that a linked pull request can be merged, through the whole worker on a stand-in
// `orca` CLI and `gh` (src/stand-in-worker.ts): which are read, in which order, and what is said meanwhile.
import { afterEach, assert, test, type TestWorker } from 'orca/testing'
import type { Board } from './protocol'
import { readyPrs } from './merge'
import { itemKey } from './items'
import { ghCalls, listBots, listItems, LOGS_GH, showsItem, startWorker, stopWorker } from './stand-in-worker'

const BOT = 'Garden Builder'
const LISTED = 'example/garden-app'
const START = Date.now()

type Pr = { repo?: string; state?: string | null }
/** An item that links the pull request of its own number, as Orca last saw it; `state: null` when it never looked. */
const row = (number: number, { repo = LISTED, state = 'open' }: Pr = {}) => ({
  number,
  uid: `uid-${number}`,
  status: 'needs_you',
  title: `Bed ${number}`,
  createdAt: START - 60_000,
  lastActivityAt: START - 60_000,
  question: {
    eventId: `ask-${number}`,
    text: `Ready to merge: https://github.com/${repo}/pull/${number}`,
    decisions: [{ question: 'May it go live?', replies: [{ label: 'I merged it' }] }]
  },
  links: [{ kind: 'pr', ref: `${repo}#${number}`, pr: state && { state, title: `Part ${number}` } }],
  owner: { name: BOT }
})
const VIEW = {
  baseRefName: 'main',
  headRefOid: 'a1b2c3d',
  isDraft: false,
  mergeable: 'MERGEABLE',
  reviewDecision: '',
  state: 'OPEN',
  statusCheckRollup: []
}
/** `gh` answering each `pr view` after `seconds`, with what `views` holds for that number. */
const gh = (seconds = 0, views: Record<number, object> = {}) => `${LOGS_GH}
case "$1 $2" in
'pr view') sleep ${seconds}
  case "$3" in
${Object.entries(views)
  .map(([number, view]) => `  ${number}) echo '${JSON.stringify({ ...VIEW, ...view })}' ;;`)
  .join('\n')}
  *) echo '${JSON.stringify(VIEW)}' ;;
  esac ;;
'run list') echo '[]' ;;
*) exit 1 ;;
esac`

let worker: TestWorker | undefined
afterEach(async () => {
  await stopWorker(worker)
  worker = undefined
})
async function start(items: ReturnType<typeof row>[], script = gh(), codeHealthRepos = `Garden app=${LISTED}`) {
  listBots([{ name: BOT }])
  listItems(BOT, items)
  for (const item of items) showsItem(item.number, item)
  worker = await startWorker({ gh: script, settings: { language: 'en', codeHealthRepos } })
}
const board = (): Promise<Board> => worker!.request('board.latest')
const readyOn = (on: Board, number: number) => {
  const item = on.items.find((one) => one.number === number)!
  return readyPrs(item, on.quality[itemKey(item)]).map((pr) => pr.number)
}
const views = () => ghCalls().filter((call) => call.startsWith('pr view'))
/** Waits until the board says so, asking as the panel does; the board it was said on. */
async function until(check: (on: Board) => boolean, what: string): Promise<Board> {
  for (let tries = 0; tries < 120; tries++) {
    const on = await board()
    if (check(on)) return on
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  throw new Error(`never: ${what}`)
}

test('an opened card offers its merge before the other items’ pull requests are read', async () => {
  await start(
    [1, 2, 3, 4, 5, 6, 7].map((number) => row(number)),
    gh(0.2)
  )
  await worker!.request('board.load')
  await worker!.request('item.show', { number: 7, bot: BOT })
  await until((on) => readyOn(on, 7).length > 0, 'item 7 ready')
  assert.ok(views().length <= 4, `after ${views().length} of 7 reads`)
  await until(() => views().length === 7, 'the rest read')
})

test('each pull request is offered as it is read, not once the whole list is', async () => {
  await start(
    [1, 2, 3, 4, 5, 6, 7].map((number) => row(number)),
    gh(0.2)
  )
  await worker!.request('board.load')
  await until((on) => readyOn(on, 1).length > 0, 'item 1 ready')
  assert.ok(views().length < 7, `after ${views().length} of 7 reads`)
  await until(() => views().length === 7, 'the rest read')
})

test('GitHub’s read decides in any repo: one Orca never looked at is offered, one merged since is not said open', async () => {
  await start(
    [row(1, { repo: 'example/seed-api', state: null }), row(2, { repo: 'example/seed-api' }), row(3)],
    gh(0, { 2: { state: 'MERGED' } })
  )
  await worker!.request('board.load')
  const on = await until((now) => readyOn(now, 1).length > 0 && readyOn(now, 3).length > 0, 'both ready')
  assert.equal(on.items.find((one) => one.number === 2)!.prs[0]!.state, 'merged')
  assert.deepEqual(readyOn(on, 2), [])
  // one call each: a repo with no code health is read for its merge alone, and nothing is read twice
  await worker!.request('board.load')
  assert.equal(views().length, 3)
  assert.equal(ghCalls().filter((call) => call.startsWith('run list') && call.includes('seed-api')).length, 0)
})

test('150 linked pull requests cost one read each, one at a time, and none again for minutes', async () => {
  const items = Array.from({ length: 150 }, (_, at) => row(at + 1, { repo: 'example/seed-api' }))
  await start(items, gh(), '')
  await worker!.request('board.load')
  await until(() => views().length >= 150, 'all read')
  await worker!.request('item.show', { number: 150, bot: BOT })
  await worker!.request('item.show', { number: 150, bot: BOT })
  assert.equal(ghCalls().length, 150)
})

/** The board once the bots were read again, minutes from now but before any pull request is due by its clock. */
async function readAgain(minutes: number): Promise<Board> {
  const realNow = Date.now
  Date.now = () => realNow() + minutes * 60_000
  try {
    return await worker!.request('board.load')
  } finally {
    Date.now = realNow
  }
}

for (const [what, move] of [
  ['its status', { status: 'in_progress', question: null }],
  ['its question', { question: { ...row(1).question, eventId: 'ask-1b' } }]
] as const)
  test(`an item that changes ${what} has its own pull requests read again at once, the others’ not`, async () => {
    const items = [row(1), row(2), row(3)]
    await start(items, gh(), '')
    await worker!.request('board.load')
    await until(() => views().length === 3, 'all read')
    await readAgain(1)
    await new Promise((resolve) => setTimeout(resolve, 200))
    assert.equal(views().length, 3, 'nothing moved, nothing is asked')
    listItems(BOT, [{ ...items[0]!, ...move }, items[1], items[2]])
    await readAgain(2)
    await until(() => views().length > 3, 'read again')
    await new Promise((resolve) => setTimeout(resolve, 200))
    assert.deepEqual(
      views()
        .slice(3)
        .map((call) => call.split(' ')[2]),
      ['1']
    )
  })

test('a pull request several items link is read once and ready once: on the one whose question says so', async () => {
  const linking = (number: number, text: string) => {
    const one = row(number)
    return { ...one, question: { ...one.question, text }, links: [{ ...one.links[0]!, ref: `${LISTED}#42` }] }
  }
  await start(
    [linking(1, 'Which beds?'), linking(2, `Ready to merge: https://github.com/${LISTED}/pull/42`), linking(3, '')],
    gh(),
    ''
  )
  await worker!.request('board.load')
  const on = await until((now) => readyOn(now, 2).length > 0, 'item 2 ready')
  assert.deepEqual(
    [1, 2, 3].map((number) => readyOn(on, number)),
    [[], [42], []]
  )
  assert.equal(views().length, 1)
})

test('a pull request the question calls ready is offered though its bot forgot to link it', async () => {
  await start([{ ...row(1), links: [] }], gh(), '')
  await worker!.request('board.load')
  await until((on) => readyOn(on, 1).length > 0, 'item 1 ready')
})
