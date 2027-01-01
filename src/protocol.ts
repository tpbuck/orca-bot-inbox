// The panel <-> worker contract, declared once: src/panel.tsx and src/worker.ts both read it.
import type { Brief } from './brief'
import type { Hue } from './topic'
import type { QuestionFile } from './files'
import type { Note } from './notes'
import type { Picture, PicturePart } from './pictures'
import type { QuestionParts } from './question-parts'

export type ItemStatus = 'needs_you' | 'in_progress' | 'waiting' | 'planned'

/** One open item of one bot, reduced to what the item itself already shows. */
export type BotItem = {
  bot: string
  /** The paired Orca server the item lives on, as the CLI takes it; null for this computer. Sent back with every request. */
  server: string | null
  number: number
  status: ItemStatus
  title: string
  /** The question the bot asked, when it asked one: the first, when it asks several. */
  question: string | null
  /** How many more questions it asks after that one. */
  moreQuestions: number
  /** The questions as an answer names them, when it asks several; empty for one alone. */
  asks: string[]
  /**
   * Set while some of its questions were answered from this panel and others not: it still needs the person, and
   * `question` and `moreQuestions` are those left. The worker sets it.
   */
  part: { answered: number; of: number; open: string[] } | null
  /** The questions the person had left open when they answered the others, and its bot no longer asks. The worker sets it. */
  noLongerAsked: string[]
  /** How many pictures the bot attached to its question; one it posts in a comment of its own is not in Orca's list. */
  pictures: number
  /** What the item waits on, when it waits. */
  waitsOn: string | null
  /** The event of the question the bot asks now: an answer is tied to it, a new question is not. */
  questionId: string | null
  /** The question's words and replies as a short hash: the same when it is posted again. The worker sets it. */
  questionHash: string | null
  /** The reply the bot recommends when it asks one question: what the row offers in one gesture. */
  quickReply: { question: string; label: string } | null
  /** When an answer to that question left this panel, while the bot has not taken it yet. */
  answeredAt: number | null
  /** The person's last answer from this panel, kept by the panel while the item stays open. */
  yourAnswer: YourAnswer | null
  createdAt: number
  /** When anything last happened on the item: what the list sorts and groups by. */
  activityAt: number
  /** How far the ask reaches, from its decision brief's "Scope:" line, when it has one. */
  scope: string | null
  /** What Orca records of the work behind the item, which its stage badge is worked out from. */
  progress: Progress
  /** The chat the item belongs to, whose workspace a press opens. */
  chatId: string | null
  /** The bot group whose room the item was raised in, by id; null for one of the bot's own chats. */
  groupId: string | null
  /** The pull requests the bot linked to the item, as Orca last checked them. */
  prs: LinkedPr[]
  /** The pull requests merged from this panel while the bot asked what it asks now, as `owner/repo#12`. */
  merged: string[]
  /**
   * The pull requests its bot says can be merged now, as `owner/repo#12`, from the lines of the question it asks
   * now (src/ready-lines.ts). Its word alone: src/merge.ts says which are ready.
   */
  saidReady: string[]
  /**
   * Of an item that asks several questions, the one each of `saidReady` is about, by `prKey`: that under whose heading
   * its line stands. One whose line stands elsewhere, at the end of the comment or in several places, is left out.
   */
  readyFor: Record<string, string>
  /** Set aside until then, in Orca or in this panel; null when it is not. */
  snoozedUntil: number | null
  /** Why the item looks stuck, by the rules of src/stall.ts; null while its work moves. */
  stalled: Stalled | null
  /** Orca's id for the item, the same on every computer: what a "Part of request:" line names. */
  uid: string | null
  /**
   * Set when the item is a request: the word of its description's "Request stage:" line, as written,
   * and the steps of its description's checklist.
   */
  request: { stage: string; steps: ChecklistSteps } | null
  /** The request the item's description says it is part of. */
  partOf: PartOf | null
}

