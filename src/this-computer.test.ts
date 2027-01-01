// Every `orca` command says which computer it is for: one that does not goes wherever ORCA_ENVIRONMENT or a
// pairing code of Orca's own environment points. Read and sent through the whole worker on a stand-in `orca`,
// then looked for in the code, for a command no test runs.
import { afterEach, assert, test, type TestWorker } from 'orca/testing'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  listBots,
  listChats,
  listItems,
  panelsOpened,
  readPrs,
  readThrough,
  sentMail,
  showsItem,
  startWorker,
  stopWorker
} from './stand-in-worker'

const REPO = 'example/garden-app'
const HOUR = 60 * 60_000
const row = (bot: string, title: string) => ({
  number: 7,
  uid: `uid-${bot}`,
  status: 'needs_you',
  title,
  createdAt: Date.now() - HOUR,
  lastActivityAt: Date.now() - HOUR,
  question: {
    eventId: `ask-${bot}`,
    text: `Ready to merge: https://github.com/${REPO}/pull/42`,
    decisions: [{ question: 'Plant it?', replies: [{ label: 'Yes' }] }]
  },
  links: [
    { kind: 'pr', ref: `${REPO}#42`, pr: { url: `https://github.com/${REPO}/pull/42`, title: 'Beds', state: 'open' } }
  ],
  owner: { name: bot }
})
const GH = `case "$1 $2" in
'pr view') echo '{"baseRefName":"main","headRefOid":"a1","isDraft":false,"mergeable":"MERGEABLE","state":"OPEN","statusCheckRollup":[]}' ;;
'run list') echo '[]' ;;
'repo view') echo '{"squashMergeAllowed":true}' ;;
'pr merge') exit 0 ;;
*) exit 1 ;;
esac`

let worker: TestWorker | undefined
const realNow = Date.now
afterEach(async () => {
  Date.now = realNow
  await stopWorker(worker)
  worker = undefined
})

/** Item 7 of a bot here and item 7 of a bot on the NAS, while Orca's own environment points at the NAS. */
async function start(shows: (workspaceId: string) => void = () => undefined): Promise<TestWorker> {
  listBots([{ name: 'Garden Builder' }, { name: 'Weeder', server: 'NAS' }])
  const [here, far] = [row('Garden Builder', 'Bed map'), row('Weeder', 'Weed list')]
  listItems('Garden Builder', [here])
  listItems('Weeder', [far])
  showsItem(7, here)
  showsItem(7, far, 'NAS')
  process.env.ORCA_ENVIRONMENT = 'NAS'
  worker = await startWorker({
    gh: GH,
    settings: { language: 'en' },
    results: {
      'workspace.open': ({ workspaceId }: { workspaceId: string }) => {
        shows(workspaceId)
        return { opened: true }
      }
    }
  })
  await readThrough(worker)
  return worker
}
const HERE = { number: 7, bot: 'Garden Builder', server: null }
const FAR = { number: 7, bot: 'Weeder', server: 'NAS' }
const ANSWERS = [{ question: 'Plant it?', reply: 'Yes' }]

test('with ORCA_ENVIRONMENT set to a server, this computer is still read and answered here, the server there', async () => {
  const { request } = await start()
  const board = await request('board.latest')
  assert.deepEqual(
    board.items.map((item) => [item.bot, item.title, item.server]),
    [
      ['Garden Builder', 'Bed map', null],
      ['Weeder', 'Weed list', 'NAS']
    ]
  )
  assert.equal((await request('item.answer', { ...HERE, answers: ANSWERS })).sent, true)
  assert.equal((await request('item.answer', { ...FAR, answers: ANSWERS })).sent, true)
  const [here, far] = sentMail()
  assert.match(here!, /--from plugin:bot-inbox --to bot:Garden Builder [^]*--environment local --json$/)
  assert.match(far!, /--from plugin:bot-inbox --to bot:Weeder [^]*--environment NAS --json$/)
})

test('so are its merges and its nudges', async () => {
  const { request } = await start()
  const pr = { repo: REPO, pr: 42, head: 'a1', base: 'main' }
  await readPrs(worker!)
  for (const at of [HERE, FAR])
    assert.equal((await request('pr.merge', { ...at, asked: `ask-${at.bot}`, ...pr })).merged, true)
  // an answer the bot leaves alone for hours stalls its item
  for (const at of [HERE, FAR]) await request('item.answer', { ...at, answers: ANSWERS })
  const before = sentMail().length
  Date.now = () => realNow() + 3 * HOUR
  for (const at of [HERE, FAR]) assert.deepEqual(await request('item.nudge', at), { sent: true })
  const mail = sentMail()
  assert.equal(mail.length, before + 2)
  for (const line of mail)
    assert.match(line, line.includes('bot:Weeder') ? /--environment NAS --json$/ : /--environment local --json$/)
})

test('so are its chats and its panel', async () => {
  const shown: string[] = []
  const started = await start((id) => shown.push(id))
  const chat = (at: typeof HERE | typeof FAR) => started.request('chat.open', { ...at, chatId: 'closed-chat' })
  // a chat of the other computer's bot is no chat of this one
  listChats('Weeder', [{ id: 'weeder-home', home: true }], 'here')
  assert.deepEqual(await chat(FAR), { opened: false })
  listChats('Garden Builder', [{ id: 'garden-home', home: true }])
  listChats('Weeder', [{ id: 'weeder-home', home: true }], 'NAS')
  assert.deepEqual(await chat(HERE), { opened: true })
  assert.deepEqual(await chat(FAR), { opened: true })
  assert.deepEqual(shown, ['folder:garden-home', 'folder:weeder-home'])
  await started.command('bot-inbox.open')
  assert.deepEqual(panelsOpened(), ['plugin open example.bot-inbox --panel bot-inbox --environment local --json'])
})

/**
 * The arguments of each call that runs an `orca` command in `source`, as written. It knows a command by the names
 * `cli`, `runner` and `orcaCli`: one started under another name, which no test runs either, is not caught.
 */
function commandsIn(source: string): string[] {
  const found: string[] = []
  for (const call of source.matchAll(/(?<!function )\b(?:cli|runner|orcaCli)(?=[<(])/g)) {
    // past the type between `cli` and its arguments
    let at = call.index! + call[0].length
    if (source[at] === '<') at = source.indexOf('>(', at) + 1
    const from = at + 1
    for (let depth = 0; at < source.length; at++) {
      if (source[at] === '(') depth++
      else if (source[at] === ')' && --depth === 0) break
    }
    found.push(source.slice(from, at).replace(/\s+/g, ' ').trim())
  }
  return found
}

/** The one command that must not say its computer: it only ever reads this one's pairings, and Orca refuses it there. */
const ONLY_HERE = "runner, [ 'environment', 'list' ]"
/** Where `cli` hands its own arguments on. */
const PASSED_ON = "[...args, '--json'], timeoutMs"

test('no command is written without the computer it is for, but the list of paired servers', () => {
  const src = join(process.cwd(), 'src')
  const files = (readdirSync(src, { recursive: true }) as string[]).filter(
    (file) => file.endsWith('.ts') && !file.endsWith('.test.ts') && !file.startsWith('vendor')
  )
  const commands = files.flatMap((file) => commandsIn(readFileSync(join(src, file), 'utf8')))
  assert.ok(commands.filter((command) => command.includes('onServer(')).length >= 8, commands.join('\n'))
  assert.deepEqual(
    commands.filter((command) => !command.includes('onServer(')),
    [PASSED_ON, ONLY_HERE]
  )
})
