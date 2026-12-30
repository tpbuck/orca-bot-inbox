// The plugin's worker: reads every bot's open items through the `orca` CLI, since no host method
// lists them, and keeps reading them while Orca runs, to count what waits on you in the status bar
// and notify what newly does. It changes and closes nothing; it sends your answers and nudges as mail
// to the bot, and stores the snoozes, those answers, those nudges and the pinned threads.
import { randomUUID } from 'node:crypto'
import type { OrcaWorkerApi } from 'orca/worker'
import { isItemKey, isSnoozed, itemKey, linkedPrs, toBotItem, toClosedItem, type ItemKey } from './items.ts'
import { withFilesNamed } from './files.ts'
import { MAX_REPLY, plainText, toItemDetail, type RawShow } from './detail.ts'
import { resolveLanguage, setLanguage, t } from './i18n.ts'
import type {
  Board,
  BotGroup,
  BotItem,
  ClosedItem,
  CodeHealth,
  ItemDetail,
  MergeRequest,
  MachineWatchdog,
  Thread
} from './protocol.ts'
import { botAvatars } from './server/avatars.ts'
import { run, runForBytes } from './server/exec.ts'
import { storedGroups, type StoredGroup } from './server/groups.ts'
import { orcaCommand } from './server/orca-cli.ts'
import { areasOf, colorsOf } from './topic.ts'
import { AUTO_NUDGE_AFTER, NO_REPLY_AFTER, stallLabel, stallOf } from './stall.ts'
import { laptopWatchdog, nasWatchdog } from './server/watchdogs.ts'
import { readCodeHealth } from './server/codehealth.ts'
import { codeHealthReposOf, type CodeRepo } from './codehealth.ts'
import { qualityReader } from './server/quality.ts'
import { prKey, qualityByItem, qualityPrs, withPrsRead, type PrRef } from './quality.ts'
import { mergePr } from './server/merge.ts'
import { mergeAnswer, prRef, readyPrs, type Settled } from './merge.ts'
import { questionPictures, type AttachedPicture, type PicturePart } from './pictures.ts'
import { pictureReader } from './server/pictures.ts'
import { closedSince, threadStore } from './server/threads.ts'
import { changeThreads, withItems } from './focus.ts'

/** Pages of 100, the CLI's maximum; a bot past this many open items is cut short. */
const PAGE = 100
const MAX_PAGES = 5
const PARALLEL = 3
/** A read that fails is tried once more after this pause: a busy server often answers a moment later. */
const RETRY_AFTER_MS = 2_000

type Runner = (args: string[]) => Promise<string>

// where the CLI is does not change while Orca runs: looked up once, on the first call
let orcaPath: string | undefined
const orcaCli: Runner = (args) => run((orcaPath ??= orcaCommand()), args)

type Envelope<T> = { ok?: boolean; result?: T; error?: { message?: string } }