/** A request's checklist: its `- [ ]`, `- [~]` and `- [x]` lines, and how many of them are ticked. */
export type ChecklistSteps = { done: number; total: number }

/** A "Part of request: <title> (<uid>)" line: the uid matches, the title is for people. */
export type PartOf = { uid: string; title: string }

/** A closed item that is a request or part of one, kept so a request can show its done items and its release. */
export type ClosedItem = Pick<BotItem, 'bot' | 'number' | 'title' | 'activityAt' | 'request' | 'partOf'> & {
  uid: string
  status: 'done' | 'canceled'
  closedAt: number
}

/** An item of a thread, as the thread itself remembers it: Orca stops listing an item once it closes. */
export type ThreadItem = {
  bot: string
  number: number
  /** Null for an item Orca gave none. */
  uid: string | null
  /** The bot's own title, as last read. */
  title: string
  /** When it joined the thread: an item its bot opens later may be news for the thread. */
  addedAt: number
  /** Set only once Orca said the item is closed: an item that is merely not listed is not. */
  closed: { status: 'done' | 'canceled'; at: number } | null
}

/** A pinned thread: the items of one piece of work, in the order they joined. */
export type Thread = {
  id: string
  /** The name the person gave the card, kept here only; null while it goes by its first item's title. */
  name: string | null
  items: ThreadItem[]
  /** Items the person took out or left out, by item key: they neither join by themselves nor show as new. */
  out: string[]
}

/** What the person does to the threads from the panel. */
export type ThreadChange =
  /** Starts a thread with the item, in the place of the thread `replace` names when Focus is full. */
  | { do: 'pin'; bot: string; number: number; replace?: string }
  /** Unpins the thread, or clears it once it is done. */
  | { do: 'unpin'; thread: string }
  | { do: 'add' | 'take_out' | 'leave_out'; thread: string; bot: string; number: number }
  /** Null, or a name left empty, goes back to the first item's title. */
  | { do: 'rename'; thread: string; name: string | null }

/** Which rule found the item stuck, and the time the rule names. */
export type Stall =
  /** Waiting, and the time its linked wait or automation was due passed with nothing on the item since. */
  | { kind: 'missed_wake'; at: number }
  /** In progress with no worker running, and nothing on the item since `at`. */
  | { kind: 'quiet'; at: number }
  /** Your answer from this panel, sent at `at`, has had no reply. */
  | { kind: 'no_reply'; at: number }

export type Stalled = Stall & {
  /** When you last nudged its bot from this panel, while the bot has done nothing since. */
  nudgedAt: number | null
  /** That nudge was sent by the panel itself, for an answer with no reply. */
  autoNudged: boolean
  /** Its bot stays silent (`isYours` in src/stall.ts): the item waits on the person, to nudge it. Left out when it does not. */
  yours?: true
}

/**
 * An answer sent from this panel. Orca lets only bots write on an item, so the panel keeps it: no
 * one else sees it on the item, and the bot's reply is the only trace there.
 */
export type YourAnswer = {
  at: number
  /** The event of the question it was given to. */
  asked: string
  answers: { question: string; reply: string }[]
  /** Answered long enough ago, and the bot has written nothing on the item since. */
  noReply: boolean
  /** A merge made from this panel gave it, which no other answer can take back. */
  merged?: true
}

/** A pull request linked to an item; Orca fills its state when it has checked it, else only the ref. */
export type LinkedPr = {
  repo: string
  number: number
  url: string
  title: string | null
  state: 'open' | 'draft' | 'merged' | 'closed' | null
  checks: 'success' | 'failure' | 'pending' | null
}

/** The links of an item that tell how far its work went. */
export type Progress = {
  /** The linked pull requests whose state Orca checked, the linked workers' own included, once each. */
  prs: PrProgress[]
  /** A linked worker is running now. */
  workerRunning: boolean
  /** The item links a published page: a claude.ai artifact or another web page. */
  pageLinked: boolean
  /** When each active linked wait or automation is due to wake the bot, as Orca reckons it. */
  wakesAt: number[]
}

