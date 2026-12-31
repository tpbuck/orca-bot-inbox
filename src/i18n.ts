// Every string the plugin shows or sends, in English, French and Korean. The worker and the panel both read
// it, so it imports nothing: the panel loads modules without an extension, the worker with `.ts`.
import type { ItemStatus } from './protocol'
import type { StageKind } from './stage'
import type { NotReady } from './merge'

export type Language = 'en' | 'fr' | 'ko'

type Host = {
  document?: unknown
  navigator?: { language?: string }
  process?: { env?: Record<string, string | undefined> }
}

/** The machine's language: the panel asks its page, the worker its runtime, then `LANG`. */
export function detectLanguage(): Language {
  const host = globalThis as Host
  let locale = ''
  if (host.document !== undefined) locale = host.navigator?.language ?? ''
  else {
    try {
      locale = Intl.DateTimeFormat().resolvedOptions().locale
    } catch {
      locale = ''
    }
    if (!locale || locale === 'und') locale = host.process?.env?.LANG ?? ''
  }
  return localeLanguage(locale)
}

export function localeLanguage(locale: string): Language {
  const tag = locale.toLowerCase().split(/[-_.@]/)[0]
  return tag === 'ko' || tag === 'fr' ? tag : 'en'
}

let current: Language = detectLanguage()

export const language = (): Language => current

/** The language the person picked in the plugin's settings, or the machine's when they left it on auto. */
export function resolveLanguage(setting: unknown): Language {
  return setting === 'en' || setting === 'fr' || setting === 'ko' ? setting : detectLanguage()
}

/** Set from the plugin's Language setting, and by tests so they do not depend on the machine. */
export function setLanguage(next: Language): void {
  current = next
}

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many)

const enDate = (at: number, options: Intl.DateTimeFormatOptions) => new Date(at).toLocaleDateString('en-US', options)
const enShortDate = (at: number) => enDate(at, { month: 'short', day: 'numeric' })

