// Reads every bot's open items through the `orca` CLI, each computer beside the others, and keeps each
// bot's last good copy: a read that fails takes nothing away. A copy leaves only when a good read says
// so, or when its bot is gone from a computer that answered.
import { withFilesNamed } from '../files.ts'
import { toBotItem, toClosedItem } from '../items.ts'
import { t } from '../i18n.ts'
import type { Board, BotGroup, BotItem, ClosedItem } from '../protocol.ts'
import { CommandError } from './exec.ts'
import type { StoredGroup } from './groups.ts'

/** Pages of 100, the CLI's maximum; a bot past this many open items is cut short. */
const PAGE = 100
const MAX_PAGES = 5
/** How many bots of one computer are read at once. */
const PARALLEL = 3
/** A read that fails is tried once more after this pause: a busy server often answers a moment later. */
const RETRY_AFTER_MS = 2_000

export type Runner = (args: string[]) => Promise<string>

type Envelope<T> = { ok?: boolean; result?: T; error?: { message?: string } }

export async function cli<T>(runner: Runner, args: string[]): Promise<T> {
  const parsed = JSON.parse(await runner([...args, '--json'])) as Envelope<T>
  if (parsed.ok === false || parsed.result === undefined) throw new Error(parsed.error?.message ?? 'no result')
  return parsed.result
}

/**
 * The Orca server a command runs on: null for this computer's own Orca, else the paired server's
 * name (`--environment`), as `orca bot list` names the server a bot lives on (`server.on`).
 */
export type Environment = string | null

/** `--environment <server>` for a bot on a paired server; nothing for one on this computer. */
export const onServer = (args: string[], environment: Environment): string[] =>
  environment ? [...args, '--environment', environment] : args

/** A bot, the server it lives on, and that server's name as people know it. */
export type BotRef = { id: string; name: string; environment: Environment; server: string | null }

const text = (value: unknown): string | null => (typeof value === 'string' && value ? value : null)

/**
 * Every bot `orca bot list` names, with its id and the server it lives on: groups name their
 * members by id, the CLI by name. On a computer paired to another Orca, the list also holds that
 * server's bots, each with `server: { name, on }`; their items are read on that server, since this
 * computer's Orca has no bot by that name. A paired server that did not answer has its bots left
 * out, and its name in `unreachable`. `environment` asks that server for its own list instead.
 */
export async function listBots(
  runner: Runner,
  environment: Environment = null
): Promise<{ bots: BotRef[]; unreachable: string[] }> {
  const { bots, unreachable } = await cli<{
    bots?: { id?: unknown; name?: unknown; server?: { name?: unknown; on?: unknown } | null }[]
    unreachable?: { name?: unknown }[]
  }>(runner, onServer(['bot', 'list'], environment))
  return {
    bots: (bots ?? []).flatMap((bot) => {
      const name = text(bot.name)
      const on = text(bot.server?.on)
      return name ? [{ id: text(bot.id) ?? name, name, environment: on, server: text(bot.server?.name) ?? on }] : []
    }),
    unreachable: (unreachable ?? []).flatMap((server) => text(server?.name) ?? [])
  }
}

/** The names and ids of the servers this computer is paired with; null when it can't say. */
async function pairedServers(runner: Runner): Promise<string[] | null> {
  const { environments } = await cli<{ environments?: { id?: unknown; name?: unknown }[] }>(runner, [
    'environment',
    'list'
  ]).catch(() => ({ environments: undefined }))
  return environments?.flatMap((server) => [text(server.id) ?? [], text(server.name) ?? []].flat()) ?? null
}

/** The groups as the panel shows them: members by name, a group with no bot left out. */
export function boardGroups(groups: readonly StoredGroup[], names: ReadonlyMap<string, string>): BotGroup[] {
  return groups.flatMap((group) => {
    const members = group.memberIds.flatMap((id) => names.get(id) ?? [])
    return members.length ? [{ id: group.id, name: group.name, members }] : []
  })
}

/** Each item raised in a group's room, tied to that group by the chat session it lives in. */
export function withGroups(
  items: readonly BotItem[],
  groups: readonly StoredGroup[],
  shown: readonly BotGroup[]
): BotItem[] {
  // a group the panel cannot name ties no row to it: the row and its Open chat then agree
  const named = new Set(shown.map((group) => group.id))
  const roomOf = new Map(
    groups
      .filter((group) => named.has(group.id))
      .flatMap((group) => group.sessionIds.map((session) => [session, group.id] as const))
  )
  return items.map((item) => {
    const groupId = item.chatId === null ? undefined : roomOf.get(item.chatId)
    return groupId ? { ...item, groupId } : item
  })
}