export type PrProgress = {
  /** Which pull request it is, when its link names one. */
  link?: { repo: string; number: number }
  state: 'open' | 'draft' | 'merged' | 'closed'
  /** `neutral` when the pull request has no checks; null when Orca does not know yet. */
  checks: 'success' | 'failure' | 'pending' | 'neutral' | null
  /** A reviewer asked for changes. */
  changesRequested: boolean
}

/**
 * One item to unfold, optionally with its description or history folds open. Its bot tells it from the
 * item of the same number on another computer; without it, the number is this computer's item.
 */
export type FocusRequest = { number: number; bot?: string; open?: ('detail' | 'history')[]; unfold?: boolean }

export type ItemDetail = {
  /** The event of the question these decisions are: what an answer to them is for. */
  questionId: string | null
  /**
   * What the bot asks, at most five, each with the replies it offers (the recommended one marked); `several`
   * when more than one of them may be the answer.
   */
  decisions: { question: string; replies: { label: string; recommended: boolean }[]; several?: true }[]
  /** Questions past the fifth, left to the chat. */
  moreDecisions: number
  /** The text that explains the ask: the question's own prose, else the bot's latest comment. Markdown. */
  explanation: string | null
  /** The item's description, Markdown as the bot wrote it. */
  description: string | null
  /** The activity, newest first, without what the explanation already shows. */
  history: { at: number; who: 'owner' | 'bot'; text: string }[]
  /** The explanation read as a decision brief, when it has the four sections; else null. */
  brief: Brief | null
  /** The explanation read question by question, when each has a "Question N" heading of its own; else null. */
  parts: QuestionParts | null
  /** The pictures of the question asked now, without their content: each is read once its card is open. */
  pictures: Picture[]
  /**
   * The files that are no pictures: those of the question asked now, or of the last one, that open here, each read when
   * it is opened, the others its text names, by name, and the paired server they are on; null for this computer.
   */
  files: { attached: QuestionFile[]; names: string[]; on: string | null }
  /** The pull requests its question calls ready to merge on a line that does not count, and why (src/ready-lines.ts). */
  uncounted: { number: number; why: 'place' | 'form' }[]
}

/** Notes a person sends by themselves. `id` is one press: sent twice, it is still one. */
export type NoteRequest = ItemAt & {
  /** Of this press: the same one again is not taken twice, so a new press has a new id. */
  id: string
  question: Note['question']
  notes: Note[]
  /** The person sends those again of which it is not known whether they arrived. */
  again?: boolean
}
/** A note that was not sent, and why. */
export type NoteStayed = { id: string; reason: string }
export type NotesPressed = { taken: true; leavesAt: number; stayed: NoteStayed[] } | { taken: false; reason: string }
/** The ids of the notes that went in the mail of an answer, and those that stay to be sent. */
export type NotesWithAnswer = { went: string[]; stayed: NoteStayed[] }

/** A computer whose factory watchdog writes a status file: this laptop, or the NAS (read over ssh). */
export type Machine = 'laptop' | 'nas'

/** A coding agent the watchdog found stuck, as its status file lists it. */
export type MachineStall = {
  session: string
  /** `tool_call`, `idle` or `stalled`; a kind added later is kept as written. */
  kind: string
  /** When the stall began; null when the file gives no time the panel can read. */
  since: number | null
  /** The watchdog's own sentence on it, up to about 250 characters. */
  detail: string
  repo: string
  branch: string
}

/** What one machine's watchdog status file said, or why it could not be read. */
export type MachineWatchdog =
  | {
      machine: Machine
      state: 'reporting'
      /** When the watchdog wrote the file. */
      checkedAt: number
      /** When the watchdog last ran: the NAS's file says so, null when it never ran or on the laptop. */
      lastRunAt: number | null
      stalls: MachineStall[]
      /** The watchdog's own sentence on what went wrong, when it wrote one. */
      error: string | null
    }
  /** No status file: the watchdog is not reporting. */
  | { machine: Machine; state: 'missing' }
  | { machine: Machine; state: 'failed'; reason: string }

