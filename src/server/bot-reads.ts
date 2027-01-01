// Reads every bot's open items through the `orca` CLI, each computer beside the others, and keeps each
// bot's last good copy: a read that fails takes nothing away. A copy leaves only when a good read says
// so, or when its bot is gone from a computer that answered.
import { withFilesNamed } from '../files.ts'
import { OLD_AFTER_MS, toBotItem, toClosedItem } from '../items.ts'
import { t } from '../i18n.ts'
import type { Board, BotGroup, BotItem, ClosedItem } from '../protocol.ts'
import type { Away } from '../stall.ts'
import type { StoredGroup } from './groups.ts'
import { hashOfQuestion } from './snoozes.ts'

/** Pages of 100, the CLI's maximum; a bot past this many open items is cut short. */
const PAGE = 100
const MAX_PAGES = 5
/** How many bots of one computer are read at once. */
const PARALLEL = 3
/**
 * A read that fails is tried once more after this pause, and only then said: a busy computer often answers
 * a moment later. A paired server gets longer, since a network drops for seconds and nothing waits for it.
 */
const RETRY_AFTER_MS = 2_000
export const SERVER_RETRY_AFTER_MS = 5_000
/** What a command may take on a paired server, where all of them take about a second. */
const QUICK_MS = 8_000
/** What one command may take on a server that did not answer within `QUICK_MS`: past it, the server is silent. */
const SLOW_MS = 20_000

/**
 * How long nothing is read here, or a server answers nothing, until this computer is taken to have slept or the server
 * to have been away: longer than a round that failed with the next one, or a restart of Orca.
 */
const GAP_MS = 5 * 60_000
/** How many of those times are kept for a computer: a few days of them where it sleeps several times an hour. */
const MAX_GAPS = 300

/** Runs `orca` with these arguments, for `timeoutMs` at most when it is given. */
export type Runner = (args: string[], timeoutMs?: number) => Promise<string>

type Envelope<T> = { ok?: boolean; result?: T; error?: { message?: string } }

function envelopeIn<T>(answer: string): Envelope<T> | null {
  try {
    return JSON.parse(answer) as Envelope<T> | null
  } catch {
    return null
  }
}

export async function cli<T>(runner: Runner, args: string[], timeoutMs?: number): Promise<T> {
  const parsed = envelopeIn<T>(await runner([...args, '--json'], timeoutMs))
  if (parsed?.ok !== false && parsed?.result) return parsed.result
  throw new Error(parsed?.error?.message ?? t().orcaUnclear)
}

/**
 * The Orca server a command runs on: null for this computer's own Orca, else the paired server's
 * name (`--environment`), as `orca bot list` names the server a bot lives on (`server.on`).
 */
export type Environment = string | null

/**
 * `--environment <server>` for a bot on a paired server, `--environment local` for one on this computer: a command
 * that names none goes wherever ORCA_ENVIRONMENT or a pairing code in Orca's own environment points.
 */
export const onServer = (args: string[], environment: Environment): string[] => [
  ...args,
  '--environment',
  environment ?? 'local'
]

/** A bot, the server it lives on, and that server's name as people know it. */
export type BotRef = { id: string; name: string; environment: Environment; server: string | null }

/** The list an answer is about: without it the read failed, which is not the same as an empty list. */
export function listIn<T>(list: T[] | undefined): T[] {
  if (!Array.isArray(list)) throw new Error(t().orcaUnclear)
  return list
}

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
    bots: listIn(bots).flatMap((bot) => {
      const name = text(bot.name)
      const on = text(bot.server?.on)
      return name ? [{ id: text(bot.id) ?? name, name, environment: on, server: text(bot.server?.name) ?? on }] : []
    }),
    unreachable: (unreachable ?? []).flatMap((server) => text(server?.name) ?? [])
  }
}

