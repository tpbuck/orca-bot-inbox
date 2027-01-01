// The whole worker on a stand-in `orca` CLI that answers from files, for tests: `ssh` and `gh` stand in
// too, and the home folder is empty, so nothing of this machine is read and nothing leaves it.
import { mockHost, mountWorker, type MockHostOptions, type TestWorker } from 'orca/testing'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { execFile } from 'node:child_process'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { promisify } from 'node:util'
import type { Board } from './protocol'
import { itemKey } from './items'
import { waitingPrs } from './merge'
import { UNDO_MS } from './notes'
import { carryPost, carryStored, panelSide } from './orca-bridge'
import { SERVER_RETRY_AFTER_MS } from './server/bot-reads'

const realEnv = Object.fromEntries(
  ['HOME', 'PATH', 'ORCA_CLI_COMMAND', 'ORCA_USER_DATA_PATH', 'ORCA_ENVIRONMENT'].map((name) => [
    name,
    process.env[name]
  ])
)
const realSetInterval = globalThis.setInterval
const realSetTimeout = globalThis.setTimeout
const waits = new Set<ReturnType<typeof setTimeout>>()
// one folder for every test: the worker keeps the stand-in's path from when its module loads
const home = mkdtempSync(join(tmpdir(), 'bot-inbox-'))
process.once('exit', () => rmSync(home, { recursive: true, force: true }))

const FIRST_START = '--first-start'
function script(name: string, body: string): string {
  const file = join(home, name)
  writeFileSync(file, `#!/bin/sh\n[ "$1" = ${FIRST_START} ] && exit\n${body}\n`)
  chmodSync(file, 0o755)
  return file
}
/**
 * Starts a stand-in once, for nothing. macOS checks a program newly written before its first start, which takes
 * seconds while other programs run their tests: the waits of a test are for the worker alone.
 */
const startsOnce = (file: string) => promisify(execFile)(file, [FIRST_START])
const answer = (name: string, result: unknown) =>
  writeFileSync(join(home, `${name}.json`), JSON.stringify({ ok: true, result }))

/** What a command the test does not expect answers. */
export const refuse = 'echo "not reached in tests" >&2; exit 1'

/**
 * The bots `orca bot list` names, each on this computer or on the paired server given. Asked itself, a server
 * names the bots it last had here: one left out has not lost them.
 */
export function listBots(bots: { name: string; server?: string }[], unreachable: string[] = []): void {
  for (const on of new Set(bots.flatMap(({ server }) => server ?? [])))
    answer(`bots-${on}`, { bots: bots.flatMap(({ name, server }) => (server === on ? { id: name, name } : [])) })
  answer('bots', {
    unreachable: unreachable.map((name) => ({ name })),
    bots: bots.map(({ name, server }) => ({
      id: name,
      name,
      ...(server ? { server: { name: server, on: server } } : {})
    }))
  })
}
/** The open items of a bot as `orca bot item list` gives them; null when they can't be read. */
export const listItems = (bot: string, items: unknown[] | null) =>
  items ? answer(bot, { items, nextCursor: null }) : rmSync(join(home, `${bot}.json`), { force: true })
/**
 * A bot's running chats as `orca bot chats` gives them, on this computer or on the paired server given, each in
 * a workspace there (`folder:<id>`) as `orca agent list` names it. Replaces what was listed there before.
 */
export function listChats(bot: string, chats: { id: string; home: boolean }[], server = 'here'): void {
  answer(`chats-${server}-${bot}`, { bot, chats: chats.map((chat) => ({ ...chat, closed: false })) })
  answer(`agents-${server}`, { agents: chats.map(({ id }) => ({ orcaSessionId: id, worktreeId: `folder:${id}` })) })
}
/** As many events as `orca bot item show` gives at once. */
const SHOWN_AT_ONCE = 50
/** What `orca bot item show` gives of an item after that event, null for its first page. */
export const showsPage = (number: number, after: string | null, page: object, server = 'here') =>
  answer(`show-${server}-${number}-${after ?? ''}`, page)
/**
 * One item as `orca bot item show` gives it, on this computer or on the paired server given: the oldest 50 events
 * first, and while there are more the id of the last one, which `--after` goes on from. Each page has the item, which
 * names its last event.
 */