/** One count of a project's quality-baseline.json (lower is better), with how it moved in 30 days. */
export type CodeMetric = {
  /** As the baseline names it: `design:errors`, `smell:long-function`. */
  key: string
  value: number
  /** Now less 30 days ago; null for a count the baseline did not hold then. */
  change: number | null
  /** The commits to the baseline on main in those 30 days that raised it, oldest first. */
  rises: { by: number; title: string; url: string }[]
}

/** One project's code health, as read with `gh api`, or why it could not be. */
export type CodeHealth = { name: string; repo: string } & (
  | {
      state: 'read'
      metrics: CodeMetric[]
      /** The last commit to docs/architecture/CURRENT.md, the written standards; null when there is none. */
      reviewedAt: number | null
      /** The repo has a factory-quality workflow on GitHub. */
      hasWorkflow: boolean
      /** The Repos with no GitHub check setting lists it: having no workflow is on purpose. */
      noCheckByDesign: boolean
      /** The latest factory-quality run on a pull request into main that checked anything; null when none ran. */
      heartbeat: number | null
    }
  /** No quality-baseline.json on main. */
  | { state: 'missing' }
  /** Not read yet since the worker started or the setting changed. */
  | { state: 'reading' }
  | { state: 'failed'; reason: string }
)

/** One count of a pull request's factory-quality run: the base's count, the head's, and whether it rose. */
export type QualityMetric = {
  /** As the baseline names it: `design:errors`, `smell:long-function`. */
  key: string
  /** Null when the baseline does not hold the count. */
  base: number | null
  /** Null when the check could not measure it (the check fails then). */
  current: number | null
  /** The current count is above the base's. */
  worse: boolean
}

/** One check GitHub runs on a pull request's head, by name, as `gh pr view` lists it. */
export type PrCheck = { name: string; state: 'pass' | 'fail' | 'running' | 'skipped' | 'cancelled' }

/** What GitHub says of merging a pull request, from the same read as its checks. */
export type MergeFacts = {
  /** The branch it merges into. */
  base: string
  /** The commit its head points at. */
  head: string
  /** `UNKNOWN` while GitHub has not yet worked it out. */
  mergeable: 'MERGEABLE' | 'CONFLICTING' | 'UNKNOWN'
  /** A review asks for changes. */
  changesRequested: boolean
}

/** A pull request as the person saw it when they pressed Merge: its last commit, and the branch it goes into. */
export type SeenPr = Pick<MergeFacts, 'head' | 'base'>
/** The merge of a linked pull request, as confirmed on its item's card; `asked` is the question it was pressed on. */
export type MergeRequest = ItemAt & { asked: string | null; repo: string; pr: number } & SeenPr
/**
 * An item, as a request names it. `server` is the item's own: with it, nothing the panel sends can reach the item of
 * the same number on another computer. Without it, the board says where the bot lives, and what it can't say is refused.
 */
export type ItemAt = { number: number; bot: string; server?: string | null }
export type MergeOutcome =
  | { merged: true; told: boolean; answered: boolean; reason?: string }
  | { merged: false; reason: string; changed?: true }

/**
 * What a linked, open pull request's factory-quality run says of its head, or why it says nothing.
 * `checks` names the head's checks and `merge` what GitHub says of merging it, from the same read;
 * both absent when the pull request could not be read.
 */