/**
 * The names and ids of the servers this computer is paired with; null when it can't say. The one command that names
 * no computer: Orca refuses `--environment local` on it, as it only ever reads this computer's own pairings.
 */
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
  { pages = MAX_PAGES, status, timeoutMs }: { pages?: number; status?: string; timeoutMs?: number } = {}
): Promise<{ items: T[]; cut: boolean }> {
  const items: T[] = []
  let cursor: string | null = null
  for (let page = 0; page < pages; page++) {
    const args = ['bot', 'item', 'list', '--bot', bot, '--limit', String(PAGE)]
    if (status) args.push('--status', status)
    if (cursor) args.push('--cursor', cursor)
    const result = await cli<{ items?: unknown[]; nextCursor?: unknown }>(
      runner,
      onServer(args, environment),
      timeoutMs
    )
    for (const raw of listIn(result.items)) {
      const item = keep(bot, withFilesNamed(raw) as Parameters<typeof toClosedItem>[1])
      if (item) items.push(item)
    }
    cursor = typeof result.nextCursor === 'string' ? result.nextCursor : null
    if (!cursor) break
  }
  return { items, cut: cursor !== null }
}

const openItems = (runner: Runner, bot: BotRef, timeoutMs?: number) =>
  listedItems(
    runner,
    bot,
    (name, raw) => {
      const item = toBotItem(name, raw)
      return item && { ...item, server: bot.environment, questionHash: hashOfQuestion(raw.question) }
    },
    { timeoutMs }
  )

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
 * lives on. A bot that is `old` (its open items were not read lately) or can't be read now keeps the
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
  /** When its last good read began: what happened since may be missing. Null when it never was read. */
  at: number | null
}

/** When each computer slept or was away, the oldest first. */
export type Gaps = [Environment, Away[]][]

type Kept = BotCopy & {
  /** Why it can't be read, once a second try failed too; null while it can, or no read of it was made. */
  error: string | null
  /** No read of it ended since the worker started. */
  pending: boolean
  /** Its items since the worker started are known, so one that appears now is news. */
  known: boolean
  /** The round of reads that last began has not read it well: its items are those of a round before. */
  due: boolean
  /** A round of reads has taken it in. */
  taken: boolean
  triedAt: number
}

/** A round of reads of one computer. `prompt` ends with it, or as soon as it has to wait on a slow server. */
type Round = { whole: Promise<void>; prompt: Promise<void> }

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error))
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export type BotReads = ReturnType<typeof botReads>

/**
 * The reads of every bot, with the last good copy of each. Each computer has its own rounds, one at a time,
 * so that none waits for another.
 *
 * `onRead` hears a bot's items just before they are kept (none for a bot that is gone), and what it
 * returns runs just after; `first` when what the bot had before is not known, so none of it is news.
 * `onChange` is called as each bot's read ends, and when a computer is found not to answer.
 */