/** A bot's rows of `orca bot item list`, page after page up to `pages`, each kept as `keep` makes it. */
async function listedItems<T>(
  runner: Runner,
  { name: bot, environment }: Pick<BotRef, 'name' | 'environment'>,
  keep: (bot: string, raw: Parameters<typeof toClosedItem>[1]) => T | null,
  { pages = MAX_PAGES, status }: { pages?: number; status?: string } = {}
): Promise<{ items: T[]; cut: boolean }> {
  const items: T[] = []
  let cursor: string | null = null
  for (let page = 0; page < pages; page++) {
    const args = ['bot', 'item', 'list', '--bot', bot, '--limit', String(PAGE)]
    if (status) args.push('--status', status)
    if (cursor) args.push('--cursor', cursor)
    const result = await cli<{ items?: unknown[]; nextCursor?: unknown }>(runner, onServer(args, environment))
    for (const raw of result.items ?? []) {
      const item = keep(bot, withFilesNamed(raw) as Parameters<typeof toClosedItem>[1])
      if (item) items.push(item)
    }
    cursor = typeof result.nextCursor === 'string' ? result.nextCursor : null
    if (!cursor) break
  }
  return { items, cut: cursor !== null }
}

const openItems = (runner: Runner, bot: BotRef) =>
  listedItems(runner, bot, (name, raw) => {
    const item = toBotItem(name, raw)
    return item && { ...item, server: bot.environment }
  })

/** The bots by the computer they live on. */
function byComputer<T extends BotRef>(bots: readonly T[]): Map<Environment, T[]> {
  const computers = new Map<Environment, T[]>()
  for (const bot of bots) computers.set(bot.environment, [...(computers.get(bot.environment) ?? []), bot])
  return computers
}

/** Runs `work` on each, `PARALLEL` at once, in their order. */
async function inTurn<T>(all: readonly T[], work: (one: T) => Promise<void>): Promise<void> {
  const queue = [...all]
  const next = async () => {
    for (let one = queue.shift(); one !== undefined; one = queue.shift()) await work(one)
  }
  await Promise.all(Array.from({ length: PARALLEL }, next))
}

/** The closed items a request still shows are the newest closed: two pages of each bot reach them. */
const CLOSED_PAGES = 2

/**
 * The bots' recently closed items that are requests or part of one, read on the server each bot
 * lives on. A bot that is `old` (its open items could not be read) or can't be read now keeps the
 * closed items `last` held for it, and a server that fails is not asked for its other bots.
 */
export async function loadClosed(
  runner: Runner,
  bots: readonly (BotRef & { old?: boolean })[],
  last: readonly ClosedItem[] = []
): Promise<ClosedItem[]> {
  const found = new Map<BotRef, ClosedItem[]>()
  const read = async (all: readonly (BotRef & { old?: boolean })[]) => {
    let failed = false
    await inTurn(all, async (bot) => {
      const kept = () => last.filter((item) => item.bot === bot.name)
      if (bot.old || failed) return void found.set(bot, kept())
      const options = { pages: CLOSED_PAGES, status: 'done,canceled' }
      found.set(
        bot,
        await listedItems(runner, bot, toClosedItem, options).then(
          ({ items }) => items,
          () => {
            failed = bot.environment !== null
            return kept()
          }
        )
      )
    })
  }
  await Promise.all([...byComputer(bots).values()].map(read))
  return bots.flatMap((bot) => found.get(bot) ?? [])
}

/** A bot's items as last read well, and how its last read went. */
export type BotCopy = BotRef & {
  items: BotItem[]
  /** Only the first of its items were read. */
  cut: boolean
  /** When it was last read well; null when it never was. */
  at: number | null
}

type Kept = BotCopy & {
  /** Why its last read failed; null when it went well, or none was made. */
  error: string | null
  /** No read of it ended since the worker started. */
  pending: boolean
  /** Its items since the worker started are known, so one that appears now is news. */
  known: boolean
  triedAt: number
}

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

export type BotReads = ReturnType<typeof botReads>

/**
 * The reads of every bot, with the last good copy of each.
 *
 * `onRead` hears a bot's items just before they are kept (none for a bot that is gone), and what it
 * returns runs just after; `first` when what the bot had before is not known, so none of it is news.
 * `onChange` is called as each bot's read ends, well or not.
 */