export function showsItem(number: number, item: unknown, server = 'here', events: unknown[] = []): void {
  const lastEventId = (events.at(-1) as { id?: string } | undefined)?.id
  const whole = lastEventId === undefined ? item : { lastEventId, ...(item as object) }
  let after: string | null = null
  for (let from = 0; from === 0 || from < events.length; from += SHOWN_AT_ONCE) {
    const page = events.slice(from, from + SHOWN_AT_ONCE)
    const last = (page.at(-1) as { id: string } | undefined)?.id
    const more = from + SHOWN_AT_ONCE < events.length
    showsPage(number, after, { item: whole, events: page, ...(more ? { nextCursor: last } : {}) }, server)
    after = last ?? null
  }
}
/** Puts a file where this computer's Orca keeps an attachment, and gives its path. */
export function attach(id: string, name: string, text: string): string {
  const folder = join(home, 'agent-session-attachments', id)
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, name), text)
  return join(folder, name)
}
/** What the stand-in `orca` runs first for every command: a pause, say. */
export const answersAs = (body: string) => writeFileSync(join(home, 'first.sh'), body)
/** A paired server that answers no command, null for none; `paired: false` when this computer no longer knows it. */
export function serverAway(name: string | null, { paired = true }: { paired?: boolean } = {}): void {
  writeFileSync(join(home, 'away'), name ?? '')
  answer('environments', { environments: paired ? [{ id: 'nas-id', name: 'NAS' }] : [] })
}
/** The lines a stand-in wrote to one of its logs. */
const logged = (name: string): string[] => {
  const log = join(home, name)
  return existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean) : []
}
/** The items the worker asked for, one command line each. */
export const itemCalls = (): string[] => logged('items.log')
/** The items and further pages of them the worker had shown to it, one command line each. */
export const showCalls = (): string[] => logged('shows.log')
/** The mail the worker sent, one command line each. */
export const sentMail = (): string[] => {
  const log = join(home, 'sent.log')
  return existsSync(log) ? readFileSync(log, 'utf8').split('\u0000').filter(Boolean) : []
}

/** The panels the worker had Orca open, one command line each. */
export const panelsOpened = (): string[] => logged('opened.log')

/** What the worker asked `gh`, one command line each, when the test's `gh` starts with `LOGS_GH`. */
export const ghCalls = (): string[] => logged('gh.log')
export const LOGS_GH = `echo "$*" >> "${home}/gh.log"`
/** What GitHub says of the pull request from now on, for a `gh` whose `pr view` runs `VIEWS_PR`. */
export const viewsPr = (view: object) => writeFileSync(join(home, 'pr.json'), JSON.stringify(view))
export const VIEWS_PR = `cat "${home}/pr.json"`

/**
 * Starts the worker on what the stand-ins list now; `gh` and `ssh` are the bodies of their shell scripts. With
 * `soonLeft` the time to take notes back is a tenth of the real one.
 */