async function cli<T>(runner: Runner, args: string[]): Promise<T> {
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

type BotRef = { id: string; name: string; environment: Environment }

/**
 * Every bot `orca bot list` names, with its id and the server it lives on: groups name their
 * members by id, the CLI by name. On a computer paired to another Orca, the list also holds that
 * server's bots, each with `server: { name, on }`; their items are read on that server, since this
 * computer's Orca has no bot by that name.
 */
async function botRefs(runner: Runner): Promise<BotRef[]> {
  const { bots } = await cli<{ bots?: { id?: unknown; name?: unknown; server?: { on?: unknown } | null }[] }>(runner, [
    'bot',
    'list'
  ])
  return (bots ?? []).flatMap((bot) =>
    typeof bot.name === 'string'
      ? [
          {
            id: typeof bot.id === 'string' ? bot.id : bot.name,
            name: bot.name,
            environment: typeof bot.server?.on === 'string' && bot.server.on ? bot.server.on : null
          }
        ]
      : []
  )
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
  bot: string,
  environment: Environment,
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

const openItems = (runner: Runner, bot: string, environment: Environment = null) =>
  listedItems(runner, bot, environment, (name, raw) => toBotItem(name, raw))

/** The closed items a request still shows are the newest closed: two pages of each bot reach them. */
const CLOSED_PAGES = 2

/**
 * Every bot's recently closed items that are requests or part of one, read on the server each bot
 * lives on. A bot that cannot be read keeps the closed items `last` held for it.
 */
export async function loadClosed(runner: Runner = orcaCli, last: readonly ClosedItem[] = []): Promise<ClosedItem[]> {
  const bots = await botRefs(runner)
  const found: ClosedItem[][] = []
  for (let at = 0; at < bots.length; at += PARALLEL)
    found.push(
      ...(await Promise.all(
        bots.slice(at, at + PARALLEL).map(({ name, environment }) =>
          listedItems(runner, name, environment, toClosedItem, { pages: CLOSED_PAGES, status: 'done,canceled' }).then(
            (read) => read.items,
            () => last.filter((item) => item.bot === name)
          )
        )
      ))
    )
  return found.flat()
}

/** The computers, by their bots, none of whose bots could be read; a computer of one bot is that bot's own line. */
export function unreachedComputers(bots: readonly BotRef[], errors: ReadonlyMap<string, string>): Board['unreached'] {
  const computers = new Map<Environment, string[]>()
  for (const bot of bots) computers.set(bot.environment, [...(computers.get(bot.environment) ?? []), bot.name])
  return [...computers].flatMap(([server, names]) =>
    names.length > 1 && names.every((name) => errors.has(name))
      ? [{ server, bots: names, reason: errors.get(names[0]!)! }]
      : []
  )
}

export async function loadBoard(
  runner: Runner = orcaCli,
  avatars: (names: string[]) => Promise<Board['avatars']> = botAvatars,
  groups: () => Promise<StoredGroup[]> = storedGroups,
  retryAfterMs = RETRY_AFTER_MS
): Promise<Board> {
  const bots = await botRefs(runner)
  const byId = new Map(bots.map((bot) => [bot.id, bot.name] as const))
  const names = bots.map((bot) => bot.name)
  const servers: Record<string, string> = {}
  for (const bot of bots) if (bot.environment) servers[bot.name] = bot.environment
  const items: BotItem[] = []
  const failures: Board['failures'] = []
  // the bots whose items could not be read at all, with why: a cut-off bot was read
  const errors = new Map<string, string>()
  for (let at = 0; at < bots.length; at += PARALLEL) {
    await Promise.all(
      bots.slice(at, at + PARALLEL).map(({ name: bot, environment }) =>
        openItems(runner, bot, environment)
          .catch(async () => {
            await new Promise((resolve) => setTimeout(resolve, retryAfterMs))
            return openItems(runner, bot, environment)
          })
          .then(
            (found) => {
              items.push(...found.items)
              if (found.cut) failures.push({ bot, reason: t().cutAt(PAGE * MAX_PAGES) })
            },
            (error: unknown) => {
              const reason = error instanceof Error ? error.message : String(error)
              errors.set(bot, reason)
              failures.push({ bot, reason })
            }
          )
      )
    )
  }
  // a retried read finishes late: the lines keep the order the bots are listed in
  failures.sort((a, b) => names.indexOf(a.bot) - names.indexOf(b.bot))
  const stored = await groups().catch(() => [])
  const shown = boardGroups(stored, byId)
  return {
    items: withGroups(items, stored, shown),
    failures,
    unreached: unreachedComputers(bots, errors),
    loadedAt: Date.now(),
    groups: shown,
    avatars: await avatars(names).catch(() => ({})),
    snoozedHere: [],
    servers,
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

/**
 * A read made at most once per `everyMs`: asks in between get the last result, two asks at once
 * share one read, and a read that fails is not kept, so the next ask tries again. A read that
 * resolves to a value `retry.when` calls failed is kept only for `retry.afterMs`.
 */
export function cachedFor<T>(
  everyMs: number,
  read: () => Promise<T>,
  now: () => number = Date.now,
  retry?: { afterMs: number; when: (value: T) => boolean }
): () => Promise<T> {
  let last: { at: number; value: Promise<T>; keepMs: number } | null = null
  return () => {
    if (last && now() - last.at < last.keepMs) return last.value
    const value = read()
    const kept = { at: now(), value, keepMs: everyMs }
    last = kept
    value.then(
      (found) => {
        if (retry?.when(found)) kept.keepMs = retry.afterMs
      },
      () => {
        if (last === kept) last = null
      }
    )
    return value
  }
}

/**
 * Each project's code health, read one project at a time, each on its own clock: hourly once read,
 * again within minutes when its read failed, so a read made before the network was back does not stay.
 */
export function codeHealthReader(
  gh: (args: string[]) => Promise<string>,
  repos: readonly CodeRepo[],
  now: () => number = Date.now
): () => Promise<CodeHealth[]> {
  const reads = repos.map((repo) =>
    cachedFor(CODE_HEALTH_EVERY_MS, () => readCodeHealth(gh, repo, now()), now, {
      afterMs: CODE_HEALTH_RETRY_MS,
      when: (health) => health.state === 'failed'
    })
  )
  return async () => {
    const found: CodeHealth[] = []
    // one repo at a time: each already asks GitHub for a dozen files at once
    for (const read of reads) found.push(await read())
    return found
  }
}

/**
 * The last read's items of each computer that could not be reached, kept on the board while the
 * panel says it shows what was read before: a busy server does not empty the list.
 */
export function withLastRead(board: Board, last: Board | null): Board {
  const lost = new Set(board.unreached.flatMap((computer) => computer.bots))
  const kept = (last?.items ?? []).filter((item) => lost.has(item.bot))
  return kept.length ? { ...board, items: [...board.items, ...kept] } : board
}

/**
 * The server an item, a chat or a bot of the last read lives on. The bot's name settles it when
 * the panel sends it; else the item's number or chat as the last read found them.
 */
export function environmentOf(
  board: Board | null,
  key: { bot?: string | null; number?: number; chatId?: string }
): Environment {
  const servers = board?.servers ?? {}
  const bot =
    key.bot ??
    board?.items.find((item) =>
      key.number !== undefined ? item.number === key.number : key.chatId !== undefined && item.chatId === key.chatId
    )?.bot
  return bot ? (servers[bot] ?? null) : null
}

const readShow = (runner: Runner, number: number, environment: Environment): Promise<RawShow> =>
  cli(runner, onServer(['bot', 'item', 'show', String(number)], environment))

export async function showItem(runner: Runner, number: number, environment: Environment = null): Promise<ItemDetail> {
  return toItemDetail(await readShow(runner, number, environment), environment)
}

/**
 * Shows items and reads the pictures of their questions. The panel names a picture by the id `show` gave
 * it, never by a path: only what the item itself attached to its question is ever read.
 */
export function itemPictures(runner: Runner, read: ReturnType<typeof pictureReader>) {
  // by server and number, the pictures of the question each item asked when last shown
  const named = new Map<string, AttachedPicture[]>()
  const readItem = async (number: number, environment: Environment) => {
    const raw = await readShow(runner, number, environment)
    const pictures = questionPictures(raw)
    named.set(`${environment ?? ''} ${number}`, pictures)
    return { raw, pictures }
  }
  return {
    show: async (number: number, environment: Environment): Promise<ItemDetail> =>
      toItemDetail((await readItem(number, environment)).raw, environment),
    part: async (number: number, id: string, part: number, environment: Environment): Promise<PicturePart> => {
      // a worker started since the card opened has shown nothing yet: the item is read first
      const pictures = named.get(`${environment ?? ''} ${number}`) ?? (await readItem(number, environment)).pictures
      const picture = pictures.find((one) => one.id === id)
      return picture ? read(picture, environment, part) : { state: 'unshown', reason: 'missing' }
    }
  }
}

/**
 * Sends mail on the item to its bot, as Orca's mail between bots does: no host or CLI call writes on
 * an item as the owner, so the bot reads it as a message and goes on. On a paired server the item and
 * its bot live there: the mail is sent there, as by a bot of it.
 */
async function mailBot(
  runner: Runner,
  item: Pick<BotItem, 'number' | 'bot'>,
  subject: string,
  body: string,
  environment: Environment
): Promise<void> {
  await cli(
    runner,
    onServer(
      [
        'orchestration',
        'send',
        '--from',
        'plugin:bot-inbox',
        '--to',
        `bot:${item.bot}`,
        '--type',
        'status',
        '--item',
        String(item.number),
        '--subject',
        subject,
        '--body',
        body
      ],
      environment
    )
  )
}

/** One question of the item and the reply the person chose or wrote for it. */
export type Answer = { question: string; reply: string }

// control characters would break the bot's reading of the message, or pass for a new line of it
const clean = (text: string) => text.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim()

/** The message the bot reads in the item's chat: whose answer it is, to what, and what to do with it. */
export function answerBody(
  number: number,
  title: string,
  answers: readonly Answer[],
  replaces: string | null = null
): string {
  return t().answerBody(number, title, answers, replaces)
}

const sameReplies = (a: readonly Answer[], b: readonly Answer[]) =>
  a.length === b.length && a.every((answer, at) => answer.question === b[at]!.question && answer.reply === b[at]!.reply)

/**
 * Sends the person's answer into the chat that owns the item, as Orca's mail between bots does: no
 * host or CLI call answers a question as the owner, so the bot reads it as a message and goes on.
 * The item is read again first, so an answer never lands on a question already settled. `earlier`
 * is the answer this panel sent last on the item: the same replies to the same question are not sent
 * twice, and other replies change it, the message saying they replace it. `asked` is the question the
 * replies are for, when the panel says it: a bot that asks something else since gets none of them.
 */
export async function answerItem(
  runner: Runner,
  number: number,
  answers: readonly Answer[],
  earlier: Pick<Answered[string], 'question' | 'at' | 'answers'> | null = null,
  environment: Environment = null,
  asked?: string
): Promise<{ sent: true; question: string; bot: string; answers: Answer[] } | { sent: false; reason: string }> {
  const given = answers
    .map((answer) => ({ question: clean(answer.question), reply: clean(answer.reply) }))
    .filter((answer) => answer.reply)
  if (!given.length) return { sent: false, reason: t().pickAnAnswer }
  // refused whole, with the words still on the card: an answer cut short may say something else
  if (given.some((answer) => answer.reply.length > MAX_REPLY))
    return { sent: false, reason: t().answerTooLong(MAX_REPLY) }
  const { item } = await cli<{
    item?: { status?: unknown; title?: unknown; owner?: { name?: unknown }; question?: { eventId?: unknown } | null }
  }>(runner, onServer(['bot', 'item', 'show', String(number)], environment))
  const bot = item?.owner?.name
  if (item?.status !== 'needs_you' || typeof bot !== 'string') return { sent: false, reason: t().noLongerNeedsYou }
  const question = typeof item.question?.eventId === 'string' ? item.question.eventId : ''
  if (asked !== undefined && asked !== question) return { sent: false, reason: t().asksSomethingElse(bot) }
  const changes = question !== '' && question === earlier?.question
  if (changes && sameReplies(given, earlier.answers)) return { sent: false, reason: t().alreadyAnswered(bot) }
  const title = typeof item.title === 'string' ? item.title : ''
  await mailBot(
    runner,
    { number, bot },
    t().answerSubject(number),
    answerBody(number, title, given, changes ? t().time(earlier.at) : null),
    environment
  )
  return { sent: true, question, bot, answers: given }
}

type OpenWorkspace = (workspaceId: string) => Promise<unknown>

/** The rows of `workspace.list` this plugin reads: every workspace on every host Orca reaches. */
type ListWorkspaces = () => Promise<{ id: string; path: string; hostId: string | null; kind?: string }[]>

/**
 * The id this Orca opens a paired server's workspace by. A folder workspace keeps its id
 * (`folder:<id>`) on every host Orca lists. A Git worktree's id (`<repo>::<path>`) is that
 * server's own; this Orca names it by the host-qualified id `workspace.list` gives, found by the
 * worktree's path on a `runtime:` host. When none matches, the server's own id is tried.
 */
export async function localWorkspaceId(workspaceId: string, list?: ListWorkspaces): Promise<string> {
  const at = workspaceId.indexOf('::')
  if (workspaceId.startsWith('folder:') || at < 0 || !list) return workspaceId
  const path = workspaceId.slice(at + 2)
  const rows = await list().catch(() => [])
  const row = rows.find((row) => row.kind !== 'folder' && row.path === path && row.hostId?.startsWith('runtime:'))
  return row?.id ?? workspaceId
}

/**
 * The chat's workspace shown in Orca, where the person answers: a group's home for a chat of its
 * room, where Orca opens the room, else the workspace `orca agent list` names for the chat. A chat
 * of a bot on a paired server is listed by that server (`--environment`), and opened here.
 */
export async function openChat(
  runner: Runner,
  open: OpenWorkspace,
  chatId: string,
  groups: readonly StoredGroup[] = [],
  environment: Environment = null,
  list?: ListWorkspaces
): Promise<{ opened: boolean; reason?: string }> {
  const home = groups.find((group) => group.sessionIds.includes(chatId))?.workspaceId
  // a group whose home is gone falls back to the chat's own workspace, if Orca still lists it
  if (
    home &&
    (await open(home).then(
      () => true,
      () => false
    ))
  )
    return { opened: true }
  const { agents } = await cli<{ agents?: { orcaSessionId?: unknown; worktreeId?: unknown }[] }>(
    runner,
    onServer(['agent', 'list'], environment)
  )
  const workspaceId = agents?.find((agent) => agent.orcaSessionId === chatId)?.worktreeId
  if (typeof workspaceId !== 'string') return { opened: false, reason: t().chatGone }
  await open(environment ? await localWorkspaceId(workspaceId, list) : workspaceId)
  return { opened: true }
}

/** Snoozes kept by this plugin, by item key (bot and number), with the time each one ends. */
export type Snoozes = Record<ItemKey, number>

/** The snoozes the store holds, less any not kept by bot and number: the laptop and the NAS each count items from 1. */
export function snoozesFrom(stored: unknown): Snoozes {
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return {}
  return Object.fromEntries(
    Object.entries(stored).filter(([key, until]) => isItemKey(key) && typeof until === 'number')
  ) as Snoozes
}

/** This panel's snoozes on top of Orca's: the later date holds, an ended one is ignored. */
export function withSnoozes(board: Board, snoozes: Snoozes, now: number): Board {
  const snoozedHere: ItemKey[] = []
  const items = board.items.map((item) => {
    const until = snoozes[itemKey(item)]
    if (typeof until !== 'number' || until <= now) return item
    snoozedHere.push(itemKey(item))
    return { ...item, snoozedUntil: Math.max(until, item.snoozedUntil ?? 0) }
  })
  return { ...board, items, snoozedHere }
}

/**
 * Answers sent from this panel, by item key (bot and number): the question they answered, when they left, the bot
 * whose item it is, and the replies, which only this record keeps (Orca lets only bots write on items).
 */
export type Answered = Record<ItemKey, { question: string; at: number; bot: string; answers: Answer[] }>

const isAnswer = (value: unknown): value is Answer =>
  !!value && typeof (value as Answer).question === 'string' && typeof (value as Answer).reply === 'string'

/** The answers the plugin's store holds, less any record not in the shape `recordOpen` writes or not kept by item key. */
export function answeredFrom(stored: unknown): Answered {
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return {}
  return Object.fromEntries(
    Object.entries(stored as Record<string, Partial<Answered[string]> | null>).filter(
      ([key, entry]) =>
        isItemKey(key) &&
        !!entry &&
        typeof entry.question === 'string' &&
        typeof entry.at === 'number' &&
        typeof entry.bot === 'string' &&
        Array.isArray(entry.answers) &&
        entry.answers.every(isAnswer)
    )
  ) as Answered
}

/**
 * A store of answers or nudges once one is added, by item key: a record stays while its item is
 * open, or while its bot could not be read, so the store never grows past the open items.
 */
export function recordOpen<T extends { bot: string }>(
  stored: Record<ItemKey, T>,
  read: Board | null,
  number: number,
  entry: T
): Record<ItemKey, T> {
  const open = new Set((read?.items ?? []).map(itemKey))
  const unread = new Set((read?.failures ?? []).map((failure) => failure.bot))
  const kept = Object.fromEntries(Object.entries(stored).filter(([key, sent]) => open.has(key) || unread.has(sent.bot)))
  return { ...kept, [itemKey({ bot: entry.bot, number })]: entry }
}

/**
 * Each item answered from this panel carries that answer. While the question answered is still the
 * one asked, the item waits on its bot, not on you, and the answer is pending until the bot writes
 * on the item. An answer the bot has written nothing after on the item (no comment, move or new ask)
 * for `NO_REPLY_AFTER` is flagged as having no reply yet.
 */
export function withAnswers(board: Board, answered: Answered, now: number): Board {
  const items = board.items.map((item) => {
    const sent = answered[itemKey(item)]
    if (!sent) return item
    const yourAnswer = {
      at: sent.at,
      answers: sent.answers,
      noReply: item.activityAt <= sent.at && now - sent.at >= NO_REPLY_AFTER
    }
    if (item.status !== 'needs_you' || item.questionId === null || sent.question !== item.questionId)
      return { ...item, yourAnswer }
    // the bot wrote on the item since: it has read the answer and the move is still its own
    if (item.activityAt > sent.at) return { ...item, status: 'waiting' as const, quickReply: null, yourAnswer }
    return {
      ...item,
      status: 'waiting' as const,
      answeredAt: sent.at,
      quickReply: null,
      waitsOn: t().readingYourAnswer(item.bot, t().time(sent.at)),
      yourAnswer
    }
  })
  return { ...board, items }
}

/**
 * Pull requests merged from this panel, by item key (bot and number): the question their item asked
 * then, and the bot whose item it is; `newer` is what it asked already when the board did not show it yet.
 * They stay said until the bot asks something new.
 */
export type Merges = Record<ItemKey, { question: string; newer?: string; bot: string; prs: string[] }>
const mergedWhileAsking = ({ question, newer }: Merges[string], asks: string | null) =>
  asks === question || (newer !== undefined && asks === newer)

/** The merges the plugin's store holds, less any record not in the shape `recordOpen` writes or not kept by item key. */
export function mergesFrom(stored: unknown): Merges {
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return {}
  return Object.fromEntries(
    Object.entries(stored as Record<string, Partial<Merges[string]> | null>).filter(
      ([key, entry]) =>
        isItemKey(key) &&
        !!entry &&
        typeof entry.question === 'string' &&
        (entry.newer === undefined || typeof entry.newer === 'string') &&
        typeof entry.bot === 'string' &&
        Array.isArray(entry.prs) &&
        entry.prs.every((pr) => typeof pr === 'string')
    )
  ) as Merges
}

/**
 * Each item with the pull requests merged from this panel for the question it asks now, or asked last
 * when its bot has gone on without asking anything new.
 */
export function withMerges(board: Board, merges: Merges): Board {
  const items = board.items.map((item) => {
    const entry = merges[itemKey(item)]
    const same =
      entry && mergedWhileAsking(entry, item.questionId ?? (item.status === 'needs_you' ? null : entry.question))
    return same ? { ...item, merged: entry.prs } : item
  })
  return { ...board, items }
}

/**
 * Nudges sent from this panel, by item key (bot and number): when each left, the bot whose item it
 * is, and `auto` when the panel sent it itself for an answer with no reply.
 */
export type Nudges = Record<ItemKey, { at: number; bot: string; auto?: true }>

/** The nudges the plugin's store holds, less any record not in the shape `recordOpen` writes or not kept by item key. */
export function nudgesFrom(stored: unknown): Nudges {
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return {}
  return Object.fromEntries(
    Object.entries(stored as Record<string, Partial<Nudges[string]> | null>).filter(
      ([key, entry]) =>
        isItemKey(key) &&
        !!entry &&
        typeof entry.at === 'number' &&
        typeof entry.bot === 'string' &&
        (entry.auto === undefined || entry.auto === true)
    )
  ) as Nudges
}

/**
 * Each item that looks stuck carries the rule that caught it, and the nudge sent to its bot while
 * the bot has done nothing on the item since. Runs after `withAnswers`, whose flag is one rule.
 */
export function withStalls(board: Board, nudges: Nudges, now: number): Board {
  const items = board.items.map((item) => {
    const stall = stallOf(item, now)
    if (!stall) return item.stalled === null ? item : { ...item, stalled: null }
    const nudge = nudges[itemKey(item)]
    const shown = nudge && nudge.at > item.activityAt ? nudge : null
    return { ...item, stalled: { ...stall, nudgedAt: shown?.at ?? null, autoNudged: shown?.auto === true } }
  })
  return { ...board, items }
}

/**
 * Asks the bot of a stalled item to check where its work stands and pick it back up, as mail on the
 * item, the way an answer is sent: Orca lets only bots write on items, and the mail wakes the bot.
 */
export async function nudgeItem(
  runner: Runner,
  item: Pick<BotItem, 'number' | 'bot' | 'title'>,
  why: string,
  environment: Environment = null
): Promise<void> {
  await mailBot(
    runner,
    item,
    t().nudgeSubject(item.number),
    t().nudgeBody(item.number, clean(item.title), why),
    environment
  )
}

type Merge = (pr: PrRef) => ReturnType<typeof mergePr>

/** The answer a merge gave: the event of the question asked, and the replies the bot was told. */
type MergeAnswered = { question: string; answers: Answer[] }

/**
 * What the item's question is answered by once `pr` is merged (`mergeAnswer`); null when it is not, or
 * can't be sure. The item is read again: a question asked since the panel drew the card is not answered.
 */
async function answerOfMerge(
  runner: Runner,
  item: Pick<BotItem, 'number' | 'questionId'>,
  pr: PrRef,
  environment: Environment,
  settled: (pr: PrRef) => Settled,
  onRead: (question: string | null) => void
): Promise<MergeAnswered | null> {
  if (item.questionId === null) return null
  const { item: now } = withFilesNamed(await readShow(runner, item.number, environment))
  onRead(typeof now?.question?.eventId === 'string' ? now.question.eventId : null)
  if (now?.status !== 'needs_you' || now.question?.eventId !== item.questionId) return null
  const answer = mergeAnswer(
    (now.question.decisions ?? []).map(({ question, replies }) => ({
      question: clean(plainText(String(question ?? ''))),
      replies: (replies ?? []).map((reply) => clean(plainText(String(reply.label ?? ''))))
    })),
    linkedPrs(now.links).map((one) => ({
      repo: one.repo,
      number: one.number,
      state:
        prKey(one) === prKey(pr) || one.state === 'merged' ? 'merged' : one.state === 'closed' ? 'closed' : settled(one)
    }))
  )
  return answer && { question: item.questionId, answers: [answer] }
}

/**
 * Merges one pull request the item links, by `merge`, once the person confirmed it in the panel, then
 * tells the item's bot by mail so it carries on, with the answer the merge gives when it is one. A
 * pull request the item does not link is never merged. `settled` says where the item's other pull
 * requests stand when Orca does not; `earlier` gives the last answer sent on the item, asked once the
 * merge is made: one may have left meanwhile. `onRead` hears which question the item asks by then.
 */
export async function mergeAndTell(
  merge: Merge,
  runner: Runner,
  item: Pick<BotItem, 'number' | 'bot' | 'prs' | 'questionId'> | null,
  pr: PrRef,
  environment: Environment,
  settled: (pr: PrRef) => Settled = () => 'open',
  earlier: () => Promise<Pick<Answered[string], 'question' | 'at' | 'answers'> | null> = async () => null,
  onRead: (question: string | null) => void = () => undefined
): Promise<
  | { merged: true; told: true; at: number; pr: PrRef; answered: MergeAnswered | null }
  | { merged: true; told: false; pr: PrRef; reason: string }
  | { merged: false; reason: string; changed?: true }
> {
  const linked = item?.prs.find((one) => prKey(one) === prKey(pr))
  if (!item || !linked) return { merged: false, reason: t().merge.notLinked }
  const result = await merge(linked)
  if (!result.merged) return result
  // an item that can't be read again is told of the merge alone, and its question stays open
  const answered = await answerOfMerge(runner, item, linked, environment, settled, onRead).catch(() => null)
  const last = answered && (await earlier())
  const replaces =
    last?.question === answered?.question && last && !sameReplies(last.answers, answered!.answers)
      ? t().time(last.at)
      : null
  // anything the bot writes on the item from the moment the mail leaves is its reply
  const at = Date.now()
  try {
    await mailBot(
      runner,
      item,
      t().mergedSubject(item.number),
      t().mergedBody(item.number, linked.url, answered?.answers[0], replaces),
      environment
    )
    return { merged: true, told: true, at, pr: linked, answered }
  } catch (error) {
    return { merged: true, told: false, pr: linked, reason: error instanceof Error ? error.message : String(error) }
  }
}

/**
 * Nudges the bot of each answer with no reply for `AUTO_NUDGE_AFTER`, with the message the Nudge
 * button sends, once per answer: any nudge sent since the answer left, by hand or not, holds it.
 * Returns the records of the nudges sent; one that fails to leave is logged and tried on a later read.
 */
export async function autoNudge(
  runner: Runner,
  board: Board,
  nudges: Nudges,
  now: number,
  where: (item: BotItem) => Promise<Environment>,
  log: (line: string) => void
): Promise<Nudges> {
  const due = board.items.filter((item) => {
    const answer = item.yourAnswer
    if (item.stalled?.kind !== 'no_reply' || !answer || now - answer.at < AUTO_NUDGE_AFTER) return false
    const last = nudges[itemKey(item)]
    return !last || last.at < answer.at
  })
  const sent: Nudges = {}
  for (const item of due) {
    try {
      await nudgeItem(runner, item, stallLabel(item.stalled!, now), await where(item))
      sent[itemKey(item)] = { at: now, bot: item.bot, auto: true }
    } catch (error) {
      log(`automatic nudge of ${itemKey(item)} not sent: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  return sent
}

/** What waits on you now: the items that ask for you, less those set aside. */
export function waitingOnYou(board: Board, now: number): BotItem[] {
  return board.items.filter((item) => item.status === 'needs_you' && !isSnoozed(item, now))
}

/** How many pull requests the panel offers to merge, each once, less those of items set aside. */
export function toMerge(board: Pick<Board, 'items' | 'quality'>, now: number): number {
  const awake = board.items.filter((item) => !isSnoozed(item, now))
  return new Set(awake.flatMap((item) => readyPrs(item, board.quality[itemKey(item)]).map(prKey))).size
}

/** The status bar item: counts you can read at a glance, coloured only when something waits. */
export function attentionLine(
  waiting: readonly BotItem[],
  unread: readonly string[] = [],
  merges = 0
): {
  text: string
  tone: 'neutral' | 'warning'
  tooltip: string
} {
  const bots = new Set(waiting.map((item) => item.bot)).size
  // a bot that could not be read may hold more: the count says it is a floor
  const partial = unread.length ? '+' : ''
  const ready = merges ? `, ${t().toMerge(merges)}` : ''
  const more = `${ready}${unread.length ? `\n${t().unreadable(unread)}` : ''}`
  return {
    text: `Bots ${waiting.length}${partial}${ready}`,
    tone: waiting.length || merges ? 'warning' : 'neutral',
    tooltip: waiting.length
      ? t().tooltipWaiting(t().needYou(waiting.length), bots > 1 ? t().acrossBots(bots) : '', more)
      : t().tooltipNothing(more)
  }
}

/** The status bar item when no read succeeds: it says so instead of keeping a count it cannot vouch for. */
export const failedLine = (reason: string) => ({
  text: 'Bots !',
  tone: 'neutral' as const,
  tooltip: t().tooltipFailed(reason)
})

/** What newly waits on you since the last read; the first read only sets what is already known. */
export function arrivals(known: ReadonlyMap<ItemKey, string> | null, waiting: readonly BotItem[]): BotItem[] {
  return known === null ? [] : waiting.filter((item) => !known.has(itemKey(item)))
}

/**
 * What the next read compares against: what waits now, plus what an unreadable bot had, so its
 * items do not all read as new once it answers again.
 */
export function nextKnown(
  known: ReadonlyMap<ItemKey, string> | null,
  waiting: readonly BotItem[],
  unread: readonly string[]
): Map<ItemKey, string> {
  const next = new Map(waiting.map((item) => [itemKey(item), item.bot] as const))
  for (const [key, bot] of known ?? []) if (unread.includes(bot)) next.set(key, bot)
  return next
}

/** One notification for one arrival, a single summary for several. */
export function notificationOf(items: readonly BotItem[]): { title: string; body: string } | null {
  if (!items.length) return null
  if (items.length === 1) return { title: t().notifyOne(items[0]!.bot), body: `${items[0]!.number} ${items[0]!.title}` }
  const bots = [...new Set(items.map((item) => item.bot))]
  return { title: t().notifyMany(items.length), body: bots.join(', ') }
}

/** What a read changed, without the time it was made: a panel hears of a change, not of every read. */
const fingerprint = (board: Board) =>
  JSON.stringify([
    board.items,
    board.failures,
    board.unreached,
    board.snoozedHere,
    board.groups,
    board.areas,
    board.colors,
    board.watchdogs,
    board.codeHealth,
    board.quality,
    board.closed,
    board.threads
  ])

/** Shows this plugin's panel: no host method does, so the CLI opens it by the key Orca gave the plugin. */
async function openPanel(runner: Runner): Promise<void> {
  const { plugins } = await cli<{ plugins?: { pluginKey?: unknown }[] }>(runner, ['plugin', 'list'])
  const key = plugins?.map((plugin) => plugin.pluginKey).find((k) => typeof k === 'string' && k.endsWith('.bot-inbox'))
  if (typeof key === 'string') await runner(['plugin', 'open', key, '--panel', 'bot-inbox', '--json'])
}

const POLL_MS = 45_000
/** An agent's status moves in bursts: one read once the burst settles. */
const SETTLE_MS = 3_000
const FRESH_MS = 15_000
const SNOOZES_KEY = 'snoozes'
const ANSWERS_KEY = 'answers'
const NUDGES_KEY = 'nudges'
const MERGES_KEY = 'merges'
const STATUS_ITEM = 'needs-you'
/** The watchdogs write their files every few minutes: once a minute is enough, and spares the NAS an ssh per read. */
const WATCHDOGS_EVERY_MS = 60_000
/** The NAS answers within ConnectTimeout or not at all: the read gives up soon after. */
const NAS_TIMEOUT_MS = 10_000
/** The baselines change with a merge, a few times a day at most: read hourly, not with every read of the bots. */
const CODE_HEALTH_EVERY_MS = 60 * 60_000
/** A project whose read failed, as one made before the network is back after a sleep, is read again soon. */
const CODE_HEALTH_RETRY_MS = 3 * 60_000
const GH_TIMEOUT_MS = 20_000
/**
 * An open pull request is asked about every ten minutes, a new one at once, and one whose card is unfolded
 * at once: each ask is a GitHub call, and a merged or closed one is never asked about again.
 */
const QUALITY_EVERY_MS = 10 * 60_000
/** While many pull requests are read one after another, the panel is told of those read since this often. */
const READS_SHOWN_EVERY_MS = 2_000
/** A request's closed items change only when one closes: read every two minutes, not with every read. */
const CLOSED_EVERY_MS = 2 * 60_000

/** GitHub, with the person's own `gh` login. */
const gh: Runner = (args) => run('gh', args, undefined, GH_TIMEOUT_MS)
/** The longest one picture's read over ssh may take. */
const PICTURE_TIMEOUT_MS = 20_000

export default function activate(orca: OrcaWorkerApi): void {
  let latest: Board | null = null
  // as the CLI read it: a snooze removed must not keep the date it put on the item
  let latestRead: Board | null = null
  let shown = ''
  let known: Map<ItemKey, string> | null = null
  // two panels, the timer, or a timed-out request retried, share the read already running
  let inFlight: Promise<Board> | null = null
  // as the last read found them: where a group's room opens is never sent to the panel
  let groups: StoredGroup[] = []
  // the Bot areas and Bot colors settings, read with the language before each read they change
  let areas = areasOf(undefined)
  let colors = colorsOf(undefined)
  // the Code health repos and Repos with no GitHub check settings: each project's line says it is reading until its first read
  let codeRepos: CodeRepo[] = []
  let codeHealth: CodeHealth[] = []
  let codeHealthRead: () => Promise<CodeHealth[]> = async () => []
  const setCodeRepos = (repos: CodeRepo[]) => {
    if (JSON.stringify(repos) === JSON.stringify(codeRepos) && codeHealth.length) return
    codeRepos = repos
    codeHealth = repos.map((repo) => ({ ...repo, state: 'reading' as const }))
    codeHealthRead = codeHealthReader(gh, repos)
  }
  // each linked pull request's quality, as last read: a card says it is reading until its first read
  const quality = qualityReader(gh, QUALITY_EVERY_MS, Date.now, { onRead: () => publishSoon() })
  // the closed items tied to requests, as last read: the board shows them from the first read on
  let closed: ClosedItem[] = []
  const closedRead = cachedFor(CLOSED_EVERY_MS, () => loadClosed(orcaCli, closed))
  const watchdogs = cachedFor<MachineWatchdog[]>(WATCHDOGS_EVERY_MS, () =>
    Promise.all([laptopWatchdog(), nasWatchdog((args) => run('ssh', args, undefined, NAS_TIMEOUT_MS))])
  )

  async function answered(): Promise<Answered> {
    return answeredFrom(await orca.storage.get(ANSWERS_KEY).catch(() => null))
  }

  async function nudges(): Promise<Nudges> {
    return nudgesFrom(await orca.storage.get(NUDGES_KEY).catch(() => null))
  }

  async function merges(): Promise<Merges> {
    return mergesFrom(await orca.storage.get(MERGES_KEY).catch(() => null))
  }

  async function snoozes(): Promise<Snoozes> {
    return snoozesFrom(await orca.storage.get(SNOOZES_KEY).catch(() => null))
  }

  let keeping: Promise<unknown> = Promise.resolve()
  /**
   * Changes a store, read just before it is written, one change at a time: of two that land together both
   * are kept. What was sent or merged stays so when the store refuses, so that is only logged.
   */
  function keep<T extends Parameters<typeof orca.storage.set>[1]>(
    key: string,
    read: () => Promise<T>,
    change: (kept: T) => T
  ): Promise<void> {
    const next = keeping.then(async () => orca.storage.set(key, change(await read()))).then(() => undefined, log)
    keeping = next
    return next
  }

  const threads = threadStore(orca.storage)
  /** The threads once `make` changed them; none while the store can't be read, so every item stays in the list. */
  const threadsOrNone = (make: (threads: Thread[]) => Thread[]): Promise<Thread[]> =>
    threads(make).catch((error: unknown) => {
      orca.log(`threads not kept: ${error instanceof Error ? error.message : String(error)}`)
      return threads((held) => held).catch(() => [])
    })

  /** Applies the snoozes, updates the count, notifies what is new, and tells the panels of a change. */
  async function publish(raw: Board): Promise<Board> {
    const now = Date.now()
    latestRead = raw
    // a merge is said until its item asks something new, and not again after
    const isPast = ([key, entry]: [string, Merges[string]]) =>
      raw.items.some(
        (item) => itemKey(item) === key && item.questionId !== null && !mergedWhileAsking(entry, item.questionId)
      )
    if (Object.entries(await merges()).some(isPast))
      await keep(MERGES_KEY, merges, (kept) => Object.fromEntries(Object.entries(kept).filter((one) => !isPast(one))))
    const items = raw.items.map((item) => withPrsRead(item, quality.lastRead))
    const mergedBoard = withMerges(withSnoozes({ ...raw, items }, await snoozes(), now), await merges())
    const answeredBoard = withAnswers(mergedBoard, await answered(), now)
    const board = {
      ...withStalls(answeredBoard, await nudges(), now),
      areas,
      colors,
      watchdogs: await watchdogs(),
      codeHealth,
      quality: qualityByItem(raw.items, codeRepos, quality.lastRead),
      closed,
      // by the newest read, which may have come in since: an older one would reopen what closed after it
      threads: await threadsOrNone((held) => withItems(held, latestRead!.items, now))
    }
    latest = board
    const waiting = waitingOnYou(board, now)
    const unread = board.failures.map((failure) => failure.bot)
    await orca.host
      .call('statusBar.update', { id: STATUS_ITEM, ...attentionLine(waiting, unread, toMerge(board, now)) })
      .catch(() => undefined)
    const note = notificationOf(arrivals(known, waiting))
    known = nextKnown(known, waiting, unread)
    if (note) await orca.host.call('notifications.show', note).catch(() => undefined)
    const print = fingerprint(board)
    if (print !== shown) {
      shown = print
      orca.panels.post('board.changed', null)
    }
    void nudgeUnanswered(board)
    return board
  }

  let soon: ReturnType<typeof setTimeout> | undefined
  let readsShownAt = 0
  /** Sends the board again with what was read of the pull requests since: at once, then once in a while. */
  function publishSoon(): void {
    soon ??= setTimeout(
      () => {
        soon = undefined
        readsShownAt = Date.now()
        if (latestRead) void publish(latestRead).catch(log)
      },
      Math.min(READS_SHOWN_EVERY_MS, Math.max(0, readsShownAt + READS_SHOWN_EVERY_MS - Date.now()))
    )
  }

  // one round at a time: two reads that land together must not nudge the same answer twice
  let autoNudging = false
  /** Nudges the bots of answers with no reply, stores those nudges, and shows them on their rows. */
  async function nudgeUnanswered(board: Board): Promise<void> {
    if (autoNudging) return
    autoNudging = true
    try {
      const sent = await autoNudge(
        orcaCli,
        board,
        await nudges(),
        Date.now(),
        (item) => where({ bot: item.bot, number: item.number }),
        (line) => orca.log(line)
      )
      if (!Object.keys(sent).length) return
      let stored = await nudges()
      for (const item of board.items) {
        const entry = sent[itemKey(item)]
        if (entry) stored = recordOpen(stored, latestRead, item.number, entry)
      }
      await orca.storage.set(NUDGES_KEY, stored)
    } catch (error) {
      orca.log(`automatic nudges not stored: ${error instanceof Error ? error.message : String(error)}`)
      return
    } finally {
      autoNudging = false
    }
    if (latestRead) await publish(latestRead).catch(log)
  }

  function read(): Promise<Board> {
    // hourly, a failed project within minutes, never waited on: the line says reading until the first read lands
    function refreshCodeHealth(): void {
      const reading = codeHealthRead
      void reading().then((found) => {
        if (reading !== codeHealthRead || JSON.stringify(found) === JSON.stringify(codeHealth)) return
        codeHealth = found
        if (latestRead) void publish(latestRead).catch(log)
      })
    }

    // as the code health: never waited on, and the board is sent again once they change
    function refreshClosed(): void {
      void closedRead().then(
        (found) => {
          if (JSON.stringify(found) === JSON.stringify(closed)) return
          closed = found
          if (latestRead) void publish(latestRead).catch(log)
          // a failed read keeps the last closed items; the bots' own read speaks for the status bar
        },
        (error: unknown) => orca.log(`closed items not read: ${error instanceof Error ? error.message : String(error)}`)
      )
    }

    // the watchdogs are read beside the bots, so a slow NAS adds nothing to the read
    void watchdogs()
    refreshCodeHealth()
    refreshClosed()
    // a read of the groups that fails keeps the last ones, so a moment's lock does not clear the filter
    inFlight ??= loadBoard(orcaCli, botAvatars, () =>
      storedGroups().then(
        (found) => (groups = found),
        () => groups
      )
    )
      .then(async (board) => {
        const kept = withLastRead(board, latestRead)
        refreshQuality(kept.items)
        latestRead = kept
        // asked before the board is shown, so an item just closed never reads as one that can't be read
        const pinned = await threadsOrNone((held) => held)
        await threadsOrNone(
          await closedSince(pinned, kept, (one) => readShow(orcaCli, one.number, environmentOf(kept, one)))
        )
        return publish(kept)
      })
      .finally(() => {
        inFlight = null
      })
    return inFlight
  }

  // which server an item or chat lives on comes from the last read: a worker started fresh reads first
  const where = async (key: Parameters<typeof environmentOf>[1]) =>
    environmentOf(latestRead ?? (await read().catch(() => null)), key)

  // as the code health: never waited on. A card open now is told at once, the list as its reads come in
  function refreshQuality(items: readonly BotItem[], unfolded = false): void {
    void quality
      .refresh(
        items.flatMap((item) => qualityPrs(item, codeRepos)),
        { unfolded }
      )
      .then(
        (changed) => {
          if (!changed || !latestRead) return
          if (unfolded) void publish(latestRead).catch(log)
          else publishSoon()
        },
        (error: unknown) =>
          orca.log(`pull request quality not read: ${error instanceof Error ? error.message : String(error)}`)
      )
  }

  const log = (error: unknown) => {
    const reason = error instanceof Error ? error.message : String(error)
    orca.log(`read failed: ${reason}`)
    void orca.host.call('statusBar.update', { id: STATUS_ITEM, ...failedLine(reason) }).catch(() => undefined)
  }
  // the Language setting picks the strings the worker writes (deadlines, status bar, notifications,
  // answers to bots), Bot areas the topics the panel files items under, and Bot colors the colours
  // of their names: all are read before the first read, and the bots are read again when one changes
  const applySettings = async () => {
    setLanguage(resolveLanguage(await orca.settings.get('language').catch(() => undefined)))
    areas = areasOf(await orca.settings.get('areas').catch(() => undefined))
    colors = colorsOf(await orca.settings.get('colors').catch(() => undefined))
    setCodeRepos(
      codeHealthReposOf(
        await orca.settings.get('codeHealthRepos').catch(() => undefined),
        await orca.settings.get('noCheckRepos').catch(() => undefined)
      )
    )
  }
  const settingsRead = applySettings()
  void settingsRead.then(() => read()).catch(log)
  orca.settings.onDidChange(() => {
    void applySettings()
      .then(() => read())
      .catch(log)
  })
  setInterval(() => void read().catch(log), POLL_MS)
  let settle: ReturnType<typeof setTimeout> | undefined
  orca.events.on('agent.status.changed', () => {
    clearTimeout(settle)
    settle = setTimeout(() => void read().catch(log), SETTLE_MS)
  })

  const pictures = itemPictures(
    orcaCli,
    pictureReader({ ssh: (args) => runForBytes('ssh', args, undefined, PICTURE_TIMEOUT_MS) })
  )
  orca.commands.register('bot-inbox.open', () => openPanel(orcaCli))
  orca.panels.handle('board.load', () =>
    latest && Date.now() - latest.loadedAt < FRESH_MS ? latest : settingsRead.then(read)
  )
  orca.panels.handle('board.latest', () => latest ?? read())
  async function answerFrom({
    number,
    answers,
    bot,
    asked
  }: {
    number: number
    answers: Answer[]
    bot?: string
    asked?: string
  }): Promise<{ sent: boolean; reason?: string }> {
    const sent = await answered()
    // anything the bot writes on the item from the moment the answer leaves is its reply
    const at = Date.now()
    const result = await answerItem(
      orcaCli,
      number,
      answers,
      // an answer sent without its bot matches no earlier answer
      (bot ? sent[itemKey({ bot, number })] : undefined) ?? null,
      await where({ bot, number }),
      asked
    )
    if (!result.sent) return result
    if (result.question) {
      const { question, bot: itemBot, answers: replies } = result
      const entry = { question, at, bot: itemBot, answers: replies }
      await keep(ANSWERS_KEY, answered, (kept) => recordOpen(kept, latestRead, number, entry))
      if (latestRead) await publish(latestRead)
    }
    // the bot picks it up within seconds: read again soon so the card leaves Needs you
    setTimeout(() => void read().catch(log), SETTLE_MS)
    return { sent: true }
  }
  // one answer at a time for an item: a panel that closed while its answer left may send it again on its return
  const answersLeaving = new Map<string, Promise<unknown>>()
  orca.panels.handle('item.answer', (request) => {
    const key = `${request.bot ?? ''}#${request.number}`
    const next = (answersLeaving.get(key) ?? Promise.resolve()).then(() => answerFrom(request))
    const settled = next
      .catch(() => undefined)
      .then(() => {
        if (answersLeaving.get(key) === settled) answersLeaving.delete(key)
      })
    answersLeaving.set(key, settled)
    return next
  })
  orca.panels.handle('item.nudge', async ({ number, bot }) => {
    const item = latest?.items.find((row) => row.number === number && row.bot === bot)
    if (!item?.stalled) return { sent: false, reason: t().noLongerStalled }
    const at = Date.now()
    await nudgeItem(orcaCli, item, stallLabel(item.stalled, at), await where({ bot, number }))
    await orca.storage.set(NUDGES_KEY, recordOpen(await nudges(), latestRead, number, { at, bot }))
    if (latestRead) await publish(latestRead)
    return { sent: true }
  })
  // one merge at a time: the second of two merged together knows of the first, and both are kept
  let merging: Promise<unknown> = Promise.resolve()
  async function mergeFrom({ number, bot, repo, pr, head, base }: MergeRequest) {
    const item = latestRead?.items.find((row) => row.number === number && row.bot === bot) ?? null
    const key = itemKey({ bot, number })
    const before = (await merges())[key]
    let asksNow: string | null = null
    const mergedBefore = new Set(before && item && mergedWhileAsking(before, item.questionId) ? before.prs : [])
    const result = await mergeAndTell(
      (linked) => mergePr(gh, { repo: linked.repo, number: linked.number, head, base }),
      orcaCli,
      item,
      { repo, number: pr },
      await where({ bot, number }),
      (other) => {
        const last = quality.lastRead(other)
        return mergedBefore.has(prRef(other)) ? 'merged' : typeof last === 'string' ? last : 'open'
      },
      async () => (await answered())[key] ?? null,
      (question) => (asksNow = question)
    )
    if (!result.merged) {
      // the card is to be looked at again: it has what the pull request is now before it hears of the refusal
      if (result.changed && item) {
        quality.readAgain({ repo, number: pr })
        const now = qualityPrs(item, codeRepos).filter((one) => prKey(one) === prKey({ repo, number: pr }))
        await quality.refresh(now, { unfolded: true })
        if (latestRead) await publish(latestRead)
      }
      return result
    }
    if (item?.questionId) {
      const prs = [...mergedBefore, prRef(result.pr)]
      const { questionId: question } = item
      const newer = asksNow !== null && asksNow !== question ? { newer: asksNow } : {}
      const entry: Merges[string] = { question, ...newer, bot, prs }
      await keep(MERGES_KEY, merges, (kept) => recordOpen(kept, latestRead, number, entry))
    }
    if (result.told && result.answered) {
      const entry = { ...result.answered, at: result.at, bot }
      await keep(ANSWERS_KEY, answered, (kept) => recordOpen(kept, latestRead, number, entry))
    }
    // the card says so before the bots are read again
    if (latestRead) await publish(latestRead)
    // merged, the pull request leaves the card's merge offers: it and the items are read again now
    quality.readAgain({ repo, number: pr })
    void read().catch(log)
    return result.told
      ? { merged: true as const, told: true, answered: result.answered !== null }
      : { merged: true as const, told: false, answered: false, reason: result.reason }
  }
  orca.panels.handle('pr.merge', (request) => {
    const next = merging.then(() => mergeFrom(request))
    merging = next.catch(() => undefined)
    return next
  })
  orca.panels.handle('item.snooze', async ({ number, bot, until }) => {
    const now = Date.now()
    const key = itemKey({ bot, number })
    // ended snoozes, and any kept by number alone, are dropped as the next one is written, so the store never grows
    const kept = Object.fromEntries(Object.entries(await snoozes()).filter(([, end]) => end > now))
    if (until === null || until <= now) {
      delete kept[key]
      // brought back by hand, it is no news: only a snooze reaching its day notifies
      known?.set(key, bot)
    } else kept[key] = until
    await orca.storage.set(SNOOZES_KEY, kept)
    return latestRead ? publish(latestRead) : read()
  })
  orca.panels.handle('thread.change', async (change) => {
    const { items } = latestRead ?? (await read())
    await threads((held) => changeThreads(held, change, items, Date.now(), randomUUID()))
    return publish(latestRead!)
  })
  orca.panels.handle('item.show', async ({ number, bot }) => {
    const environment = await where({ bot, number })
    // an unfolded card is where a merge is weighed: its pull requests are read now, not on the clock
    refreshQuality(latestRead?.items.filter((item) => item.number === number && (!bot || item.bot === bot)) ?? [], true)
    return pictures.show(number, environment)
  })
  orca.panels.handle('item.picture', async ({ number, bot, id, part }) =>
    pictures.part(number, id, part, await where({ bot, number }))
  )
  orca.panels.handle('chat.open', async ({ chatId, bot }) =>
    openChat(
      orcaCli,
      (workspaceId) => orca.host.call('workspace.open', { workspaceId }),
      chatId,
      groups,
      await where({ bot, chatId }),
      async () => (await orca.host.call('workspace.list', undefined)).workspaces
    )
  )
  orca.panels.handle('item.focus', (request) => {
    orca.panels.post('item.focus', {
      number: request.number,
      bot: request.bot,
      open: request.open ?? [],
      unfold: request.unfold
    })
    return { posted: true }
  })
}