export function botReads(
  runner: Runner,
  {
    avatars = async () => ({}),
    groups = async () => [],
    retryAfterMs = RETRY_AFTER_MS,
    onRead = async () => () => undefined,
    onChange = () => undefined
  }: {
    avatars?: (names: string[]) => Promise<Board['avatars']>
    groups?: () => Promise<StoredGroup[]>
    retryAfterMs?: number
    onRead?: (bot: BotRef, items: BotItem[], first: boolean) => Promise<() => void>
    onChange?: () => void
  } = {}
) {
  let copies: Kept[] = []
  let savedAt: number | null = null
  let pictures: Board['avatars'] = {}
  let stored: StoredGroup[] = []
  // the computers whose bots were listed since the worker started: a bot they add later is a new one
  const listedOnce = new Set<Environment>()
  // the computers that answered nothing at their last read: one bot is tried before the others
  const silent = new Set<Environment>()
  // servers that do not answer and of which no bot is known
  let strangers: string[] = []

  const isKept = (bot: Kept) => copies.includes(bot)

  function failed(bot: Kept, reason: string): void {
    bot.error = reason
    bot.pending = false
  }

  async function keep(bot: Kept, { items, cut }: Pick<BotCopy, 'items' | 'cut'>): Promise<void> {
    const kept = await onRead(bot, items, !bot.known)
    if (!isKept(bot)) return
    Object.assign(bot, { items, cut, at: Date.now(), error: null, pending: false, known: true })
    kept()
    onChange()
  }

  async function drop(bots: readonly Kept[]): Promise<void> {
    await Promise.all(
      bots.map(async (bot) => {
        const gone = await onRead(bot, [], false)
        copies = copies.filter((one) => one !== bot)
        gone()
        onChange()
      })
    )
  }

  /** A read that ran out of time is not made again at once: the computer is busy or gone. */
  const readTwice = (bot: BotRef) =>
    openItems(runner, bot).catch(async (error: unknown) => {
      if (error instanceof CommandError && error.timedOut) throw error
      await new Promise((resolve) => setTimeout(resolve, retryAfterMs))
      return openItems(runner, bot)
    })

  /**
   * Reads bots of one computer. Once a read fails and nothing there answered since it began, the bots left
   * are not asked for: each would wait as long. A computer that was silent the time before is tried with a single bot, the longest untried.
   */
  async function readComputer(environment: Environment, bots: readonly Kept[]): Promise<void> {
    if (!bots.length) return
    let answers = 0
    let lost: string | null = null
    const readOne = async (bot: Kept) => {
      if (lost !== null) return failed(bot, lost)
      bot.triedAt = Date.now()
      const before = answers
      const read = await readTwice(bot).catch((error: unknown) => {
        const reason = reasonOf(error)
        if (answers === before) lost = reason
        failed(bot, reason)
        onChange()
        return null
      })
      if (!read) return
      answers++
      await keep(bot, read)
    }
    // those that failed last time come last, so that they do not hold up the ones that read well
    const turn = (bot: Kept) => (bot.error === null ? 0 : bot.triedAt)
    const queue = [...bots].sort((a, b) => turn(a) - turn(b))
    if (silent.has(environment)) await readOne(queue.shift()!)
    await inTurn(queue, readOne)
    if (answers) silent.delete(environment)
    else silent.add(environment)
    onChange()
  }

  /** Takes a computer's list of its bots: new ones join, and those it no longer has leave. */
  function take(environment: Environment, refs: readonly BotRef[]): { kept: Kept[]; gone: Kept[] } {
    const before = copies.filter((bot) => bot.environment === environment)
    const kept = refs.map((ref) => {
      const bot = before.find((one) => one.name === ref.name)
      if (bot) return Object.assign(bot, ref)
      const known = listedOnce.has(environment)
      return { ...ref, items: [], cut: false, at: null, error: null, pending: true, known, triedAt: 0 }
    })
    const gone = before.filter((bot) => !kept.includes(bot))
    listedOnce.add(environment)
    // those that leave stay until what closed with them is known
    copies = [...copies.filter((bot) => bot.environment !== environment), ...kept, ...gone]
    return { kept, gone }
  }

  const readListed = async (environment: Environment, refs: readonly BotRef[], begun: readonly Kept[] = []) => {
    const { kept, gone } = take(environment, refs)
    await Promise.all([
      drop(gone),
      readComputer(
        environment,
        kept.filter((bot) => !begun.includes(bot))
      )
    ])
  }

  /**
   * A known server with no bot in the list. Orca leaves a server's bots out when it does not answer, and
   * can leave them out with nothing said when it could not look its servers up: only a server that says so
   * itself, or that is no longer paired, has lost its bots.
   */
  async function readUnlisted(environment: string, bots: readonly Kept[], unreachable: boolean): Promise<void> {
    const name = bots[0]!.server
    let reason = t().notAnswering
    if (!unreachable) {
      const paired = await pairedServers(runner)
      if (paired && !paired.includes(environment) && !(name && paired.includes(name))) return drop(bots)
      const own = await listBots(runner, environment).catch((error: unknown) => {
        reason = reasonOf(error)
        return null
      })
      if (own)
        return readListed(
          environment,
          // the server's own list names the bots of the servers it is itself paired with, too
          own.bots.filter((bot) => bot.environment === null).map((bot) => ({ ...bot, environment, server: name }))
        )
    }
    silent.add(environment)
    for (const bot of bots) failed(bot, reason)
    onChange()
  }

  async function dress(): Promise<void> {
    const names = copies.map((bot) => bot.name)
    ;[stored, pictures] = await Promise.all([groups().catch(() => []), avatars(names).catch(() => ({}))])
  }

  /** Reads every bot. Fails when this computer's Orca does not list them; every copy then stays. */
  async function read(): Promise<void> {
    // a silent server holds up the list for seconds: the bots known here do not wait for it
    const here = copies.filter((bot) => bot.environment === null)
    const begun = readComputer(null, here)
    const { bots, unreachable } = await listBots(runner).catch(async (error: unknown) => {
      await begun
      throw error
    })
    const listed = byComputer(bots)
    const known = byComputer(copies)
    strangers = unreachable.filter((name) => !copies.some((bot) => bot.server === name))
    const reads = [begun, readListed(null, listed.get(null) ?? [], here)]
    for (const [environment, refs] of listed) if (environment !== null) reads.push(readListed(environment, refs))
    for (const [environment, all] of known) {
      if (environment === null || listed.has(environment)) continue
      // a server can come to be named another way: its bots are then listed there
      const moved = all.filter((bot) => bots.some((one) => one.id === bot.id))
      const away = all.filter((bot) => !moved.includes(bot))
      reads.push(drop(moved))
      if (away.length) reads.push(readUnlisted(environment, away, unreachable.includes(away[0]!.server ?? environment)))
    }
    reads.push(dress().then(onChange))
    await Promise.all(reads)
  }

  /** The computers with bots whose last read failed, each once. */
  function unreached(): Board['unreached'] {
    const computers = [...byComputer(copies)].flatMap(([environment, bots]) => {
      const lost = bots.filter((bot) => bot.error !== null)
      if (!lost.length) return []
      const times = lost.flatMap((bot) => bot.at ?? [])
      return [
        {
          server: lost[0]!.server ?? environment,
          bots: lost.map((bot) => bot.name),
          whole: lost.length === bots.length,
          at: times.length ? Math.min(...times) : null,
          reason: lost[0]!.error!
        }
      ]
    })
    const unknown = strangers.map((server) => ({ server, bots: [], whole: true, at: null, reason: t().notAnswering }))
    return [...computers, ...unknown]
  }

  return {
    read,
    /** Starts from the copies saved the last time, before any read. */
    async restore(saved: readonly BotCopy[], at: number): Promise<void> {
      copies = saved.map((copy) => ({ ...copy, error: null, pending: true, known: false, triedAt: 0 }))
      savedAt = at
      await dress()
    },
    /** What is shown is still what was saved, for some bots at least. */
    isRestored: () => savedAt !== null && copies.some((bot) => bot.pending),
    copies: (): BotCopy[] =>
      copies.map(({ id, name, environment, server, items, cut, at }) => ({
        id,
        name,
        environment,
        server,
        items,
        cut,
        at
      })),
    /** Every bot, `old` when its last read failed. */
    bots: () => copies.map((bot) => ({ ...(bot as BotRef), old: bot.error !== null || bot.pending })),
    /** The board of the copies as they are now. */
    board(): Board {
      const reading = copies.filter((bot) => bot.pending).map((bot) => bot.name)
      const shown = boardGroups(stored, new Map(copies.map((bot) => [bot.id, bot.name] as const)))
      return {
        items: withGroups(
          copies.flatMap((bot) => bot.items),
          stored,
          shown
        ),
        failures: copies.flatMap((bot) => {
          const reason = bot.error ?? (bot.cut ? t().cutAt(PAGE * MAX_PAGES) : null)
          return reason === null ? [] : [{ bot: bot.name, reason }]
        }),
        unreached: unreached(),
        reading,
        loadedAt: (reading.length ? savedAt : null) ?? Date.now(),
        groups: shown,
        avatars: pictures,
        snoozedHere: [],
        servers: Object.fromEntries(copies.flatMap((bot) => (bot.environment ? [[bot.name, bot.environment]] : []))),
        // the Bot areas and Bot colors settings are the worker's to read: `publish` puts them on each board it sends
        areas: {},
        colors: {},
        // read on their own clock, slower than the bots: `publish` puts the last read on each board
        watchdogs: [],
        codeHealth: [],
        quality: {},
        // the pinned threads are the store's: `publish` puts them on each board
        threads: [],
        // read on their own clock, slower than the open items: `publish` puts the last read on each board
        closed: []
      }
    }
  }
}
