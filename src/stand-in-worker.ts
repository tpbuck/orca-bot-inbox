// The whole worker on a stand-in `orca` CLI that answers from files, for tests: `ssh` and `gh` stand in
// too, and the home folder is empty, so nothing of this machine is read and nothing leaves it.
import { mockHost, mountWorker, type MockHostOptions, type TestWorker } from 'orca/testing'
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { carryPost, carryStored, panelSide } from './orca-bridge'

const realEnv = Object.fromEntries(
  ['HOME', 'PATH', 'ORCA_CLI_COMMAND', 'ORCA_USER_DATA_PATH'].map((name) => [name, process.env[name]])
)
const realSetInterval = globalThis.setInterval
// one folder for every test: the worker keeps the stand-in's path from when its module loads
const home = mkdtempSync(join(tmpdir(), 'bot-inbox-'))
process.once('exit', () => rmSync(home, { recursive: true, force: true }))

function script(name: string, body: string): string {
  const file = join(home, name)
  writeFileSync(file, `#!/bin/sh\n${body}\n`)
  chmodSync(file, 0o755)
  return file
}
const answer = (name: string, result: unknown) =>
  writeFileSync(join(home, `${name}.json`), JSON.stringify({ ok: true, result }))

/** What a command the test does not expect answers. */
export const refuse = 'echo "not reached in tests" >&2; exit 1'

/** The bots `orca bot list` names, each on this computer or on the paired server given. */
export const listBots = (bots: { name: string; server?: string }[]) =>
  answer('bots', {
    bots: bots.map(({ name, server }) => ({
      id: name,
      name,
      ...(server ? { server: { name: server, on: server } } : {})
    }))
  })
/** The open items of a bot as `orca bot item list` gives them; null when they can't be read. */
export const listItems = (bot: string, items: unknown[] | null) =>
  items ? answer(bot, { items, nextCursor: null }) : rmSync(join(home, `${bot}.json`), { force: true })
/** One item as `orca bot item show` gives it, on this computer or on the paired server given. */
export const showsItem = (number: number, item: unknown, server = 'here') =>
  answer(`show-${server}-${number}`, { item, events: [] })
/** The mail the worker sent, one command line each. */
export const sentMail = (): string[] => {
  const log = join(home, 'sent.log')
  return existsSync(log) ? readFileSync(log, 'utf8').split('\u0000').filter(Boolean) : []
}

/** What the worker asked `gh`, one command line each, when the test's `gh` starts with `LOGS_GH`. */
export const ghCalls = (): string[] => {
  const log = join(home, 'gh.log')
  return existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean) : []
}
export const LOGS_GH = `echo "$*" >> "${home}/gh.log"`
/** What GitHub says of the pull request from now on, for a `gh` whose `pr view` runs `VIEWS_PR`. */
export const viewsPr = (view: object) => writeFileSync(join(home, 'pr.json'), JSON.stringify(view))
export const VIEWS_PR = `cat "${home}/pr.json"`

/** Starts the worker on what the stand-ins list now; `gh` is the body of its shell script. */
export async function startWorker({
  gh = refuse,
  ...host
}: { gh?: string } & Pick<MockHostOptions, 'settings' | 'storage' | 'results'> = {}): Promise<TestWorker> {
  answer('none', { items: [], nextCursor: null })
  script('ssh', refuse)
  script('gh', gh)
  process.env.ORCA_CLI_COMMAND = script(
    'orca',
    `cd "${home}"
on=here
for word; do
  [ "$before" = --environment ] && on=$word
  [ "$before" = --bot ] && bot=$word
  before=$word
done
case "$*" in
'bot list'*) exec cat bots.json ;;
*done,canceled*) exec cat none.json ;;
'bot item list'*) exec cat "$bot.json" ;;
'bot item show'*) exec cat "show-$on-$4.json" ;;
'agent list'*) echo '{"ok":true,"result":{"agents":[]}}' ;;
'orchestration send'*) printf '%s\\0' "$*" >> sent.log; echo '{"ok":true,"result":{}}' ;;
*) exit 1 ;;
esac`
  )
  process.env.HOME = home
  process.env.ORCA_USER_DATA_PATH = home
  process.env.PATH = [home, realEnv.PATH].join(delimiter)
  // the worker reads on a timer for as long as Orca runs, which would keep the test process open
  globalThis.setInterval = ((...args: Parameters<typeof realSetInterval>) =>
    realSetInterval(...args).unref()) as typeof realSetInterval
  // the home folder is looked up as the module loads, so it loads once the stand-in is set
  const standIn = mockHost(host)
  const worker = await mountWorker(await import('./worker'), { host: standIn })
  // the mounted worker's own `request` skips what Orca checks between a panel and it
  const { request } = panelSide(standIn)
  return Object.assign(worker, { request: request as TestWorker['request'] })
}

/** Stops the worker, puts this machine's own settings back, and fails on what it posted or stored that Orca would not take. */
export async function stopWorker(worker: TestWorker | undefined): Promise<void> {
  await worker?.deactivate()
  rmSync(join(home, 'sent.log'), { force: true })
  rmSync(join(home, 'gh.log'), { force: true })
  globalThis.setInterval = realSetInterval
  for (const [name, value] of Object.entries(realEnv)) {
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
  for (const { event, payload } of worker?.posts ?? []) carryPost(event, payload)
  for (const stored of worker?.host.callsOf('storage.set') ?? []) carryStored(stored as { key: string; value: unknown })
}