export async function startWorker({
  gh = refuse,
  ssh = refuse,
  soonLeft = false,
  ...host
}: { gh?: string; ssh?: string; soonLeft?: boolean } & Pick<
  MockHostOptions,
  'settings' | 'storage' | 'results'
> = {}): Promise<TestWorker> {
  answer('none', { items: [], nextCursor: null })
  if (!existsSync(join(home, 'environments.json'))) answer('environments', { environments: [] })
  const others = [script('ssh', ssh), script('gh', gh)]
  const orca = script(
    'orca',
    `cd "${home}"
on=$ORCA_ENVIRONMENT
for word; do
  [ "$before" = --environment ] && on=$word && named=yes
  [ "$before" = --bot ] && bot=$word
  [ "$before" = --after ] && after=$word
  before=$word
done
case "$named $*" in
' environment list'*) ;;
'yes environment'*) echo "local is not a saved environment" >&2; exit 1 ;;
' '*) echo "$1 $2 $3" >> unnamed.log ;;
esac
case "$on" in ''|local) on=here ;; esac
case "$*" in *done,canceled*) ;; 'bot item list'*) echo "$*" >> items.log ;; 'bot item show'*) echo "$*" >> shows.log ;; esac
[ -f first.sh ] && . ./first.sh
[ "$on" != here ] && [ "$on" = "$(cat away 2>/dev/null)" ] && { echo "Orca server $on is not answering" >&2; exit 1; }
case "$*" in
'environment list'*) exec cat environments.json ;;
'bot list'*) [ "$on" = here ] && exec cat bots.json; exec cat "bots-$on.json" ;;
*done,canceled*) exec cat none.json ;;
'bot item list'*) exec cat "$bot.json" ;;
'bot chats'*) [ -f "chats-$on-$bot.json" ] && exec cat "chats-$on-$bot.json"; echo '{"ok":true,"result":{"bot":"'"$bot"'","chats":[]}}' ;;
'bot item show'*) exec cat "show-$on-$4-$after.json" ;;
'plugin list'*) echo '{"ok":true,"result":{"plugins":[{"pluginKey":"example.bot-inbox"}]}}' ;;
'plugin open'*) echo "$*" >> opened.log; echo '{"ok":true,"result":{}}' ;;
'agent list'*) [ -f "agents-$on.json" ] && exec cat "agents-$on.json"; echo '{"ok":true,"result":{"agents":[]}}' ;;
'orchestration send'*) printf '%s\\0' "$*" >> sent.log; echo '{"ok":true,"result":{}}' ;;
*) exit 1 ;;
esac`
  )
  await Promise.all([orca, ...others].map(startsOnce))
  process.env.ORCA_CLI_COMMAND = orca
  process.env.HOME = home
  process.env.ORCA_USER_DATA_PATH = home
  process.env.PATH = [home, realEnv.PATH].join(delimiter)
  // the worker reads on a timer for as long as Orca runs, which would keep the test process open
  globalThis.setInterval = ((...args: Parameters<typeof realSetInterval>) =>
    realSetInterval(...args).unref()) as typeof realSetInterval
  // the pause before a server is tried again is a tenth of the real one, and a stopped worker waits for nothing more
  globalThis.setTimeout = ((run: () => void, ms = 0) => {
    const isShort = (most: number) => ms > most - 1_000 && ms <= most
    const wait = realSetTimeout(run, isShort(SERVER_RETRY_AFTER_MS) || (soonLeft && isShort(UNDO_MS)) ? ms / 10 : ms)
    waits.add(wait)
    return wait
  }) as typeof realSetTimeout
  // the home folder is looked up as the module loads, so it loads once the stand-in is set
  const standIn = mockHost(host)
  const worker = await mountWorker(await import('./worker'), { host: standIn })
  // the mounted worker's own `request` skips what Orca checks between a panel and it
  const { request } = panelSide(standIn)
  return Object.assign(worker, { request: request as TestWorker['request'] })
}

/** The board once every bot was tried: after a restart the one saved before comes first. */
export async function readThrough(worker: TestWorker): Promise<Board> {
  let board: Board = await worker.request('board.load')
  while (board.reading?.length) {
    await new Promise((resolve) => setTimeout(resolve, 10))
    board = await worker.request('board.latest')
  }
  return board
}

/** The board once the pull requests its bots call ready were read: before that no card offers a merge. */
export async function readPrs(worker: TestWorker): Promise<Board> {
  for (let tries = 0; tries < 200; tries++) {
    const board = await worker.request('board.latest')
    const waits = board.items.flatMap((item) => waitingPrs(item, board.quality[itemKey(item)] ?? []))
    if (!waits.some(({ why }) => why === 'checking')) return board
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
  throw new Error('the pull requests were never read')
}

/** Stops the worker, puts this machine's own settings back, and fails on what it posted or stored that Orca would not take. */
export async function stopWorker(worker: TestWorker | undefined): Promise<void> {
  await worker?.deactivate()
  const unnamed = logged('unnamed.log')
  rmSync(join(home, 'sent.log'), { force: true })
  for (const file of ['gh.log', 'items.log', 'shows.log', 'opened.log', 'unnamed.log', 'first.sh', 'away'])
    rmSync(join(home, file), { force: true })
  globalThis.setInterval = realSetInterval
  globalThis.setTimeout = realSetTimeout
  waits.forEach((wait) => clearTimeout(wait))
  waits.clear()
  for (const [name, value] of Object.entries(realEnv)) {
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
  // Orca sends a command that does not say its computer wherever ORCA_ENVIRONMENT or a pairing code points
  if (unnamed.length) throw new Error(`without --environment: ${[...new Set(unnamed)].join(', ')}`)
  for (const { event, payload } of worker?.posts ?? []) carryPost(event, payload)
  for (const stored of worker?.host.callsOf('storage.set') ?? []) carryStored(stored as { key: string; value: unknown })
}