const en = {
  locale: 'en-US',
  status: {
    needs_you: 'Needs you',
    in_progress: 'In progress',
    waiting: 'Waiting',
    planned: 'Planned',
    done: 'Done',
    canceled: 'Canceled'
  } as Record<ItemStatus | 'done' | 'canceled', string>,
  snoozedGroup: 'Snoozed',

  age: (count: number, unit: 'minute' | 'hour' | 'day') => `${count}${{ minute: 'm', hour: 'h', day: 'd' }[unit]}`,
  shortDate: enShortDate,
  dayLabel: (at: number) => enDate(at, { weekday: 'short', month: 'short', day: 'numeric' }),
  time: (at: number) => new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),

  needYou: (count: number) => plural(count, '1 item needs you', `${count} items need you`),
  acrossBots: (count: number) => ` across ${count} bots`,
  oldest: 'Oldest: ',
  oldestFor: (age: string) => `, open for ${age}.`,
  oldestSince: (date: string) => `, open since ${date}.`,
  haveYourAnswer: (count: number) =>
    plural(count, '1 has your answer, not read yet.', `${count} have your answer, not read yet.`),
  youAnswered: (time: string, reply: string) => `You answered at ${time}: ${reply}`,
  waitsOn: (note: string) => `Waiting on: ${note}`,
  more: (hidden: number) => `Show ${hidden} more`,
  moreAsks: (count: number) => `+${count} more ${plural(count, 'question', 'questions')}`,
  otherWork: 'Other work',
  stall: {
    group: 'Stalled',
    missedWake: (time: string) => `Missed its ${time} wake-up`,
    quiet: ({ count, unit }: { count: number; unit: 'hour' | 'day' }) =>
      `No activity for ${count} ${plural(count, unit, `${unit}s`)}, no worker running`,
    noReply: (time: string) => `No reply to your ${time} answer`,
    nudgedAt: (time: string) => `Nudged at ${time}`,
    autoNudgedAt: (time: string) => `Nudged automatically at ${time}`,
    nudge: 'Nudge',
    nudgeLabel: (bot: string) => `Nudge ${bot} to pick the work back up`,
    nudgeTip: (bot: string) => `Ask ${bot} to check where the work stands and pick it back up`,
    notNudged: 'The nudge was not sent'
  },
  numberLocale: 'en-US',
  codeHealth: {
    title: 'Code health',
    noRepos:
      'Code health: list projects in the "Code health repos" setting (Settings, Plugins, Bot Inbox), as "Name = owner/repo" pairs split by semicolons.',
    standards: (violations: string, exceptions: string, anyViolation: boolean) =>
      anyViolation
        ? `standards ${violations} violations, ${exceptions} exceptions`
        : `standards ${exceptions} exceptions`,
    reviewed: (date: string) => `, reviewed ${date}`,
    duplication: (lines: string) => `duplication ${lines} lines`,
    clones: (clones: string) => `${clones} clones`,
    design: (errors: string) => `design ${errors}`,
    smells: (smells: string) => `smells ${smells}`,
    words: (errors: string) => `words ${errors}`,
    checked: (date: string) => `checked ${date}`,
    neverChecked: 'quality check never ran',
    noCheck: 'no GitHub check',
    noWorkflow:
      'no factory-quality workflow on GitHub (if on purpose, add it to the "Repos with no GitHub check" setting)',
    wronglyListed: 'remove it from the "Repos with no GitHub check" setting',
    missing: 'no quality-baseline.json on main',
    reading: 'reading…',
    unreadable: (reason: string) => `could not be read: ${reason}`,
    inWindow: (change: string) => `${change} in 30 days`,
    unchanged: 'no change in 30 days',
    newInWindow: 'new in 30 days',
    up: (by: string) => `up ${by}`,
    down: (by: string) => `down ${by}`,
    reviewedOn: (date: string) => `standards reviewed ${date}`,
    rose: (metric: string, by: string, project: string) =>
      `${metric.charAt(0).toLowerCase()}${metric.slice(1)} up ${by} in ${project}`,
    problem: {
      missing: (project: string) => `${project} has no quality baseline`,
      unreadable: (project: string) => `${project} code health can’t be read`,
      neverChecked: (project: string) => `${project} quality check never ran`,
      noWorkflow: (project: string) => `${project} has no quality check workflow`,
      wronglyListed: (project: string) => `${project} has a GitHub check but is listed as having none`,
      stale: (project: string) => `${project} quality check stale`
    },
    metricNames: {
      'architecture:violations': 'Standards violations',
      'architecture:exceptions': 'Standards exceptions',
      'duplication:lines': 'Duplicated lines',
      'duplication:clones': 'Duplicated blocks',
      'design:errors': 'Design errors',
      'words:errors': 'Wording errors',
      'smell:complex-function': 'Complex functions',
      'smell:deep-nesting': 'Deeply nested code',
      'smell:large-class': 'Large classes',
      'smell:large-file': 'Large files',
      'smell:long-function': 'Long functions',
      'smell:long-parameter-list': 'Long parameter lists'
    } as Record<string, string>
  },
  quality: {
    line: (pr: number | null) => (pr === null ? 'Quality:' : `Quality of #${pr}:`),
    noChange: 'no change',
    notMeasured: { draft: 'not measured (draft)', running: 'not measured (running)', none: 'not measured (no result)' },
    reading: 'reading…',
    unreadable: (reason: string) => `could not be read: ${reason}`,
    unmeasured: 'not measured',
    notInBaseline: 'not in baseline',
    worse: 'quality ↑'
  },
  statusPanel: {
    project: (name: string) => `${name} code health`,
    unchanged: (count: number, others: boolean) =>
      `${count} ${others ? 'other ' : ''}${plural(count, 'count', 'counts')} unchanged`,
    showAll: (count: number) => `Show all ${count}`
  },
  file: {
    open: (name: string) => `Open ${name}`,
    sealed: 'Links and saving do nothing here, and no button here answers the bot',
    empty: 'this file is empty.',
    why: {
      waiting: () => "this file is not copied from the NAS yet, so it can't be shown.",
      unreachable: () => "the NAS can't be reached.",
      failed: () => "this file couldn't be read.",
      size: (limit: string) => `this file can't be shown, it is over ${limit}.`,
      type: () => "this file can't be shown, only .md, .txt and .html files are.",
      missing: () => "this file can't be shown, it can't be read.",
      server: () => "this file can't be shown, it is on another computer."
    }
  },
  picture: {
    section: 'Pictures of the question',
    open: (name: string) => `Enlarge picture ${name}`,
    loading: (name: string) => `Reading ${name}…`,
    retry: 'Try again',
    close: 'Close',
    previous: 'Previous picture',
    next: 'Next picture',
    count: (at: number, total: number) => `${at} of ${total}`,
    actual: 'Actual size',
    fit: 'Fit',
    line: (name: string, why: string) => `${name}: ${why}`,
    why: {
      waiting: 'not copied from the NAS yet. Try again in a minute.',
      unreachable: "the NAS can't be reached.",
      failed: "this picture couldn't be read.",
      size: "this picture can't be shown, it is over 10 MB.",
      type: "this picture can't be shown, only PNG, JPEG, GIF and WebP are.",
      missing: "this picture can't be shown, its file can't be read.",
      server: "this picture can't be shown, it is on another computer.",
      broken: "this picture can't be shown, its file is damaged."
    }
  },
  merge: {
    section: 'Merge',
    button: (pr: string) => `Merge ${pr}`,
    tip: (pr: string, base: string) => `Merge ${pr} into ${base} on GitHub, with your gh login, once you confirm`,
    confirm: (pr: string, base: string) => `Merge ${pr} into ${base}?`,
    yes: 'Merge',
    cancel: 'Cancel',
    merging: (pr: string) => `Merging ${pr}…`,
    merged: (pr: string) => `Merged ${pr}`,
    answered: (pr: string, bot: string) => `Merged ${pr}. ${bot} has your answer.`,
    /** The reply one press gives when the merge may not be all the question asks. */
    iMerged: 'I merged it',
    iMergedTip: (question: string) => `Answer "I merged it" to: ${question}`,
    notTold: (bot: string, reason: string) => `${bot} was not told: ${reason}`,
    failed: (pr: string) => `${pr} not merged:`,
    noMethod: 'This repository allows no merge method',
    notMergedAway: (server: string | null, reason: string) =>
      `Nothing was merged: the item can't be read again on ${server ?? 'this computer'} (${reason})`,
    notLinked: 'This pull request is no longer linked to the item',
    notSaidReady: (bot: string) => `Nothing was merged: ${bot} no longer says that it is ready to merge`,
    /** Why a merge pressed for one commit and base is not made: the pull request is another one by now. */
    changed: {
      since: (pr: string) => `${pr} changed since you looked.`,
      commits: 'It has new commits.',
      base: (seen: string, now: string) => `It would now go into ${now}, not ${seen}.`,
      unseen: 'Not merged: the confirm did not say which commit and branch you looked at',
      nothing: 'Nothing was merged.',
      look: 'Look again'
    },
    notReady: {
      checking: 'Checking whether this can be merged…',
      closed: 'Not merged: it is already merged or closed',
      draft: 'Not ready yet: it is a draft',
      conflict: 'Not ready yet: it conflicts with its base',
      unknown: 'Not ready yet: GitHub has not worked out whether it can merge',
      checks: 'Not ready yet: a check failed',
      cancelled: 'Not ready yet: a check was cancelled',
      running: 'Not ready yet: its checks are still running',
      changes: 'Not ready yet: a review asks for changes',
      unread: 'Not ready yet: its checks or merge state could not be read'
    } as Record<NotReady | 'closed', string>,
    /** What the card says of one its bot still calls ready once it is over. */
    over: { merged: 'Already merged', closed: 'Closed without a merge' }
  },
  factory: {
    section: 'Factory checks',
    checks: 'Checks:',
    failed: (count: number, names: string) => `${count} failed: ${names}`,
    running: (count: number, names: string | null) => `${count} running${names ? `: ${names}` : ''}`,
    counted: {
      pass: (count: number) => `${count} passed`,
      skipped: (count: number) => `${count} skipped`,
      cancelled: (count: number) => `${count} cancelled`
    },
    none: 'none',
    notRead: 'not read yet',
    orca: { failure: 'failing', pending: 'running', success: 'passed' },
    checkFailed: (count: number, names: string) => `${count} ${plural(count, 'check', 'checks')} failed (${names})`,
    checksFailed: 'checks failed',
    countFailed: (count: number) => `${count} ${plural(count, 'check', 'checks')} failed`,
    marker: 'check failed',
    onPr: (number: number, words: string) => `#${number}: ${words}`
  },
  health: {
    title: 'Health',
    allOk: (time: string) => `All checks OK · ${time}`,
    watchdogStalls: 'Stuck agents the watchdogs report',
    stalledNone: 'None stalled',
    stalledSome: (count: number) => `${count} stalled`,
    unread: (count: number) => `${count} ${plural(count, 'answer', 'answers')} unread`,
    machine: { laptop: 'Laptop watchdog', nas: 'NAS watchdog' },
    machineName: { laptop: 'Laptop', nas: 'NAS' },
    ran: (age: string) => `ran ${age} ago`,
    neverRan: 'never ran',
    checked: (time: string) => `checked ${time}`,
    stale: 'stale',
    notReporting: 'not reporting',
    unreadable: (reason: string) => `could not be read: ${reason}`,
    notStatus: 'its status file is not in the shape the panel reads',
    problem: {
      stale: (name: string) => `${name} stale`,
      notReporting: (name: string) => `${name} not reporting`,
      unreadable: (name: string) => `${name} can’t be read`,
      erred: (name: string) => `${name} reports an error`
    },
    kinds: { tool_call: 'Tool call stuck', idle: 'Gone quiet', stalled: 'Stopped mid-work' }
  },
  days: { today: 'Today', yesterday: 'Yesterday', earlier: 'Earlier' },
  stage: {
    no_reply: 'No reply yet',
    merged: 'Merged',
    fix_needed: 'Fix needed',
    ready_to_merge: 'Ready to merge',
    pr_open: 'Pull request open',
    checks_running: 'Checks running',
    being_built: 'Being built',
    mockup_ready: 'Mockup ready',
    waiting: 'Waiting',
    not_started: 'Not started'
  } as Record<StageKind, string>,
  waitingOn: (note: string) => `Waiting: ${note}`,
  pr: {
    failing: 'checks failing',
    running: 'checks running',
    passed: 'checks passed',
    open: 'open',
    draft: 'draft',
    merged: 'merged',
    closed: 'closed'
  },
  snooze: {
    tomorrow: 'tomorrow',
    monday: 'Monday',
    week: 'in a week',
    name: (day: number) => `Snooze until ${enDate(day, { weekday: 'long', month: 'long', day: 'numeric' })}, 9 AM`,
    when: (day: number) => `${enDate(day, { weekday: 'short', month: 'short', day: 'numeric' })}, 9 AM`
  },

  cutAt: (count: number) => `cut off at ${count} items`,
  answerBody: (
    number: number,
    title: string,
    answers: readonly { question: string; reply: string }[],
    replaces: string | null = null
  ) =>
    [
      `Answer from your owner to item ${number} "${title}", sent from the Bot Inbox panel.`,
      '',
      ...answers.map((answer) =>
        answers.length > 1
          ? `- ${answer.question}\n  Answer: ${answer.reply}`
          : `Question: ${answer.question}\nAnswer: ${answer.reply}`
      ),
      '',
      ...(replaces ? [`This replaces the answer sent at ${replaces}.`, ''] : []),
      `Carry on accordingly, then reply in this chat or update item ${number} with orca bot item comment or set.`
    ].join('\n'),
  answerSubject: (number: number) => `Your answer to item ${number}`,
  nudgeBody: (number: number, title: string, why: string) =>
    [
      `Your owner nudged item ${number} "${title}" from the Bot Inbox panel: it looks stalled (${why}).`,
      '',
      'Check where the work stands and pick it back up, or say on the item why it is waiting, with orca bot item comment or set.'
    ].join('\n'),
  mergedSubject: (number: number) => `Pull request merged on item ${number}`,
  mergedBody: (
    number: number,
    url: string,
    answer: { question: string; reply: string } | null = null,
    replaces: string | null = null
  ) =>
    [
      `Your owner merged ${url} from Bot Inbox.`,
      '',
      ...(answer
        ? [`This answers your question on item ${number}.`, `Question: ${answer.question}\nAnswer: ${answer.reply}`, '']
        : []),
      ...(replaces ? [`This replaces the answer sent at ${replaces}.`, ''] : []),
      `Carry on with what follows the merge, then update item ${number} with orca bot item comment or set.`
    ].join('\n'),
  nudgeSubject: (number: number) => `Nudge on item ${number}`,
  noLongerStalled: 'This item is no longer stalled',
  pickAnAnswer: 'Pick or write an answer',
  answerTooLong: (limit: number) =>
    `Your answer is longer than ${limit.toLocaleString('en')} characters: shorten it. Nothing was sent`,
  noLongerNeedsYou: 'This item no longer needs your answer',
  notAnswering: 'not answering',
  /** The bot's name, or null when the request named none. */
  computerUnknown: (bot: string | null) =>
    `It is not known which computer ${bot ?? 'this item'} is on: nothing was sent. Refresh and try again`,
  notSentTo: (bot: string | null, server: string | null, reason: string) =>
    `Nothing was sent${bot ? ` to ${bot}` : ''}: ${server ?? 'this computer'} can't be reached (${reason}). Try again once it answers`,
  asksSomethingElse: (bot: string) => `${bot} asks something else now: nothing was sent`,
  toMerge: (count: number) => `${count} of them to merge`,
  alreadyAnswered: (bot: string) => `You already answered; ${bot} has not read it yet`,
  chatGone: 'This chat is no longer open in Orca',
  readingYourAnswer: (bot: string, time: string) => `${bot} to read your answer, sent at ${time}`,
  unreadable: (bots: readonly string[]) =>
    bots.length === 1 ? `${bots[0]} unreadable` : `${bots.length} bots unreadable`,
  tooltipNothing: (missing: string) => `Bot Inbox: nothing needs you${missing}`,
  tooltipWaiting: (cards: string, bots: string, missing: string) => `Bot Inbox: ${cards}${bots}${missing}`,
  tooltipFailed: (reason: string) => `Bot Inbox: could not read the bots (${reason})`,
  notifyOne: (bot: string) => `${bot} needs you`,
  notifyMany: (count: number) => `${count} new items need you`,

  fields: { title: 'title', description: 'description', doneMeans: 'done criteria', status: 'status' } as Record<
    string,
    string
  >,
  movedAfterAnswer: (to: string) => `Moved to ${to} after your answer`,
  moved: (to: string) => `Moved to ${to}`,
  created: 'Item created',
  editedFields: (fields: string) => `Edited: ${fields}`,
  edited: 'Edited',

  focus: {
    needYou: (count: number) => `${count} ${plural(count, 'needs', 'need')} you`,
    hint: 'Pin the item you are working on. It stays on top with what follows from it, and the rest folds away.',
    pin: 'Pin as a new thread',
    pinItem: (title: string) => `Pin ${title} as a new thread`,
    add: 'Add to a thread',
    addItem: (title: string) => `Add ${title} to a thread`,
    unpin: 'Unpin this thread',
    unpinThread: (name: string) => `Unpin ${name}`,
    clear: 'Clear',
    clearThread: (name: string) => `Clear ${name}`,
    save: 'Save',
    cancel: 'Cancel',
    useBotTitle: "Use the bot's title",
    itemsOf: (name: string) => `Items of ${name}`,
    item: (title: string) => `Item: ${title}`,
    takeOutItem: (title: string) => `Take ${title} out of this thread`,
    needsAnswer: 'Needs your answer',
    sent: 'Answer sent',
    working: 'Bot is working',
    unread: "Can't be read now",
    moreUnread: (count: number) => `${count} can't be read`,
    allDone: (count: number, time: string) =>
      count === 1 ? `Item done at ${time}` : `All ${count} items done, the last at ${time}`,
    allClosed: (count: number, time: string) =>
      count === 1 ? `Item canceled at ${time}` : `All ${count} items closed, the last at ${time}`,
    closedAt: (status: string, time: string) => `${status} at ${time}`,
    newFrom: (count: number, bot: string) => `${count} new from ${bot}, not in this thread`,
    addStray: 'Add',
    addStrayItem: (title: string) => `Add ${title} to this thread`,
    leaveOut: 'Leave out',
    leaveOutItem: (title: string) => `Leave ${title} out of this thread`,
    moreInList: (count: number) => `${count} more in the list`,
    addToWhich: 'Add to which thread?',
    holdsThree: 'Focus holds three threads.',
    inPlaceOf: 'Put this one in place of:',
    goBack: 'The items of the thread you replace go back to the list.',
    others: (count: number) => (count ? `${count} other ${plural(count, 'item', 'items')}` : 'No other items'),
    fresh: (count: number) => `${count} new`,
    pinned: (title: string) => `${title} pinned`,
    added: (title: string, name: string) => `${title} added to ${name}`,
    backInList: (title: string) => `${title} is back in the list`,
    notSaved: 'Focus could not be changed'
  },
  turn: {
    yours: 'Your turn',
    next: 'Next, also needs you',
    none: 'Nothing pinned needs you.',
    bots: "Bots' turn",
    threads: (count: number) => `${count} ${plural(count, 'thread', 'threads')}`,
    stalled: (count: number) => `${count} stalled`,
    newItems: (count: number) => `${count} new ${plural(count, 'item', 'items')}`,
    show: 'Show',
    close: 'Close',
    fold: 'Fold',
    questions: (count: number) => `${count} ${plural(count, 'question', 'questions')}`,
    /** `fresh` of the `of` asked were not read yet. */
    newQuestions: (fresh: number, of: number) =>
      fresh < of ? `${of} questions, ${fresh} new` : plural(of, 'New question', `${of} new questions`),
    answered: (count: number, of: number) => `${count} of ${of} answered`,
    begun: 'Answer begun',
    notSent: 'Answered, not sent',
    notRead: (time: string) => `Answered at ${time}, not read yet`,
    ready: 'Ready to merge',
    leaving: 'Leaves in a few seconds',
    working: 'Working',
    edit: 'Edit thread',
    editThread: (name: string) => `Edit thread ${name}`,
    name: 'Name of this thread, only here in Focus',
    addItem: 'Add an item',
    takeOut: 'Take out',
    questionOf: (at: number, of: number) => (of === 1 ? '1 question' : `Question ${at} of ${of}`),
    changing: (at: number, of: number) => (of === 1 ? 'Changing your answer' : `Question ${at}, changing your answer`),
    youWereHere: 'You were here',
    keepAnswer: 'Keep my answer',
    notWhileOpen: 'Nothing is sent while this is open. Your other answers are kept.',
    changed: '(changed)',
    changeAnswer: 'Change answer',
    changeAnswerTo: (question: string) => `Change the answer to: ${question}`,
    recommended: 'Recommended',
    yourAnswer: 'Your answer',
    ownWords: 'Answer in your own words',
    pickSeveral: 'You can pick several answers.',
    addWords: 'Add something in your own words',
    sendPicks: 'Send',
    nextQuestion: 'Next question',
    leavesWithNext: 'Not sent yet: it leaves with the next answer you give on this card.',
    earlierStays: 'Nothing is picked: your earlier answer stays.',
    useThis: 'Use this answer',
    sendNow: (count: number) => plural(count, 'Send this answer now', `Send these ${count} answers now`),
    send: (count: number) => plural(count, 'Send this answer', `Send these ${count} answers`),
    closedBefore: (count: number) =>
      plural(count, 'Your answer has not been sent.', `Your ${count} answers have not been sent.`),
    replaced: (bot: string) => `${bot} asks something else now. Nothing was sent.`,
    stillFit: (count: number, of: number) => `${count} of your ${of} answers still ${plural(count, 'fits', 'fit')}.`,
    wordsMove: 'What you wrote moves to the answer field of the new question.',
    movedHere: 'You wrote this for an earlier question. It is not sent until you use it.',
    aboutNew: 'This is about the new questions.',
    showNew: 'Show the new questions',
    snoozeUntil: 'Snooze until…',
    setAside: (count: number) =>
      count > 1
        ? `Set these ${count} questions aside until`
        : count
          ? 'Set this question aside until'
          : 'Set aside until',
    evidence: 'Evidence',
    evidenceFor: (bot: string) => `for ${bot}'s question`,
    pictures: (count: number) => `${count} ${plural(count, 'picture', 'pictures')}`,
    pullRequests: (count: number) => `${count} pull ${plural(count, 'request', 'requests')}`,
    links: 'evidence',
    history: 'history',
    toReplies: 'Back to the replies',
    enlarge: 'Press it to enlarge',
    checksPassed: (base: string) => `Checks passed, no conflict with ${base}`,
    noChecks: (base: string) => `No checks on this pull request, no conflict with ${base}`,
    notPinned: 'Not pinned:',
    nothingWaits: 'nothing needs you',
    inboxSum: (total: string, pinned: number | null, rest: number) =>
      pinned === null ? total : `${total}: ${pinned} pinned, ${rest} not pinned`,
    ofThemNew: (fresh: number, count: number) => (count === 1 ? 'new' : `${fresh} of them new`),
    allItems: (count: number) => `All ${count} ${plural(count, 'item', 'items')}`,
    allNotPinned: 'All items not pinned',
    piles: {
      ready: (count: number) => `${count} ready to merge`,
      lastHour: (count: number) => `${count} in the last hour`,
      earlier: (count: number) => `${count} earlier today`,
      quiet: (count: number) => `${count} quiet for 5+ days`,
      questions: (count: number) => `${count} ${plural(count, 'question', 'questions')}`,
      others: (count: number) => `${count} other ${plural(count, 'question', 'questions')}`
    },
    lists: {
      recent: 'Recent',
      lastHour: 'In the last hour',
      earlier: 'Earlier today',
      quiet: 'Quiet for 5+ days',
      questions: 'Questions',
      others: 'Other questions'
    }
  },
  requests: {
    inbox: 'Inbox',
    tab: 'Requests',
    views: 'Inbox or requests',
    stages: {
      agreed: 'Agreed',
      designed: 'Designed',
      built: 'Built',
      merged: 'Merged',
      released: 'Released'
    } as Record<string, string>,
    stageOf: (stage: string) => `Stage: ${stage}`,
    itemsDone: (done: number, total: number) => `${done} of ${total} ${plural(total, 'item', 'items')} done`,
    stepsDone: (done: number, total: number) => `${done} of ${total} ${plural(total, 'step', 'steps')} done`,
    noItems: 'No items yet',
    waiting: 'Waiting on you: ',
    moreWaiting: (count: number) => ` and ${count} more`,
    itemsOf: (title: string) => `Items of ${title}`,
    released: (count: number) => `Released this week (${count})`,
    partOf: (title: string) => `Part of ${title}`,
    notFound: 'request not found',
    none: 'No requests open',
    howTheyAppear:
      'A bot opens a request when you ask it for a feature, and the items it splits it into show under it here.'
  },
  panel: {
    title: 'Bot Inbox',
    filterByBot: 'Filter by bot or group',
    filterByTopic: 'Filter by topic',
    showAll: 'All work',
    anyBotChip: 'Any bot',
    groups: 'Groups',
    bots: 'Bots',
    legend: {
      in_progress: 'a bot or its worker is on it now.',
      waiting: 'on something outside the bots, such as checks, a delivery or a reply.',
      planned: 'agreed, not started.'
    } as Record<Exclude<ItemStatus, 'needs_you'>, string>,
    snoozedCount: (count: number) => `${count} snoozed`,
    all: 'All',
    botTitle: (bot: string, needsYou: number, open: number) =>
      `${bot}: ${needsYou ? `${needsYou} ${plural(needsYou, 'needs', 'need')} you, ` : ''}${open} open`,
    botLabel: (bot: string, needsYou: number) =>
      `${bot}${needsYou ? `, ${needsYou} ${plural(needsYou, 'needs', 'need')} you` : ''}`,
    groupTitle: (group: string, members: readonly string[], needsYou: number, open: number) =>
      `${group} · ${members.join(', ')}\n${needsYou ? `${needsYou} ${plural(needsYou, 'needs', 'need')} you, ` : ''}${open} open`,
    groupLabel: (group: string, members: readonly string[], needsYou: number) =>
      `${group}, group of ${members.join(', ')}${needsYou ? `, ${needsYou} ${plural(needsYou, 'needs', 'need')} you` : ''}`,
    inGroup: (bot: string, group: string) => `${bot} in ${group}`,
    openGroupChat: (group: string) => `Open the ${group} conversation`,
    linkedPrs: 'Linked pull requests',
    prsHead: 'Pull requests',
    prsIn: (repo: string) => `Pull requests · ${repo}`,
    prNumber: (number: number) => `PR #${number}`,
    prNotRead: 'not read yet',
    morePrs: (count: number) => `${count} more pull request${count > 1 ? 's' : ''}`,
    openPr: (ref: string, state: string | null) => `Open pull request ${ref} on GitHub${state ? `, ${state}` : ''}`,
    snoozedBringBack: (day: string) => `Snoozed until ${day} · Bring back`,
    snoozedInOrca: (day: string) => `Snoozed in Orca until ${day}`,
    snoozedUntil: (day: string) => `Snoozed until ${day}`,
    snooze: 'Snooze',
    snoozeMenu: 'Snooze the item until',
    waitLine: {
      needsYou: 'needs your answer',
      answered: 'has your answer, not read yet',
      waiting: 'is waiting',
      working: 'is working on it',
      planned: 'has it planned'
    },
    notSent: 'The answer was not sent',
    send: (reply: string | null) => (reply ? `Send "${reply}"` : 'Send answer'),
    sending: 'Sending…',
    openChatOf: (bot: string) => `Open ${bot}'s chat`,
    openChat: 'Open chat',
    sentTo: (bot: string) => `Sent to ${bot}, who picks the item back up.`,
    loadingItem: 'Loading the item',
    unreadableContent: (reason: string) => `Could not read the item: ${reason}`,
    botAsks: 'What the bot asks you',
    itemStands: 'Where the item stands',
    recommended: 'Suggested',
    moreReplies: (count: number) => `+ ${count} more ${plural(count, 'answer', 'answers')} in the chat`,
    ownAnswer: 'Other: your own answer',
    yourAnswer: 'Your answer',
    write: 'Write your answer…',
    moreQuestions: (count: number) => `+ ${count} more ${plural(count, 'question', 'questions')} in the chat`,
    showLess: 'Show less',
    details: 'Details',
    history: 'History',
    brief: {
      scope: 'Scope',
      risk: 'Risk',
      situation: 'The situation',
      evidence: 'Evidence and links',
      rating: { low: 'Low', medium: 'Medium', high: 'High' }
    },
    older: (count: number) => `Show ${count} older`,
    you: 'You',
    fileElsewhere: (name: string, on: string | null) =>
      `${name}: This file is on ${on ?? 'this computer'} and can't be opened here.`,
    youSaid: (time: string) => `You said at ${time}: `,
    sentAt: (time: string) => `Sent ${time}`,
    changeAnswer: 'Change your answer: pick another reply.',
    newSince: 'New since your last visit',
    newPrefix: 'New, ',
    prOf: (ref: string, label: string) => `${ref}: ${label}`,
    undoTitle: (reply: string) => `Undo sending "${reply}" (4s)`,
    undoLabel: (reply: string) => `Undo sending ${reply}`,
    undo: 'Undo',
    change: 'Change',
    answersLeave: 'Your answers leave in a few seconds',
    sendNow: 'Send now',
    sendAgain: 'Send again',
    answerLeaves: (reply: string) => `"${reply}" leaves in a few seconds`,
    sendingNow: 'Sending',
    sentShort: (bot: string) => `Sent to ${bot}`,
    withPictures: (count: number) => `${count} ${plural(count, 'picture', 'pictures')} with the question`,
    replyTip: (reply: string, bot: string) => `Reply "${reply}" to ${bot}`,
    replyLabel: (reply: string, bot: string) => `Reply ${reply} to ${bot}`,
    snoozeTomorrowKey: 'Snooze until tomorrow, 9 AM (R)',
    snoozeTomorrow: 'Snooze until tomorrow, 9 AM',
    itemWord: 'item',
    quickSent: (reply: string, bot: string, number: number) =>
      `"${reply}" sent to ${bot}. Item ${number} stays in the list until ${bot} reads it.`,
    chatNotOpened: 'The chat could not be opened',
    refresh: 'Refresh',
    readFailed: 'The items could not be read.',
    reading: 'Reading the items…',
    cannotRead: 'Could not read',
    nothing: 'Nothing needs you',
    carryOn: 'The bots carry on; their next request lands here.',
    partial: 'Some bots could not be read',
    failure: (bot: string, reason: string) => `${bot}: ${reason}`,
    away: (who: string, since: string | null) => `${who} not answering${since ? `, showing ${since}` : ''}`,
    someAway: (count: number, computer: string, since: string | null) =>
      `${count} bots on ${computer} not answering${since ? `, showing ${since}` : ''}`,
    saved: (time: string) => `Saved at ${time}, reading the bots…`,
    thisComputer: 'this computer',
    refreshFailed: 'Last refresh failed',
    noneFiltered: 'No items for this filter',
    pickOther: 'Pick another topic or bot.',
    keysTitle: 'Keyboard shortcuts',
    keys: {
      move: 'next, previous item',
      send: 'send the recommended answer',
      pick: 'answer the open question',
      fold: 'expand, collapse',
      snooze: 'snooze until tomorrow, 9 AM',
      chat: "open the bot's chat",
      help: 'show or hide this help'
    }
  }
}