export type PrQuality = {
  repo: string
  number: number
  checks?: PrCheck[]
  merge?: MergeFacts
  /** Its repo is not one of the Code health repos setting: read for its merge alone, with no quality to show. */
  mergeOnly?: true
  /**
   * GitHub is still working out whether it can be merged, and is asked again within seconds; or it was not read yet
   * since its bot called it ready.
   */
  checking?: true
  /** Its last commit is not the one its bot called ready. */
  newCommits?: true
  /** The commit its bot called ready is not known, and no read under way will tell. */
  unsure?: true
} & (
  | { state: 'measured'; head: string; metrics: QualityMetric[] }
  /** A draft runs no check. */
  | { state: 'draft' }
  /** The run for its head is queued or under way. */
  | { state: 'running' }
  /** No factory-quality workflow in its repo, no run for its head, or one that stopped, was cancelled or skipped before it measured anything. */
  | { state: 'none' }
  /** Not read yet since it was linked or the worker started. */
  | { state: 'reading' }
  /** The pull request could not be read, or only its quality: `checks` and `merge` are there when it was. */
  | { state: 'failed'; reason: string }
)

/** A bot group, as Orca's Bots sidebar lists it: its name and its members, by bot name, in order. */
export type BotGroup = { id: string; name: string; members: string[] }

export type Board = {
  items: BotItem[]
  /** The recently closed items that are requests or part of one, as last read (every few minutes). */
  closed: ClosedItem[]
  /** Bots whose items could not be read, or not all of them, with why. */
  failures: { bot: string; reason: string }[]
  /**
   * The computers with bots that can't be read, a second try having failed too, each once: its paired server's name (null for this
   * computer), those bots, whether they are all it has, when the oldest of their items were read (null
   * when never), and the first bot's reason. The board keeps their items as last read, and `failures` names them too.
   */
  unreached: { server: string | null; bots: string[]; whole: boolean; at: number | null; reason: string }[]
  /** Bots no read of which has ended since the worker started: their items are those saved before. */
  reading?: string[]
  /** When each bot's items were read, by bot name: what happened since may be missing. One never read is left out. */
  readAt?: Record<string, number>
  /** Bots the round of reads under way, or the last one, has not read well: their items are those of a round before. */
  due?: string[]
  /** When the bots were read; while `reading` names some, when the board was saved. */
  loadedAt: number
  /** The bot groups on this computer, in the sidebar's order. */
  groups: BotGroup[]
  /** Each bot's mascot as Orca draws it, a data URL keyed by bot name; a bot without one is left out. */
  avatars: Record<string, string>
  /** Items this panel set aside, by item key (bot and number), which it can bring back; one set aside in Orca is only shown. */
  snoozedHere: string[]
  /** The paired Orca server each bot of another computer lives on, by bot name; this computer's bots are left out. */
  servers?: Record<string, string>
  /** The area each bot belongs to, from the plugin's settings, keyed by the bot's name in lower case. */
  areas: Record<string, string>
  /** The colour chosen for each bot or topic name, from the plugin's settings, keyed by the name in lower case. */
  colors: Record<string, Hue>
  /** Each machine's factory watchdog, laptop first, as last read. */
  watchdogs: MachineWatchdog[]
  /** Each project of the Code health repos setting, in its order, as last read (at most hourly). */
  codeHealth: CodeHealth[]
  /**
   * By item key (bot and number), what was read of each open pull request the item links: whether it can be
   * merged and, in a repo of the Code health repos setting, its quality. An item with none is left out.
   */
  quality: Record<string, PrQuality[]>
  /** The threads pinned to Focus, in their order. */
  threads: Thread[]
  /** The notes sent on pictures, on their way or not known to have arrived, oldest first. */
  sendings?: NoteSending[]
}

/**
 * Notes that leave together, by themselves or with an answer. `waiting` until `at`, when they leave; then since `at`
 * `sending`, `sent`, or `unknown` when it can't be told whether their bot got them. `refused` ones did not leave.
 */
export type NoteSending = ItemAt & {
  id: string
  question: Note['question']
  /** The ids of the notes. */
  notes: string[]
  /** What they said as they were pressed, as marks by their ids (`wordsMark`). */
  words: Record<string, string>
  state: 'waiting' | 'sending' | 'sent' | 'unknown' | 'refused'
  at: number
  /** Why they were refused. */
  reason?: string
  /** They went with an answer. */
  answer?: true
}

