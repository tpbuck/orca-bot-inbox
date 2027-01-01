// The plugin's worker: reads every bot's open items through the `orca` CLI, since no host method
// lists them, and keeps reading them while Orca runs, to count what waits on you in the status bar
// and notify what newly does. It changes and closes nothing; it sends your answers and nudges as mail
// to the bot, with your notes on its pictures, and stores the snoozes, those answers, those nudges, the notes on
// their way, the commits the bots asked about and the pinned threads.
import { randomUUID } from 'node:crypto'
import type { PluginRequests } from 'orca'
import type { OrcaWorkerApi } from 'orca/worker'
import {
  asksOf,
  asOf,
  isItemKey,
  openAsksOf,
  isOld,
  isSilent,
  isSnoozed,
  itemKey,
  itemPrs,
  toBotItem,
  unreadBots,
  wasRead,
  type ItemKey
} from './items.ts'
import { questionFiles, withFilesNamed, type AttachedFile } from './files.ts'
import { askedFrom, askedNow, endedByQuestions, snoozeEnd, type AskedAtSnooze } from './server/snoozes.ts'
import { clean, MAX_REPLY, phrase, plainText, questionNames, toItemDetail, type RawShow } from './detail.ts'
import { resolveLanguage, setLanguage, t, type AnswerNotes } from './i18n.ts'
import type {
  Board,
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
import {
  AUTO_NUDGE_AFTER,
  NO_REPLY_AFTER,
  UNREAD_AFTER,
  clock,
  isYours,
  stallLabel,
  stallOf,
  waitedSince,
  type Away
} from './stall.ts'
import { laptopWatchdog, nasWatchdog } from './server/watchdogs.ts'
import { readCodeHealth } from './server/codehealth.ts'
import { codeHealthReposOf, type CodeRepo } from './codehealth.ts'
import { qualityReader } from './server/quality.ts'
import { prKey, qualityByItem, qualityPrs, withPrsRead, type PrRef } from './quality.ts'
import { mergePr } from './server/merge.ts'
import { askedCommit, askedCommitsFrom, withCommits, withNewCommits, type AskedCommits } from './asked-commits.ts'
import { isWordOver, mergeAnswer, prRef, saidReadyPrs, type Settled, type Unsettled } from './merge.ts'
import { questionPictures, type AttachedPicture, type PicturePart } from './pictures.ts'
import { fileReader, pictureReader } from './server/pictures.ts'
import { closedSince, threadStore } from './server/threads.ts'
import { changeThreads, needsYouNow, readyOn, unreadOf, unsettledOf, withItems } from './focus.ts'
import { botReads, cli, listIn, loadClosed, onServer, type Environment, type Runner } from './server/bot-reads.ts'
import { HistoryCut, readFirst, readShow, readWhole } from './server/item-history.ts'
import { ANSWER_LEAVES_MS } from './time-limits.ts'
import { savedBoard } from './server/saved-board.ts'
import { noteMail, noteSender, notesTold } from './server/notes.ts'
import { UNDO_MS, type Note } from './notes.ts'

// where the CLI is does not change while Orca runs: looked up once, on the first call
let orcaPath: string | undefined
const orcaCli: Runner = (args, timeoutMs) => run((orcaPath ??= orcaCommand()), args, undefined, timeoutMs)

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
 * The server an item or a chat lives on: the one the panel sent with it, else the one the board found it or its
 * bot on. When neither says, the request is refused: an item of the same number may be on this computer too.
 */
export function environmentOf(
  board: Board | null,
  key: { bot?: string; server?: Environment; number?: number; chatId?: string }
): Environment {
  if (key.server !== undefined) return key.server
  const item = board?.items.find(
    (one) =>
      (key.bot === undefined || one.bot === key.bot) &&
      (key.number !== undefined ? one.number === key.number : one.chatId === key.chatId)
  )
  if (item) return item.server
  // another item of its bot says as much
  const server =
    key.bot === undefined
      ? undefined
      : (board?.servers?.[key.bot] ?? board?.items.find((one) => one.bot === key.bot)?.server)
  if (server === undefined) throw new Error(t().computerUnknown(key.bot ?? null))
  return server
}

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

export async function showItem(runner: Runner, number: number, environment: Environment = null): Promise<ItemDetail> {
  return toItemDetail(await readWhole(runner, number, environment), environment)
}

/**
 * Shows items and reads the pictures and files of their questions. The panel names one by the id `show` gave
 * it, never by a path. Orca records which pictures a comment has, but its other files only as paths in its text: a
 * bot that writes the path of another item's attachment there gets that one named and read, for the panel alone.
 */
export function itemAttachments(
  runner: Runner,
  read: { picture: ReturnType<typeof pictureReader>; file: ReturnType<typeof fileReader> }
) {
  type Attached = { pictures: AttachedPicture[]; files: AttachedFile[] }
  // by server and number, what is attached to the question each item asked when last shown
  const named = new Map<string, Attached>()
  const readItem = async (number: number, environment: Environment) => {
    const raw = await readWhole(runner, number, environment)
    const attached = { pictures: questionPictures(raw), files: questionFiles(raw) }
    named.set(`${environment ?? ''} ${number}`, attached)
    return { raw, attached }
  }
  // a worker started since the card opened has shown nothing yet: the item is read first
  const attachedTo = async (number: number, environment: Environment): Promise<Attached> =>
    named.get(`${environment ?? ''} ${number}`) ?? (await readItem(number, environment)).attached
  const missing: PicturePart = { state: 'unshown', reason: 'missing' }
  return {
    show: async (number: number, environment: Environment): Promise<ItemDetail> =>
      toItemDetail((await readItem(number, environment)).raw, environment),
    picture: async (number: number, id: string, part: number, environment: Environment): Promise<PicturePart> => {
      const picture = (await attachedTo(number, environment)).pictures.find((one) => one.id === id)
      return picture ? read.picture(picture, environment, part) : missing
    },
    file: async (number: number, id: string, part: number, environment: Environment): Promise<PicturePart> => {
      const file = (await attachedTo(number, environment)).files.find((one) => one.id === id)
      return file ? read.file(file, environment, part) : missing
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

/**
 * The message the bot reads in the item's chat: whose answer it is, to what, and what to do with it. `before` is
 * the reply one of several answers replaces.
 */
export function answerBody(
  number: number,
  title: string,
  answers: readonly (Answer & { before?: string })[],
  notes: AnswerNotes = {}
): string {
  return t().answerBody(number, title, answers, notes)
}

/** The questions of an item as `orca bot item show` gives it, as an answer names them. */
const askedIn = (item: { question?: { decisions?: { question?: unknown }[] } | null }): string[] =>
  questionNames(
    (withFilesNamed(item).question?.decisions ?? []).flatMap(({ question }) =>
      typeof question === 'string' && question.trim() ? [question.trim()] : []
    )
  ).map(clean)

const sameReplies = (a: readonly Answer[], b: readonly Answer[]) =>
  a.length === b.length && a.every((answer, at) => answer.question === b[at]!.question && answer.reply === b[at]!.reply)

const answerLate = (bot: string | undefined) => t().notSentUnread(bot ?? null, t().tookTooLong(ANSWER_LEAVES_MS / 1000))

/**
 * Sends the person's answer into the chat that owns the item, as Orca's mail between bots does: no
 * host or CLI call answers a question as the owner, so the bot reads it as a message and goes on.
 * The item is read again first, so an answer never lands on a question already settled. `earlier`
 * is what this panel sent last on the item: the same replies to the same question are not sent
 * twice, and other replies change it, the message saying they replace it. Of several questions some may be
 * answered: the message names those left `open`, and the answers returned are all those given so far. `asked` is the question the
 * replies are for, when the panel says it: a bot that asks something else since gets none of them.
 * A paired server that does not answer that read refuses it, by the name of `bot`: nothing is sent.
 * The notes of `marks` go in the same mail: `begin` is asked right before it leaves, and says whether they do. What they
 * tell of a picture needs the item's whole history, which is read once nothing refuses the answer: it is refused still
 * when that can't be read, or when the item asks something else by then. Past `leaveBy`, by the clock of
 * `performance`, none leaves any more: the panel is about to say that it was not sent.
 */
export async function answerItem(
  runner: Runner,
  number: number,
  answers: readonly Answer[],
  earlier: Pick<Answered[string], 'question' | 'at' | 'answers' | 'merged'> | null = null,
  environment: Environment = null,
  asked?: string,
  bot?: string,
  marks: { notes: readonly Note[]; begin: () => Promise<boolean> } | null = null,
  leaveBy = performance.now() + ANSWER_LEAVES_MS
): Promise<
  { sent: true; question: string; bot: string; answers: Answer[]; open?: string[] } | { sent: false; reason: string }
> {
  const given = answers
    .map((answer) => ({ question: clean(answer.question), reply: clean(answer.reply) }))
    .filter((answer) => answer.reply)
  if (!given.length) return { sent: false, reason: t().pickAnAnswer }
  // refused whole, with the words still on the card: an answer cut short may say something else
  if (given.some((answer) => answer.reply.length > MAX_REPLY))
    return { sent: false, reason: t().answerTooLong(MAX_REPLY) }
  const left = () => Math.floor(leaveBy - performance.now())
  if (left() <= 0) return { sent: false, reason: answerLate(bot) }
  let read: Awaited<ReturnType<typeof readFirst>>
  try {
    read = await readFirst(runner, number, environment, left())
  } catch (error) {
    if (environment === null) throw error
    return { sent: false, reason: t().notSentTo(bot ?? null, environment, reasonOf(error)) }
  }
  const { item } = read.first
  const owner = item?.owner?.name
  if (item?.status !== 'needs_you' || typeof owner !== 'string') return { sent: false, reason: t().noLongerNeedsYou }
  const question = typeof item.question?.eventId === 'string' ? item.question.eventId : ''
  if (asked !== undefined && asked !== question) return { sent: false, reason: t().asksSomethingElse(owner) }
  const changes = question !== '' && question === earlier?.question
  if (changes && earlier.merged) return { sent: false, reason: t().merge.hasAnswered(owner) }
  const title = typeof item.title === 'string' ? phrase(item.title) : ''
  const asks = askedIn(item)
  /** Sends the answer, or gives why it does not go after all. */
  const send = async (bodyWith: (marks: string | null) => string): Promise<string | null> => {
    let told: string | null = null
    if (marks?.notes.length) {
      let whole: RawShow
      try {
        whole = await read.whole()
      } catch (error) {
        return t().notSentUnread(owner, reasonOf(error))
      }
      const now = whole.item
      if (now?.status !== 'needs_you' || now.owner?.name !== owner) return t().noLongerNeedsYou
      if (now.question?.eventId !== item.question?.eventId || askedIn(now).join('\n') !== asks.join('\n'))
        return t().asksSomethingElse(owner)
      told = notesTold(marks.notes, whole.events, Date.now())
    }
    if (left() <= 0) return answerLate(owner)
    const body = bodyWith((await marks?.begin()) ? told : null)
    await mailBot(runner, { number, bot: owner }, t().answerSubject(number), body, environment)
    return null
  }
  if (asks.length > 1) {
    // one answer that would reach no question of the item says the rest may not be meant for it either
    if (given.some((answer) => !asks.includes(answer.question)))
      return { sent: false, reason: t().asksSomethingElse(owner) }
    const before = new Map((changes ? earlier.answers : []).map((answer) => [answer.question, answer.reply]))
    const fresh = given.filter((answer) => before.get(answer.question) !== answer.reply)
    if (!fresh.length) return { sent: false, reason: t().alreadyAnswered(owner) }
    const replies = new Map([...before, ...given.map((answer) => [answer.question, answer.reply] as const)])
    const open = asks.filter((ask) => !replies.has(ask))
    const changed = fresh.map((answer) => {
      const was = before.get(answer.question)
      return was === undefined ? answer : { ...answer, before: was }
    })
    const all = !open.length && before.size ? asks.length : null
    const reason = await send((marks) => answerBody(number, title, changed, { open, all, marks }))
    if (reason !== null) return { sent: false, reason }
    const answered = asks.flatMap((ask) => (replies.has(ask) ? [{ question: ask, reply: replies.get(ask)! }] : []))
    return { sent: true, question, bot: owner, answers: answered, open }
  }
  if (changes && sameReplies(given, earlier.answers)) return { sent: false, reason: t().alreadyAnswered(owner) }
  const replaces = changes ? t().time(earlier.at) : null
  const reason = await send((marks) => answerBody(number, title, given, { replaces, marks }))
  if (reason !== null) return { sent: false, reason }
  return { sent: true, question, bot: owner, answers: given }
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
 * The bot's own running chats, on the computer it lives on, by id: its current Home Chat first. Its seat in a
 * group's room (`bot-group-member-…`) is none: that is the group's conversation.
 */
async function runningChatsOf(runner: Runner, bot: string, environment: Environment): Promise<unknown[]> {
  const { chats } = await cli<{ chats?: ({ id?: unknown; home?: unknown; closed?: unknown } | null)[] }>(
    runner,
    onServer(['bot', 'chats', '--bot', bot], environment)
  )
  const running = listIn(chats).filter(
    (chat) => chat?.closed !== true && !String(chat?.id).startsWith('bot-group-member-')
  )
  return [...running.filter((chat) => chat?.home === true), ...running].map((chat) => chat?.id)
}

/**
 * The chat's workspace shown in Orca, where the person answers: a group's home for a chat of its
 * room, where Orca opens the room, else the workspace `orca agent list` names for the chat. A chat
 * of a bot on a paired server is listed by that server (`--environment`), and opened here.
 *
 * A chat that list does not name is closed, or runs without being shown, and the workspace of one it names may be
 * gone. Its bot's current Home Chat is shown instead, or another running chat of that bot where this one is not
 * listed either: `orca bot chats open` would bring a closed chat back. Not for a group's room: the button names the
 * group, and a chat with the bot alone is another conversation.
 */
export async function openChat(
  runner: Runner,
  open: OpenWorkspace,
  { chatId, bot }: { chatId: string; bot?: string },
  groups: readonly StoredGroup[] = [],
  environment: Environment = null,
  list?: ListWorkspaces
): Promise<{ opened: boolean }> {
  const group = groups.find((one) => one.sessionIds.includes(chatId))
  const home = group?.workspaceId
  // a group whose home is gone falls back to the chat's own workspace, if Orca still lists it
  if (
    home &&
    (await open(home).then(
      () => true,
      () => false
    ))
  )
    return { opened: true }
  const answer = await cli<{ agents?: ({ orcaSessionId?: unknown; worktreeId?: unknown } | null)[] }>(
    runner,
    onServer(['agent', 'list'], environment)
  )
  const agents = listIn(answer.agents)
  const tried = new Set<string>()
  const refusals: unknown[] = []
  const shows = async (id: unknown): Promise<boolean> => {
    const workspaceId = agents.find((agent) => typeof id === 'string' && agent?.orcaSessionId === id)?.worktreeId
    if (typeof workspaceId !== 'string' || tried.has(workspaceId)) return false
    tried.add(workspaceId)
    try {
      await open(environment ? await localWorkspaceId(workspaceId, list) : workspaceId)
      return true
    } catch (error) {
      refusals.push(error)
      return false
    }
  }
  if (await shows(chatId)) return { opened: true }
  if (bot && !group)
    for (const id of await runningChatsOf(runner, bot, environment)) if (await shows(id)) return { opened: true }
  if (refusals.length) throw refusals[0]
  return { opened: false }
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

/**
 * This panel's snoozes on top of Orca's: the later date holds, an ended one is ignored, and so is one of Orca's
 * that a new question ended.
 */
export function withSnoozes(board: Board, snoozes: Snoozes, now: number, asked: AskedAtSnooze = {}): Board {
  const snoozedHere: ItemKey[] = []
  const items = board.items.map((item) => {
    const until = snoozes[itemKey(item)]
    if (typeof until !== 'number' || until <= now)
      return asked[itemKey(item)]?.over && item.snoozedUntil ? { ...item, snoozedUntil: null } : item
    snoozedHere.push(itemKey(item))
    return { ...item, snoozedUntil: Math.max(until, item.snoozedUntil ?? 0) }
  })
  return { ...board, items, snoozedHere }
}

/**
 * Answers sent from this panel, by item key (bot and number): the question they answered, when they left, the bot
 * whose item it is, and the replies, which only this record keeps (Orca lets only bots write on items). Of
 * several questions, `answers` are all those given so far, and `open` names the others. `merged`: a merge gave it, which
 * no other reply can take back.
 */
export type Answered = Record<
  ItemKey,
  { question: string; at: number; bot: string; answers: Answer[]; open?: string[]; merged?: true }
>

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
        entry.answers.every(isAnswer) &&
        (entry.merged === undefined || entry.merged === true) &&
        (entry.open === undefined || (Array.isArray(entry.open) && entry.open.every((one) => typeof one === 'string')))
    )
  ) as Answered
}

/**
 * A store of answers, merges or nudges once one is added, by item key: a record goes once its bot was read
 * and its item is not open any more, so the store holds little more than the open items.
 */
export function recordOpen<T extends { bot: string }>(
  stored: Record<ItemKey, T>,
  read: Board | null,
  number: number,
  entry: T
): Record<ItemKey, T> {
  const open = new Set((read?.items ?? []).map(itemKey))
  const kept = Object.fromEntries(
    Object.entries(stored).filter(([key, sent]) => open.has(key) || !read || !wasRead(read, sent.bot))
  )
  return { ...kept, [itemKey({ bot: entry.bot, number })]: entry }
}

/**
 * Each item answered from this panel carries that answer. While the question answered is still the
 * one asked, the item waits on its bot, not on you, and the answer is pending until the bot writes
 * on the item. An answer the bot has written nothing after on the item (no comment, move or new ask)
 * for `NO_REPLY_AFTER` is flagged as having no reply yet. An item with questions left open still waits on
 * you, for those; once its bot goes on without asking them, it carries which those were.
 */
export function withAnswers(board: Board, answered: Answered, now: number): Board {
  // on items kept from an earlier read, a reply may have come since: only what was so by then is said
  const until = asOf(board, now)
  const items = board.items.map((item) => {
    const sent = answered[itemKey(item)]
    if (!sent) return item
    const yourAnswer = {
      at: sent.at,
      asked: sent.question,
      answers: sent.answers,
      noReply: item.activityAt <= sent.at && until(item.bot) - sent.at >= NO_REPLY_AFTER,
      ...(sent.merged ? { merged: sent.merged } : {})
    }
    const asks = item.status === 'needs_you' ? asksOf(item).map(clean) : []
    if (item.status !== 'needs_you' || item.questionId === null || sent.question !== item.questionId)
      return { ...item, yourAnswer, noLongerAsked: (sent.open ?? []).filter((ask) => !asks.includes(ask)) }
    const open = item.asks.length ? asks.filter((ask) => !sent.answers.some((answer) => answer.question === ask)) : []
    if (open.length)
      return {
        ...item,
        yourAnswer,
        question: open[0]!,
        moreQuestions: open.length - 1,
        part: {
          answered: asks.length - open.length,
          of: asks.length,
          open: item.asks.filter((ask) => open.includes(clean(ask)))
        }
      }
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
 * Each item that looks stuck carries the rule that caught it, the nudge sent to its bot since while
 * the bot has done nothing on the item, and whether it is yours to nudge it. `unsent` holds the items whose automatic
 * nudge did not leave, `awayOf` says when the computer of a bot slept or was away. Runs after `withAnswers`, whose flag
 * is one rule.
 */
export function withStalls(
  board: Board,
  nudges: Nudges,
  now: number,
  unsent: ReadonlySet<ItemKey> = new Set(),
  awayOf: (bot: string) => readonly Away[] = () => []
): Board {
  // an item kept from an earlier read is not found stuck for the time its computer has been away
  const until = asOf(board, now)
  const items = board.items.map((item) => {
    const stall = stallOf(item, until(item.bot))
    if (!stall) return item.stalled === null ? item : { ...item, stalled: null }
    const nudge = nudges[itemKey(item)]
    // one sent before the answer, or before the wake-up it missed, was about something else
    const own = nudge && nudge.at > Math.max(item.activityAt, stall.at) ? nudge : null
    const away = awayOf(item.bot)
    // one that brought nothing on a quiet item is over after a while: nothing else would offer the next
    const over = stall.kind === 'quiet' && own && waitedSince(own.at, until(item.bot), away) >= UNREAD_AFTER
    const shown = over ? null : own
    const yours = isYours(stall, shown, unsent.has(itemKey(item)), until(item.bot), away)
    return {
      ...item,
      stalled: {
        ...stall,
        nudgedAt: shown?.at ?? null,
        autoNudged: shown?.auto === true,
        ...(yours ? { yours: true as const } : {})
      }
    }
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
    (now.question.decisions ?? []).map(({ question, replies, multi }) => ({
      several: multi === true,
      question: clean(plainText(String(question ?? ''))),
      replies: (replies ?? []).map((reply) => clean(plainText(String(reply.label ?? ''))))
    })),
    itemPrs(now).map((one) => ({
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
  item: Pick<BotItem, 'number' | 'bot' | 'prs' | 'questionId' | 'asks' | 'part'> | null,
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
      t().mergedBody(item.number, linked.url, answered?.answers[0], replaces, openAsksOf(item).map(clean)),
      environment
    )
    return { merged: true, told: true, at, pr: linked, answered }
  } catch (error) {
    return { merged: true, told: false, pr: linked, reason: error instanceof Error ? error.message : String(error) }
  }
}

/**
 * Nudges the bot of each answer with no reply for `AUTO_NUDGE_AFTER`, with the message the Nudge
 * button sends, once per answer: any nudge sent since the answer left, by hand or not, holds it. Time its computer
 * slept or was away is not counted. An
 * item the round of reads under way has not read is left alone: its bot may have replied since.
 * Returns the records of the nudges sent; one that fails to leave is logged, named to `onUnsent`, and tried on a later
 * read.
 */
export async function autoNudge(
  runner: Runner,
  board: Board,
  nudges: Nudges,
  now: number,
  where: (item: BotItem) => Promise<Environment>,
  log: (line: string) => void,
  onUnsent: (key: ItemKey) => void = () => undefined,
  awayOf: (bot: string) => readonly Away[] = () => []
): Promise<Nudges> {
  const due = board.items.filter((item) => {
    const answer = item.yourAnswer
    if (isOld(board, item.bot, now) || board.due?.includes(item.bot)) return false
    // one with questions left open still needs the person, so it is no stalled item, but its bot may not have read the rest
    const unread = item.stalled?.kind === 'no_reply' || (item.part !== null && answer?.noReply)
    if (!unread || !answer || waitedSince(answer.at, now, awayOf(item.bot)) < AUTO_NUDGE_AFTER) return false
    const last = nudges[itemKey(item)]
    return !last || last.at < answer.at
  })
  const sent: Nudges = {}
  for (const item of due) {
    try {
      await nudgeItem(runner, item, stallLabel({ kind: 'no_reply', at: item.yourAnswer!.at }, now), await where(item))
      sent[itemKey(item)] = { at: now, bot: item.bot, auto: true }
    } catch (error) {
      log(`automatic nudge of ${itemKey(item)} not sent: ${error instanceof Error ? error.message : String(error)}`)
      onUnsent(itemKey(item))
    }
  }
  return sent
}

/**
 * The silences told in a notification, by item key (bot and number): since when its bot was silent, and the bot. A
 * silence is told once: a nudge that brought nothing, a snooze that ended or a restart is no new one.
 */
export type Silences = Record<ItemKey, { since: number; bot: string }>

/** The silences the plugin's store holds, less any record not in the shape `recordOpen` writes or not kept by item key. */
export function silencesFrom(stored: unknown): Silences {
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return {}
  return Object.fromEntries(
    Object.entries(stored as Record<string, Partial<Silences[string]> | null>).filter(
      ([key, entry]) => isItemKey(key) && typeof entry?.since === 'number' && typeof entry.bot === 'string'
    )
  ) as Silences
}

/** Since when its bot is silent: since your answer, or the last thing on an item that missed its wake-up, whichever it missed. */
const silentSince = ({ stalled, activityAt }: BotItem) => (stalled!.kind === 'no_reply' ? stalled!.at : activityAt)

/** What a notification may name: the items that ask for you, less those set aside. */
export function waitingOnYou(board: Board, now: number): BotItem[] {
  return board.items.filter((item) => item.status === 'needs_you' && !isSnoozed(item, now))
}

/** The status bar item: counts you can read at a glance, coloured only when something waits. */
export function attentionLine(
  waiting: readonly BotItem[],
  unread: readonly string[] = [],
  /** How many of them have a pull request to merge. */
  ready = 0,
  /** How many of the others may yet have one, and whether bots not read may ask for more. */
  { checking = 0, unread: unchecked = 0, reading, away }: Unsettled = {}
): {
  text: string
  tone: 'neutral' | 'warning'
  tooltip: string
} {
  const bots = new Set(waiting.map((item) => item.bot)).size
  // a bot that could not be read may hold more: the count says it is a floor
  const partial = unread.length ? '+' : ''
  const merges = [
    ready ? t().toMerge(ready) : null,
    checking ? t().mayMerge(checking, ready > 0) : null,
    unchecked ? t().mergeUnread(unchecked) : null,
    reading ? t().merge.count.reading : null,
    // those of a computer that answers are named below
    away && !unread.length ? t().merge.count.away : null
  ].filter((part) => part !== null)
  const more = `${merges.map((part) => `, ${part}`).join('')}${unread.length ? `\n${t().unreadable(unread)}` : ''}`
  return {
    text: `Bots ${waiting.length}${partial}`,
    tone: waiting.length ? 'warning' : 'neutral',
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
  const [first] = items
  if (items.length === 1)
    return {
      title: (isSilent(first!) ? t().notifySilent : t().notifyOne)(first!.bot),
      body: `${first!.number} ${first!.title}`
    }
  const bots = [...new Set(items.map((item) => item.bot))]
  return { title: t().notifyMany(items.length), body: bots.join(', ') }
}

/** What a read changed, without the time it was made: a panel hears of a change, not of every read. */
const fingerprint = (board: Board) =>
  JSON.stringify([
    board.items,
    board.failures,
    board.unreached,
    board.reading,
    board.snoozedHere,
    board.groups,
    board.areas,
    board.colors,
    board.watchdogs,
    board.codeHealth,
    board.quality,
    board.closed,
    board.threads,
    board.sendings
  ])

/** Shows this plugin's panel: no host method does, so the CLI opens it by the key Orca gave the plugin. */
async function openPanel(runner: Runner): Promise<void> {
  const { plugins } = await cli<{ plugins?: { pluginKey?: unknown }[] }>(runner, onServer(['plugin', 'list'], null))
  const key = plugins?.map((plugin) => plugin.pluginKey).find((k) => typeof k === 'string' && k.endsWith('.bot-inbox'))
  if (typeof key === 'string')
    await runner([...onServer(['plugin', 'open', key, '--panel', 'bot-inbox'], null), '--json'])
}

const POLL_MS = 45_000
/** An agent's status moves in bursts: one read once the burst settles. */
const SETTLE_MS = 3_000
const FRESH_MS = 15_000
const SNOOZES_KEY = 'snoozes'
const ASKED_KEY = 'snoozedQuestions'
const ANSWERS_KEY = 'answers'
const NUDGES_KEY = 'nudges'
const MERGES_KEY = 'merges'
const SILENCES_KEY = 'silencesTold'
const COMMITS_KEY = 'askedCommits'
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
/** The same of another file: a page may be two and a half times as large. The panel waits longer (src/web/files-view.ts). */
const FILE_TIMEOUT_MS = 50_000

export default function activate(orca: OrcaWorkerApi): void {
  let latest: Board | null = null
  // as the CLI read it: a snooze removed must not keep the date it put on the item
  let latestRead: Board | null = null
  // when every bot was last tried: a board on its way does not count as fresh
  let readAt = -Infinity
  let shown = ''
  let known: Map<ItemKey, string> | null = null
  // the items of bots whose first read just came in: they were there before, and are no news
  const notNews: BotItem[] = []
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
  // what each item asked and its status when last read: a move of either may be about its pull requests
  const stood = new Map<ItemKey, string>()
  /** Has the pull requests of the items that moved read again, whatever their clock says. */
  function readMovedAgain(items: readonly BotItem[]): void {
    for (const item of items) {
      const stands = `${item.status} ${item.questionId}`
      if (stood.get(itemKey(item)) === stands) continue
      stood.set(itemKey(item), stands)
      qualityPrs(item, codeRepos).forEach(quality.readAgain)
    }
  }
  // the closed items tied to requests, as last read: the board shows them from the first read on
  let closed: ClosedItem[] = []
  const closedRead = cachedFor(CLOSED_EVERY_MS, () => loadClosed(orcaCli, reads.bots(), closed))
  // each machine's watchdog as last read, laptop first: never waited on, since a silent NAS takes seconds to fail
  let watchdogs: MachineWatchdog[] = []
  const watchdogReads = [laptopWatchdog, () => nasWatchdog((args) => run('ssh', args, undefined, NAS_TIMEOUT_MS))].map(
    (read) => cachedFor<MachineWatchdog>(WATCHDOGS_EVERY_MS, () => read())
  )
  const saved = savedBoard(orca.storage)

  async function answered(): Promise<Answered> {
    return answeredFrom(await orca.storage.get(ANSWERS_KEY).catch(() => null))
  }

  // those sent since the start: each left, whatever the store makes of it, and must not leave again
  let nudgedHere: Nudges = {}
  async function nudges(): Promise<Nudges> {
    return { ...nudgesFrom(await orca.storage.get(NUDGES_KEY).catch(() => null)), ...nudgedHere }
  }
  function keepNudges(sent: Nudges): Promise<void> {
    nudgedHere = { ...nudgedHere, ...sent }
    return keep(NUDGES_KEY, nudges, (kept) =>
      (latestRead?.items ?? []).reduce((stored, item) => {
        const entry = sent[itemKey(item)]
        return entry ? recordOpen(stored, latestRead, item.number, entry) : stored
      }, kept)
    )
  }
  /** The items whose automatic nudge did not leave, until it does. */
  const unreminded = new Set<ItemKey>()
  let nudging: Promise<unknown> = Promise.resolve()
  /** Nudges one after another, by hand or not: each knows of those before it, and none is sent twice. */
  function nudgeInTurn<T>(send: () => Promise<T>): Promise<T> {
    const next = nudging.then(send)
    nudging = next.catch(() => undefined)
    return next
  }

  // as the store holds them once it was read
  let silences: Silences | null = null
  /** Of the items with a silent bot, those whose silence was not told yet; none while the store can't be read. */
  async function takeUntold(items: readonly BotItem[]): Promise<BotItem[]> {
    try {
      silences ??= silencesFrom(await orca.storage.get(SILENCES_KEY))
    } catch (error) {
      orca.log(`silences told not read: ${reasonOf(error)}`)
      return []
    }
    const told = silences
    const untold = items.filter((item) => isSilent(item) && told[itemKey(item)]?.since !== silentSince(item))
    if (!untold.length) return []
    silences = untold.reduce(
      (kept, item) => recordOpen(kept, latestRead, item.number, { since: silentSince(item), bot: item.bot }),
      told
    )
    await orca.storage
      .set(SILENCES_KEY, silences)
      .catch((error: unknown) => orca.log(`silences told not stored: ${reasonOf(error)}`))
    return untold
  }

  async function merges(): Promise<Merges> {
    return mergesFrom(await orca.storage.get(MERGES_KEY).catch(() => null))
  }

  async function snoozes(): Promise<Snoozes> {
    return snoozesFrom(await orca.storage.get(SNOOZES_KEY).catch(() => null))
  }

  // as the store holds it once it was read; `commitsStored` is what was last written there
  let commits: AskedCommits | null = null
  let commitsStored = ''
  /**
   * The commit each question was asked about, with those first read now. None while the store can't be read: a later
   * commit is then not taken for the first.
   */
  async function askedCommits(board: Board): Promise<AskedCommits | null> {
    if (!commits)
      try {
        commits = askedCommitsFrom(await orca.storage.get(COMMITS_KEY))
        commitsStored = JSON.stringify(commits)
      } catch (error) {
        orca.log(`asked commits not read: ${reasonOf(error)}`)
        return null
      }
    commits = withCommits(commits, board, quality.readNow)
    const next = JSON.stringify(commits)
    if (next !== commitsStored)
      await orca.storage.set(COMMITS_KEY, commits).then(
        () => void (commitsStored = next),
        (error: unknown) => orca.log(`asked commits not stored: ${reasonOf(error)}`)
      )
    return commits
  }

  let keeping: Promise<unknown> = Promise.resolve()
  /** Runs a change to what is stored after the ones before it, so that none is made on what another replaces. */
  function inTurn<T>(change: () => Promise<T>): Promise<T> {
    const next = keeping.then(change)
    keeping = next.catch(() => undefined)
    return next
  }

  /** The board with its snoozes, less those a new question ended, which are dropped from the store. */
  const settleSnoozes = (raw: Board, now: number): Promise<Board> =>
    inTurn(async () => {
      const kept = await snoozes()
      let before: AskedAtSnooze
      try {
        before = askedFrom(await orca.storage.get(ASKED_KEY))
      } catch {
        // without what was asked then, no question can be told new: judged at the next read
        return withSnoozes(raw, kept, now)
      }
      const left = endedByQuestions(raw, kept, before, now)
      // the date goes first: a question left behind alone is dropped at the next read
      if (Object.keys(left.snoozes).length !== Object.keys(kept).length)
        await orca.storage.set(SNOOZES_KEY, left.snoozes).catch(log)
      if (JSON.stringify(left.asked) !== JSON.stringify(before))
        await orca.storage.set(ASKED_KEY, left.asked).catch(log)
      return withSnoozes(raw, left.snoozes, now, left.asked)
    })

  /**
   * Changes a store, read just before it is written, one change at a time: of two that land together both
   * are kept. What was sent or merged stays so when the store refuses, so that is only logged.
   */
  function keep<T extends Parameters<typeof orca.storage.set>[1]>(
    key: string,
    read: () => Promise<T>,
    change: (kept: T) => T
  ): Promise<void> {
    return inTurn(async () => orca.storage.set(key, change(await read()))).then(() => undefined, log)
  }

  const threads = threadStore(orca.storage)
  /** The threads once `make` changed them; none while the store can't be read, so every item stays in the list. */
  const threadsOrNone = (make: (threads: Thread[]) => Thread[]): Promise<Thread[]> =>
    threads(make).catch((error: unknown) => {
      orca.log(`threads not kept: ${error instanceof Error ? error.message : String(error)}`)
      return threads((held) => held).catch(() => [])
    })

  /**
   * Applies the snoozes to what was last read, updates the count, notifies what is new, and tells the panels of a
   * change: one at a time, so that an older board never lands on a newer one. Asks made while one waits share it.
   */
  function publish(): Promise<Board> {
    waitingToPublish ??= publishing.then(() => {
      waitingToPublish = null
      const next = publishRead(latestRead!)
      publishing = next.catch(() => undefined)
      return next
    })
    return waitingToPublish
  }
  // a round of reads ended since the last board was sent
  let roundEnded = false
  let publishing: Promise<unknown> = Promise.resolve()
  let waitingToPublish: Promise<Board> | null = null
  /** The same where nothing waits for the board; none before the first read. */
  const publishAgain = () => {
    if (latestRead) void publish().catch(log)
  }

  async function publishRead(raw: Board): Promise<Board> {
    const now = Date.now()
    const isFirst = known === null
    const before = new Map(notNews.splice(0).map((item) => [itemKey(item), item.bot] as const))
    if (before.size) known = new Map([...(known ?? []), ...before])
    // a merge is said until its item asks something new, and not again after
    const isPast = ([key, entry]: [string, Merges[string]]) =>
      raw.items.some(
        (item) => itemKey(item) === key && item.questionId !== null && !mergedWhileAsking(entry, item.questionId)
      )
    if (Object.entries(await merges()).some(isPast))
      await keep(MERGES_KEY, merges, (kept) => Object.fromEntries(Object.entries(kept).filter((one) => !isPast(one))))
    const items = raw.items.map((item) => withPrsRead(item, quality.lastRead))
    const mergedBoard = withMerges(await settleSnoozes({ ...raw, items }, now), await merges())
    const answeredBoard = withAnswers(mergedBoard, await answered(), now)
    // as read before the commits are looked at: one read since is not taken for one whose commit can't be told
    const read = qualityByItem(raw.items, codeRepos, quality.lastRead)
    const due = new Set(
      Object.values(read)
        .flat()
        .filter((one) => !quality.readNow(one))
        .map(prKey)
    )
    const asked = await askedCommits(raw)
    for (const item of raw.items) {
      const own = read[itemKey(item)]
      // a store that can't be read is asked again with the next board, a bot that can't be may stay away for days
      const awaited = (pr: PrRef) => !asked || !!raw.reading?.includes(item.bot) || due.has(prKey(pr))
      if (own) read[itemKey(item)] = withNewCommits(item, own, asked, awaited)
    }
    const board = {
      ...withStalls(answeredBoard, await nudges(), now, unreminded, reads.awayOf),
      areas,
      colors,
      watchdogs,
      codeHealth,
      quality: read,
      closed,
      // by the newest read, which may have come in since: an older one would reopen what closed after it
      threads: await threadsOrNone((held) => withItems(held, latestRead!.items, now)),
      sendings: notes.told()
    }
    latest = board
    const waiting = waitingOnYou(board, now)
    // the Inbox counts by the same rule, so the two agree
    const yours = board.items.filter((item) => needsYouNow(item, board))
    const ready = yours.filter((item) => readyOn(item, board).length).length
    const unread = [...unreadBots(board)]
    const failed = board.failures.map((failure) => failure.bot)
    await orca.host
      .call('statusBar.update', {
        id: STATUS_ITEM,
        ...attentionLine(yours, failed, ready, { ...unsettledOf(yours, board), ...unreadOf(board) })
      })
      .catch(() => undefined)
    // those of one round are told together, once it is over
    const told = roundEnded
    roundEnded = false
    // on items read a while ago it can't be told whether their bot is still silent
    const silent = await takeUntold(
      board.items.filter(
        (item) =>
          isSilent(item) &&
          !isSnoozed(item, now) &&
          !isOld(board, item.bot, now) &&
          (isFirst || before.has(itemKey(item)) || (told && !reads.isReading(item.server)))
      )
    )
    const note = notificationOf([
      ...arrivals(known, waiting),
      ...silent.filter((item) => !isFirst && !before.has(itemKey(item)))
    ])
    // a silence once counted stays so over a restart: what it was counted from is saved with it
    if (silent.length) save(true)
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
        publishAgain()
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
      const sent = await nudgeInTurn(async () => {
        const left = await autoNudge(
          orcaCli,
          board,
          await nudges(),
          Date.now(),
          async (item) => item.server,
          (line) => orca.log(line),
          (key) => unreminded.add(key),
          reads.awayOf
        )
        Object.keys(left).forEach((key) => unreminded.delete(key))
        if (Object.keys(left).length) await keepNudges(left)
        return left
      })
      if (!Object.keys(sent).length) return
    } finally {
      autoNudging = false
    }
    await publish().catch(log)
  }

  const reads = botReads(orcaCli, {
    avatars: botAvatars,
    // a read of the groups that fails keeps the last ones, so a moment's lock does not clear the filter
    groups: () =>
      storedGroups().then(
        (found) => (groups = found),
        () => groups
      ),
    async onRead(bot, items, first) {
      // asked before the items are shown, so an item just closed never reads as one that can't be read
      const pinned = await threadsOrNone((held) => held)
      const close = await closedSince(pinned, { bot: bot.name, items }, (one) =>
        readShow(orcaCli, one.number, bot.environment)
      )
      return () => {
        if (first) notNews.push(...items)
        void threadsOrNone(close)
      }
    },
    onChange() {
      latestRead = reads.board()
      readMovedAgain(latestRead.items)
      // what is ready to merge here does not wait for a computer that is slow to answer
      refreshQuality(latestRead.items)
      publishAgain()
    }
  })

  /** The board saved for the next start, one save at a time; `exact` with the times as they are now. */
  function save(exact = false): void {
    saving = saving
      .then(() => saved.save({ at: Date.now(), copies: reads.copies(), gaps: reads.gaps(), closed, watchdogs }, exact))
      .catch((error: unknown) => orca.log(`board not saved: ${reasonOf(error)}`))
  }
  let saving: Promise<void> = Promise.resolve()

  /** Reads the bots, each computer sharing the round it is in: two panels, or a request retried, start one. */
  async function read(): Promise<Board> {
    // hourly, a failed project within minutes, never waited on: the line says reading until the first read lands
    function refreshCodeHealth(): void {
      const reading = codeHealthRead
      void reading().then((found) => {
        if (reading !== codeHealthRead || JSON.stringify(found) === JSON.stringify(codeHealth)) return
        codeHealth = found
        publishAgain()
      })
    }

    // as the code health: never waited on, and the board is sent again once they change
    function refreshClosed(): void {
      void closedRead().then(
        (found) => {
          if (JSON.stringify(found) === JSON.stringify(closed)) return
          closed = found
          publishAgain()
          // a failed read keeps the last closed items; the bots' own read speaks for the status bar
        },
        (error: unknown) => orca.log(`closed items not read: ${reasonOf(error)}`)
      )
    }

    function refreshWatchdogs(): void {
      const found = watchdogReads.map((one) => one())
      for (const one of found)
        void one.then((watchdog) => {
          if (watchdogs.includes(watchdog)) return
          const others = watchdogs.filter(({ machine }) => machine !== watchdog.machine)
          watchdogs = watchdog.machine === 'laptop' ? [watchdog, ...others] : [...others, watchdog]
          publishAgain()
        })
    }

    refreshWatchdogs()
    refreshCodeHealth()
    try {
      await reads.read()
    } finally {
      // a slow server goes on by itself: each bot read there shows at once, and is saved in the end
      void reads.rest().then(() => {
        save()
        roundEnded = true
        publishAgain()
      }, log)
    }
    readAt = Date.now()
    latestRead = reads.board()
    refreshClosed()
    roundEnded = true
    const board = await publish()
    save()
    return board
  }

  /** Shows the board saved before the worker last stopped, until the bots are read. */
  async function restore(): Promise<void> {
    const before = await saved.load()
    if (!before?.copies.length) return
    try {
      closed = before.closed
      watchdogs = before.watchdogs
      await reads.restore(before.copies, before.at, before.gaps)
      latestRead = reads.board()
      await publish()
    } catch (error) {
      // what can't be shown is dropped whole, as if nothing was saved
      closed = []
      watchdogs = []
      latest = latestRead = null
      await reads.restore([], null)
      throw error
    }
  }

  // which server an item or chat lives on comes with it, or from the last read: a worker started fresh reads first
  const where = async (key: Parameters<typeof environmentOf>[1]) =>
    environmentOf(key.server === undefined ? (latestRead ?? (await read())) : null, key)

  // as the code health: never waited on. A card open now is told at once, the list as its reads come in
  function refreshQuality(items: readonly BotItem[], unfolded = false): void {
    const toRead = (item: BotItem) => qualityPrs(item, codeRepos)
    // whether these can be merged is asked for in the panel: until they are read, their number is not known
    const first = items.flatMap((item) => {
      const called = new Set(saidReadyPrs(item).map(prKey))
      return toRead(item).filter((pr) => called.has(prKey(pr)))
    })
    void quality.refresh(items.flatMap(toRead), { unfolded, first }).then(
      (changed) => {
        if (!changed || !latestRead) return
        if (unfolded) publishAgain()
        else publishSoon()
      },
      (error: unknown) =>
        orca.log(`pull request quality not read: ${error instanceof Error ? error.message : String(error)}`)
    )
  }

  /** An item as its bot's computer gives it now, whatever the board holds; null once it is closed. */
  async function itemNow({ number, bot, server }: Pick<BotItem, 'number' | 'bot' | 'server'>): Promise<BotItem | null> {
    const { item } = await readShow(orcaCli, number, server)
    const now = toBotItem(bot, withFilesNamed(item ?? {}) as Parameters<typeof toBotItem>[1])
    return now && { ...now, server }
  }

  const log = (error: unknown) => {
    const reason = error instanceof Error ? error.message : String(error)
    orca.log(`read failed: ${reason}`)
    void orca.host.call('statusBar.update', { id: STATUS_ITEM, ...failedLine(reason) }).catch(() => undefined)
  }
  // the Language setting picks the strings the worker writes (status bar, notifications,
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
  const settingsRead = applySettings().then(() =>
    // without what was saved, the panel waits for the bots, as on a first start
    restore().catch((error: unknown) => orca.log(`saved board not shown: ${reasonOf(error)}`))
  )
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

  const ssh = (timeoutMs: number) => (args: string[]) => runForBytes('ssh', args, undefined, timeoutMs)
  const attachments = itemAttachments(orcaCli, {
    picture: pictureReader({ ssh: ssh(PICTURE_TIMEOUT_MS) }),
    file: fileReader({ ssh: ssh(FILE_TIMEOUT_MS) })
  })
  orca.commands.register('bot-inbox.open', () => openPanel(orcaCli))
  orca.panels.handle('board.load', async () => {
    await settingsRead
    if (latest && Date.now() - readAt < FRESH_MS) return latest
    const next = read()
    if (!latest || !reads.isRestored()) return next
    // the saved board shows at once, and says so: each bot's items replace it as they are read
    next.catch(log)
    return latest
  })
  orca.panels.handle('board.latest', async () => {
    await settingsRead
    return latest ?? read()
  })
  async function answerFrom(
    { number, answers, bot, server, asked, notes: marked }: PluginRequests['item.answer']['input'],
    leaveBy: number
  ): Promise<PluginRequests['item.answer']['output']> {
    const sent = await answered()
    const environment = await where({ bot, server, number })
    const question = { id: asked ?? '', text: answers[0]?.question ?? '' }
    const marks = marked?.length
      ? await notes.withAnswer({
          id: randomUUID(),
          number,
          bot: bot ?? '',
          server: environment,
          question,
          notes: marked
        })
      : null
    // anything the bot writes on the item from the moment the answer leaves is its reply
    const at = Date.now()
    const result = await answerItem(
      orcaCli,
      number,
      answers,
      // an answer sent without its bot matches no earlier answer
      (bot ? sent[itemKey({ bot, number })] : undefined) ?? null,
      environment,
      asked,
      bot,
      marks?.notes.length ? marks : null,
      leaveBy
    ).catch(async (error: unknown) => {
      await marks?.end('unknown')
      // the card knows that its notes are in doubt before it hears that the answer failed
      if (marks?.notes.length && latestRead) await publish().catch(log)
      throw error
    })
    if (!result.sent) return result
    await marks?.end('sent')
    if (result.question) {
      const { question, bot: itemBot, answers: replies, open } = result
      const entry = { question, at, bot: itemBot, answers: replies, ...(open?.length ? { open } : {}) }
      await keep(ANSWERS_KEY, answered, (kept) => recordOpen(kept, latestRead, number, entry))
      if (latestRead) await publish()
    }
    // the bot picks it up within seconds: read again soon so the card leaves Needs you
    setTimeout(() => void read().catch(log), SETTLE_MS)
    return { sent: true, ...(marks ? { notes: marks.told() } : {}) }
  }
  // one answer at a time for an item: a panel that closed while its answer left may send it again on its return
  const answersLeaving = new Map<string, Promise<unknown>>()
  const leavingKey = ({ bot, number }: { bot?: string; number: number }) => `${bot ?? ''}#${number}`
  /** The item whose merge is being made: nothing holds it any more. */
  let mergeMade: string | null = null
  /** What is sent on an item leaves after what was sent on it before. */
  function inItsTurn<T>(key: string, send: () => Promise<T>): Promise<T> {
    const next = (answersLeaving.get(key) ?? Promise.resolve()).then(send)
    const settled = next
      .catch(() => undefined)
      .then(() => {
        if (answersLeaving.get(key) === settled) answersLeaving.delete(key)
      })
    answersLeaving.set(key, settled)
    return next
  }
  orca.panels.handle('item.answer', async (request) => {
    const key = leavingKey(request)
    // a page opened since the confirm does not know of the merge: its bot is to hear one thing
    if (key === mergeMade) return { sent: false, reason: t().merge.stillMerging }
    const leaveBy = performance.now() + ANSWER_LEAVES_MS
    // what leaves before it may take longer than the panel waits: it is given up then, and does not leave in its turn
    return new Promise((resolve, reject) => {
      const late = { sent: false as const, reason: answerLate(request.bot) }
      let isLate = false
      const wait = setTimeout(() => {
        isLate = true
        resolve(late)
      }, ANSWER_LEAVES_MS)
      inItsTurn(key, async () => {
        clearTimeout(wait)
        return isLate ? late : answerFrom(request, leaveBy)
      }).then(resolve, reject)
    })
  })
  const notes = noteSender({
    store: orca.storage,
    undoMs: UNDO_MS,
    inTurn: (item, run) => inItsTurn(leavingKey(item), run),
    blocked: (item) => (leavingKey(item) === mergeMade ? t().merge.stillMerging : null),
    async prepare(sending, given) {
      const { number, bot, server = null } = sending
      const mailOf = async (raw: RawShow) =>
        noteMail(raw, sending, given, (await answered())[itemKey(sending)] ?? null, Date.now())
      let mail: Awaited<ReturnType<typeof mailOf>>
      try {
        const read = await readFirst(orcaCli, number, server)
        mail = await mailOf(read.first)
        // what is refused needs no history; the rest is said of the item as its last page has it
        if (!('refused' in mail)) mail = await mailOf(await read.whole())
      } catch (error) {
        const reason = reasonOf(error)
        return {
          refused: error instanceof HistoryCut ? t().notSentUnread(bot, reason) : t().notSentTo(bot, server, reason)
        }
      }
      return 'refused' in mail ? mail : { send: () => mailBot(orcaCli, sending, mail.subject, mail.body, server) }
    },
    changed: publishAgain,
    log: (line) => orca.log(line)
  })
  void settingsRead.then(() => notes.start()).catch(log)
  orca.panels.handle('item.notes', async (request) => notes.press({ ...request, server: await where(request) }))
  orca.panels.handle('item.notes.undo', ({ id }) => notes.undo(id))
  orca.panels.handle('item.notes.arrived', ({ id }) => notes.arrived(id))
  orca.panels.handle('item.nudge', ({ number, bot }) => {
    const shown = latest?.items.find((row) => row.number === number && row.bot === bot)?.stalled?.nudgedAt ?? null
    return nudgeInTurn(() => nudgeFrom(number, bot, shown))
  })
  /** `shown`: when its bot was last nudged as the press was made; one that left since holds it. */
  async function nudgeFrom(number: number, bot: string, shown: number | null) {
    const at = Date.now()
    let item = latest?.items.find((row) => row.number === number && row.bot === bot) ?? null
    // items read a while ago are not enough to nudge on: this one is read again first
    if (item && isOld(latest!, bot, at)) {
      const { server } = item
      try {
        const now = await itemNow(item)
        const alone = { ...latest!, items: now ? [now] : [], readAt: {} }
        item =
          withStalls(withAnswers(alone, await answered(), at), await nudges(), at, unreminded, reads.awayOf).items[0] ??
          null
      } catch (error) {
        return { sent: false, reason: t().notSentTo(bot, server, reasonOf(error)) }
      }
    } else if (item)
      item = withStalls({ ...latest!, items: [item] }, await nudges(), at, unreminded, reads.awayOf).items[0]!
    if (!item?.stalled) return { sent: false, reason: t().noLongerStalled }
    const { nudgedAt, autoNudged } = item.stalled
    if (nudgedAt !== null && (nudgedAt !== shown || !(autoNudged || isSilent(item))))
      return { sent: false, reason: t().alreadyNudged(clock(nudgedAt, at)) }
    await nudgeItem(orcaCli, item, stallLabel(item.stalled, at), item.server)
    await keepNudges({ [itemKey(item)]: { at, bot } })
    if (latestRead) await publish()
    return { sent: true }
  }
  // one merge at a time: the second of two merged together knows of the first, and both are kept
  let merging: Promise<unknown> = Promise.resolve()
  async function mergeFrom({ number, bot, server, asked, repo, pr, head, base }: MergeRequest, pressedAt: number) {
    const environment = await where({ bot, server, number })
    const shown = latestRead?.items.find((row) => row.number === number && row.bot === bot) ?? null
    let item = shown
    /** Why the commit to merge is not one the item's question was asked about, or null. */
    const otherCommit = (asking: BotItem): string | null => {
      const about = askedCommit(commits, asking, { repo, number: pr })
      return about === head ? null : t().merge.notReady[about === undefined ? 'unread' : 'commits']
    }
    /** Reads the item again, for its bot's word of now: why its merge is not to be made, or null. `last`: it is made next. */
    const holds = async (last = false): Promise<string | null> => {
      try {
        // notes an earlier run left waiting hold the merge too
        await notes.ready()
        const now = await itemNow({ number, bot, server: environment })
        const alone = { ...latestRead!, items: now ? [now] : [] }
        const [asking] = withAnswers(alone, await answered(), Date.now()).items
        const reason = notes.leftSince({ bot, number }, pressedAt)
          ? t().merge.notesFirst(bot)
          : answersLeaving.has(leavingKey({ bot, number })) ||
              (asking && (asking.answeredAt !== null || isWordOver(asking, { repo, number: pr })))
            ? t().merge.answeredFirst(bot)
            : !asking || !saidReadyPrs(asking).some((one) => prKey(one) === prKey({ repo, number: pr }))
              ? t().merge.notSaidReady(bot)
              : asking.questionId !== asked
                ? t().merge.askedSince(bot)
                : otherCommit(asking)
        if (reason === null) {
          item = asking!
          // in the same step as the look at what leaves: a reply either holds the merge or is refused
          if (last) mergeMade = leavingKey({ bot, number })
        }
        // the card is to say so too
        else void read().catch(log)
        return reason
      } catch (error) {
        return t().merge.notMergedAway(environment, reasonOf(error))
      }
    }
    // before GitHub is asked anything, and again right before the merge: GitHub may take seconds, and a hold counts
    // until then
    const held = shown && (await holds())
    if (held) return { merged: false as const, reason: held }
    const key = itemKey({ bot, number })
    const before = (await merges())[key]
    let asksNow: string | null = null
    const mergedBefore = new Set(before && item && mergedWhileAsking(before, item.questionId) ? before.prs : [])
    const result = await mergeAndTell(
      (linked) => mergePr(gh, { repo: linked.repo, number: linked.number, head, base }, () => holds(true)),
      orcaCli,
      item,
      { repo, number: pr },
      environment,
      (other) => {
        const last = quality.lastRead(other)
        return mergedBefore.has(prRef(other)) ? 'merged' : typeof last === 'string' ? last : 'open'
      },
      async () => (await answered())[key] ?? null,
      (question) => (asksNow = question)
    )
    if (!result.merged) {
      // the card has what the pull request is now before it hears of the refusal
      if (item) {
        quality.readAgain({ repo, number: pr })
        const now = qualityPrs(item, codeRepos).filter((one) => prKey(one) === prKey({ repo, number: pr }))
        await quality.refresh(now, { unfolded: true })
        if (latestRead) await publish()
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
      const entry: Answered[string] = { ...result.answered, at: result.at, bot, merged: true }
      await keep(ANSWERS_KEY, answered, (kept) => recordOpen(kept, latestRead, number, entry))
    }
    // the card says so before the bots are read again
    if (latestRead) await publish()
    // merged, the pull request leaves the card's merge offers: it and the items are read again now
    quality.readAgain({ repo, number: pr })
    void read().catch(log)
    return result.told
      ? { merged: true as const, told: true, answered: result.answered !== null }
      : { merged: true as const, told: false, answered: false, reason: result.reason }
  }
  orca.panels.handle('pr.merge', (request) => {
    const pressedAt = Date.now()
    const next = merging.then(() => mergeFrom(request, pressedAt)).finally(() => (mergeMade = null))
    merging = next.catch(() => undefined)
    return next
  })
  orca.panels.handle('item.snooze', async ({ number, bot, until, asked: about }) => {
    const key = itemKey({ bot, number })
    /** The item asks something the person did not have on screen: that must not be set aside. */
    const asksElse = () => {
      const question = latest?.items.find((item) => itemKey(item) === key)?.questionId ?? null
      return until !== null && about !== undefined && question !== null && question !== about
    }
    // a card may know of a question before the list does
    if (asksElse()) await read()
    if (asksElse()) throw new Error(t().notSnoozedAsksElse(bot))
    const now = Date.now()
    // as the panel shows it: a question that came since is a new one
    const shownAs = latest?.items.find((item) => itemKey(item) === key)
    const listed = latestRead?.items.find((item) => itemKey(item) === key)
    await inTurn(async () => {
      // ended snoozes, and any kept by number alone, are dropped as the next one is written, so the store never grows
      const kept = Object.fromEntries(Object.entries(await snoozes()).filter(([, end]) => end > now))
      const { [key]: _, ...asked } = askedFrom(await orca.storage.get(ASKED_KEY))
      if (until === null || until <= now) {
        delete kept[key]
        // brought back by hand, it is no news: only a snooze reaching its day, or a new question, notifies
        known?.set(key, bot)
        if (shownAs) await takeUntold([shownAs])
      } else {
        kept[key] = until
        known?.delete(key)
        if (shownAs) asked[key] = { until: snoozeEnd(listed ?? shownAs, until), question: askedNow(shownAs) }
      }
      await orca.storage.set(ASKED_KEY, asked)
      await orca.storage.set(SNOOZES_KEY, kept)
    })
    return latestRead ? publish() : read()
  })
  orca.panels.handle('thread.change', async (change) => {
    const { items } = latestRead ?? (await read())
    await threads((held) => changeThreads(held, change, items, Date.now(), randomUUID()))
    return publish()
  })
  orca.panels.handle('item.show', async ({ number, bot, server }) => {
    const environment = await where({ bot, server, number })
    // an unfolded card is where a merge is weighed: its pull requests are read now, not on the clock
    refreshQuality(latestRead?.items.filter((item) => item.number === number && (!bot || item.bot === bot)) ?? [], true)
    return attachments.show(number, environment)
  })
  orca.panels.handle('item.picture', async ({ number, bot, server, id, part }) =>
    attachments.picture(number, id, part, await where({ bot, server, number }))
  )
  orca.panels.handle('item.file', async ({ number, bot, server, id, part }) =>
    attachments.file(number, id, part, await where({ bot, server, number }))
  )
  orca.panels.handle('chat.open', async ({ chatId, bot, server }) =>
    openChat(
      orcaCli,
      (workspaceId) => orca.host.call('workspace.open', { workspaceId }),
      { chatId, bot },
      groups,
      await where({ bot, server, chatId }),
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