export type Strings = typeof en

const frDate = (at: number, options: Intl.DateTimeFormatOptions) => new Date(at).toLocaleDateString('fr-FR', options)

const frShortDate = (at: number) => frDate(at, { day: '2-digit', month: '2-digit' })
const fr: Strings = {
  locale: 'fr-FR',
  status: {
    needs_you: 'Besoin de toi',
    in_progress: 'En cours',
    waiting: 'En attente',
    planned: 'Prévu',
    done: 'Terminée',
    canceled: 'Annulée'
  },
  snoozedGroup: 'Reportées',

  age: (count, unit) => `${count} ${{ minute: 'min', hour: 'h', day: 'j' }[unit]}`,
  shortDate: frShortDate,
  dayLabel: (at) => frDate(at, { weekday: 'short', day: '2-digit', month: '2-digit' }),
  time: (at) => new Date(at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }),

  needYou: (count) => plural(count, "1 carte t'attend", `${count} cartes t'attendent`),
  acrossBots: (count) => ` chez ${count} bots`,
  oldest: 'La plus ancienne : ',
  oldestFor: (age) => `, ouverte depuis ${age}.`,
  oldestSince: (date) => `, ouverte depuis le ${date}.`,
  haveYourAnswer: (count) =>
    plural(count, '1 a ta réponse, pas encore lue.', `${count} ont ta réponse, pas encore lue.`),
  youAnswered: (time, reply) => `Tu as répondu à ${time} : ${reply}`,
  waitsOn: (note) => `Attend : ${note}`,
  more: (hidden) => (hidden === 1 ? "Voir l'autre carte" : `Voir les ${hidden} autres`),
  moreAsks: (count) => `+${count} ${plural(count, 'autre question', 'autres questions')}`,
  otherWork: 'Autres travaux',
  stall: {
    group: 'Au point mort',
    missedWake: (time) => `A manqué son réveil de ${time}`,
    quiet: ({ count, unit }) => `Aucune activité depuis ${count} ${unit === 'hour' ? 'h' : 'j'}, aucun worker en cours`,
    noReply: (time) => `Pas de réponse à ta réponse de ${time}`,
    nudgedAt: (time) => `Relancé à ${time}`,
    autoNudgedAt: (time) => `Relancé automatiquement à ${time}`,
    nudge: 'Relancer',
    nudgeLabel: (bot) => `Relancer ${bot} pour qu'il reprenne le travail`,
    nudgeTip: (bot) => `Demander à ${bot} de faire le point sur le travail et de le reprendre`,
    notNudged: "La relance n'est pas partie"
  },
  numberLocale: 'fr-FR',
  codeHealth: {
    title: 'Santé du code',
    noRepos:
      'Santé du code : liste les projets dans le réglage « Code health repos » (Settings, Plugins, Bot Inbox), en paires « Nom = propriétaire/dépôt » séparées par des points-virgules.',
    standards: (violations, exceptions, anyViolation) =>
      anyViolation ? `règles ${violations} violations, ${exceptions} exceptions` : `règles ${exceptions} exceptions`,
    reviewed: (date) => `, revues le ${date}`,
    duplication: (lines) => `duplication ${lines} lignes`,
    clones: (clones) => `${clones} clones`,
    design: (errors) => `design ${errors}`,
    smells: (smells) => `odeurs ${smells}`,
    words: (errors) => `mots ${errors}`,
    checked: (date) => `vérifié le ${date}`,
    neverChecked: "le contrôle qualité n'a jamais tourné",
    noCheck: 'pas de contrôle GitHub',
    noWorkflow:
      "pas de workflow factory-quality sur GitHub (si c'est voulu, ajoute-le au réglage « Repos with no GitHub check »)",
    wronglyListed: 'à retirer du réglage « Repos with no GitHub check »',
    missing: 'pas de quality-baseline.json sur main',
    reading: 'lecture…',
    unreadable: (reason) => `illisible : ${reason}`,
    inWindow: (change) => `${change} en 30 jours`,
    unchanged: 'inchangé en 30 jours',
    newInWindow: 'nouveau en 30 jours',
    up: (by) => `en hausse de ${by}`,
    down: (by) => `en baisse de ${by}`,
    reviewedOn: (date) => `règles revues le ${date}`,
    rose: (metric, by, project) =>
      `${metric.charAt(0).toLowerCase()}${metric.slice(1)} en hausse de ${by} dans ${project}`,
    problem: {
      missing: (project) => `${project} n'a pas de référence qualité`,
      unreadable: (project) => `santé du code de ${project} illisible`,
      neverChecked: (project) => `contrôle qualité de ${project} jamais passé`,
      noWorkflow: (project) => `${project} n'a pas de workflow de contrôle qualité`,
      wronglyListed: (project) => `${project} a un contrôle GitHub mais est listé comme n'en ayant pas`,
      stale: (project) => `contrôle qualité de ${project} en retard`
    },
    metricNames: {
      'architecture:violations': 'Écarts aux règles',
      'architecture:exceptions': 'Exceptions aux règles',
      'duplication:lines': 'Lignes dupliquées',
      'duplication:clones': 'Blocs dupliqués',
      'design:errors': 'Erreurs de conception',
      'words:errors': 'Erreurs de vocabulaire',
      'smell:complex-function': 'Fonctions complexes',
      'smell:deep-nesting': 'Code trop imbriqué',
      'smell:large-class': 'Grandes classes',
      'smell:large-file': 'Gros fichiers',
      'smell:long-function': 'Fonctions longues',
      'smell:long-parameter-list': 'Longues listes de paramètres'
    }
  },
  quality: {
    line: (pr) => (pr === null ? 'Qualité :' : `Qualité de #${pr} :`),
    noChange: 'aucun changement',
    notMeasured: {
      draft: 'non mesurée (brouillon)',
      running: 'non mesurée (en cours)',
      none: 'non mesurée (aucun résultat)'
    },
    reading: 'lecture…',
    unreadable: (reason) => `illisible : ${reason}`,
    unmeasured: 'non mesuré',
    notInBaseline: 'absent de la référence',
    worse: 'qualité ↑'
  },
  statusPanel: {
    project: (name) => `Santé du code de ${name}`,
    unchanged: (count, others) =>
      `${count} ${plural(count, 'compte', 'comptes')} ${others ? plural(count, 'autre ', 'autres ') : ''}inchangé${count === 1 ? '' : 's'}`,
    showAll: (count) => `Tout voir (${count})`
  },
  file: {
    open: (name) => `Ouvrir ${name}`,
    sealed: 'Les liens et l’enregistrement ne font rien ici, et aucun bouton ici ne répond au bot',
    empty: 'ce fichier est vide.',
    why: {
      waiting: () => "ce fichier n'est pas encore copié depuis le NAS et ne peut pas être affiché.",
      unreachable: () => 'le NAS est injoignable.',
      failed: () => "ce fichier n'a pas pu être lu.",
      size: (limit) => `ce fichier ne peut pas être affiché, il dépasse ${limit.replace('MB', 'Mo')}.`,
      type: () => 'ce fichier ne peut pas être affiché, seuls les fichiers .md, .txt et .html le sont.',
      missing: () => 'ce fichier ne peut pas être affiché, il est illisible.',
      server: () => 'ce fichier ne peut pas être affiché, il est sur un autre ordinateur.'
    }
  },
  picture: {
    section: 'Images de la question',
    open: (name) => `Agrandir l'image ${name}`,
    loading: (name) => `Lecture de ${name}…`,
    retry: 'Réessayer',
    close: 'Fermer',
    previous: 'Image précédente',
    next: 'Image suivante',
    count: (at, total) => `${at} sur ${total}`,
    actual: 'Taille réelle',
    fit: 'Ajuster',
    line: (name, why) => `${name} : ${why}`,
    why: {
      waiting: 'pas encore copiée depuis le NAS. Réessaie dans une minute.',
      unreachable: 'le NAS est injoignable.',
      failed: "cette image n'a pas pu être lue.",
      size: 'cette image ne peut pas être affichée, elle dépasse 10 Mo.',
      type: 'cette image ne peut pas être affichée, seuls PNG, JPEG, GIF et WebP le sont.',
      missing: 'cette image ne peut pas être affichée, son fichier est illisible.',
      server: 'cette image ne peut pas être affichée, elle est sur un autre ordinateur.',
      broken: 'cette image ne peut pas être affichée, son fichier est abîmé.'
    }
  },
  merge: {
    section: 'Fusion',
    button: (pr) => `Fusionner ${pr}`,
    tip: (pr, base) => `Fusionner ${pr} dans ${base} sur GitHub, avec ta connexion gh, une fois confirmé`,
    confirm: (pr, base) => `Fusionner ${pr} dans ${base} ?`,
    yes: 'Fusionner',
    cancel: 'Annuler',
    merging: (pr) => `Fusion de ${pr}…`,
    merged: (pr) => `${pr} fusionnée`,
    answered: (pr, bot) => `${pr} fusionnée. ${bot} a ta réponse.`,
    iMerged: "Je l'ai fusionnée",
    iMergedTip: (question) => `Répondre « Je l'ai fusionnée » à : ${question}`,
    notTold: (bot, reason) => `${bot} n'a pas été prévenu : ${reason}`,
    failed: (pr) => `${pr} non fusionnée :`,
    noMethod: "Ce dépôt n'autorise aucune méthode de fusion",
    notMergedAway: (server, reason) =>
      `Rien n'a été fusionné : la carte ne peut pas être relue sur ${server ?? 'cet ordinateur'} (${reason})`,
    notLinked: "Cette PR n'est plus liée à la carte",
    notSaidReady: (bot) => `Rien n'a été fusionné : ${bot} ne dit plus qu'elle est prête à fusionner`,
    changed: {
      since: (pr) => `${pr} a changé depuis que tu l'as regardée.`,
      commits: 'Elle a de nouveaux commits.',
      base: (seen, now) => `Elle serait maintenant fusionnée dans ${now}, et non dans ${seen}.`,
      unseen: 'Non fusionnée : la confirmation ne dit pas quel commit et quelle branche tu as regardés',
      nothing: "Rien n'a été fusionné.",
      look: 'Regarder à nouveau'
    },
    notReady: {
      checking: 'Vérification en cours : peut-elle être fusionnée ?',
      closed: 'Non fusionnée : elle est déjà fusionnée ou fermée',
      draft: "Pas encore prête : c'est un brouillon",
      conflict: 'Pas encore prête : elle est en conflit avec sa base',
      unknown: "Pas encore prête : GitHub n'a pas encore vu si elle peut fusionner",
      checks: 'Pas encore prête : une vérification a échoué',
      cancelled: 'Pas encore prête : une vérification a été annulée',
      running: 'Pas encore prête : ses vérifications sont encore en cours',
      changes: 'Pas encore prête : une revue demande des changements',
      unread: "Pas encore prête : ses vérifications ou son état de fusion n'ont pas pu être lus"
    },
    over: { merged: 'Déjà fusionnée', closed: 'Fermée sans fusion' }
  },
  factory: {
    section: 'Contrôles de la fabrique',
    checks: 'Contrôles :',
    failed: (count, names) => `${count} en échec : ${names}`,
    running: (count, names) => `${count} en cours${names ? ` : ${names}` : ''}`,
    counted: {
      pass: (count) => `${count} ${plural(count, 'réussi', 'réussis')}`,
      skipped: (count) => `${count} ${plural(count, 'ignoré', 'ignorés')}`,
      cancelled: (count) => `${count} ${plural(count, 'annulé', 'annulés')}`
    },
    none: 'aucun',
    notRead: 'pas encore lu',
    orca: { failure: 'en échec', pending: 'en cours', success: 'réussis' },
    checkFailed: (count, names) => `${count} ${plural(count, 'contrôle', 'contrôles')} en échec (${names})`,
    checksFailed: 'contrôles en échec',
    countFailed: (count) => `${count} ${plural(count, 'contrôle', 'contrôles')} en échec`,
    marker: 'contrôle en échec',
    onPr: (number, words) => `#${number} : ${words}`
  },
  health: {
    title: 'État',
    allOk: (time) => `Tout va bien · ${time}`,
    watchdogStalls: 'Agents bloqués signalés par les veilles',
    stalledNone: 'Rien au point mort',
    stalledSome: (count) => `${count} au point mort`,
    unread: (count) => `${count} ${plural(count, 'réponse non lue', 'réponses non lues')}`,
    machine: { laptop: 'Veille du portable', nas: 'Veille du NAS' },
    machineName: { laptop: 'Portable', nas: 'NAS' },
    ran: (age) => `passée il y a ${age}`,
    neverRan: 'jamais passée',
    checked: (time) => `vérifié à ${time}`,
    stale: 'en retard',
    notReporting: 'ne rend pas compte',
    unreadable: (reason) => `illisible : ${reason}`,
    notStatus: "son fichier d'état n'a pas la forme que lit le panneau",
    problem: {
      stale: (name) => `${name} en retard`,
      notReporting: (name) => `${name} ne rend pas compte`,
      unreadable: (name) => `${name} illisible`,
      erred: (name) => `${name} signale une erreur`
    },
    kinds: { tool_call: 'Appel d’outil bloqué', idle: 'Silencieux', stalled: 'Arrêté en plein travail' }
  },
  days: { today: 'Aujourd’hui', yesterday: 'Hier', earlier: 'Plus tôt' },
  stage: {
    no_reply: 'Pas encore de réponse',
    merged: 'Mergée',
    fix_needed: 'À corriger',
    ready_to_merge: 'Prête à merger',
    pr_open: 'Pull request ouverte',
    checks_running: 'Checks en cours',
    being_built: 'En construction',
    mockup_ready: 'Maquette prête',
    waiting: 'En attente',
    not_started: 'Pas commencée'
  },
  waitingOn: (note) => `En attente : ${note}`,
  pr: {
    failing: 'checks en échec',
    running: 'checks en cours',
    passed: 'checks OK',
    open: 'ouverte',
    draft: 'brouillon',
    merged: 'mergée',
    closed: 'fermée'
  },
  snooze: {
    tomorrow: 'demain',
    monday: 'lundi',
    week: 'dans une semaine',
    name: (day) => `Reporter à ${frDate(day, { weekday: 'long', day: 'numeric', month: 'long' })}, 9 h`,
    when: (day) => `${frDate(day, { weekday: 'short', day: 'numeric', month: 'short' })}, 9 h`
  },

  cutAt: (count) => `coupé à ${count} cartes`,
  answerBody: (number, title, answers, replaces = null) =>
    [
      `Réponse de ton propriétaire à la carte ${number} « ${title} », envoyée depuis le panneau Bot Inbox.`,
      '',
      ...answers.map((answer) =>
        answers.length > 1
          ? `- ${answer.question}\n  Réponse : ${answer.reply}`
          : `Question : ${answer.question}\nRéponse : ${answer.reply}`
      ),
      '',
      ...(replaces ? [`Elle remplace celle envoyée à ${replaces}.`, ''] : []),
      `Continue en conséquence, puis réponds dans ce chat ou mets la carte ${number} à jour avec orca bot item comment ou set.`
    ].join('\n'),
  answerSubject: (number) => `Ta réponse à la carte ${number}`,
  nudgeBody: (number, title, why) =>
    [
      `Ton propriétaire relance la carte ${number} « ${title} » depuis le panneau Bot Inbox : elle semble au point mort (${why}).`,
      '',
      'Fais le point sur le travail et reprends-le, ou dis sur la carte pourquoi elle attend, avec orca bot item comment ou set.'
    ].join('\n'),
  mergedSubject: (number) => `PR fusionnée sur la carte ${number}`,
  mergedBody: (number, url, answer = null, replaces = null) =>
    [
      `Ton propriétaire a fusionné ${url} depuis Bot Inbox.`,
      '',
      ...(answer
        ? [
            `C'est la réponse à ta question sur la carte ${number}.`,
            `Question : ${answer.question}\nRéponse : ${answer.reply}`,
            ''
          ]
        : []),
      ...(replaces ? [`Cette réponse remplace celle envoyée à ${replaces}.`, ''] : []),
      `Continue avec ce qui suit la fusion, puis mets la carte ${number} à jour avec orca bot item comment ou set.`
    ].join('\n'),
  nudgeSubject: (number) => `Relance de la carte ${number}`,
  noLongerStalled: "Cette carte n'est plus au point mort",
  pickAnAnswer: 'Choisis ou écris une réponse',
  answerTooLong: (limit) =>
    `Ta réponse dépasse ${limit.toLocaleString('fr')} caractères : raccourcis-la. Rien n'a été envoyé`,
  noLongerNeedsYou: "La carte n'attend plus ta réponse",
  notAnswering: 'ne répond pas',
  computerUnknown: (bot) =>
    `On ne sait pas sur quel ordinateur se trouve ${bot ?? 'cette carte'} : rien n'a été envoyé. Rafraîchis et réessaie`,
  notSentTo: (bot, server, reason) =>
    `Rien n'a été envoyé${bot ? ` à ${bot}` : ''} : ${server ?? 'cet ordinateur'} est injoignable (${reason}). Réessaie quand il répondra`,
  asksSomethingElse: (bot) => `${bot} demande autre chose maintenant : rien n'a été envoyé`,
  toMerge: (count) => `dont ${count} à fusionner`,
  alreadyAnswered: (bot) => `Tu as déjà répondu ; ${bot} ne l'a pas encore lu`,
  chatGone: "Ce chat n'est plus ouvert dans Orca",
  readingYourAnswer: (bot, time) => `que ${bot} lise ta réponse, envoyée à ${time}`,
  unreadable: (bots) => (bots.length === 1 ? `${bots[0]} illisible` : `${bots.length} bots illisibles`),
  tooltipNothing: (missing) => `Bot Inbox : rien ne t'attend${missing}`,
  tooltipWaiting: (cards, bots, missing) => `Bot Inbox : ${cards}${bots}${missing}`,
  tooltipFailed: (reason) => `Bot Inbox : lecture impossible (${reason})`,
  notifyOne: (bot) => `${bot} a besoin de toi`,
  notifyMany: (count) => `${count} nouvelles cartes t'attendent`,

  fields: { title: 'titre', description: 'description', doneMeans: 'critère de fin', status: 'statut' },
  movedAfterAnswer: (to) => `Passée en ${to} après ta réponse`,
  moved: (to) => `Passée en ${to}`,
  created: 'Carte créée',
  editedFields: (fields) => `Modifiée : ${fields}`,
  edited: 'Modifiée',

  focus: {
    needYou: (count) => (count === 1 ? "1 t'attend" : `${count} t'attendent`),
    hint: 'Épingle la carte sur laquelle tu travailles. Elle reste en haut avec ce qui en découle, et le reste se replie.',
    pin: 'Épingler comme nouveau fil',
    pinItem: (title) => `Épingler ${title} comme nouveau fil`,
    add: 'Ajouter à un fil',
    addItem: (title) => `Ajouter ${title} à un fil`,
    unpin: 'Désépingler ce fil',
    unpinThread: (name) => `Désépingler ${name}`,
    clear: 'Retirer',
    clearThread: (name) => `Retirer ${name}`,
    save: 'Enregistrer',
    cancel: 'Annuler',
    useBotTitle: 'Reprendre le titre du bot',
    itemsOf: (name) => `Cartes de ${name}`,
    item: (title) => `Carte : ${title}`,
    takeOutItem: (title) => `Sortir ${title} de ce fil`,
    needsAnswer: 'Attend ta réponse',
    sent: 'Réponse envoyée',
    working: 'Le bot travaille',
    unread: 'Illisible pour le moment',
    moreUnread: (count) => plural(count, '1 illisible', `${count} illisibles`),
    allDone: (count, time) =>
      count === 1 ? `Carte terminée à ${time}` : `Les ${count} cartes sont terminées, la dernière à ${time}`,
    allClosed: (count, time) =>
      count === 1 ? `Carte annulée à ${time}` : `Les ${count} cartes sont fermées, la dernière à ${time}`,
    closedAt: (status, time) => `${status} à ${time}`,
    newFrom: (count, bot) => `${count} ${plural(count, 'nouvelle', 'nouvelles')} de ${bot}, hors de ce fil`,
    addStray: 'Ajouter',
    addStrayItem: (title) => `Ajouter ${title} à ce fil`,
    leaveOut: 'Laisser de côté',
    leaveOutItem: (title) => `Laisser ${title} hors de ce fil`,
    moreInList: (count) => `${count} de plus dans la liste`,
    addToWhich: 'Ajouter à quel fil ?',
    holdsThree: 'Focus garde trois fils.',
    inPlaceOf: 'Mettre celui-ci à la place de :',
    goBack: 'Les cartes du fil remplacé retournent dans la liste.',
    others: (count) => (count ? `${count} ${plural(count, 'autre carte', 'autres cartes')}` : 'Aucune autre carte'),
    fresh: (count) => `${count} ${plural(count, 'nouvelle', 'nouvelles')}`,
    pinned: (title) => `${title} : épinglée`,
    added: (title, name) => `${title} : ajoutée à ${name}`,
    backInList: (title) => `${title} : de retour dans la liste`,
    notSaved: "Focus n'a pas pu être modifié"
  },
  turn: {
    yours: 'À toi',
    next: "Ensuite, t'attend aussi",
    none: "Rien d'épinglé ne t'attend.",
    bots: 'Aux bots',
    threads: (count) => `${count} ${plural(count, 'fil', 'fils')}`,
    stalled: (count) => `${count} ${plural(count, 'bloqué', 'bloqués')}`,
    newItems: (count) => `${count} ${plural(count, 'nouvelle carte', 'nouvelles cartes')}`,
    show: 'Afficher',
    close: 'Fermer',
    fold: 'Replier',
    questions: (count) => `${count} ${plural(count, 'question', 'questions')}`,
    newQuestions: (fresh, of) =>
      fresh < of
        ? `${of} questions, dont ${fresh} ${plural(fresh, 'nouvelle', 'nouvelles')}`
        : plural(of, 'Nouvelle question', `${of} nouvelles questions`),
    answered: (count, of) => `${count} sur ${of} ${plural(count, 'répondue', 'répondues')}`,
    begun: 'Réponse commencée',
    notSent: 'Répondu, pas envoyé',
    notRead: (time) => `Répondu à ${time}, pas encore lu`,
    ready: 'Prête à fusionner',
    leaving: 'Part dans quelques secondes',
    working: 'Au travail',
    edit: 'Modifier le fil',
    editThread: (name) => `Modifier le fil ${name}`,
    name: 'Nom de ce fil, ici dans Focus seulement',
    addItem: 'Ajouter une carte',
    takeOut: 'Sortir',
    questionOf: (at, of) => (of === 1 ? '1 question' : `Question ${at} sur ${of}`),
    changing: (at, of) => (of === 1 ? 'Tu changes ta réponse' : `Question ${at}, tu changes ta réponse`),
    youWereHere: 'Tu en étais là',
    keepAnswer: 'Garder ma réponse',
    notWhileOpen: "Rien n'est envoyé tant que c'est ouvert. Tes autres réponses sont gardées.",
    changed: '(changée)',
    changeAnswer: 'Changer la réponse',
    changeAnswerTo: (question) => `Changer la réponse à : ${question}`,
    recommended: 'Recommandée',
    yourAnswer: 'Ta réponse',
    ownWords: 'Répondre avec tes mots',
    pickSeveral: 'Tu peux choisir plusieurs réponses.',
    addWords: 'Ajouter quelque chose avec tes mots',
    sendPicks: 'Envoyer',
    nextQuestion: 'Question suivante',
    leavesWithNext: 'Pas encore envoyé : ça part avec la prochaine réponse donnée sur cette carte.',
    earlierStays: 'Rien de choisi : ta réponse précédente reste.',
    useThis: 'Prendre cette réponse',
    sendNow: (count) => plural(count, 'Envoyer cette réponse maintenant', `Envoyer ces ${count} réponses maintenant`),
    send: (count) => plural(count, 'Envoyer cette réponse', `Envoyer ces ${count} réponses`),
    closedBefore: (count) =>
      plural(count, "Ta réponse n'a pas été envoyée.", `Tes ${count} réponses n'ont pas été envoyées.`),
    replaced: (bot) => `${bot} demande autre chose maintenant. Rien n'a été envoyé.`,
    stillFit: (count, of) => `${count} de tes ${of} réponses ${plural(count, 'convient', 'conviennent')} encore.`,
    wordsMove: 'Ce que tu as écrit passe dans le champ de réponse de la nouvelle question.',
    movedHere: "Tu as écrit ceci pour une question précédente. Rien ne part tant que tu ne l'utilises pas.",
    aboutNew: 'Ceci concerne les nouvelles questions.',
    showNew: 'Voir les nouvelles questions',
    snoozeUntil: "Reporter jusqu'à…",
    setAside: (count) =>
      count > 1
        ? `Mettre ces ${count} questions de côté jusqu'à`
        : count
          ? "Mettre cette question de côté jusqu'à"
          : "Mettre de côté jusqu'à",
    evidence: 'Éléments',
    evidenceFor: (bot) => `pour la question de ${bot}`,
    pictures: (count) => `${count} ${plural(count, 'image', 'images')}`,
    pullRequests: (count) => `${count} ${plural(count, 'pull request', 'pull requests')}`,
    links: 'éléments',
    history: 'historique',
    toReplies: 'Revenir aux réponses',
    enlarge: "Appuie dessus pour l'agrandir",
    checksPassed: (base) => `Contrôles réussis, pas de conflit avec ${base}`,
    noChecks: (base) => `Aucun contrôle sur cette PR, pas de conflit avec ${base}`,
    notPinned: 'Non épinglées :',
    nothingWaits: "rien ne t'attend",
    inboxSum: (total, pinned, rest) =>
      pinned === null
        ? total
        : `${total} : ${pinned} ${plural(pinned, 'épinglée', 'épinglées')}, ${rest} ${plural(rest, 'non épinglée', 'non épinglées')}`,
    ofThemNew: (fresh, count) => (count === 1 ? 'nouvelle' : `dont ${fresh} ${plural(fresh, 'nouvelle', 'nouvelles')}`),
    allItems: (count) => (count === 1 ? 'Voir la carte' : `Les ${count} cartes`),
    allNotPinned: 'Toutes les cartes non épinglées',
    piles: {
      ready: (count) => `${count} à fusionner`,
      lastHour: (count) => `${count} dans la dernière heure`,
      earlier: (count) => `${count} plus tôt aujourd'hui`,
      quiet: (count) => `${count} sans activité depuis 5+ jours`,
      questions: (count) => `${count} ${plural(count, 'question', 'questions')}`,
      others: (count) => `${count} ${plural(count, 'autre question', 'autres questions')}`
    },
    lists: {
      recent: 'Récentes',
      lastHour: 'Dans la dernière heure',
      earlier: "Plus tôt aujourd'hui",
      quiet: 'Sans activité depuis 5+ jours',
      questions: 'Questions',
      others: 'Autres questions'
    }
  },
  requests: {
    inbox: 'Boîte',
    tab: 'Demandes',
    views: 'Boîte ou demandes',
    stages: { agreed: 'Convenue', designed: 'Conçue', built: 'Construite', merged: 'Fusionnée', released: 'Livrée' },
    stageOf: (stage) => `Étape : ${stage}`,
    itemsDone: (done, total) => `${done} sur ${total} ${plural(total, 'carte faite', 'cartes faites')}`,
    stepsDone: (done, total) => `${done} sur ${total} ${plural(total, 'étape faite', 'étapes faites')}`,
    noItems: "Aucune carte pour l'instant",
    waiting: "T'attend : ",
    moreWaiting: (count) => (count === 1 ? ' et une autre' : ` et ${count} autres`),
    itemsOf: (title) => `Cartes de ${title}`,
    released: (count) => `Livrées cette semaine (${count})`,
    partOf: (title) => `Fait partie de ${title}`,
    notFound: 'demande introuvable',
    none: 'Aucune demande ouverte',
    howTheyAppear:
      "Un bot ouvre une demande quand tu lui demandes une fonctionnalité, et les cartes qu'il en tire s'affichent dessous, ici."
  },
  panel: {
    title: 'Bot Inbox',
    filterByBot: 'Filtrer par bot ou groupe',
    filterByTopic: 'Filtrer par sujet',
    showAll: 'Tout le travail',
    anyBotChip: 'Tous les bots',
    groups: 'Groupes',
    bots: 'Bots',
    legend: {
      in_progress: "un bot ou son worker s'en occupe en ce moment.",
      waiting: 'attend quelque chose hors des bots : des checks, une livraison, une réponse.',
      planned: 'convenu, pas commencé.'
    },
    snoozedCount: (count) => (count === 1 ? '1 reportée' : `${count} reportées`),
    all: 'Tous',
    botTitle: (bot, needsYou, open) => `${bot} : ${needsYou ? `${needsYou} t'attendent, ` : ''}${open} ouvertes`,
    botLabel: (bot, needsYou) => `${bot}${needsYou ? `, ${needsYou} t'attendent` : ''}`,
    groupTitle: (group, members, needsYou, open) =>
      `${group} · ${members.join(', ')}\n${needsYou ? `${needsYou} t'attendent, ` : ''}${open} ouvertes`,
    groupLabel: (group, members, needsYou) =>
      `${group}, groupe de ${members.join(', ')}${needsYou ? `, ${needsYou} t'attendent` : ''}`,
    inGroup: (bot, group) => `${bot} dans ${group}`,
    openGroupChat: (group) => `Ouvrir la conversation de ${group}`,
    linkedPrs: 'Pull requests liées',
    prsHead: 'Pull requests',
    prsIn: (repo) => `Pull requests · ${repo}`,
    prNumber: (number) => `PR #${number}`,
    prNotRead: 'pas encore lue',
    morePrs: (count) => `${count} autre${count > 1 ? 's' : ''} PR`,
    openPr: (ref, state) => `Ouvrir sur GitHub la PR ${ref}${state ? `, ${state}` : ''}`,
    snoozedBringBack: (day) => `Reportée au ${day} · Remettre`,
    snoozedInOrca: (day) => `Reportée dans Orca au ${day}`,
    snoozedUntil: (day) => `Reportée au ${day}`,
    snooze: 'Reporter',
    snoozeMenu: "Reporter la carte jusqu'à",
    waitLine: {
      needsYou: 'attend ta réponse',
      answered: 'a ta réponse, pas encore lue',
      waiting: 'attend',
      working: 'y travaille',
      planned: "l'a prévue"
    },
    notSent: "La réponse n'est pas partie",
    send: (reply) => `Envoyer ${reply ? `« ${reply} »` : 'la réponse'}`,
    sending: 'Envoi…',
    openChatOf: (bot) => `Ouvrir le chat de ${bot}`,
    openChat: 'Ouvrir le chat',
    sentTo: (bot) => `Envoyée à ${bot}, qui reprend la carte.`,
    loadingItem: 'Lecture de la carte',
    unreadableContent: (reason) => `Contenu illisible : ${reason}`,
    botAsks: 'Ce que le bot te demande',
    itemStands: 'Où en est la carte',
    recommended: 'Suggérée',
    moreReplies: (count) => `+ ${count} autres réponses dans le chat`,
    ownAnswer: 'Autre : ta propre réponse',
    yourAnswer: 'Ta réponse',
    write: 'Écris ta réponse…',
    moreQuestions: (count) => `+ ${count} autres questions dans le chat`,
    showLess: 'Réduire',
    details: 'Détail',
    history: 'Historique',
    brief: {
      scope: 'Portée',
      risk: 'Risque',
      situation: 'La situation',
      evidence: 'Preuves et liens',
      rating: { low: 'Faible', medium: 'Moyen', high: 'Élevé' }
    },
    older: (count) => `Voir les ${count} plus anciens`,
    you: 'Toi',
    fileElsewhere: (name, on) =>
      `${name} : ce fichier est sur ${on ?? 'cet ordinateur'} et ne peut pas être ouvert ici.`,
    youSaid: (time) => `Tu as dit à ${time} : `,
    sentAt: (time) => `Envoyée à ${time}`,
    changeAnswer: 'Pour changer ta réponse, choisis-en une autre.',
    newSince: 'Nouvelle depuis ton passage',
    newPrefix: 'Nouvelle, ',
    prOf: (ref, label) => `${ref} : ${label}`,
    undoTitle: (reply) => `Annuler l'envoi de « ${reply} » (4 s)`,
    undoLabel: (reply) => `Annuler l'envoi de ${reply}`,
    undo: 'Annuler',
    change: 'Changer',
    answersLeave: 'Tes réponses partent dans quelques secondes',
    sendNow: 'Envoyer maintenant',
    sendAgain: 'Renvoyer',
    answerLeaves: (reply) => `« ${reply} » part dans quelques secondes`,
    sendingNow: 'Envoi en cours',
    sentShort: (bot) => `Envoyée à ${bot}`,
    withPictures: (count) => `${count} ${plural(count, 'image', 'images')} avec la question`,
    replyTip: (reply, bot) => `Répondre « ${reply} » à ${bot}`,
    replyLabel: (reply, bot) => `Répondre ${reply} à ${bot}`,
    snoozeTomorrowKey: 'Reporter à demain, 9 h (R)',
    snoozeTomorrow: 'Reporter à demain, 9 h',
    itemWord: 'carte',
    quickSent: (reply, bot, number) =>
      `« ${reply} » envoyé à ${bot}. La carte ${number} reste dans la liste jusqu'à ce qu'il la lise.`,
    chatNotOpened: "Le chat n'a pas pu être ouvert",
    refresh: 'Rafraîchir',
    readFailed: "Les cartes n'ont pas pu être lues.",
    reading: 'Lecture des cartes…',
    cannotRead: 'Lecture impossible',
    nothing: "Rien ne t'attend",
    carryOn: 'Les bots continuent ; leur prochaine demande arrive ici.',
    partial: 'Lecture incomplète',
    failure: (bot, reason) => `${bot} : ${reason}`,
    away: (who, since) => `${who} ne répond pas${since ? `, affichage de ${since}` : ''}`,
    someAway: (count, computer, since) =>
      `${count} bots sur ${computer} ne répondent pas${since ? `, affichage de ${since}` : ''}`,
    saved: (time) => `Enregistré à ${time}, lecture des bots…`,
    thisComputer: 'cet ordinateur',
    refreshFailed: 'Dernier rafraîchissement en échec',
    noneFiltered: 'Aucune carte pour ce filtre',
    pickOther: 'Choisis un autre sujet ou un autre bot.',
    keysTitle: 'Raccourcis clavier',
    keys: {
      move: 'carte suivante, précédente',
      send: 'envoyer la réponse conseillée',
      pick: 'répondre à la question ouverte',
      fold: 'déplier, replier',
      snooze: 'reporter à demain, 9 h',
      chat: 'ouvrir le chat du bot',
      help: 'afficher ou masquer cette aide'
    }
  }
}