export function botReads(
  runner: Runner,
  {
    avatars = async () => ({}),
    groups = async () => [],
    retryAfterMs,
    onRead = async () => () => undefined,
    onChange = () => undefined,
    now = () => Date.now()
  }: {
    avatars?: (names: string[]) => Promise<Board['avatars']>
    groups?: () => Promise<StoredGroup[]>
    retryAfterMs?: number
    onRead?: (bot: BotRef, items: BotItem[], first: boolean) => Promise<() => void>
    onChange?: () => void
    now?: () => number
  } = {}
) {
  let copies: Kept[] = []
  let savedAt: number | null = null
  let pictures: Board['avatars'] = {}
  let stored: StoredGroup[] = []
  // the computers whose bots were listed since the worker started: a bot they add later is a new one
  const listedOnce = new Set<Environment>()
  // the computers that answered nothing at their last round: the next one starts with a single bot
  const silent = new Set<Environment>()
  // what a command may take on a server found slower than `QUICK_MS` allows, by how long it last took
  const limits = new Map<Environment, number>()
  // servers that do not answer and of which no bot is known
  const strangers = new Set<string>()
  const rounds = new Map<Environment, Round>()
  // when this worker last ran, when each server last answered with a bot's items, and the times they did not
  let ranAt: number | null = null
  const answeredAt = new Map<Environment, number>()
  const gaps = new Map<Environment, Away[]>()
  // the servers asked for their own list of bots
  const asking = new Map<string, Promise<void>>()
  let listing: Promise<void> | null = null

  const isKept = (bot: Kept) => copies.includes(bot)
  const botsOf = (environment: Environment) => copies.filter((bot) => bot.environment === environment)
  const limitOf = (environment: Environment) =>
    environment === null ? undefined : (limits.get(environment) ?? QUICK_MS)
  /** Until a computer is tried again: a try that ran for longer than the pause was one already. */
  const beforeRetry = (environment: Environment, triedFor: number) =>
    pause(Math.max(0, (retryAfterMs ?? (environment === null ? RETRY_AFTER_MS : SERVER_RETRY_AFTER_MS)) - triedFor))

  function addGap(environment: Environment, from: number): void {
    if (now() - from > GAP_MS) gaps.set(environment, [...gapsOf(environment), { from, to: now() }].slice(-MAX_GAPS))
  }
  const gapsOf = (environment: Environment) => gaps.get(environment) ?? []

  /** This computer is awake, with Orca running: since it last was, it slept or Orca was closed. */
  function runs(): void {
    if (ranAt !== null) addGap(null, ranAt)
    ranAt = now()
  }

  /**
   * A server answered. Since it last did it was away, but for a time only this computer slept: it was most likely up
   * then, unless it had been silent for `GAP_MS` before.
   */
  function heard({ environment }: BotRef): void {
    runs()
    if (environment === null) return
    const before = answeredAt.get(environment)
    answeredAt.set(environment, now())
    if (before === undefined) return
    const slept = gapsOf(null).filter((gap) => gap.to > before)
    addGap(
      environment,
      slept.reduce((from, gap) => (gap.from - from > GAP_MS ? from : gap.to), before)
    )
  }

  async function keep(bot: Kept, { items, cut }: Pick<BotCopy, 'items' | 'cut'>, at: number): Promise<void> {
    const kept = await onRead(bot, items, !bot.known)
    if (!isKept(bot)) return
    Object.assign(bot, { items, cut, at, error: null, pending: false, known: true, due: false })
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

  /**
   * Reads bots of one computer, each once, and gives those that failed with why, and the longest a read took.
   * Unless the computer is known to answer, the bots left are not asked for once a read fails and nothing
   * there answered since it began: each would wait as long.
   */
  async function readEach(bots: readonly Kept[], timeoutMs: number | undefined, answering = false) {
    const failures = new Map<Kept, string>()
    let answers = 0
    let longest = 0
    let lost: string | null = null
    await inTurn(bots, async (bot) => {
      if (!isKept(bot)) return
      if (lost !== null) return void failures.set(bot, lost)
      const before = answers
      const began = now()
      bot.triedAt = began
      const read = await openItems(runner, bot, timeoutMs).catch((error: unknown) => {
        failures.set(bot, reasonOf(error))
        if (!answering && answers === before) lost = reasonOf(error)
        return null
      })
      if (!read) return
      heard(bot)
      answers++
      longest = Math.max(longest, now() - began)
      await keep(bot, read, began)
    })
    return { failures, answers, longest }
  }

  function failed(failures: Iterable<readonly [Kept, string]>): void {
    for (const [bot, error] of failures) Object.assign(bot, { error, pending: false, taken: true })
    onChange()
  }

  /**
   * Reads bots of one computer, and once more those that failed. A computer that answered nothing is asked
   * for a single bot first, the longest untried, with all the time a command may take, and for the others
   * once it answers. `slow` is called before what may take long on a server.
   */
  async function readTwice(environment: Environment, bots: readonly Kept[], slow: () => void): Promise<void> {
    const fits = (longest: number) => Math.min(SLOW_MS, Math.max(QUICK_MS, 2 * longest))
    const paired = environment !== null
    let left = [...bots]
    let answers = 0
    let longest = 0
    if (!silent.has(environment)) {
      if (paired && limits.has(environment)) slow()
      const began = now()
      const first = await readEach(left, limitOf(environment))
      ;({ answers, longest } = first)
      left = [...first.failures.keys()]
      if (left.length) {
        if (paired) slow()
        await beforeRetry(environment, now() - began)
      }
    } else if (paired) slow()
    left = left.filter(isKept).sort((a, b) => a.triedAt - b.triedAt)
    if (left.length) {
      const answering = answers > 0
      if (!answering) {
        const [alone, ...others] = left
        const tried = await readEach([alone!], paired ? SLOW_MS : undefined)
        const reason = tried.failures.get(alone!)
        if (reason !== undefined) {
          silent.add(environment)
          return failed(botsOf(environment).map((bot) => [bot, reason] as const))
        }
        longest = tried.longest
        left = others
        // it answers: nothing says that it does not while the others are read
        for (const bot of others) bot.error = null
        onChange()
      }
      const again = await readEach(left, paired ? (answering ? SLOW_MS : fits(longest)) : undefined, answering)
      longest = Math.max(longest, again.longest)
      failed(again.failures)
    }
    silent.delete(environment)
    if (fits(longest) > QUICK_MS) limits.set(environment, fits(longest))
    else limits.delete(environment)
  }

  /** The round of reads a computer is in, or a new one, of the bots `which` picks; bots that join meanwhile are read too. */
  function round(environment: Environment, which: (bot: Kept) => boolean = () => true): Round {
    const running = rounds.get(environment)
    if (running) return running
    const read = new Set<Kept>()
    const left = () => botsOf(environment).filter((bot) => !read.has(bot) && (which(bot) || !bot.taken))
    let slow = () => {}
    const slowed = new Promise<void>((resolve) => (slow = resolve))
    const whole = (async () => {
      // the round is known as running before it begins
      await null
      try {
        for (let bots = left(); bots.length; bots = silent.has(environment) ? [] : left()) {
          for (const bot of bots) {
            read.add(bot)
            Object.assign(bot, { due: true, taken: true })
          }
          await readTwice(environment, bots, slow)
        }
      } finally {
        rounds.delete(environment)
      }
    })()
    const begun = { whole, prompt: Promise.race([whole, slowed]) }
    rounds.set(environment, begun)
    return begun
  }

  /** Takes a computer's list of its bots: new ones join and are read, and those it no longer has leave. */
  async function take(environment: Environment, refs: readonly BotRef[]): Promise<void> {
    const before = botsOf(environment)
    const kept = refs.map((ref) => {
      const bot = before.find((one) => one.name === ref.name)
      if (bot) return Object.assign(bot, ref)
      const state = { error: null, pending: true, known: listedOnce.has(environment), due: true, taken: false }
      return { ...ref, items: [], cut: false, at: null, ...state, triedAt: 0 }
    })
    const gone = before.filter((bot) => !kept.includes(bot))
    listedOnce.add(environment)
    // those that leave stay until what closed with them is known
    copies = [...copies.filter((bot) => bot.environment !== environment), ...kept, ...gone]
    await Promise.all([drop(gone), kept.some((bot) => !bot.taken) && round(environment, () => false).prompt])
  }

  /** Asks a server for its own bots, once what is being read there ended. One not answering is not asked. */
  function askForBots(environment: string, name: string): void {
    if (asking.has(environment)) return
    const asked = (async () => {
      await rounds.get(environment)?.whole
      if (silent.has(environment)) return
      const own = await listBots(runner, environment).catch(() => null)
      if (own) {
        strangers.delete(name)
        // the server's own list names the bots of the servers it is itself paired with, too
        const here = own.bots.filter((bot) => bot.environment === null)
        await take(
          environment,
          here.map((bot) => ({ ...bot, environment, server: name }))
        )
      } else if (!botsOf(environment).length) strangers.add(name)
      onChange()
    })()
    asking.set(
      environment,
      asked.catch(() => undefined).finally(() => asking.delete(environment))
    )
  }

  /**
   * A known server with no bot in the list. Orca leaves a server's bots out when it does not answer within
   * seconds, and can leave them out with nothing said when it could not look its servers up: only a server
   * that says so itself, or that is no longer paired, has lost its bots.
   */
  async function unlisted(environment: string, bots: readonly Kept[], unreachable: boolean): Promise<void> {
    const name = bots[0]!.server
    if (!unreachable) {
      const paired = await pairedServers(runner)
      if (paired && !paired.includes(environment) && !(name && paired.includes(name))) return drop(bots)
    }
    askForBots(environment, name ?? environment)
  }

  /** Reads which bots there are, on this computer and on those paired with it, and takes in what changed. */
  async function readList(): Promise<void> {
    const began = now()
    const { bots, unreachable } = await listBots(runner).catch(async () => {
      await beforeRetry(null, now() - began)
      return listBots(runner)
    })
    const listed = byComputer(bots)
    const known = byComputer(copies)
    const taken = [take(null, listed.get(null) ?? [])]
    for (const [environment, refs] of listed) if (environment !== null) taken.push(take(environment, refs))
    for (const [environment, all] of known) {
      if (environment === null || listed.has(environment)) continue
      // a server can come to be named another way: its bots are then listed there
      const moved = all.filter((bot) => bots.some((one) => one.id === bot.id))
      const away = all.filter((bot) => !moved.includes(bot))
      taken.push(drop(moved))
      if (away.length) taken.push(unlisted(environment, away, unreachable.includes(away[0]!.server ?? environment)))
    }
    for (const name of strangers) if (!unreachable.includes(name)) strangers.delete(name)
    for (const name of unreachable) if (!copies.some((bot) => bot.server === name)) askForBots(name, name)
    await Promise.all(taken)
  }

  async function dress(): Promise<void> {
    const names = copies.map((bot) => bot.name)
    ;[stored, pictures] = await Promise.all([groups().catch(() => []), avatars(names).catch(() => ({}))])
  }

  /**
   * Reads every bot, except where a server is slow to answer: that goes on by itself (`rest`). Each computer
   * begins a round unless it is in one. Fails when this computer's Orca does not list the bots; the known
   * ones are read all the same.
   */
  async function read(): Promise<void> {
    runs()
    const known = [...byComputer(copies).keys()].map((environment) => round(environment).prompt)
    listing ??= readList().finally(() => (listing = null))
    const listed = listing.then(
      () => null,
      (error: unknown) => ({ error })
    )
    await Promise.all(known)
    const failure = await listed
    await dress()
    onChange()
    if (failure) throw failure.error
  }

  /** The computers with bots that can't be read, each once. */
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
    const unknown = [...strangers].map((server) => ({
      server,
      bots: [],
      whole: true,
      at: null,
      reason: t().notAnswering
    }))
    return [...computers, ...unknown]
  }

  /** When each bot was read; of two with one name, on two computers, the older time holds for both. */
  function readAt(): Record<string, number> {
    const times: Record<string, number> = {}
    for (const { name, at } of copies) if (at !== null) times[name] = Math.min(at, times[name] ?? at)
    return times
  }

  return {
    read,
    /** Ends once no computer is being read or asked for its bots. */
    async rest(): Promise<void> {
      while (rounds.size || asking.size)
        await Promise.all([...[...rounds.values()].map((one) => one.whole), ...asking.values()])
    },
    /** Starts from the copies saved the last time, before any read; from none when `at` is null. */
    async restore(saved: readonly BotCopy[], at: number | null, away: Gaps = []): Promise<void> {
      const state = { error: null, pending: true, known: false, due: true, taken: false, triedAt: 0 }
      copies = saved.map((copy) => ({ ...copy, ...state }))
      savedAt = at
      answeredAt.clear()
      gaps.clear()
      ranAt = at
      for (const { environment, at: read } of saved)
        if (read !== null) answeredAt.set(environment, Math.max(read, answeredAt.get(environment) ?? read))
      for (const [environment, times] of away) gaps.set(environment, times)
      await dress()
    },
    /** What is shown is still what was saved, for some bots at least. */
    isRestored: () => savedAt !== null && copies.some((bot) => bot.pending),
    /** Whether the bots of that computer are being read. */
    isReading: (environment: Environment) => rounds.has(environment),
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
    /** When each computer slept or was away, as far as it is kept. */
    gaps: (): Gaps => [...gaps],
    /** When the computer of the bot slept or was away; of two bots with one name, either one's. */
    awayOf: (name: string): Away[] =>
      [...new Set(copies.flatMap((bot) => (bot.name === name ? [bot.environment] : [])))].flatMap(gapsOf),
    /** Every bot, `old` when its items were not read lately. */
    bots: () =>
      copies.map((bot) => ({
        ...(bot as BotRef),
        old: bot.error !== null || bot.pending || bot.at === null || now() - bot.at > OLD_AFTER_MS
      })),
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
        readAt: readAt(),
        due: copies.filter((bot) => bot.due).map((bot) => bot.name),
        loadedAt: (reading.length ? savedAt : null) ?? now(),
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