declare module 'orca' {
  interface PluginRequests {
    /** Every open item of every bot, read through the `orca` CLI; after a restart, the board saved before while they are read. */
    'board.load': { output: Board }
    /** The board as the worker last published it, without reading the bots again: what a panel asks for on `board.changed`. */
    'board.latest': { output: Board }
    /** One item's full content, as `orca bot item show` gives it. */
    'item.show': { input: Partial<ItemAt> & { number: number }; output: ItemDetail }
    /** One part of a picture `item.show` named, base64, or why it can't be shown. */
    'item.picture': { input: ItemAt & { id: string; part: number }; output: PicturePart }
    /** One part of a file `item.show` named, base64, or why it can't be shown. */
    'item.file': { input: ItemAt & { id: string; part: number }; output: PicturePart }
    /** Shows the bot's workspace holding this chat, or its Home Chat when this one is closed. */
    'chat.open': {
      input: { chatId: string; bot?: string; server?: string | null }
      output: { opened: boolean }
    }
    /** Unfolds one item in every open panel: what a command or `orca plugin dev request` uses to show it. */
    'item.focus': { input: FocusRequest; output: { posted: boolean } }
    /** Sends the person's answers into the chat that owns the item, once the item still waits on them. */
    'item.answer': {
      input: Partial<ItemAt> & {
        number: number
        answers: { question: string; reply: string }[]
        /** The question's event the answers are for: once the bot asks something else, nothing is sent. */
        asked?: string
        /** The notes on its pictures to go in the same mail. None holds the answer up: what stays is told. */
        notes?: Note[]
      }
      /** `notes` once an answer with notes was sent. */
      output: { sent: boolean; reason?: string; notes?: NotesWithAnswer }
    }
    /**
     * Sends notes on the pictures of a question to its bot, by themselves and no answer, once the time to take them back
     * is over: the worker counts it, so a panel that closes holds nothing up. What becomes of them is in `sendings` of
     * the board. `again` takes those of which it is not known whether they arrived.
     */
    'item.notes': { input: NoteRequest; output: NotesPressed }
    /**
     * Takes back notes that still wait. Without `undone` they left before, or `reason` says that it could not be stored
     * yet: they do not go then, unless the plugin stops before it is.
     */
    'item.notes.undo': { input: { id: string }; output: { undone: boolean; reason?: string } }
    /** The person knows that notes in doubt arrived: that is all it changes, nothing is sent. */
    'item.notes.arrived': { input: { id: string }; output: { settled: boolean } }
    /** Asks the bot of a stalled item, as mail on the item, to check where the work stands and pick it back up. */
    'item.nudge': { input: ItemAt; output: { sent: boolean; reason?: string } }
    /**
     * Merges a pull request the item links, once the person confirmed it, if GitHub still finds it ready,
     * at the commit and into the base the card showed: with either missing or changed since, nothing is merged,
     * and `changed` says so. It then tells the item's bot by mail; `told` is false, with why, when that mail did not leave.
     * `answered` when the merge was the answer to the item's question, and the mail said so.
     */
    'pr.merge': {
      input: MergeRequest
      output: MergeOutcome
    }
    /** Sets an item aside until a time, or brings it back with null; kept in the plugin's own store. */
    /** `asked`: the event of the question on the card or the row it was pressed on, null for none. */
    'item.snooze': {
      input: { number: number; bot: string; until: number | null; asked?: string | null }
      output: Board
    }
    /** Pins, unpins, renames a thread or moves an item in or out of one; kept in the plugin's own store, never told to Orca. */
    'thread.change': { input: ThreadChange; output: Board }
  }
  interface PluginPanelEvents {
    'item.focus': FocusRequest
    /** The board changed since the panel last heard. It carries no board, which outgrows what Orca lets a post carry. */
    'board.changed': null
  }
}