const koDate = (at: number, options: Intl.DateTimeFormatOptions) => new Date(at).toLocaleDateString('ko-KR', options)
const koShortDate = (at: number) => koDate(at, { month: 'long', day: 'numeric' })
const koDay = (at: number) => koDate(at, { month: 'long', day: 'numeric', weekday: 'short' })

const ko: Strings = {
  locale: 'ko-KR',
  status: {
    needs_you: '답변 필요',
    in_progress: '진행 중',
    waiting: '대기 중',
    planned: '예정',
    done: '완료',
    canceled: '취소됨'
  },
  snoozedGroup: '나중에 보기',

  age: (count, unit) => `${count}${{ minute: '분', hour: '시간', day: '일' }[unit]}`,
  shortDate: koShortDate,
  dayLabel: koDay,
  time: (at) => new Date(at).toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' }),

  needYou: (count) => `확인할 항목 ${count}개`,
  acrossBots: (count) => ` · 봇 ${count}개`,
  oldest: '가장 오래된 항목: ',
  oldestFor: (age) => `, ${age}째 열려 있음.`,
  oldestSince: (date) => `, ${date}부터 열려 있음.`,
  haveYourAnswer: (count) => `${count}개 항목이 내 답변을 아직 읽지 않음.`,
  youAnswered: (time, reply) => `${time}에 보낸 내 답변: ${reply}`,
  waitsOn: (note) => `기다리는 내용: ${note}`,
  more: (hidden) => `${hidden}개 더 보기`,
  moreAsks: (count) => `질문 ${count}개 더`,
  otherWork: '다른 작업',
  stall: {
    group: '멈춤',
    missedWake: (time) => `${time} 깨우기를 놓침`,
    quiet: ({ count, unit }) => `${count}${unit === 'hour' ? '시간' : '일'} 동안 활동 없음, 실행 중인 워커 없음`,
    noReply: (time) => `${time}에 보낸 내 답변에 아직 답장 없음`,
    nudgedAt: (time) => `${time}에 재촉함`,
    autoNudgedAt: (time) => `${time}에 자동으로 재촉함`,
    nudge: '재촉',
    nudgeLabel: (bot) => `${bot}에게 작업을 다시 시작하도록 재촉`,
    nudgeTip: (bot) => `${bot}에게 작업 상황을 확인하고 다시 시작하도록 요청`,
    notNudged: '재촉을 보내지 못했습니다.'
  },
  numberLocale: 'ko-KR',
  codeHealth: {
    title: '코드 상태',
    noRepos:
      '코드 상태: "Code health repos" 설정(Settings, Plugins, Bot Inbox)에 프로젝트를 "이름 = 소유자/저장소" 쌍으로, 세미콜론으로 구분해 적으세요.',
    standards: (violations, exceptions, anyViolation) =>
      anyViolation ? `기준 위반 ${violations}, 예외 ${exceptions}` : `기준 예외 ${exceptions}`,
    reviewed: (date) => `, ${date} 검토`,
    duplication: (lines) => `중복 ${lines}줄`,
    clones: (clones) => `클론 ${clones}개`,
    design: (errors) => `디자인 ${errors}`,
    smells: (smells) => `냄새 ${smells}`,
    words: (errors) => `용어 ${errors}`,
    checked: (date) => `${date} 확인`,
    neverChecked: '품질 검사가 실행된 적 없음',
    noCheck: 'GitHub 검사 없음',
    noWorkflow: 'GitHub에 factory-quality 워크플로 없음 (의도한 것이면 "Repos with no GitHub check" 설정에 추가)',
    wronglyListed: '"Repos with no GitHub check" 설정에서 제거하세요',
    missing: 'main에 quality-baseline.json 없음',
    reading: '읽는 중…',
    unreadable: (reason) => `읽을 수 없음: ${reason}`,
    inWindow: (change) => `30일 동안 ${change}`,
    unchanged: '30일 동안 변화 없음',
    newInWindow: '30일 안에 새로 생김',
    up: (by) => `${by} 증가`,
    down: (by) => `${by} 감소`,
    reviewedOn: (date) => `기준 ${date} 검토`,
    rose: (metric, by, project) => `${project} ${metric} ${by} 증가`,
    problem: {
      missing: (project) => `${project} 품질 기준 없음`,
      unreadable: (project) => `${project} 코드 상태 읽을 수 없음`,
      neverChecked: (project) => `${project} 품질 검사 실행된 적 없음`,
      noWorkflow: (project) => `${project} 품질 검사 워크플로 없음`,
      wronglyListed: (project) => `${project} GitHub 검사가 있는데 없는 것으로 등록됨`,
      stale: (project) => `${project} 품질 검사 오래됨`
    },
    metricNames: {
      'architecture:violations': '기준 위반',
      'architecture:exceptions': '기준 예외',
      'duplication:lines': '중복 줄',
      'duplication:clones': '중복 블록',
      'design:errors': '디자인 오류',
      'words:errors': '용어 오류',
      'smell:complex-function': '복잡한 함수',
      'smell:deep-nesting': '깊은 중첩',
      'smell:large-class': '큰 클래스',
      'smell:large-file': '큰 파일',
      'smell:long-function': '긴 함수',
      'smell:long-parameter-list': '긴 매개변수 목록'
    }
  },
  quality: {
    line: (pr) => (pr === null ? '품질:' : `#${pr} 품질:`),
    noChange: '변화 없음',
    notMeasured: { draft: '측정 안 됨 (초안)', running: '측정 안 됨 (실행 중)', none: '측정 안 됨 (결과 없음)' },
    reading: '읽는 중…',
    unreadable: (reason) => `읽을 수 없음: ${reason}`,
    unmeasured: '측정 안 됨',
    notInBaseline: '기준에 없음',
    worse: '품질 ↑'
  },
  statusPanel: {
    project: (name) => `${name} 코드 상태`,
    unchanged: (count, others) => `${others ? '나머지 ' : ''}${count}개 변화 없음`,
    showAll: (count) => `${count}개 모두 보기`
  },
  file: {
    open: (name) => `${name} 열기`,
    sealed: '여기서는 링크와 저장이 작동하지 않으며, 여기의 버튼은 봇에게 답하지 않습니다',
    empty: '이 파일은 비어 있습니다.',
    why: {
      waiting: () => '이 파일은 아직 NAS에서 복사되지 않아 표시할 수 없습니다.',
      unreachable: () => 'NAS에 연결할 수 없습니다.',
      failed: () => '이 파일을 읽지 못했습니다.',
      size: (limit) => `이 파일은 ${limit}를 넘어 표시할 수 없습니다.`,
      type: () => '이 파일은 표시할 수 없습니다. .md, .txt, .html 파일만 표시합니다.',
      missing: () => '이 파일을 읽을 수 없어 표시할 수 없습니다.',
      server: () => '이 파일은 다른 컴퓨터에 있어 표시할 수 없습니다.'
    }
  },
  picture: {
    section: '질문의 그림',
    open: (name) => `${name} 그림 크게 보기`,
    loading: (name) => `${name} 읽는 중…`,
    retry: '다시 시도',
    close: '닫기',
    previous: '이전 그림',
    next: '다음 그림',
    count: (at, total) => `${total}개 중 ${at}번째`,
    actual: '실제 크기',
    fit: '맞추기',
    line: (name, why) => `${name}: ${why}`,
    why: {
      waiting: '아직 NAS에서 복사되지 않았습니다. 1분 뒤에 다시 시도하세요.',
      unreachable: 'NAS에 연결할 수 없습니다.',
      failed: '이 그림을 읽지 못했습니다.',
      size: '이 그림은 10 MB를 넘어 표시할 수 없습니다.',
      type: '이 그림은 표시할 수 없습니다. PNG, JPEG, GIF, WebP만 표시합니다.',
      missing: '파일을 읽을 수 없어 이 그림을 표시할 수 없습니다.',
      server: '다른 컴퓨터에 있어 이 그림을 표시할 수 없습니다.',
      broken: '파일이 손상되어 이 그림을 표시할 수 없습니다.'
    }
  },
  merge: {
    section: '병합',
    button: (pr) => `${pr} 병합`,
    tip: (pr, base) => `확인하면 내 gh 로그인으로 GitHub에서 ${pr}을(를) ${base}에 병합합니다`,
    confirm: (pr, base) => `${pr}을(를) ${base}에 병합할까요?`,
    yes: '병합',
    cancel: '취소',
    merging: (pr) => `${pr} 병합 중…`,
    merged: (pr) => `${pr} 병합됨`,
    answered: (pr, bot) => `${pr} 병합됨. ${bot}에게 답변을 보냈습니다.`,
    iMerged: '병합했습니다',
    iMergedTip: (question) => `「병합했습니다」로 답변: ${question}`,
    notTold: (bot, reason) => `${bot}에게 알리지 못했습니다: ${reason}`,
    failed: (pr) => `${pr} 병합 안 됨:`,
    noMethod: '이 저장소는 허용하는 병합 방법이 없습니다',
    notMergedAway: (server, reason) =>
      `병합하지 않았습니다. ${server ?? '이 컴퓨터'}에서 항목을 다시 읽을 수 없습니다 (${reason}).`,
    notLinked: '이 풀 리퀘스트는 더 이상 항목에 연결되어 있지 않습니다',
    notSaidReady: (bot) => `아무것도 병합되지 않았습니다: ${bot}에서 더 이상 병합할 준비가 되었다고 하지 않습니다`,
    changed: {
      since: (pr) => `확인한 뒤에 ${pr}이(가) 바뀌었습니다.`,
      commits: '새 커밋이 있습니다.',
      base: (seen, now) => `이제 ${seen}이(가) 아니라 ${now}에 병합됩니다.`,
      unseen: '병합 안 됨: 어떤 커밋과 브랜치를 확인했는지 알 수 없습니다',
      nothing: '아무것도 병합하지 않았습니다.',
      look: '다시 보기'
    },
    notReady: {
      checking: '병합할 수 있는지 확인하는 중…',
      closed: '병합 안 됨: 이미 병합되었거나 닫혔습니다',
      draft: '아직 준비 안 됨: 초안입니다',
      conflict: '아직 준비 안 됨: 기준 브랜치와 충돌합니다',
      unknown: '아직 준비 안 됨: GitHub가 아직 병합 가능 여부를 확인하지 않았습니다',
      checks: '아직 준비 안 됨: 실패한 검사가 있습니다',
      cancelled: '아직 준비 안 됨: 취소된 검사가 있습니다',
      running: '아직 준비 안 됨: 검사가 아직 실행 중입니다',
      changes: '아직 준비 안 됨: 리뷰에서 변경을 요청했습니다',
      unread: '아직 준비 안 됨: 검사나 병합 상태를 읽지 못했습니다'
    },
    over: { merged: '이미 병합됨', closed: '병합 없이 닫힘' }
  },
  factory: {
    section: '팩토리 검사',
    checks: '검사:',
    failed: (count, names) => `${count}개 실패: ${names}`,
    running: (count, names) => `${count}개 실행 중${names ? `: ${names}` : ''}`,
    counted: {
      pass: (count) => `${count}개 통과`,
      skipped: (count) => `${count}개 건너뜀`,
      cancelled: (count) => `${count}개 취소`
    },
    none: '없음',
    notRead: '아직 읽지 않음',
    orca: { failure: '실패', pending: '실행 중', success: '통과' },
    checkFailed: (count, names) => `검사 ${count}개 실패 (${names})`,
    checksFailed: '검사 실패',
    countFailed: (count) => `검사 ${count}개 실패`,
    marker: '검사 실패',
    onPr: (number, words) => `#${number}: ${words}`
  },
  health: {
    title: '상태',
    allOk: (time) => `모든 검사 정상 · ${time}`,
    watchdogStalls: '감시가 알린 멈춘 에이전트',
    stalledNone: '멈춘 항목 없음',
    stalledSome: (count) => `${count}개 멈춤`,
    unread: (count) => `읽지 않은 답변 ${count}개`,
    machine: { laptop: '노트북 감시', nas: 'NAS 감시' },
    machineName: { laptop: '노트북', nas: 'NAS' },
    ran: (age) => `${age} 전 실행`,
    neverRan: '실행된 적 없음',
    checked: (time) => `${time} 확인`,
    stale: '오래됨',
    notReporting: '보고 없음',
    unreadable: (reason) => `읽을 수 없음: ${reason}`,
    notStatus: '상태 파일 형식을 패널이 읽을 수 없습니다',
    problem: {
      stale: (name) => `${name} 오래됨`,
      notReporting: (name) => `${name} 보고 없음`,
      unreadable: (name) => `${name} 읽을 수 없음`,
      erred: (name) => `${name} 오류 보고`
    },
    kinds: { tool_call: '도구 호출 멈춤', idle: '조용해짐', stalled: '작업 중 멈춤' }
  },
  days: { today: '오늘', yesterday: '어제', earlier: '이전' },
  stage: {
    no_reply: '아직 답장 없음',
    merged: '병합됨',
    fix_needed: '수정 필요',
    ready_to_merge: '병합 준비됨',
    pr_open: '풀 리퀘스트 열림',
    checks_running: '검사 진행 중',
    being_built: '만드는 중',
    mockup_ready: '시안 준비됨',
    waiting: '대기 중',
    not_started: '시작 전'
  },
  waitingOn: (note) => `대기 중: ${note}`,
  pr: {
    failing: '검사 실패',
    running: '검사 중',
    passed: '검사 통과',
    open: '열림',
    draft: '초안',
    merged: '병합됨',
    closed: '닫힘'
  },
  snooze: {
    tomorrow: '내일',
    monday: '월요일',
    week: '일주일 뒤',
    name: (day) => `${koDay(day)} 오전 9시까지 미루기`,
    when: (day) => `${koDay(day)} 오전 9시`
  },

  cutAt: (count) => `${count}개까지만 표시`,
  answerBody: (number, title, answers, replaces = null) =>
    [
      `항목 ${number} 「${title}」에 대한 소유자의 답변입니다. 봇 받은편지함 패널에서 보냈습니다.`,
      '',
      ...answers.map((answer) =>
        answers.length > 1
          ? `- ${answer.question}\n  답변: ${answer.reply}`
          : `질문: ${answer.question}\n답변: ${answer.reply}`
      ),
      '',
      ...(replaces ? [`${replaces}에 보낸 답변을 대신합니다.`, ''] : []),
      `답변에 따라 진행한 뒤 이 채팅에 회신하거나 orca bot item comment 또는 set 명령으로 ${number}번 항목을 업데이트하세요.`
    ].join('\n'),
  answerSubject: (number) => `항목 ${number}에 대한 답변`,
  nudgeBody: (number, title, why) =>
    [
      `소유자가 봇 받은편지함 패널에서 항목 ${number} 「${title}」을(를) 재촉했습니다. 작업이 멈춘 것 같습니다 (${why}).`,
      '',
      '작업 상황을 확인하고 다시 시작하거나, 왜 기다리는지 orca bot item comment 또는 set 명령으로 항목에 남기세요.'
    ].join('\n'),
  mergedSubject: (number) => `항목 ${number}의 풀 리퀘스트 병합됨`,
  mergedBody: (number, url, answer = null, replaces = null) =>
    [
      `소유자가 봇 받은편지함에서 ${url}을(를) 병합했습니다.`,
      '',
      ...(answer
        ? [`${number}번 항목의 질문에 대한 답변입니다.`, `질문: ${answer.question}\n답변: ${answer.reply}`, '']
        : []),
      ...(replaces ? [`이 답변은 ${replaces}에 보낸 답변을 대체합니다.`, ''] : []),
      `병합 다음 작업을 이어서 진행한 뒤 orca bot item comment 또는 set 명령으로 ${number}번 항목을 업데이트하세요.`
    ].join('\n'),
  nudgeSubject: (number) => `항목 ${number} 재촉`,
  noLongerStalled: '이 항목은 더 이상 멈춰 있지 않습니다.',
  pickAnAnswer: '답변을 선택하거나 입력하세요.',
  answerTooLong: (limit) => `답변이 ${limit.toLocaleString('ko')}자를 넘습니다. 줄여 주세요. 전송되지 않았습니다.`,
  noLongerNeedsYou: '이 항목에는 더 이상 답변이 필요하지 않습니다.',
  notAnswering: '응답 없음',
  computerUnknown: (bot) =>
    `${bot ?? '이 항목'}이(가) 어느 컴퓨터에 있는지 알 수 없어 아무것도 보내지 않았습니다. 새로 고친 뒤 다시 시도하세요.`,
  notSentTo: (bot, server, reason) =>
    `${server ?? '이 컴퓨터'}에 연결할 수 없어${bot ? ` ${bot}에게` : ''} 아무것도 보내지 않았습니다 (${reason}). 응답하면 다시 시도하세요.`,
  asksSomethingElse: (bot) => `${bot}에서 이제 다른 질문을 합니다. 아무것도 보내지 않았습니다.`,
  toMerge: (count) => `그중 병합할 항목 ${count}개`,
  alreadyAnswered: (bot) => `이미 답변을 보냈습니다. 아직 ${bot}에서 읽지 않았습니다.`,
  chatGone: 'Orca에서 채팅이 더 이상 열려 있지 않습니다.',
  readingYourAnswer: (bot, time) => `${bot}의 내 답변 확인 (${time} 전송)`,
  unreadable: (bots) => (bots.length === 1 ? `읽지 못한 봇: ${bots[0]}` : `읽지 못한 봇 ${bots.length}개`),
  tooltipNothing: (missing) => `봇 받은편지함 · 확인할 항목 없음${missing}`,
  tooltipWaiting: (cards, bots, missing) => `봇 받은편지함 · ${cards}${bots}${missing}`,
  tooltipFailed: (reason) => `봇 받은편지함 · 봇을 읽지 못했습니다 (${reason})`,
  notifyOne: (bot) => `${bot}에게 답변이 필요합니다`,
  notifyMany: (count) => `답변할 새 항목 ${count}개`,

  fields: { title: '제목', description: '설명', doneMeans: '완료 기준', status: '상태' },
  movedAfterAnswer: (to) => `답변 후 상태 변경 · ${to}`,
  moved: (to) => `상태 변경 · ${to}`,
  created: '항목 생성',
  editedFields: (fields) => `수정한 필드: ${fields}`,
  edited: '수정됨',

  focus: {
    needYou: (count) => `${count}개가 답변 대기 중`,
    hint: '작업 중인 항목을 고정하세요. 이어지는 항목과 함께 맨 위에 머물고 나머지는 접힙니다.',
    pin: '새 스레드로 고정',
    pinItem: (title) => `${title} 항목을 새 스레드로 고정`,
    add: '스레드에 추가',
    addItem: (title) => `${title} 항목을 스레드에 추가`,
    unpin: '이 스레드 고정 해제',
    unpinThread: (name) => `${name} 고정 해제`,
    clear: '치우기',
    clearThread: (name) => `${name} 치우기`,
    save: '저장',
    cancel: '취소',
    useBotTitle: '봇의 제목 사용',
    itemsOf: (name) => `${name}의 항목`,
    item: (title) => `항목: ${title}`,
    takeOutItem: (title) => `${title} 항목을 이 스레드에서 빼기`,
    needsAnswer: '답변 필요',
    sent: '답변 보냄',
    working: '봇이 작업 중',
    unread: '지금은 읽을 수 없음',
    moreUnread: (count) => `${count}개는 읽을 수 없음`,
    allDone: (count, time) => (count === 1 ? `${time}에 항목 완료` : `항목 ${count}개 모두 완료, 마지막은 ${time}`),
    allClosed: (count, time) => (count === 1 ? `${time}에 항목 취소됨` : `항목 ${count}개 모두 닫힘, 마지막은 ${time}`),
    closedAt: (status, time) => `${time}에 ${status}`,
    newFrom: (count, bot) => `${bot}의 새 항목 ${count}개, 이 스레드에 없음`,
    addStray: '추가',
    addStrayItem: (title) => `${title} 항목을 이 스레드에 추가`,
    leaveOut: '제외',
    leaveOutItem: (title) => `${title} 항목을 이 스레드에서 제외`,
    moreInList: (count) => `목록에 ${count}개 더`,
    addToWhich: '어느 스레드에 추가할까요?',
    holdsThree: '집중에는 스레드를 세 개까지 둘 수 있습니다.',
    inPlaceOf: '이 스레드 대신 넣기:',
    goBack: '바뀐 스레드의 항목은 목록으로 돌아갑니다.',
    others: (count) => (count ? `다른 항목 ${count}개` : '다른 항목 없음'),
    fresh: (count) => `새 항목 ${count}개`,
    pinned: (title) => `${title} 고정됨`,
    added: (title, name) => `${title} 항목을 ${name}에 추가함`,
    backInList: (title) => `${title} 항목이 목록으로 돌아감`,
    notSaved: '집중을 변경하지 못했습니다'
  },
  turn: {
    yours: '내 차례',
    next: '다음, 역시 답변 필요',
    none: '고정한 항목 중 답변할 것이 없습니다.',
    bots: '봇 차례',
    threads: (count) => `스레드 ${count}개`,
    stalled: (count) => `멈춤 ${count}개`,
    newItems: (count) => `새 항목 ${count}개`,
    show: '보기',
    close: '닫기',
    fold: '접기',
    questions: (count) => `질문 ${count}개`,
    newQuestions: (fresh, of) => (fresh < of ? `질문 ${of}개, 새 질문 ${fresh}개` : `새 질문 ${of}개`),
    answered: (count, of) => `${of}개 중 ${count}개 답변함`,
    begun: '답변 작성 중',
    notSent: '답변함, 보내지 않음',
    notRead: (time) => `${time}에 답변함, 아직 읽지 않음`,
    ready: '병합 가능',
    leaving: '몇 초 뒤 전송',
    working: '작업 중',
    edit: '스레드 편집',
    editThread: (name) => `${name} 스레드 편집`,
    name: '이 스레드의 이름, 집중에서만 사용',
    addItem: '항목 추가',
    takeOut: '빼기',
    questionOf: (at, of) => (of === 1 ? '질문 1개' : `질문 ${of}개 중 ${at}번째`),
    changing: (at, of) => (of === 1 ? '답변 바꾸는 중' : `질문 ${at}, 답변 바꾸는 중`),
    youWereHere: '여기까지 했습니다',
    keepAnswer: '내 답변 유지',
    notWhileOpen: '열려 있는 동안에는 아무것도 보내지 않습니다. 다른 답변은 그대로 유지됩니다.',
    changed: '(바꿈)',
    changeAnswer: '답변 바꾸기',
    changeAnswerTo: (question) => `다음 질문의 답변 바꾸기: ${question}`,
    recommended: '추천',
    yourAnswer: '내 답변',
    ownWords: '직접 답변 쓰기',
    pickSeveral: '여러 답변을 고를 수 있습니다.',
    addWords: '직접 덧붙이기',
    sendPicks: '보내기',
    nextQuestion: '다음 질문',
    leavesWithNext: '아직 보내지 않았습니다. 이 카드에서 다음 답변을 할 때 함께 보냅니다.',
    earlierStays: '고른 것이 없어 이전 답변이 그대로 유지됩니다.',
    useThis: '이 답변 사용',
    sendNow: (count) => (count === 1 ? '이 답변 지금 보내기' : `답변 ${count}개 지금 보내기`),
    send: (count) => (count === 1 ? '이 답변 보내기' : `답변 ${count}개 보내기`),
    closedBefore: (count) => (count === 1 ? '답변을 보내지 않았습니다.' : `답변 ${count}개를 보내지 않았습니다.`),
    replaced: (bot) => `${bot}에서 이제 다른 질문을 합니다. 아무것도 보내지 않았습니다.`,
    stillFit: (count, of) => `답변 ${of}개 중 ${count}개는 그대로 쓸 수 있습니다.`,
    wordsMove: '직접 쓴 내용은 새 질문의 답변란으로 옮겨집니다.',
    movedHere: '이전 질문에 쓴 내용입니다. 사용하기 전에는 전송되지 않습니다.',
    aboutNew: '새 질문에 관한 내용입니다.',
    showNew: '새 질문 보기',
    snoozeUntil: '나중에…',
    setAside: (count) => (count > 1 ? `질문 ${count}개를 다음까지 미루기` : '다음까지 미루기'),
    evidence: '근거',
    evidenceFor: (bot) => `${bot}의 질문`,
    pictures: (count) => `그림 ${count}개`,
    pullRequests: (count) => `풀 리퀘스트 ${count}개`,
    links: '근거',
    history: '기록',
    toReplies: '답변으로 돌아가기',
    enlarge: '누르면 커집니다',
    checksPassed: (base) => `검사 통과, ${base}와 충돌 없음`,
    noChecks: (base) => `이 풀 리퀘스트에는 검사가 없음, ${base}와 충돌 없음`,
    notPinned: '고정 안 함:',
    nothingWaits: '확인할 항목 없음',
    inboxSum: (total, pinned, rest) => (pinned === null ? total : `${total}: 고정 ${pinned}개, 고정 안 함 ${rest}개`),
    ofThemNew: (fresh, count) => (count === 1 ? '새 항목' : `그중 새 항목 ${fresh}개`),
    allItems: (count) => `전체 ${count}개`,
    allNotPinned: '고정하지 않은 전체 항목',
    piles: {
      ready: (count) => `병합 가능 ${count}개`,
      lastHour: (count) => `최근 1시간 ${count}개`,
      earlier: (count) => `오늘 앞서 ${count}개`,
      quiet: (count) => `5일 이상 활동 없음 ${count}개`,
      questions: (count) => `질문 ${count}개`,
      others: (count) => `다른 질문 ${count}개`
    },
    lists: {
      recent: '최근',
      lastHour: '최근 1시간',
      earlier: '오늘 앞서',
      quiet: '5일 이상 활동 없음',
      questions: '질문',
      others: '다른 질문'
    }
  },
  requests: {
    inbox: '받은함',
    tab: '요청',
    views: '받은함 또는 요청',
    stages: { agreed: '합의됨', designed: '설계됨', built: '구현됨', merged: '병합됨', released: '출시됨' },
    stageOf: (stage) => `단계: ${stage}`,
    itemsDone: (done, total) => `${total}개 중 ${done}개 완료`,
    stepsDone: (done, total) => `${total}단계 중 ${done}단계 완료`,
    noItems: '아직 항목 없음',
    waiting: '답변 필요: ',
    moreWaiting: (count) => ` 외 ${count}개`,
    itemsOf: (title) => `${title}의 항목`,
    released: (count) => `이번 주 출시됨 (${count})`,
    partOf: (title) => `${title}의 일부`,
    notFound: '요청을 찾을 수 없음',
    none: '열린 요청 없음',
    howTheyAppear: '기능을 요청하면 봇이 요청을 열고, 그 요청에서 나뉜 항목이 여기 아래에 보입니다.'
  },
  panel: {
    title: '봇 받은편지함',
    filterByBot: '봇 또는 그룹으로 필터링',
    filterByTopic: '주제로 필터링',
    showAll: '모든 작업',
    anyBotChip: '모든 봇',
    groups: '그룹',
    bots: '봇',
    legend: {
      in_progress: '봇이나 그 작업자가 지금 처리하고 있습니다.',
      waiting: '검사, 배송, 답장처럼 봇 밖의 일을 기다립니다.',
      planned: '합의했지만 아직 시작하지 않았습니다.'
    },
    snoozedCount: (count) => `나중에 보기 ${count}개`,
    all: '전체',
    botTitle: (bot, needsYou, open) => `${bot} · ${needsYou ? `답변 필요 ${needsYou}개 · ` : ''}열린 항목 ${open}개`,
    botLabel: (bot, needsYou) => `${bot}${needsYou ? ` · 답변 필요 ${needsYou}개` : ''}`,
    groupTitle: (group, members, needsYou, open) =>
      `${group} · ${members.join(', ')}\n${needsYou ? `답변 필요 ${needsYou}개 · ` : ''}열린 항목 ${open}개`,
    groupLabel: (group, members, needsYou) =>
      `${group} 그룹: ${members.join(', ')}${needsYou ? ` · 답변 필요 ${needsYou}개` : ''}`,
    inGroup: (bot, group) => `${bot} (${group})`,
    openGroupChat: (group) => `${group} 그룹 대화 열기`,
    linkedPrs: '연결된 풀 리퀘스트',
    prsHead: '풀 리퀘스트',
    prsIn: (repo) => `풀 리퀘스트 · ${repo}`,
    prNumber: (number) => `PR #${number}`,
    prNotRead: '아직 읽지 않음',
    morePrs: (count) => `풀 리퀘스트 ${count}개 더`,
    openPr: (ref, state) => `GitHub에서 ${ref} 열기${state ? ` · ${state}` : ''}`,
    snoozedBringBack: (day) => `${day}까지 미룸 · 지금 보기`,
    snoozedInOrca: (day) => `Orca에서 ${day}까지 미룸`,
    snoozedUntil: (day) => `${day}까지 미룸`,
    snooze: '미루기',
    snoozeMenu: '다시 표시할 시간',
    waitLine: {
      needsYou: '답변 필요',
      answered: '내 답변을 아직 읽지 않음',
      waiting: '대기 중',
      working: '작업 중',
      planned: '작업 예정'
    },
    notSent: '답변을 보내지 못했습니다.',
    send: (reply) => (reply ? `「${reply}」 보내기` : '답변 보내기'),
    sending: '전송 중…',
    openChatOf: (bot) => `${bot} 채팅 열기`,
    openChat: '채팅 열기',
    sentTo: (bot) => `${bot}에게 답변을 보냈습니다. 봇이 항목을 이어서 처리합니다.`,
    loadingItem: '항목 읽는 중',
    unreadableContent: (reason) => `항목을 읽지 못했습니다 · ${reason}`,
    botAsks: '봇의 질문',
    itemStands: '항목 현황',
    recommended: '추천',
    moreReplies: (count) => `채팅에 답변 ${count}개 더 있음`,
    ownAnswer: '기타: 직접 입력',
    yourAnswer: '내 답변',
    write: '답변을 입력하세요…',
    moreQuestions: (count) => `채팅에 질문 ${count}개 더 있음`,
    showLess: '접기',
    details: '세부 정보',
    history: '기록',
    brief: {
      scope: '범위',
      risk: '위험',
      situation: '상황',
      evidence: '근거와 링크',
      rating: { low: '낮음', medium: '중간', high: '높음' }
    },
    older: (count) => `이전 기록 ${count}개 보기`,
    you: '나',
    fileElsewhere: (name, on) => `${name}: 이 파일은 ${on ?? '이 컴퓨터'}에 있어 여기서 열 수 없습니다.`,
    youSaid: (time) => `${time}에 내가 한 답변: `,
    sentAt: (time) => `${time} 전송됨`,
    changeAnswer: '답변을 바꾸려면 다른 답을 고르세요.',
    newSince: '지난 방문 이후 새 요청',
    newPrefix: '새 항목, ',
    prOf: (ref, label) => `${ref} · ${label}`,
    undoTitle: (reply) => `「${reply}」 전송 취소 (4초)`,
    undoLabel: (reply) => `「${reply}」 전송 취소`,
    undo: '취소',
    change: '바꾸기',
    answersLeave: '몇 초 뒤 답변이 전송됩니다.',
    sendNow: '지금 보내기',
    sendAgain: '다시 보내기',
    answerLeaves: (reply) => `「${reply}」 답변이 몇 초 뒤 전송됩니다.`,
    sendingNow: '전송 중',
    sentShort: (bot) => `${bot}에게 전송됨`,
    withPictures: (count) => `질문에 그림 ${count}개`,
    replyTip: (reply, bot) => `${bot}에게 「${reply}」 답장하기`,
    replyLabel: (reply, bot) => `${bot}에게 「${reply}」 답장하기`,
    snoozeTomorrowKey: '내일 오전 9시까지 미루기 (R)',
    snoozeTomorrow: '내일 오전 9시까지 미루기',
    itemWord: '항목',
    quickSent: (reply, bot, number) =>
      `${bot}에게 「${reply}」 답변을 보냈습니다. ${bot}에서 읽을 때까지 ${number}번 항목이 목록에 남습니다.`,
    chatNotOpened: '채팅을 열지 못했습니다.',
    refresh: '새로 고침',
    readFailed: '항목을 읽지 못했습니다.',
    reading: '항목을 읽는 중…',
    cannotRead: '읽기 실패',
    nothing: '답변할 항목이 없습니다',
    carryOn: '봇이 다음 요청을 보내면 여기에 표시됩니다.',
    partial: '일부 봇을 읽지 못했습니다.',
    failure: (bot, reason) => `${bot} · ${reason}`,
    away: (who, since) => `${who} 응답 없음${since ? ` · ${since} 기준 표시` : ''}`,
    someAway: (count, computer, since) =>
      `${computer}의 봇 ${count}개 응답 없음${since ? ` · ${since} 기준 표시` : ''}`,
    saved: (time) => `${time}에 저장됨 · 봇을 읽는 중…`,
    thisComputer: '이 컴퓨터',
    refreshFailed: '최근 갱신 실패',
    noneFiltered: '필터에 맞는 항목이 없습니다',
    pickOther: '다른 주제나 봇을 선택하세요.',
    keysTitle: '키보드 단축키',
    keys: {
      move: '다음 또는 이전 항목',
      send: '추천 답변 보내기',
      pick: '열린 질문에 답하기',
      fold: '펼치기 또는 접기',
      snooze: '내일 오전 9시까지 미루기',
      chat: '봇 채팅 열기',
      help: '도움말 표시 또는 숨기기'
    }
  }
}

/** The strings of the language in use, read at each call so a test can switch it. */
export const t = (): Strings => ({ en, fr, ko })[current]
