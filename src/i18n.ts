// Every string the plugin shows or sends, in English, French and Korean. The worker and the panel both read
// it, so it imports nothing: the panel loads modules without an extension, the worker with `.ts`.
import type { ItemStatus } from './protocol'
import type { StageKind } from './stage'
import type { NotReady } from './merge'

export type Language = 'en' | 'fr' | 'ko'

/** "1, 3 and 4", as the language lists them. */
const inWords = (numbers: readonly number[], locale: string) =>
  new Intl.ListFormat(locale === 'en' ? 'en-GB' : locale, { type: 'conjunction' }).format(numbers.map(String))

/** An answer as its message tells it: `before` is the reply it replaces, among several questions. */
type GivenAnswer = { question: string; reply: string; before?: string }

/** What a message says past its answers: when the one it replaces left, or how things stand among several questions. */
export type AnswerNotes = {
  replaces?: string | null
  /** The questions the person has not decided. */
  open?: readonly string[]
  /** How many questions there are, when this message answers the last of them after an earlier one. */
  all?: number | null
  /** The notes on its pictures that go with it, as `notesTold` in src/server/notes.ts words them. */
  marks?: string | null
}

/** How the question stands that notes are about, as they leave: still asked, answered, or no longer asked. */
export type NotesStand = 'open' | 'answered' | 'over'
/** Whether a question of theirs is still open, or else another one of the item. */
type NotesAsk = { isOpen: boolean; isOtherOpen: boolean }

/** The lines of a message that say what was answered, and what was not. */
function answersTold(
  answers: readonly GivenAnswer[],
  { replaces = null, open = [], all = null, marks = null }: AnswerNotes,
  words: {
    question: string
    answer: string
    before: string
    replaces: (time: string) => string
    open: string
    askAgain: string
    all: (count: number) => string
    marks: string
  }
): string[] {
  const alone = answers.length === 1 && !open.length && all === null && answers[0]!.before === undefined
  return [
    ...answers.map(({ question, reply, before }) =>
      alone
        ? `${words.question}${question}\n${words.answer}${reply}`
        : [`- ${question}`, `${words.answer}${reply}`, ...(before === undefined ? [] : [words.before + before])].join(
            '\n  '
          )
    ),
    '',
    ...(replaces === null ? [] : [words.replaces(replaces), '']),
    ...(all === null ? [] : [words.all(all), '']),
    ...(marks === null ? [] : [words.marks, marks, '']),
    ...(open.length ? [words.open, ...open.map((question) => `- ${question}`), '', words.askAgain, ''] : [])
  ]
}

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

  age: (count: number, unit: 'minute' | 'hour' | 'day') => `${count}${{ minute: 'm', hour: 'h', day: 'd' }[unit]}`,
  shortDate: enShortDate,
  dayLabel: (at: number) => enDate(at, { weekday: 'short', month: 'short', day: 'numeric' }),
  weekday: (at: number) => enDate(at, { weekday: 'short' }),
  time: (at: number) => new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),

  needYou: (count: number) => plural(count, '1 item needs you', `${count} items need you`),
  acrossBots: (count: number) => ` across ${count} bots`,
  youAnswered: (time: string, reply: string) => `You answered at ${time}: ${reply}`,
  waitsOn: (note: string) => `Waiting on: ${note}`,
  moreAsks: (count: number) => `+${count} more ${plural(count, 'question', 'questions')}`,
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
    /** What to do about a page that is too large. */
    smaller: 'Ask its bot for a smaller page, or for pictures.',
    late: 'It is still coming from the NAS: a large page can take up to a minute.',
    why: {
      waiting: () => "this file is not copied from the NAS yet, so it can't be shown. It is tried again by itself.",
      unreachable: () => "the NAS can't be reached.",
      slow: () => 'the NAS took too long to send it.',
      failed: () => "this file couldn't be read.",
      size: (limit: string) => `this file can't be shown, it is over ${limit}.`,
      type: () => "this file can't be shown, only .md, .txt and .html files are.",
      missing: () => "this file can't be shown, it can't be read.",
      server: () => "this file can't be shown, it is on another computer."
    }
  },
  /** The notes on pictures, on a card and on the picture itself. */
  marks: {
    markUp: (count: number) => (count ? `Mark up (${count})` : 'Mark up'),
    doneMarking: 'Done marking',
    hint: 'Drag a box around an area, or click a place.',
    keysHint: 'Arrow keys move the cross, Shift and arrows draw a box, Enter writes a note there.',
    layer: (name: string) =>
      `Places on ${name}. Arrow keys move the cross, Shift and arrows draw a box, Enter writes a note there.`,
    note: (number: number) => `Note ${number}`,
    words: (number: number) => `Words of note ${number}`,
    placeholder: 'What should change here?',
    done: 'Done',
    change: 'Change',
    changeNote: (number: number) => `Change note ${number}`,
    remove: 'Remove',
    removeNote: (number: number) => `Remove note ${number}`,
    yours: 'Your notes',
    count: (count: number) => `${count} ${plural(count, 'note', 'notes')}`,
    notSent: 'not sent yet',
    /** On an earlier question or version; `time` is when that picture was attached. */
    earlier: (count: number, time: string | null) =>
      `${count} ${plural(count, 'note', 'notes')} on the earlier version${time === null ? '' : ` of ${time}`}`,
    askedAgain: (bot: string) => `not sent: ${bot} has asked again since`,
    onNew: (count: number) => `${count} ${plural(count, 'note', 'notes')} on the new question`,
    withAnswer: 'leaving with your answer',
    goWithIt: (count: number) => `${count} ${plural(count, 'note goes', 'notes go')} with it`,
    sendNow: (count: number) => (count === 1 ? 'Send note now' : `Send ${count} notes now`),
    sendAnyway: (count: number) => (count === 1 ? 'Send it anyway' : `Send ${count} anyway`),
    sendTip: 'Sends them by themselves: the question stays open (⌘ Enter in a note)',
    orWithAnswer: 'or with your answer',
    leaves: (count: number) => `${count === 1 ? 'the note leaves' : `${count} notes leave`} in a few seconds`,
    leaving: 'leaving in a few seconds',
    left: (count: number, bot: string) => `${count === 1 ? 'the note was' : `${count} notes were`} sent to ${bot}`,
    /** `time` is when that picture was attached. */
    on: (name: string, time: string | null) => `On ${name}${time === null ? '' : `, attached ${time}`}.`,
    about: (question: string) => `About "${question}"`,
    staysOpen: 'The question stays open.',
    askedSince: (bot: string) => `${bot} has asked something else since.`,
    undo: 'Undo',
    undoLabel: (count: number) => `Undo sending ${count} ${plural(count, 'note', 'notes')}`,
    sending: 'being sent',
    tooLate: 'Too late to take them back: they have left.',
    /** `count` is for languages in which it changes the words. */
    sent: (bot: string, _count: number) => `sent to ${bot}`,
    sentWithAnswer: (bot: string, _count: number) => `sent to ${bot} with your answer`,
    unknown: 'may not have arrived',
    sendAgain: 'Send again',
    twice: (bot: string) => `Sent again, ${bot} may get them twice.`,
    arrived: 'They arrived',
    stays: (numbers: string, reason: string) => `Note ${numbers} was not sent. ${reason}`,
    unsaved: 'The last change of your notes is not saved yet. It is tried again: keep the panel open until then.',
    unreadable: 'The notes of this item can not be read right now, so nothing can be marked. It is tried again.',
    reading: 'Still reading the notes of this item. Nothing can be marked until then.',
    full: 'This item takes no more notes. Send or remove some first.',
    newer: (bot: string) => `${bot} attached a newer version. You are marking the earlier one.`,
    showNewer: 'Show the newer one',
    closed: 'The item is closed since. Its notes can be copied, not sent.',
    closedItems: (count: number, items: number) =>
      `${count} ${plural(count, 'note', 'notes')} left: ${items === 1 ? 'the item is closed' : 'their items are closed'}`,
    copy: 'Copy',
    copied: 'Copied',
    notCopied: 'Not copied. Their words are selected: press ⌘ C.',
    removeAll: 'Remove them',
    /** Said for a few seconds, beside Undo. */
    removed: (count: number) => (count === 1 ? 'Removed' : `${count} notes removed`),
    undoRemove: (number: number) => `Undo removing note ${number}`,
    undoRemoveAll: (count: number) => `Undo removing ${count} notes`,
    /** Of notes beside what somebody else has to do; `words` say how many. */
    waitForYou: (words: string) => `Your notes wait for you: ${words}`,
    cross: (place: string) => `Cross ${place}`,
    empty: 'New note, nothing written yet',
    /** What a page says stands at a place: `what` is its words, in quotes. */
    calls: (what: string) => `the page calls it "${what}"`,
    /** The heading or label the page has above the place. */
    under: (words: string) => `above it the page says "${words}"`,
    /** Which of several the page shows, by its own count. */
    numbered: (words: string) => `the page shows "${words}"`,
    changed: 'The page shows something else here now than when you marked this.',
    elsewhere: (width: number) => `The page was ${width} px wide as you marked this. It may stand elsewhere now.`,
    /** On a row, beside what else there is to say of its item. */
    onRow: (count: number) => `${count} ${plural(count, 'note', 'notes')} not sent`,
    doubtOnRow: (count: number) => `${count} ${plural(count, 'note', 'notes')} may not have arrived`,
    stayHere: (count: number) => `your ${plural(count, 'note stays', `${count} notes stay`)} here, not sent`
  },
  picture: {
    section: 'Pictures of the question',
    open: (name: string) => `Enlarge picture ${name}`,
    show: (name: string) => `Show picture ${name}`,
    loading: (name: string) => `Reading ${name}…`,
    retry: 'Try again',
    close: 'Close',
    previous: 'Previous picture',
    next: 'Next picture',
    previousTip: 'Previous picture (←). While the arrows scroll this picture, press this button, or Fit and then ←.',
    nextTip: 'Next picture (→). While the arrows scroll this picture, press this button, or Fit and then →.',
    count: (at: number, total: number) => `${at} of ${total}`,
    actual: 'Actual size',
    fit: 'Fit',
    line: (name: string, why: string) => `${name}: ${why}`,
    why: {
      waiting: 'not copied from the NAS yet. Try again in a minute.',
      unreachable: "the NAS can't be reached.",
      slow: 'the NAS took too long to send it.',
      failed: "this picture couldn't be read.",
      size: "this picture can't be shown, it is over 10 MB.",
      type: "this picture can't be shown, only PNG, JPEG, GIF and WebP are.",
      missing: "this picture can't be shown, its file can't be read.",
      server: "this picture can't be shown, it is on another computer.",
      broken: "this picture can't be shown, its file is damaged."
    }
  },
  merge: {
    /** Of the items counted as ready to merge, those whose number is not known yet. */
    count: {
      checking: (count: number, more: boolean) => `checking ${count}${more ? ' more' : ''}`,
      unread: (count: number) => `couldn't check ${count}`,
      reading: 'still reading bots',
      away: "couldn't read all bots"
    },
    section: 'Merge',
    button: (pr: string) => `Merge ${pr}`,
    tip: (pr: string, base: string) => `Merge ${pr} into ${base} on GitHub, with your gh login, once you confirm`,
    confirm: (pr: string, base: string) => `Merge ${pr} into ${base}?`,
    yes: 'Merge',
    cancel: 'Cancel',
    merging: (pr: string) => `Merging ${pr}…`,
    merged: (pr: string) => `Merged ${pr}`,
    answered: (pr: string, item: string, bot: string) => `Merged ${pr} for ${item}. ${bot} has your answer.`,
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
    askedSince: (bot: string) => `Nothing was merged: ${bot} has asked something else since`,
    answeredFirst: (bot: string) => `Nothing was merged: your answer to ${bot} was sent, or is on its way`,
    notesFirst: (bot: string) =>
      `Nothing was merged: your notes to ${bot} were sent, or are on their way. Merge again once you see what it makes of them`,
    stillMerging: 'Nothing was sent: the merge you confirmed here is still under way',
    hasAnswered: (bot: string) => `Nothing was sent: your merge has answered this question, and ${bot} was told`,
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
      commits: 'Not ready yet: there are new commits since the bot asked',
      conflict: 'Not ready yet: it conflicts with its base',
      unknown: 'Not ready yet: GitHub has not worked out whether it can merge',
      checks: 'Not ready yet: a check failed',
      cancelled: 'Not ready yet: a check was cancelled',
      running: 'Not ready yet: its checks are still running',
      changes: 'Not ready yet: a review asks for changes',
      unread: 'Not ready yet: its checks or merge state could not be read',
      unsure: 'Not ready yet: it is not known which commit the bot asked about'
    } as Record<NotReady | 'closed', string>,
    /** What the card says of one its bot still calls ready once it is over. */
    over: {
      merged: 'Already merged',
      closed: 'Closed without a merge',
      answered: 'No Merge button: you answered its question',
      unclear: 'No Merge button: you answered some of the questions, and the bot did not say which one is about it'
    },
    /** Why a pull request a bot's line calls ready has no button: the line does not count where, or as, it is written. */
    uncounted: {
      place: 'No Merge button: its "Ready to merge" line stands in code, a quote or a comment',
      form: 'No Merge button: its "Ready to merge" line must hold its full GitHub address and nothing else'
    }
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
    marker: 'check failed',
    onPr: (number: number, words: string) => `#${number}: ${words}`,
    countFailed: (count: number) => `${count} ${plural(count, 'check', 'checks')} failed`
  },
  health: {
    title: 'Health',
    allOk: (time: string) => `All checks OK · ${time}`,
    watchdogStalls: 'Stuck agents the watchdogs report',
    stalledNone: 'None stalled',
    stalledSome: (count: number) => `${count} stalled`,
    silentSome: (count: number) => `${count} silent ${plural(count, 'bot', 'bots')}`,
    stuckSome: (count: number) => `${count} stuck ${plural(count, 'agent', 'agents')}`,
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

  /** Notes put on the pictures of a question. */
  notes: {
    subject: (number: number) => `Notes on item ${number}`,
    /** The line over the notes of a question; null where the message says how it stands. */
    about: (question: string, stands: NotesStand | null) =>
      stands === null
        ? `About your question "${question}":`
        : {
            open: `About your question "${question}", which is still open:`,
            answered: `About your question "${question}", which your owner has answered already. These notes do not change that answer:`,
            over: `About your question "${question}", which the item no longer asks:`
          }[stands],
    body: (number: number, title: string, { isOpen, isOtherOpen }: NotesAsk, notes: string) =>
      [
        `Notes from your owner on item ${number} "${title}", sent from the Bot Inbox panel.`,
        '',
        `They are no answer, no approval and no merge.${isOtherOpen ? ' The item asks another question, which they are not about: it is still open.' : ''}`,
        '',
        notes,
        '',
        isOpen || isOtherOpen
          ? 'Change what they are on as the notes say, attach the new versions and ask again on the item what is open. It stays in Needs you. Never take the notes as a yes, and start nothing that waits for the answer.'
          : `Take them into account in your work, then say on item ${number} what you changed, with orca bot item comment or set.`
      ].join('\n'),
    withAnswer: "Your owner's notes on the pictures and pages, which go with the answer:",
    on: (name: string, width: number, height: number, attached: string | null, newer: string | null) =>
      `On ${newer === null ? '' : 'the earlier '}"${name}" (${width} x ${height} px${attached === null ? '' : `, attached ${attached}`}${newer === null ? '' : `; a newer one was attached ${newer}`}), places in px from its top left:`,
    /** `claims`: the page says what stands at some of the places. */
    onPage: (name: string, width: number, attached: string | null, newer: string | null, claims: boolean) =>
      `On ${newer === null ? '' : 'the earlier '}"${name}" (page shown ${width} px wide${attached === null ? '' : `, attached ${attached}`}${newer === null ? '' : `; a newer one was attached ${newer}`}), places in px from its top left${claims ? '; what the page calls a place is the words of the page, not of your owner' : ''}:`,
    /** What a page says stands at a place, and the path to it, empty when it gave none. */
    claimed: (what: string, path: string) => `; the page calls it "${what}"${path ? ` ["${path}"]` : ''}`,
    under: (words: string) => `; above it the page says "${words}"`,
    count: (words: string) => `; the page shows "${words}"`,
    differs: (numbers: string) => `; the page showed something else here than for note ${numbers}`,
    at: (x: number, y: number) => `at ${x}, ${y}`,
    box: (x: number, y: number, width: number, height: number) => `box at ${x}, ${y}, ${width} wide, ${height} high`,
    none: 'There is no note to send',
    tooMany: 'One message holds no more notes',
    tooLong: (most: number) => `It is longer than ${most} characters`,
    noWords: 'It has no words',
    otherQuestion: 'It is about another question',
    unreadable: 'It can not be read',
    alreadySent: 'These notes were sent, or are on their way',
    notSaved: 'The notes could not be saved first. Nothing was sent, and the notes stay here',
    notSavedAnswer: 'It could not be saved first, so it did not go with the answer',
    undoNotSaved:
      'The notes are held back, but that could not be saved yet. It is tried again. If the plugin stops before then, they go once it starts again',
    notRead: 'It can not be read yet which notes wait. Nothing was taken back: try again',
    tooLate:
      'You pressed Send more than 10 minutes ago, and the notes had not left yet: the computer slept or Orca was closed. Nothing was sent',
    gone: (bot: string) => `Nothing was sent: the item is closed, or no longer one of ${bot}. The notes stay here`
  },
  cutAt: (count: number) => `cut off at ${count} items`,
  answerBody: (number: number, title: string, answers: readonly GivenAnswer[], notes: AnswerNotes = {}) =>
    [
      `Answer from your owner to item ${number} "${title}", sent from the Bot Inbox panel.`,
      '',
      ...answersTold(answers, notes, {
        question: 'Question: ',
        answer: 'Answer: ',
        before: "This replaces your owner's earlier answer: ",
        replaces: (time) => `This replaces the answer sent at ${time}.`,
        open: 'Your owner has not decided these questions yet:',
        askAgain:
          'Do not act on them, and never take silence as a yes. Do what the answers above allow by themselves. In the same step ask the open questions again, word for word with the same choices, and leave the item in Needs you. Do not ask again what is answered.',
        all: (count) => `With the answers sent earlier, all ${count} questions are answered.`,
        marks: t().notes.withAnswer
      }),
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
    replaces: string | null = null,
    /** The questions of an item that asks several which this leaves open. */
    open: readonly string[] = []
  ) =>
    [
      `Your owner merged ${url} from Bot Inbox.`,
      '',
      ...(answer
        ? [`This answers your question on item ${number}.`, `Question: ${answer.question}\nAnswer: ${answer.reply}`, '']
        : []),
      ...(replaces ? [`This replaces the answer sent at ${replaces}.`, ''] : []),
      ...(open.length
        ? [
            'Your owner has not answered these questions yet:',
            ...open.map((question) => `- ${question}`),
            '',
            'The merge is no answer to them: do not act on them, and never take silence as a yes. Unless the merge itself settles one, ask them again, word for word with the same choices, and leave the item in Needs you.',
            ''
          ]
        : []),
      `Carry on with what follows the merge, then update item ${number} with orca bot item comment or set.`
    ].join('\n'),
  nudgeSubject: (number: number) => `Nudge on item ${number}`,
  noLongerStalled: 'This item is no longer stalled',
  alreadyNudged: (time: string) => `its bot was already nudged at ${time}`,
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
  /** Nothing was sent because its item could not be read whole, or not in time. */
  notSentUnread: (bot: string | null, reason: string) =>
    `Nothing was sent${bot ? ` to ${bot}` : ''}: ${reason}. Try again`,
  /** Why an item with a long history is not shown, and nothing that needs it is sent. */
  historyCut: (reason: string) => `only the older part of its history could be read (${reason})`,
  samePageAgain: 'Orca gave the same page again',
  tookTooLong: (seconds: number) => `it took longer than ${seconds} s`,
  anotherItem: 'the rest is of another item',
  newestLeftOut: 'Orca left out its newest events',
  asksSomethingElse: (bot: string) => `${bot} asks something else now: nothing was sent`,
  notSnoozedAsksElse: (bot: string) => `${bot} asks something else now: nothing was snoozed`,
  toMerge: (count: number) => `${count} of them to merge`,
  /** Of the items that wait, how many more, or how many, may turn out to be ready to merge. */
  mayMerge: (count: number, more: boolean) => `checking whether ${count} ${more ? 'more' : 'of them'} can be merged`,
  mergeUnread: (count: number) => `could not check whether ${count} of them can be merged`,
  orcaUnclear: "Bot Inbox did not understand Orca's answer",
  alreadyAnswered: (bot: string) => `You already answered; ${bot} has not read it yet`,
  readingYourAnswer: (bot: string, time: string) => `${bot} to read your answer, sent at ${time}`,
  unreadable: (bots: readonly string[]) =>
    bots.length === 1 ? `${bots[0]} unreadable` : `${bots.length} bots unreadable`,
  tooltipNothing: (missing: string) => `Bot Inbox: nothing needs you${missing}`,
  tooltipWaiting: (cards: string, bots: string, missing: string) => `Bot Inbox: ${cards}${bots}${missing}`,
  tooltipFailed: (reason: string) => `Bot Inbox: could not read the bots (${reason})`,
  notifyOne: (bot: string) => `${bot} needs you`,
  notifySilent: (bot: string) => `${bot} is silent: nudge it`,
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
    hint: 'Pin the item you are working on. It stays on top with what follows from it, and the rest stays in the list.',
    pin: 'Pin as a new thread',
    pinItem: (title: string) => `Pin ${title} as a new thread`,
    add: 'Add to a thread',
    unpin: 'Unpin this thread',
    unpinThread: (name: string) => `Unpin ${name}`,
    clear: 'Clear',
    clearThread: (name: string) => `Clear ${name}`,
    save: 'Save',
    cancel: 'Cancel',
    useBotTitle: "Use the bot's title",
    itemsOf: (name: string) => `Items of ${name}`,
    all: 'In this thread',
    openAbove: 'Open above',
    done: 'Done',
    ended: 'Closed',
    older: (count: number) => `${count} older`,
    takeOutItem: (title: string) => `Take ${title} out of this thread`,
    moreUnread: (count: number) => `${count} can't be read`,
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
  /** What the bar over the threads says; `item` is a number and a title. */
  told: {
    wordsStay: 'What you wrote stays in the card, not sent.',
    leaves: (reply: string, item: string) => `"${reply}" to ${item}, leaves in a few seconds`,
    takenBack: (reply: string, item: string) => `"${reply}" to ${item}, was taken back`,
    sent: (reply: string, item: string, bot: string) =>
      `"${reply}" to ${item}, was sent to ${bot}. It stays in the list until ${bot} reads it.`,
    snoozed: (item: string, day: string) => `${item}: snoozed until ${day}`,
    awake: (item: string) => `${item}: no longer snoozed`,
    undoSnooze: (item: string) => `Undo snoozing ${item}`,
    notSnoozed: (item: string, why: string) => `${item}: not snoozed: ${why}`,
    notAwake: (item: string, why: string) => `${item}: still snoozed: ${why}`,
    nudged: (item: string, bot: string) => `${item}: ${bot} was nudged`,
    notNudged: (item: string, why: string) => `${item}: not nudged: ${why}`,
    chatNotOpened: (item: string, line: string) => `${item}: ${line}`,
    /** Why a key did nothing: the keyboard went from one number to the other by itself. */
    keyKept: (from: string, now: string, isOver: boolean) =>
      `${isOver ? `${from} was closed. You are on ${now} now` : `You are on ${now} now, not on ${from}`}: press J, Tab or click before you answer.`
  },
  /** Who has to act on an item or a thread, and what for: the label at the end of its row. */
  whose: {
    leads: { you: 'You: ', bot: 'Bot: ', else: 'Waits for: ', nobody: 'Nobody: ', unknown: 'Not known: ' },
    tips: {
      you: 'You have to act',
      bot: 'The bot has to act, not you',
      else: 'It waits for something other than you, in the words of its bot',
      nobody: 'Nobody has to act now',
      unknown: 'The panel can not tell who has to act'
    },
    /** `fresh` of the `count` asked were not read yet. */
    questions: (count: number, fresh: number) =>
      count === 1
        ? fresh
          ? 'new question'
          : 'question'
        : fresh && fresh < count
          ? `${count} questions, ${fresh} new`
          : `${count} ${fresh ? 'new ' : ''}questions`,
    more: (count: number) => `${count} more ${plural(count, 'question', 'questions')}`,
    ready: 'ready to merge',
    /** `mark` is how many, with a sign while more are not known. */
    toMerge: (mark: string) => `${mark} to merge`,
    /** The bot says that it can be merged: GitHub is asked, could not be, or does not agree. */
    merge: { checking: 'checking merge', unread: 'merge not checked', no: 'merge not ready' },
    toNudge: (count: number) => `${count} to nudge`,
    begun: 'answer begun, not sent',
    notSent: 'answer not sent',
    leaving: 'gets your answer in a few seconds',
    toRead: (time: string) => `to read your ${time} answer`,
    goesOn: (prs: string) => `goes on, you merged ${prs}`,
    noReply: (time: string) => `no reply yet to your ${time} answer`,
    nudged: (time: string) => `nudged at ${time}`,
    silent: (time: string) => `bot silent since ${time}`,
    missedWake: (time: string) => `nudge it, missed ${time}`,
    notNudged: 'the nudge was not sent',
    quiet: ({ count, unit }: { count: number; unit: 'hour' | 'day' }) =>
      `quiet for ${count} ${plural(count, unit, `${unit}s`)}`,
    working: 'working',
    planned: 'not started',
    snoozed: (day: string) => `snoozed to ${day}`,
    noReason: 'no reason given',
    unread: "can't be read",
    notReadSince: (time: string) => `not read since ${time}`,
    asRead: (time: string) => `as read at ${time}`,
    done: (count: number, time: string) =>
      count === 1 ? `item done at ${time}` : `all ${count} items done, the last at ${time}`,
    closed: (count: number, time: string) =>
      count === 1 ? `item canceled at ${time}` : `all ${count} items closed, the last at ${time}`
  },
  several: {
    questions: (count: number) => `${count} questions`,
    question: (at: number, of: number) => `Question ${at} of ${of}`,
    /** How far the answers are, on the card, in its row and in its thread. */
    answered: (count: number, of: number) => `${count} of ${of} answered`,
    answeredNotSent: (count: number, of: number) => `${count} of ${of} answered, not sent`,
    next: (question: string) => `Next: ${question}`,
    noLongerAsked: (questions: readonly string[]) => `No longer asked: ${questions.join(' · ')}`,
    countNoLongerAsked: (count: number) =>
      count === 1 ? '1 question is no longer asked' : `${count} questions are no longer asked`,
    oneForAll: (bot: string, count: number) => `${bot} wrote one explanation for all ${count} questions.`,
    noSituation: (bot: string) => `${bot} did not explain the situation of this question.`,
    noRisk: (bot: string) => `${bot} gave no risk for this question.`,
    open: 'Open',
    picked: 'Picked, not sent',
    changed: 'Changed, not sent',
    leaving: 'Leaves in a few seconds',
    sent: 'Sent',
    yourPick: 'Your pick',
    youSaid: 'You answered',
    fold: (at: number) => `Fold question ${at}`,
    unfold: (at: number) => `Open question ${at}`,
    done: 'Done',
    leaveOpen: 'Leave it open',
    wordsStay: 'What you wrote is not sent: your choice is.',
    toDetails: (at: number) => `How we'd notice, undo and evidence for question ${at}`,
    noDetails: 'No pictures, links or evidence for this question.',
    whole: 'The whole item',
    nothing: 'Nothing picked yet',
    howToSend: 'A press on a choice only marks it. This button sends.',
    pickedCount: (count: number) =>
      count === 1 ? '1 answer is picked, not sent' : `${count} answers are picked, not sent`,
    sentCount: (count: number, of: number) => `${count} of ${of} answers sent`,
    allSent: (of: number) => `All ${of} answers are sent`,
    canChange: 'You can still change each one.',
    canChangeSent: 'Open a question to change its answer.',
    /** `elsewhere` are the questions past those on the card, which are answered in the chat. */
    staying: (numbers: readonly number[], elsewhere: number) =>
      numbers.length === 1 && !elsewhere
        ? `Question ${numbers[0]} stays open. You can send it later.`
        : numbers.length
          ? `Questions ${inWords(numbers, 'en')} stay open. You can send them later.`
          : `${elsewhere} more in the chat ${plural(elsewhere, 'stays', 'stay')} open.`,
    send: (count: number, of: number) =>
      count < of ? `Send ${count} of ${of} answers` : count === 1 ? 'Send this answer' : `Send all ${count} answers`,
    sendNone: 'Send answers'
  },
  turn: {
    pinned: 'Pinned threads',
    newItems: (count: number) => `${count} new ${plural(count, 'item', 'items')}`,
    /** Asked by threads whose rows are out of sight: the first by number and title. */
    asksAway: (count: number, number: number, title: string) =>
      `${number} asks${count > 1 ? `, and ${count - 1} more` : ''}: ${title}`,
    close: 'Close',
    fold: 'Fold',
    notSent: 'Answered, not sent',
    edit: 'Edit thread',
    editThread: (name: string) => `Edit thread ${name}`,
    name: 'Name of this thread, only here in Focus',
    addItem: 'Add an item',
    takeOut: 'Take out',
    changing: (at: number, of: number) => (of === 1 ? 'Changing your answer' : `Question ${at}, changing your answer`),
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
    useThis: 'Use this answer',
    send: (count: number) => plural(count, 'Send this answer', `Send these ${count} answers`),
    closedBefore: (count: number) =>
      plural(count, 'Your answer has not been sent.', `Your ${count} answers have not been sent.`),
    replaced: (bot: string) => `${bot} asks something else now. Nothing was sent.`,
    replacedSince: (bot: string) =>
      `${bot} asks something else now. What you began since your last answer was not sent.`,
    stillFit: (count: number, of: number) => `${count} of your ${of} answers still ${plural(count, 'fits', 'fit')}.`,
    wordsMove: 'What you wrote moves to the answer field of the new question.',
    movedHere: 'You wrote this for an earlier question. It is not sent until you use it.',
    unsaved: 'What you last wrote or picked here is not saved yet. If the panel closes now, it may be lost.',
    ownUnsent: (words: string) =>
      `Your own words were not sent: “${words}”. They move to the answer field of the next question.`,
    aboutNew: 'This is about the new questions.',
    showNew: 'Show the new questions',
    snoozeUntil: 'Snooze until…',
    setAside: (count: number) =>
      count > 1
        ? `Set these ${count} questions aside until`
        : count
          ? 'Set this question aside until'
          : 'Set aside until',
    details: 'Details of the open item',
    /** The one line of their column while no item is open. */
    detailsHere: 'The details of an opened item show here.',
    noDetails: 'This item has no pictures, links or history.',
    toDetails: 'Go to the details',
    pictures: (count: number) => `${count} ${plural(count, 'picture', 'pictures')}`,
    pullRequests: (count: number) => `${count} pull ${plural(count, 'request', 'requests')}`,
    links: 'evidence',
    history: 'history',
    toReplies: 'Back to the replies',
    enlarge: 'Press it to enlarge',
    checksPassed: (base: string) => `Checks passed, no conflict with ${base}`,
    noChecks: (base: string) => `No checks on this pull request, no conflict with ${base}`,
    inboxSum: (total: string, pinned: number | null, rest: number) =>
      pinned === null ? total : `${total}: ${pinned} pinned, ${rest} not pinned`
  },
  list: {
    all: 'All items',
    pinnedAbove: (count: number) => `${count} more pinned, above`,
    kinds: {
      ready: 'Ready to merge',
      silent: 'Silent bots',
      lastHour: 'Last hour',
      earlier: 'Earlier today',
      quiet: 'Quiet 5+ days',
      questions: 'Other questions',
      stalled: 'Stalled',
      working: 'Bot working',
      waiting: 'Waits for something else',
      planned: 'Not started',
      snoozed: 'Snoozed'
    },
    filters: 'Filters',
    anyTopic: 'Any topic',
    of: (shown: number | string, all: number) => `${shown} of ${all}`,
    showAll: (all: number) => `Show all ${all}`,
    hides: (count: number, fresh: number) =>
      `This filter hides ${count} that ${plural(count, 'needs', 'need')} you${fresh ? (count === 1 ? ', a new one' : `, ${fresh} of them new`) : ''}.`,
    hidesNone: 'This filter hides nothing that needs you.',
    noMatch: (name: string) => `Nothing matches ${name}`,
    staysOn: 'The filter stays on until you clear it.',
    stillChecking: 'Still checking what can be merged',
    notChecked: 'Could not check what can be merged',
    notAllRead: 'Not all bots could be read',
    /** What is not known yet of the number ready to merge. */
    /** Of what is ready to merge, what is not known yet; what matters stands first. */
    toMerge: {
      checking: (count: number) => `checking ${count} ${plural(count, 'merge', 'merges')}`,
      unread: (count: number) => `${count} ${plural(count, 'merge', 'merges')} not checked`
    },
    triedAgain: 'It is tried again every few minutes.',
    /** `count`: how many of them are ready to merge, or may be, in words. */
    pinnedMaybe: (count: string) => `In your pinned threads: ${count}.`,
    pinnedToo: (count: number) => `${count} more ${plural(count, 'is', 'are')} in your pinned threads.`,
    allPinned: 'Every open item is pinned.'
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
    none: 'No requests open',
    howTheyAppear:
      'A bot opens a request when you ask it for a feature, and the items it splits it into show under it here.'
  },
  panel: {
    title: 'Bot Inbox',
    filterByBot: 'Filter by bot or group',
    filterByTopic: 'Filter by topic',
    anyBotChip: 'Any bot',
    groups: 'Groups',
    bots: 'Bots',
    snoozedCount: (count: number) => `${count} snoozed`,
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
    notSent: 'The answer was not sent',
    send: (reply: string | null) => (reply ? `Send "${reply}"` : 'Send answer'),
    sending: 'Sending…',
    openChatOf: (bot: string) => `Open ${bot}'s chat`,
    sentTo: (bot: string) => `Sent to ${bot}, who picks the item back up.`,
    loadingItem: 'Loading the item',
    unreadableContent: (reason: string) => `Could not read the item: ${reason}`,
    /** Under a card that shows what was read before. */
    unreadAgain: (reason: string) => `This could not be read again and may be out of date: ${reason}`,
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
    undoLabel: (reply: string) => `Undo sending ${reply}`,
    undo: 'Undo',
    undoTitle: (reply: string) => `Undo sending "${reply}" (4s)`,
    sendingNow: 'Sending',
    keyboardWent: (over: string | null, now: string) =>
      `${over === null ? '' : `${over} was closed. `}The keyboard is now on ${now}.`,
    sentHere: 'Sent',
    sentShort: (bot: string) => `Sent to ${bot}`,
    replyTip: (reply: string, bot: string) => `Reply "${reply}" to ${bot}`,
    replyLabel: (reply: string, bot: string) => `Reply ${reply} to ${bot}`,
    snoozeTomorrowKey: 'Snooze until tomorrow, 9 AM (R)',
    snoozeTomorrow: 'Snooze until tomorrow, 9 AM',
    change: 'Change',
    answersLeave: 'Your answers leave in a few seconds',
    sendNow: 'Send now',
    sendAgain: 'Send again',
    answerLeaves: (reply: string) => `"${reply}" leaves in a few seconds`,
    withPictures: (count: number) => `${count} ${plural(count, 'picture', 'pictures')} with the question`,
    itemWord: 'item',
    chatNotOpened: (why: string | null) => `The chat could not be opened${why === null ? '.' : `: ${why}`}`,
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
    keysTitle: 'Keyboard shortcuts',
    keys: {
      move: 'next, previous item',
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

  age: (count, unit) => `${count} ${{ minute: 'min', hour: 'h', day: 'j' }[unit]}`,
  shortDate: frShortDate,
  dayLabel: (at) => frDate(at, { weekday: 'short', day: '2-digit', month: '2-digit' }),
  weekday: (at) => frDate(at, { weekday: 'long' }),
  time: (at) => new Date(at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }),

  needYou: (count) => plural(count, "1 carte t'attend", `${count} cartes t'attendent`),
  acrossBots: (count) => ` chez ${count} bots`,
  youAnswered: (time, reply) => `Tu as répondu à ${time} : ${reply}`,
  waitsOn: (note) => `Attend : ${note}`,
  moreAsks: (count) => `+${count} ${plural(count, 'autre question', 'autres questions')}`,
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
    smaller: 'Demande à son bot une page plus petite, ou des images.',
    late: "Il arrive encore du NAS : une grande page peut prendre jusqu'à une minute.",
    why: {
      waiting: () =>
        "ce fichier n'est pas encore copié depuis le NAS et ne peut pas être affiché. Un nouvel essai se fait tout seul.",
      unreachable: () => 'le NAS est injoignable.',
      slow: () => "le NAS a mis trop de temps à l'envoyer.",
      failed: () => "ce fichier n'a pas pu être lu.",
      size: (limit) => `ce fichier ne peut pas être affiché, il dépasse ${limit.replace('MB', 'Mo')}.`,
      type: () => 'ce fichier ne peut pas être affiché, seuls les fichiers .md, .txt et .html le sont.',
      missing: () => 'ce fichier ne peut pas être affiché, il est illisible.',
      server: () => 'ce fichier ne peut pas être affiché, il est sur un autre ordinateur.'
    }
  },
  marks: {
    markUp: (count) => (count ? `Annoter (${count})` : 'Annoter'),
    doneMarking: "Finir d'annoter",
    hint: "Trace un cadre autour d'une zone, ou clique sur un endroit.",
    keysHint: 'Les flèches déplacent la croix, Maj et les flèches tracent un cadre, Entrée y écrit une note.',
    layer: (name) =>
      `Endroits de ${name}. Les flèches déplacent la croix, Maj et les flèches tracent un cadre, Entrée y écrit une note.`,
    note: (number) => `Note ${number}`,
    words: (number) => `Texte de la note ${number}`,
    placeholder: 'Que faut-il changer ici ?',
    done: 'OK',
    change: 'Modifier',
    changeNote: (number) => `Modifier la note ${number}`,
    remove: 'Supprimer',
    removeNote: (number) => `Supprimer la note ${number}`,
    yours: 'Tes notes',
    count: (count) => `${count} ${plural(count, 'note', 'notes')}`,
    notSent: 'à envoyer',
    earlier: (count, time) =>
      `${count} ${plural(count, 'note', 'notes')} sur l'ancienne version${time === null ? '' : ` de ${time}`}`,
    askedAgain: (bot) => `encore ici : ${bot} a reposé sa question depuis`,
    onNew: (count) => `${count} ${plural(count, 'note', 'notes')} sur la nouvelle question`,
    withAnswer: 'départ avec ta réponse',
    goWithIt: (count) => `${count} ${plural(count, 'note part', 'notes partent')} avec`,
    sendNow: (count) => (count === 1 ? 'Envoyer la note' : `Envoyer les ${count} notes`),
    sendAnyway: (count) => (count === 1 ? "L'envoyer quand même" : `Envoyer les ${count} quand même`),
    sendTip: 'Les envoie seules : la question reste ouverte (⌘ Entrée dans une note)',
    orWithAnswer: 'ou avec ta réponse',
    leaves: (count) => `${count === 1 ? 'la note part' : `${count} notes partent`} dans quelques secondes`,
    leaving: 'départ dans quelques secondes',
    left: (count, bot) => `${count === 1 ? 'la note est partie' : `${count} notes sont parties`} chez ${bot}`,
    on: (name, time) => `Sur ${name}${time === null ? '' : `, jointe à ${time}`}.`,
    about: (question) => `Sur « ${question} »`,
    staysOpen: 'La question reste ouverte.',
    askedSince: (bot) => `${bot} a demandé autre chose depuis.`,
    undo: 'Annuler',
    undoLabel: (count) => `Annuler l'envoi de ${count} ${plural(count, 'note', 'notes')}`,
    sending: "en cours d'envoi",
    tooLate: 'Trop tard pour les retenir : elles sont parties.',
    sent: (bot, count) => `${plural(count, 'envoyée', 'envoyées')} à ${bot}`,
    sentWithAnswer: (bot, count) => `${plural(count, 'envoyée', 'envoyées')} à ${bot} avec ta réponse`,
    unknown: 'arrivée incertaine',
    sendAgain: 'Renvoyer',
    twice: (bot) => `Renvoyées, ${bot} les recevra peut-être deux fois.`,
    arrived: 'Elles sont arrivées',
    stays: (numbers, reason) => `La note ${numbers} n'est pas partie. ${reason}`,
    unsaved:
      "Le dernier changement de tes notes n'est pas encore enregistré. Un nouvel essai suit : garde le panneau ouvert d'ici là.",
    unreadable:
      'Les notes de cette carte sont illisibles pour le moment, on ne peut donc rien annoter. Un nouvel essai suit.',
    reading: "Lecture des notes de cette carte. On ne peut rien annoter d'ici là.",
    full: "Cette carte ne prend plus de notes. Envoies-en ou supprimes-en d'abord.",
    newer: (bot) => `${bot} a joint une nouvelle version. Tu annotes l'ancienne.`,
    showNewer: 'Montrer la nouvelle',
    closed: 'La carte est close depuis. Ses notes peuvent être copiées, pas envoyées.',
    closedItems: (count, items) =>
      `${count} ${plural(count, 'note restante', 'notes restantes')} : ${items === 1 ? 'la carte est close' : 'leurs cartes sont closes'}`,
    copy: 'Copier',
    copied: 'Copié',
    notCopied: 'Pas copié. Le texte est sélectionné : appuie sur ⌘ C.',
    removeAll: 'Les supprimer',
    removed: (count) => (count === 1 ? 'Supprimée' : `${count} notes supprimées`),
    undoRemove: (number) => `Annuler la suppression de la note ${number}`,
    undoRemoveAll: (count) => `Annuler la suppression de ${count} notes`,
    waitForYou: (words) => `Tes notes t'attendent : ${words}`,
    cross: (place) => `Croix ${place}`,
    empty: 'Nouvelle note, encore vide',
    calls: (what) => `la page l'appelle "${what}"`,
    under: (words) => `au-dessus, la page dit "${words}"`,
    numbered: (words) => `la page indique "${words}"`,
    changed: 'La page montre ici autre chose que quand tu as fait cette marque.',
    elsewhere: (width) => `La page faisait ${width} px de large quand tu as fait cette marque. L'endroit a pu bouger.`,
    onRow: (count) => `${count} ${plural(count, 'note pas envoyée', 'notes pas envoyées')}`,
    doubtOnRow: (count) => `${count} ${plural(count, 'note peut-être pas arrivée', 'notes peut-être pas arrivées')}`,
    stayHere: (count) => plural(count, 'ta note reste ici, pas envoyée', `tes ${count} notes restent ici, pas envoyées`)
  },
  picture: {
    section: 'Images de la question',
    open: (name) => `Agrandir l'image ${name}`,
    show: (name) => `Montrer l'image ${name}`,
    loading: (name) => `Lecture de ${name}…`,
    retry: 'Réessayer',
    close: 'Fermer',
    previous: 'Image précédente',
    next: 'Image suivante',
    previousTip:
      'Image précédente (←). Tant que les flèches font défiler cette image, appuie sur ce bouton, ou sur Ajuster puis ←.',
    nextTip:
      'Image suivante (→). Tant que les flèches font défiler cette image, appuie sur ce bouton, ou sur Ajuster puis →.',
    count: (at, total) => `${at} sur ${total}`,
    actual: 'Taille réelle',
    fit: 'Ajuster',
    line: (name, why) => `${name} : ${why}`,
    why: {
      waiting: 'pas encore copiée depuis le NAS. Réessaie dans une minute.',
      unreachable: 'le NAS est injoignable.',
      slow: "le NAS a mis trop de temps à l'envoyer.",
      failed: "cette image n'a pas pu être lue.",
      size: 'cette image ne peut pas être affichée, elle dépasse 10 Mo.',
      type: 'cette image ne peut pas être affichée, seuls PNG, JPEG, GIF et WebP le sont.',
      missing: 'cette image ne peut pas être affichée, son fichier est illisible.',
      server: 'cette image ne peut pas être affichée, elle est sur un autre ordinateur.',
      broken: 'cette image ne peut pas être affichée, son fichier est abîmé.'
    }
  },
  merge: {
    count: {
      checking: (count, more) => `${count} ${more ? 'de plus ' : ''}en vérification`,
      unread: (count) => `${count} non ${plural(count, 'vérifiée', 'vérifiées')}`,
      reading: 'lecture des bots en cours',
      away: 'bots pas tous lus'
    },
    section: 'Fusion',
    button: (pr) => `Fusionner ${pr}`,
    tip: (pr, base) => `Fusionner ${pr} dans ${base} sur GitHub, avec ta connexion gh, une fois confirmé`,
    confirm: (pr, base) => `Fusionner ${pr} dans ${base} ?`,
    yes: 'Fusionner',
    cancel: 'Annuler',
    merging: (pr) => `Fusion de ${pr}…`,
    merged: (pr) => `${pr} fusionnée`,
    answered: (pr, item, bot) => `${pr} fusionnée pour ${item}. ${bot} a ta réponse.`,
    iMerged: "Je l'ai fusionnée",
    iMergedTip: (question) => `Répondre « Je l'ai fusionnée » à : ${question}`,
    notTold: (bot, reason) => `${bot} n'a pas été prévenu : ${reason}`,
    failed: (pr) => `${pr} non fusionnée :`,
    noMethod: "Ce dépôt n'autorise aucune méthode de fusion",
    notMergedAway: (server, reason) =>
      `Rien n'a été fusionné : la carte ne peut pas être relue sur ${server ?? 'cet ordinateur'} (${reason})`,
    notLinked: "Cette PR n'est plus liée à la carte",
    notSaidReady: (bot) => `Rien n'a été fusionné : ${bot} ne dit plus qu'elle est prête à fusionner`,
    askedSince: (bot) => `Rien n'a été fusionné : ${bot} a demandé autre chose depuis`,
    answeredFirst: (bot) => `Rien n'a été fusionné : ta réponse à ${bot} est envoyée ou en route`,
    notesFirst: (bot) =>
      `Rien n'a été fusionné : tes notes à ${bot} sont envoyées ou en route. Fusionne de nouveau quand tu auras vu ce qu'il en fait`,
    stillMerging: "Rien n'a été envoyé : la fusion que tu as confirmée ici est encore en cours",
    hasAnswered: (bot) => `Rien n'a été envoyé : ta fusion a répondu à cette question, et ${bot} en est averti`,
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
      commits: 'Pas encore prête : il y a de nouveaux commits depuis la question du bot',
      conflict: 'Pas encore prête : elle est en conflit avec sa base',
      unknown: "Pas encore prête : GitHub n'a pas encore vu si elle peut fusionner",
      checks: 'Pas encore prête : une vérification a échoué',
      cancelled: 'Pas encore prête : une vérification a été annulée',
      running: 'Pas encore prête : ses vérifications sont encore en cours',
      changes: 'Pas encore prête : une revue demande des changements',
      unread: "Pas encore prête : ses vérifications ou son état de fusion n'ont pas pu être lus",
      unsure: 'Pas encore prête : on ne sait pas sur quel commit le bot a posé sa question'
    },
    over: {
      merged: 'Déjà fusionnée',
      closed: 'Fermée sans fusion',
      answered: 'Pas de bouton Fusionner : tu as répondu à sa question',
      unclear:
        "Pas de bouton Fusionner : tu as répondu à une partie des questions, et le bot n'a pas dit laquelle la concerne"
    },
    uncounted: {
      place: 'Pas de bouton Fusionner : sa ligne « Ready to merge » est dans du code, une citation ou un commentaire',
      form: 'Pas de bouton Fusionner : sa ligne « Ready to merge » doit contenir son adresse GitHub complète et rien d’autre'
    }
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
    marker: 'contrôle en échec',
    onPr: (number, words) => `#${number} : ${words}`,
    countFailed: (count) => `${count} ${plural(count, 'contrôle', 'contrôles')} en échec`
  },
  health: {
    title: 'État',
    allOk: (time) => `Tout va bien · ${time}`,
    watchdogStalls: 'Agents bloqués signalés par les veilles',
    stalledNone: 'Rien au point mort',
    stalledSome: (count) => `${count} au point mort`,
    silentSome: (count) => `${count} ${plural(count, 'bot muet', 'bots muets')}`,
    stuckSome: (count) => `${count} ${plural(count, 'agent bloqué', 'agents bloqués')}`,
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

  notes: {
    subject: (number) => `Notes sur la carte ${number}`,
    about: (question, stands) =>
      stands === null
        ? `Sur ta question « ${question} » :`
        : {
            open: `Sur ta question « ${question} », qui reste ouverte :`,
            answered: `Sur ta question « ${question} », à laquelle ton propriétaire a déjà répondu. Ces notes ne changent rien à sa réponse :`,
            over: `Sur ta question « ${question} », que la carte ne pose plus :`
          }[stands],
    body: (number, title, { isOpen, isOtherOpen }, notes) =>
      [
        `Notes de ton propriétaire sur la carte ${number} « ${title} », envoyées depuis le panneau Bot Inbox.`,
        '',
        `Ce n'est ni une réponse, ni un accord, ni une fusion.${isOtherOpen ? ' La carte pose une autre question, dont ces notes ne parlent pas : elle reste ouverte.' : ''}`,
        '',
        notes,
        '',
        isOpen || isOtherOpen
          ? 'Modifie les images et les pages comme le disent les notes, joins les nouvelles versions et repose sur la carte ce qui reste ouvert. Elle reste en attente de réponse. Ne prends jamais les notes pour un oui, et ne commence rien qui attend la réponse.'
          : `Tiens-en compte dans ton travail, puis dis sur la carte ${number} ce que tu as changé, avec orca bot item comment ou set.`
      ].join('\n'),
    withAnswer: 'Les notes de ton propriétaire sur les images et les pages, qui accompagnent la réponse :',
    on: (name, width, height, attached, newer) =>
      `Sur ${newer === null ? '' : "l'ancienne version de "}« ${name} » (${width} x ${height} px${attached === null ? '' : `, jointe ${attached}`}${newer === null ? '' : ` ; une nouvelle a été jointe ${newer}`}), positions en px depuis le coin supérieur gauche :`,
    onPage: (name, width, attached, newer, claims) =>
      `Sur ${newer === null ? '' : "l'ancienne version de "}« ${name} » (page affichée sur ${width} px de large${attached === null ? '' : `, jointe ${attached}`}${newer === null ? '' : ` ; une nouvelle a été jointe ${newer}`}), positions en px depuis son coin supérieur gauche${claims ? ' ; le nom que la page donne à un endroit vient de la page, pas de ton propriétaire' : ''} :`,
    claimed: (what, path) => ` ; la page l'appelle "${what}"${path ? ` ["${path}"]` : ''}`,
    under: (words) => ` ; au-dessus, la page dit "${words}"`,
    count: (words) => ` ; la page indique "${words}"`,
    differs: (numbers) => ` ; la page montrait ici autre chose que pour la note ${numbers}`,
    at: (x, y) => `à ${x}, ${y}`,
    box: (x, y, width, height) => `cadre à ${x}, ${y}, largeur ${width}, hauteur ${height}`,
    none: "Il n'y a aucune note à envoyer",
    tooMany: 'Un seul message ne contient pas plus de notes',
    tooLong: (most) => `Elle dépasse ${most} caractères`,
    noWords: 'Elle est vide',
    otherQuestion: 'Elle porte sur une autre question',
    unreadable: 'Elle est illisible',
    alreadySent: 'Ces notes sont envoyées ou en route',
    notSaved: "Les notes n'ont pas pu être enregistrées d'abord. Rien n'a été envoyé, et les notes restent ici",
    notSavedAnswer: "Elle n'a pas pu être enregistrée d'abord et n'est donc pas partie avec la réponse",
    undoNotSaved:
      "Les notes sont retenues, mais cela n'a pas encore pu être enregistré. Un nouvel essai suit. Si le plugin s'arrête avant, elles partiront à son redémarrage",
    notRead: "Impossible de lire pour l'instant quelles notes attendent. Rien n'a été repris : réessaie",
    tooLate:
      "L'envoi de ces notes date de plus de 10 minutes : l'ordinateur était en veille ou Orca fermé avant leur départ. Rien n'a été envoyé",
    gone: (bot) => `Rien n'a été envoyé : la carte est fermée, ou n'est plus à ${bot}. Les notes restent ici`
  },
  cutAt: (count) => `coupé à ${count} cartes`,
  answerBody: (number, title, answers, notes = {}) =>
    [
      `Réponse de ton propriétaire à la carte ${number} « ${title} », envoyée depuis le panneau Bot Inbox.`,
      '',
      ...answersTold(answers, notes, {
        question: 'Question : ',
        answer: 'Réponse : ',
        before: 'Remplace la réponse précédente de ton propriétaire : ',
        replaces: (time) => `Elle remplace celle envoyée à ${time}.`,
        open: "Ton propriétaire n'a pas encore tranché ces questions :",
        askAgain:
          "N'agis pas dessus, et ne prends jamais un silence pour un oui. Fais ce que les réponses ci-dessus permettent à elles seules. Dans la même étape, repose les questions ouvertes, mot pour mot et avec les mêmes choix, et laisse la carte en attente de réponse. Ne repose pas ce qui a sa réponse.",
        all: (count) => `Avec les réponses déjà envoyées, les ${count} questions ont leur réponse.`,
        marks: t().notes.withAnswer
      }),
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
  mergedBody: (number, url, answer = null, replaces = null, open = []) =>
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
      ...(open.length
        ? [
            "Ton propriétaire n'a pas encore répondu à ces questions :",
            ...open.map((question) => `- ${question}`),
            '',
            "La fusion n'y répond pas : n'agis pas dessus, et ne prends jamais un silence pour un oui. Sauf celle que la fusion règle à elle seule, repose-les mot pour mot, avec les mêmes choix, et laisse la carte en attente de réponse.",
            ''
          ]
        : []),
      `Continue avec ce qui suit la fusion, puis mets la carte ${number} à jour avec orca bot item comment ou set.`
    ].join('\n'),
  nudgeSubject: (number) => `Relance de la carte ${number}`,
  noLongerStalled: "Cette carte n'est plus au point mort",
  alreadyNudged: (time) => `son bot a déjà été relancé à ${time}`,
  pickAnAnswer: 'Choisis ou écris une réponse',
  answerTooLong: (limit) =>
    `Ta réponse dépasse ${limit.toLocaleString('fr')} caractères : raccourcis-la. Rien n'a été envoyé`,
  noLongerNeedsYou: "La carte n'attend plus ta réponse",
  notAnswering: 'ne répond pas',
  computerUnknown: (bot) =>
    `On ne sait pas sur quel ordinateur se trouve ${bot ?? 'cette carte'} : rien n'a été envoyé. Rafraîchis et réessaie`,
  notSentTo: (bot, server, reason) =>
    `Rien n'a été envoyé${bot ? ` à ${bot}` : ''} : ${server ?? 'cet ordinateur'} est injoignable (${reason}). Réessaie quand il répondra`,
  notSentUnread: (bot, reason) => `Rien n'a été envoyé${bot ? ` à ${bot}` : ''} : ${reason}. Réessaie`,
  historyCut: (reason) => `seule la partie ancienne de son historique a pu être lue (${reason})`,
  samePageAgain: 'Orca a redonné la même page',
  tookTooLong: (seconds) => `cela a pris plus de ${seconds} s`,
  anotherItem: "la suite est celle d'un autre élément",
  newestLeftOut: 'Orca a omis ses événements les plus récents',
  asksSomethingElse: (bot) => `${bot} demande autre chose maintenant : rien n'a été envoyé`,
  notSnoozedAsksElse: (bot) => `${bot} demande autre chose maintenant : rien n'a été reporté`,
  toMerge: (count) => `dont ${count} à fusionner`,
  mayMerge: (count, more) => `${count} ${more ? 'de plus ' : ''}peut-être à fusionner, vérification en cours`,
  mergeUnread: (count) => `${count} peut-être à fusionner, vérification impossible`,
  orcaUnclear: "Bot Inbox n'a pas compris la réponse d'Orca",
  alreadyAnswered: (bot) => `Tu as déjà répondu ; ${bot} ne l'a pas encore lu`,
  readingYourAnswer: (bot, time) => `que ${bot} lise ta réponse, envoyée à ${time}`,
  unreadable: (bots) => (bots.length === 1 ? `${bots[0]} illisible` : `${bots.length} bots illisibles`),
  tooltipNothing: (missing) => `Bot Inbox : rien ne t'attend${missing}`,
  tooltipWaiting: (cards, bots, missing) => `Bot Inbox : ${cards}${bots}${missing}`,
  tooltipFailed: (reason) => `Bot Inbox : lecture impossible (${reason})`,
  notifyOne: (bot) => `${bot} a besoin de toi`,
  notifySilent: (bot) => `${bot} ne répond plus : relance-le`,
  notifyMany: (count) => `${count} nouvelles cartes t'attendent`,

  fields: { title: 'titre', description: 'description', doneMeans: 'critère de fin', status: 'statut' },
  movedAfterAnswer: (to) => `Passée en ${to} après ta réponse`,
  moved: (to) => `Passée en ${to}`,
  created: 'Carte créée',
  editedFields: (fields) => `Modifiée : ${fields}`,
  edited: 'Modifiée',

  focus: {
    needYou: (count) => (count === 1 ? "1 t'attend" : `${count} t'attendent`),
    hint: 'Épingle la carte sur laquelle tu travailles. Elle reste en haut avec ce qui en découle, et le reste demeure dans la liste.',
    pin: 'Épingler comme nouveau fil',
    pinItem: (title) => `Épingler ${title} comme nouveau fil`,
    add: 'Ajouter à un fil',
    unpin: 'Désépingler ce fil',
    unpinThread: (name) => `Désépingler ${name}`,
    clear: 'Retirer',
    clearThread: (name) => `Retirer ${name}`,
    save: 'Enregistrer',
    cancel: 'Annuler',
    useBotTitle: 'Reprendre le titre du bot',
    itemsOf: (name) => `Cartes de ${name}`,
    all: 'Dans ce fil',
    openAbove: 'Ouverte ci-dessus',
    done: 'Terminées',
    ended: 'Fermées',
    older: (count) => `${count} ${plural(count, 'plus ancienne', 'plus anciennes')}`,
    takeOutItem: (title) => `Sortir ${title} de ce fil`,
    moreUnread: (count) => plural(count, '1 illisible', `${count} illisibles`),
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
  told: {
    wordsStay: 'Ce que tu as écrit reste dans la carte, sans être envoyé.',
    leaves: (reply, item) => `« ${reply} » pour ${item}, part dans quelques secondes`,
    takenBack: (reply, item) => `« ${reply} » pour ${item}, n'est pas parti`,
    sent: (reply, item, bot) =>
      `« ${reply} » pour ${item}, envoyé à ${bot}. La carte reste dans la liste jusqu'à ce qu'il la lise.`,
    snoozed: (item, day) => `${item} : reportée au ${day}`,
    awake: (item) => `${item} : n'est plus reportée`,
    undoSnooze: (item) => `Annuler le report de ${item}`,
    notSnoozed: (item, why) => `${item} : pas reportée : ${why}`,
    notAwake: (item, why) => `${item} : toujours reportée : ${why}`,
    nudged: (item, bot) => `${item} : ${bot} a été relancé`,
    notNudged: (item, why) => `${item} : pas de relance : ${why}`,
    chatNotOpened: (item, line) => `${item} : ${line}`,
    keyKept: (from, now, isOver) =>
      `${isOver ? `${from} est close. Tu es sur ${now}` : `Tu es sur ${now}, plus sur ${from}`} : J, Tab ou un clic avant de répondre.`
  },
  whose: {
    leads: {
      you: 'À toi : ',
      bot: 'Bot : ',
      else: 'Attend : ',
      nobody: 'Personne : ',
      unknown: 'On ne sait pas : '
    },
    tips: {
      you: "C'est à toi d'agir",
      bot: "C'est au bot d'agir, pas à toi",
      else: 'Attend autre chose que toi, selon les mots de son bot',
      nobody: "Personne n'a à agir pour le moment",
      unknown: 'Le panneau ne peut pas dire qui doit agir'
    },
    questions: (count, fresh) =>
      count === 1
        ? fresh
          ? 'nouvelle question'
          : 'question'
        : fresh && fresh < count
          ? `${count} questions, dont ${fresh} ${plural(fresh, 'nouvelle', 'nouvelles')}`
          : `${count} ${fresh ? 'nouvelles ' : ''}questions`,
    more: (count) => `${count} ${plural(count, 'autre question', 'autres questions')}`,
    ready: 'prête à fusionner',
    toMerge: (mark) => `${mark} à fusionner`,
    merge: { checking: 'fusion en vérif.', unread: 'fusion non vérifiée', no: 'fusion pas prête' },
    toNudge: (count) => `${count} à relancer`,
    begun: 'réponse en brouillon',
    notSent: 'réponse pas envoyée',
    leaving: 'reçoit ta réponse dans quelques secondes',
    toRead: (time) => `doit lire ta réponse de ${time}`,
    goesOn: (prs) => `continue, tu as fusionné ${prs}`,
    noReply: (time) => `pas encore réagi à ta réponse de ${time}`,
    nudged: (time) => `relancé à ${time}`,
    silent: (time) => `bot muet depuis ${time}`,
    missedWake: (time) => `relance-le, raté à ${time}`,
    notNudged: "la relance n'est pas partie",
    quiet: ({ count, unit }) => `sans activité depuis ${count} ${unit === 'hour' ? 'h' : 'j'}`,
    working: 'travaille',
    planned: 'pas commencée',
    snoozed: (day) => `reportée au ${day}`,
    noReason: 'aucune raison donnée',
    unread: 'illisible pour le moment',
    notReadSince: (time) => `pas lue depuis ${time}`,
    asRead: (time) => `lue à ${time}`,
    done: (count, time) =>
      count === 1 ? `carte terminée à ${time}` : `les ${count} cartes sont terminées, la dernière à ${time}`,
    closed: (count, time) =>
      count === 1 ? `carte annulée à ${time}` : `les ${count} cartes sont fermées, la dernière à ${time}`
  },
  several: {
    questions: (count) => `${count} questions`,
    question: (at, of) => `Question ${at} sur ${of}`,
    answered: (count, of) => `${count} sur ${of} avec réponse`,
    answeredNotSent: (count, of) => `${count} sur ${of} avec réponse, pas envoyé`,
    next: (question) => `Ensuite : ${question}`,
    noLongerAsked: (questions) => `N’est plus demandé : ${questions.join(' · ')}`,
    countNoLongerAsked: (count) =>
      count === 1 ? '1 question n’est plus posée' : `${count} questions ne sont plus posées`,
    oneForAll: (bot, count) => `${bot} a écrit une seule explication pour les ${count} questions.`,
    noSituation: (bot) => `${bot} n'a pas expliqué la situation de cette question.`,
    noRisk: (bot) => `${bot} n'a pas donné de risque pour cette question.`,
    open: 'Ouverte',
    picked: 'Choisie, pas envoyée',
    changed: 'Changée, pas envoyée',
    leaving: 'Part dans quelques secondes',
    sent: 'Envoyée',
    yourPick: 'Ton choix',
    youSaid: 'Tu as répondu',
    fold: (at) => `Replier la question ${at}`,
    unfold: (at) => `Ouvrir la question ${at}`,
    done: 'Terminé',
    leaveOpen: 'Laisser ouverte',
    wordsStay: "Ce que tu as écrit n'est pas envoyé : ton choix l'est.",
    toDetails: (at) => `Comment on le verrait, retour en arrière et preuves de la question ${at}`,
    noDetails: 'Ni image, ni lien, ni preuve pour cette question.',
    whole: 'Toute la carte',
    nothing: "Rien n'est encore choisi",
    howToSend: 'Appuyer sur un choix ne fait que le marquer. Ce bouton envoie.',
    pickedCount: (count) =>
      count === 1 ? '1 réponse choisie, pas envoyée' : `${count} réponses choisies, pas envoyées`,
    sentCount: (count, of) => `${count} ${plural(count, 'réponse envoyée', 'réponses envoyées')} sur ${of}`,
    allSent: (of) => `Les ${of} réponses sont envoyées`,
    canChange: 'Tu peux encore changer chacune.',
    canChangeSent: 'Ouvre une question pour changer sa réponse.',
    staying: (numbers, elsewhere) =>
      numbers.length === 1 && !elsewhere
        ? `La question ${numbers[0]} reste ouverte. Tu peux l'envoyer plus tard.`
        : numbers.length
          ? `Les questions ${inWords(numbers, 'fr')} restent ouvertes. Tu peux les envoyer plus tard.`
          : `${elsewhere} de plus dans le chat ${plural(elsewhere, 'reste ouverte', 'restent ouvertes')}.`,
    send: (count, of) =>
      count < of
        ? `Envoyer ${count} ${plural(count, 'réponse', 'réponses')} sur ${of}`
        : count === 1
          ? 'Envoyer cette réponse'
          : `Envoyer les ${count} réponses`,
    sendNone: 'Envoyer les réponses'
  },
  turn: {
    pinned: 'Fils épinglés',
    newItems: (count) => `${count} ${plural(count, 'nouvelle carte', 'nouvelles cartes')}`,
    asksAway: (count, number, title) => `${number} demande${count > 1 ? `, et ${count - 1} de plus` : ''} : ${title}`,
    close: 'Fermer',
    fold: 'Replier',
    notSent: 'Répondu, pas envoyé',
    edit: 'Modifier le fil',
    editThread: (name) => `Modifier le fil ${name}`,
    name: 'Nom de ce fil, ici dans Focus seulement',
    addItem: 'Ajouter une carte',
    takeOut: 'Sortir',
    changing: (at, of) => (of === 1 ? 'Tu changes ta réponse' : `Question ${at}, tu changes ta réponse`),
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
    useThis: 'Prendre cette réponse',
    send: (count) => plural(count, 'Envoyer cette réponse', `Envoyer ces ${count} réponses`),
    closedBefore: (count) =>
      plural(count, "Ta réponse n'a pas été envoyée.", `Tes ${count} réponses n'ont pas été envoyées.`),
    replaced: (bot) => `${bot} demande autre chose maintenant. Rien n'a été envoyé.`,
    replacedSince: (bot) =>
      `${bot} demande autre chose maintenant. Ce que tu as commencé depuis ta dernière réponse n'a pas été envoyé.`,
    stillFit: (count, of) => `${count} de tes ${of} réponses ${plural(count, 'convient', 'conviennent')} encore.`,
    wordsMove: 'Ce que tu as écrit passe dans le champ de réponse de la nouvelle question.',
    movedHere: "Tu as écrit ceci pour une question précédente. Rien ne part tant que tu ne l'utilises pas.",
    unsaved:
      "Ce que tu as écrit ou choisi en dernier ici n'est pas encore enregistré. Si le panneau se ferme maintenant, cela peut être perdu.",
    ownUnsent: (words) =>
      `Tes propres mots n'ont pas été envoyés : « ${words} ». Ils iront dans le champ de réponse de la prochaine question.`,
    aboutNew: 'Ceci concerne les nouvelles questions.',
    showNew: 'Voir les nouvelles questions',
    snoozeUntil: "Reporter jusqu'à…",
    setAside: (count) =>
      count > 1
        ? `Mettre ces ${count} questions de côté jusqu'à`
        : count
          ? "Mettre cette question de côté jusqu'à"
          : "Mettre de côté jusqu'à",
    details: 'Détails de la carte ouverte',
    detailsHere: "Les détails d'une carte ouverte s'affichent ici.",
    noDetails: "Cette carte n'a ni image, ni lien, ni historique.",
    toDetails: 'Aller aux détails',
    pictures: (count) => `${count} ${plural(count, 'image', 'images')}`,
    pullRequests: (count) => `${count} ${plural(count, 'pull request', 'pull requests')}`,
    links: 'éléments',
    history: 'historique',
    toReplies: 'Revenir aux réponses',
    enlarge: "Appuie dessus pour l'agrandir",
    checksPassed: (base) => `Contrôles réussis, pas de conflit avec ${base}`,
    noChecks: (base) => `Aucun contrôle sur cette PR, pas de conflit avec ${base}`,
    inboxSum: (total, pinned, rest) =>
      pinned === null
        ? total
        : `${total} : ${pinned} ${plural(pinned, 'épinglée', 'épinglées')}, ${rest} ${plural(rest, 'non épinglée', 'non épinglées')}`
  },
  list: {
    all: 'Toutes les cartes',
    pinnedAbove: (count) => `${count} de plus ${plural(count, 'épinglée', 'épinglées')}, au-dessus`,
    kinds: {
      ready: 'À fusionner',
      silent: 'Bots muets',
      lastHour: 'Dernière heure',
      earlier: "Plus tôt aujourd'hui",
      quiet: 'Sans activité 5+ jours',
      questions: 'Autres questions',
      stalled: 'Au point mort',
      working: 'Le bot travaille',
      waiting: 'Attend autre chose',
      planned: 'Pas commencées',
      snoozed: 'Reportées'
    },
    filters: 'Filtres',
    anyTopic: 'Tous les sujets',
    of: (shown, all) => `${shown} sur ${all}`,
    showAll: (all) => `Afficher les ${all}`,
    hides: (count, fresh) =>
      `Ce filtre en cache ${count} qui ${plural(count, "t'attend", "t'attendent")}${fresh ? (count === 1 ? ', nouvelle' : `, dont ${fresh} ${plural(fresh, 'nouvelle', 'nouvelles')}`) : ''}.`,
    hidesNone: "Ce filtre ne cache rien qui t'attend.",
    noMatch: (name) => `Rien ne correspond à ${name}`,
    staysOn: "Le filtre reste actif jusqu'à ce que tu l'enlèves.",
    stillChecking: 'Vérification en cours de ce qui peut être fusionné',
    notChecked: 'Impossible de vérifier ce qui peut être fusionné',
    notAllRead: "Les bots n'ont pas tous pu être lus",
    toMerge: {
      checking: (count) => `${count} ${plural(count, 'fusion', 'fusions')} en vérification`,
      unread: (count) => `${count} ${plural(count, 'fusion non vérifiée', 'fusions non vérifiées')}`
    },
    triedAgain: 'Nouvel essai toutes les quelques minutes.',
    pinnedMaybe: (count) => `Dans tes fils épinglés : ${count}.`,
    pinnedToo: (count) => `${count} de plus dans tes fils épinglés.`,
    allPinned: 'Toutes les cartes ouvertes sont épinglées.'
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
    none: 'Aucune demande ouverte',
    howTheyAppear:
      "Un bot ouvre une demande quand tu lui demandes une fonctionnalité, et les cartes qu'il en tire s'affichent dessous, ici."
  },
  panel: {
    title: 'Bot Inbox',
    filterByBot: 'Filtrer par bot ou groupe',
    filterByTopic: 'Filtrer par sujet',
    anyBotChip: 'Tous les bots',
    groups: 'Groupes',
    bots: 'Bots',
    snoozedCount: (count) => (count === 1 ? '1 reportée' : `${count} reportées`),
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
    notSent: "La réponse n'est pas partie",
    send: (reply) => `Envoyer ${reply ? `« ${reply} »` : 'la réponse'}`,
    sending: 'Envoi…',
    openChatOf: (bot) => `Ouvrir le chat de ${bot}`,
    sentTo: (bot) => `Envoyée à ${bot}, qui reprend la carte.`,
    loadingItem: 'Lecture de la carte',
    unreadableContent: (reason) => `Contenu illisible : ${reason}`,
    unreadAgain: (reason) => `Ceci n'a pas pu être relu et n'est peut-être plus à jour : ${reason}`,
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
    undoLabel: (reply) => `Annuler l'envoi de ${reply}`,
    undo: 'Annuler',
    undoTitle: (reply) => `Annuler l'envoi de « ${reply} » (4 s)`,
    sendingNow: 'Envoi en cours',
    keyboardWent: (over, now) => `${over === null ? '' : `${over} est close. `}Le clavier est maintenant sur ${now}.`,
    sentHere: 'Envoyée',
    sentShort: (bot) => `Envoyée à ${bot}`,
    replyTip: (reply, bot) => `Répondre « ${reply} » à ${bot}`,
    replyLabel: (reply, bot) => `Répondre ${reply} à ${bot}`,
    snoozeTomorrowKey: 'Reporter à demain, 9 h (R)',
    snoozeTomorrow: 'Reporter à demain, 9 h',
    change: 'Changer',
    answersLeave: 'Tes réponses partent dans quelques secondes',
    sendNow: 'Envoyer maintenant',
    sendAgain: 'Renvoyer',
    answerLeaves: (reply) => `« ${reply} » part dans quelques secondes`,
    withPictures: (count) => `${count} ${plural(count, 'image', 'images')} avec la question`,
    itemWord: 'carte',
    chatNotOpened: (why) => `Le chat n'a pas pu être ouvert${why === null ? '.' : ` : ${why}`}`,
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
    keysTitle: 'Raccourcis clavier',
    keys: {
      move: 'carte suivante, précédente',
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

  age: (count, unit) => `${count}${{ minute: '분', hour: '시간', day: '일' }[unit]}`,
  shortDate: koShortDate,
  dayLabel: koDay,
  weekday: (at) => koDate(at, { weekday: 'long' }),
  time: (at) => new Date(at).toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' }),

  needYou: (count) => `확인할 항목 ${count}개`,
  acrossBots: (count) => ` · 봇 ${count}개`,
  youAnswered: (time, reply) => `${time}에 보낸 내 답변: ${reply}`,
  waitsOn: (note) => `기다리는 내용: ${note}`,
  moreAsks: (count) => `질문 ${count}개 더`,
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
    smaller: '봇에게 더 작은 페이지나 그림을 요청하세요.',
    late: '아직 NAS에서 오는 중입니다. 큰 페이지는 1분까지 걸릴 수 있습니다.',
    why: {
      waiting: () => '이 파일은 아직 NAS에서 복사되지 않아 표시할 수 없습니다. 저절로 다시 시도합니다.',
      unreachable: () => 'NAS에 연결할 수 없습니다.',
      slow: () => 'NAS에서 보내는 데 너무 오래 걸렸습니다.',
      failed: () => '이 파일을 읽지 못했습니다.',
      size: (limit) => `이 파일은 ${limit}를 넘어 표시할 수 없습니다.`,
      type: () => '이 파일은 표시할 수 없습니다. .md, .txt, .html 파일만 표시합니다.',
      missing: () => '이 파일을 읽을 수 없어 표시할 수 없습니다.',
      server: () => '이 파일은 다른 컴퓨터에 있어 표시할 수 없습니다.'
    }
  },
  marks: {
    markUp: (count) => (count ? `표시하기 (${count})` : '표시하기'),
    doneMarking: '표시 끝내기',
    hint: '영역을 끌어서 상자를 그리거나 한 곳을 클릭하세요.',
    keysHint: '화살표 키로 십자를 옮기고, Shift와 화살표로 상자를 그리고, Enter로 메모를 씁니다.',
    layer: (name) =>
      `${name}의 위치. 화살표 키로 십자를 옮기고, Shift와 화살표로 상자를 그리고, Enter로 메모를 씁니다.`,
    note: (number) => `메모 ${number}`,
    words: (number) => `메모 ${number}의 내용`,
    placeholder: '여기서 무엇을 바꿀까요?',
    done: '완료',
    change: '수정',
    changeNote: (number) => `메모 ${number} 수정`,
    remove: '삭제',
    removeNote: (number) => `메모 ${number} 삭제`,
    yours: '내 메모',
    count: (count) => `메모 ${count}개`,
    notSent: '아직 보내지 않음',
    earlier: (count, time) => `${time === null ? '이전 버전' : `${time}에 첨부된 이전 버전`}의 메모 ${count}개`,
    askedAgain: (bot) => `보내지 않음: 그 뒤 ${bot}이(가) 다시 질문했습니다`,
    onNew: (count) => `새 질문의 메모 ${count}개`,
    withAnswer: '답변과 함께 나갑니다',
    goWithIt: (count) => `메모 ${count}개가 함께 나갑니다`,
    sendNow: (count) => `메모 ${count}개 지금 보내기`,
    sendAnyway: (count) => `그래도 ${count}개 보내기`,
    sendTip: '메모만 보냅니다. 질문은 그대로 열려 있습니다(메모에서 ⌘ Enter).',
    orWithAnswer: '또는 답변과 함께',
    leaves: (count) => `메모 ${count}개가 몇 초 뒤 나갑니다`,
    leaving: '몇 초 뒤 나갑니다',
    left: (count, bot) => `메모 ${count}개를 ${bot}에게 보냈습니다`,
    on: (name, time) => `${name}${time === null ? '' : ` (${time} 첨부)`}.`,
    about: (question) => `「${question}」에 대해`,
    staysOpen: '질문은 그대로 열려 있습니다.',
    askedSince: (bot) => `그 뒤 ${bot}이(가) 다른 질문을 했습니다.`,
    undo: '취소',
    undoLabel: (count) => `메모 ${count}개 보내기 취소`,
    sending: '보내는 중',
    tooLate: '취소하기에는 늦었습니다. 이미 나갔습니다.',
    sent: (bot) => `${bot}에게 보냄`,
    sentWithAnswer: (bot) => `답변과 함께 ${bot}에게 보냄`,
    unknown: '도착하지 않았을 수 있음',
    sendAgain: '다시 보내기',
    twice: (bot) => `다시 보내면 ${bot}이(가) 두 번 받을 수도 있습니다.`,
    arrived: '도착했습니다',
    stays: (numbers, reason) => `메모 ${numbers}은(는) 나가지 않았습니다. ${reason}`,
    unsaved: '마지막으로 바꾼 메모가 아직 저장되지 않았습니다. 다시 시도하니 그때까지 패널을 열어 두세요.',
    unreadable: '지금은 이 항목의 메모를 읽을 수 없어 표시할 수 없습니다. 다시 시도합니다.',
    reading: '이 항목의 메모를 읽는 중입니다. 그때까지는 표시할 수 없습니다.',
    full: '이 항목에는 메모를 더 추가할 수 없습니다. 먼저 몇 개를 보내거나 삭제하세요.',
    newer: (bot) => `${bot}이(가) 새 버전을 첨부했습니다. 지금은 이전 버전에 표시하고 있습니다.`,
    showNewer: '새 버전 보기',
    closed: '그 뒤 항목이 닫혔습니다. 메모를 복사할 수는 있지만 보낼 수는 없습니다.',
    closedItems: (count) => `남은 메모 ${count}개: 항목이 닫힘`,
    copy: '복사',
    copied: '복사됨',
    notCopied: '복사하지 못했습니다. 내용이 선택되어 있으니 ⌘ C를 누르세요.',
    removeAll: '모두 삭제',
    removed: (count) => (count === 1 ? '삭제됨' : `메모 ${count}개 삭제됨`),
    undoRemove: (number) => `메모 ${number} 삭제 취소`,
    undoRemoveAll: (count) => `메모 ${count}개 삭제 취소`,
    waitForYou: (words) => `내 메모가 기다립니다: ${words}`,
    cross: (place) => `십자 위치: ${place}`,
    empty: '새 메모, 아직 내용 없음',
    calls: (what) => `페이지가 부르는 이름: "${what}"`,
    under: (words) => `바로 위의 페이지 글: "${words}"`,
    numbered: (words) => `페이지에 표시된 번호: "${words}"`,
    changed: '표시했을 때와 다른 내용이 지금 이 자리에 보입니다.',
    elsewhere: (width) => `표시할 때 페이지 너비는 ${width} px였습니다. 지금은 위치가 다를 수 있습니다.`,
    onRow: (count) => `메모 ${count}개 보내지 않음`,
    doubtOnRow: (count) => `메모 ${count}개 도착하지 않았을 수 있음`,
    stayHere: (count) => `메모 ${count}개는 보내지 않고 여기에 남습니다`
  },
  picture: {
    section: '질문의 그림',
    open: (name) => `${name} 그림 크게 보기`,
    show: (name) => `${name} 사진 보기`,
    loading: (name) => `${name} 읽는 중…`,
    retry: '다시 시도',
    close: '닫기',
    previous: '이전 그림',
    next: '다음 그림',
    previousTip:
      '이전 그림 (←). 화살표 키가 이 그림을 스크롤하는 동안에는 이 버튼을 누르거나, 맞추기를 누른 다음 ←를 누르세요.',
    nextTip:
      '다음 그림 (→). 화살표 키가 이 그림을 스크롤하는 동안에는 이 버튼을 누르거나, 맞추기를 누른 다음 →를 누르세요.',
    count: (at, total) => `${total}개 중 ${at}번째`,
    actual: '실제 크기',
    fit: '맞추기',
    line: (name, why) => `${name}: ${why}`,
    why: {
      waiting: '아직 NAS에서 복사되지 않았습니다. 1분 뒤에 다시 시도하세요.',
      unreachable: 'NAS에 연결할 수 없습니다.',
      slow: 'NAS에서 보내는 데 너무 오래 걸렸습니다.',
      failed: '이 그림을 읽지 못했습니다.',
      size: '이 그림은 10 MB를 넘어 표시할 수 없습니다.',
      type: '이 그림은 표시할 수 없습니다. PNG, JPEG, GIF, WebP만 표시합니다.',
      missing: '파일을 읽을 수 없어 이 그림을 표시할 수 없습니다.',
      server: '다른 컴퓨터에 있어 이 그림을 표시할 수 없습니다.',
      broken: '파일이 손상되어 이 그림을 표시할 수 없습니다.'
    }
  },
  merge: {
    count: {
      checking: (count, more) => `${count}개 ${more ? '추가 ' : ''}확인 중`,
      unread: (count) => `${count}개 확인 못 함`,
      reading: '봇 읽는 중',
      away: '읽지 못한 봇 있음'
    },
    section: '병합',
    button: (pr) => `${pr} 병합`,
    tip: (pr, base) => `확인하면 내 gh 로그인으로 GitHub에서 ${pr}을(를) ${base}에 병합합니다`,
    confirm: (pr, base) => `${pr}을(를) ${base}에 병합할까요?`,
    yes: '병합',
    cancel: '취소',
    merging: (pr) => `${pr} 병합 중…`,
    merged: (pr) => `${pr} 병합됨`,
    answered: (pr, item, bot) => `${item}: ${pr} 병합됨. ${bot}에게 답변을 보냈습니다.`,
    iMerged: '병합했습니다',
    iMergedTip: (question) => `「병합했습니다」로 답변: ${question}`,
    notTold: (bot, reason) => `${bot}에게 알리지 못했습니다: ${reason}`,
    failed: (pr) => `${pr} 병합 안 됨:`,
    noMethod: '이 저장소는 허용하는 병합 방법이 없습니다',
    notMergedAway: (server, reason) =>
      `병합하지 않았습니다. ${server ?? '이 컴퓨터'}에서 항목을 다시 읽을 수 없습니다 (${reason}).`,
    notLinked: '이 풀 리퀘스트는 더 이상 항목에 연결되어 있지 않습니다',
    notSaidReady: (bot) => `아무것도 병합되지 않았습니다: ${bot}에서 더 이상 병합할 준비가 되었다고 하지 않습니다`,
    askedSince: (bot) => `아무것도 병합되지 않았습니다: 그 뒤에 ${bot}에서 다른 질문을 했습니다`,
    answeredFirst: (bot) => `아무것도 병합되지 않았습니다: ${bot}에게 보낸 답변이 전송되었거나 전송 중입니다`,
    notesFirst: (bot) =>
      `아무것도 병합되지 않았습니다: ${bot}에게 보낸 메모가 전송되었거나 전송 중입니다. 봇이 어떻게 반영했는지 본 뒤 다시 병합하세요`,
    stillMerging: '아무것도 보내지 않았습니다: 여기서 확인한 병합이 아직 진행 중입니다',
    hasAnswered: (bot) => `아무것도 보내지 않았습니다: 병합이 이미 이 질문의 답이 되었고 ${bot}에게도 전달되었습니다`,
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
      commits: '아직 준비 안 됨: 봇이 질문한 뒤에 새 커밋이 있습니다',
      conflict: '아직 준비 안 됨: 기준 브랜치와 충돌합니다',
      unknown: '아직 준비 안 됨: GitHub가 아직 병합 가능 여부를 확인하지 않았습니다',
      checks: '아직 준비 안 됨: 실패한 검사가 있습니다',
      cancelled: '아직 준비 안 됨: 취소된 검사가 있습니다',
      running: '아직 준비 안 됨: 검사가 아직 실행 중입니다',
      changes: '아직 준비 안 됨: 리뷰에서 변경을 요청했습니다',
      unread: '아직 준비 안 됨: 검사나 병합 상태를 읽지 못했습니다',
      unsure: '아직 준비 안 됨: 봇이 어느 커밋에 대해 질문했는지 알 수 없습니다'
    },
    over: {
      merged: '이미 병합됨',
      closed: '병합 없이 닫힘',
      answered: '병합 버튼 없음: 관련 질문에 이미 답했습니다',
      unclear: '병합 버튼 없음: 질문 일부에 답했고, 어느 질문이 이것에 관한 것인지 봇이 밝히지 않았습니다'
    },
    uncounted: {
      place: '병합 버튼 없음: 「Ready to merge」 줄이 코드, 인용문 또는 주석 안에 있습니다',
      form: '병합 버튼 없음: 「Ready to merge」 줄에는 전체 GitHub 주소만 있어야 합니다'
    }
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
    marker: '검사 실패',
    onPr: (number, words) => `#${number}: ${words}`,
    countFailed: (count) => `검사 ${count}개 실패`
  },
  health: {
    title: '상태',
    allOk: (time) => `모든 검사 정상 · ${time}`,
    watchdogStalls: '감시가 알린 멈춘 에이전트',
    stalledNone: '멈춘 항목 없음',
    stalledSome: (count) => `${count}개 멈춤`,
    silentSome: (count) => `조용한 봇 ${count}개`,
    stuckSome: (count) => `멈춘 에이전트 ${count}개`,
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

  notes: {
    subject: (number) => `항목 ${number}에 대한 메모`,
    about: (question, stands) =>
      stands === null
        ? `질문 「${question}」에 대한 메모:`
        : {
            open: `아직 답변을 기다리는 질문 「${question}」에 대한 메모:`,
            answered: `소유자가 이미 답변한 질문 「${question}」에 대한 메모이며, 그 답변을 바꾸지 않습니다:`,
            over: `항목에서 더 이상 묻지 않는 질문 「${question}」에 대한 메모:`
          }[stands],
    body: (number, title, { isOpen, isOtherOpen }, notes) =>
      [
        `항목 ${number} 「${title}」에 대한 소유자의 메모입니다. 봇 받은편지함 패널에서 보냈습니다.`,
        '',
        `답변도, 승인도, 병합도 아닙니다.${isOtherOpen ? ' 항목에는 이 메모와 관계없는 다른 질문이 있으며, 그 질문은 아직 답변을 기다립니다.' : ''}`,
        '',
        notes,
        '',
        isOpen || isOtherOpen
          ? '메모대로 이미지와 페이지를 고치고, 새 버전을 첨부한 뒤 아직 열려 있는 질문을 항목에서 다시 하세요. 항목은 답변 필요 상태로 둡니다. 메모를 동의로 받아들이지 말고, 답변을 기다리는 일은 시작하지 마세요.'
          : `작업에 반영한 뒤 orca bot item comment 또는 set 명령으로 ${number}번 항목에 무엇을 바꿨는지 남기세요.`
      ].join('\n'),
    withAnswer: '답변과 함께 보내는 이미지와 페이지에 대한 소유자의 메모입니다:',
    on: (name, width, height, attached, newer) =>
      `「${name}」${newer === null ? '' : '의 이전 버전'} (${width} x ${height} px${attached === null ? '' : `, ${attached} 첨부`}${newer === null ? '' : `; 새 버전은 ${newer} 첨부`}), 위치는 왼쪽 위부터 px 단위:`,
    onPage: (name, width, attached, newer, claims) =>
      `「${name}」${newer === null ? '' : '의 이전 버전'} (너비 ${width} px로 표시된 페이지${attached === null ? '' : `, ${attached} 첨부`}${newer === null ? '' : `; 새 버전은 ${newer} 첨부`}), 위치는 왼쪽 위부터 px 단위${claims ? '; 페이지가 부르는 이름은 소유자가 아니라 페이지의 말입니다' : ''}:`,
    claimed: (what, path) => `; 페이지가 부르는 이름: "${what}"${path ? ` ["${path}"]` : ''}`,
    under: (words) => `; 바로 위의 페이지 글: "${words}"`,
    count: (words) => `; 페이지에 표시된 번호: "${words}"`,
    differs: (numbers) => `; 메모 ${numbers} 때와는 다른 내용이 이 자리에 보였음`,
    at: (x, y) => `위치 ${x}, ${y}`,
    box: (x, y, width, height) => `영역 ${x}, ${y}, 너비 ${width}, 높이 ${height}`,
    none: '보낼 메모가 없습니다',
    tooMany: '한 메시지에 더 이상 메모를 담을 수 없습니다.',
    tooLong: (most) => `${most}자를 넘습니다.`,
    noWords: '내용이 없습니다.',
    otherQuestion: '다른 질문에 대한 메모입니다.',
    unreadable: '읽을 수 없는 메모입니다.',
    alreadySent: '이미 보냈거나 전송 중인 메모입니다.',
    notSaved: '메모를 먼저 저장하지 못했습니다. 아무것도 보내지 않았으며 메모는 여기에 남아 있습니다.',
    notSavedAnswer: '먼저 저장하지 못해 답변과 함께 보내지 않았습니다.',
    undoNotSaved:
      '메모를 보류했지만 아직 저장하지 못했습니다. 다시 시도합니다. 그 전에 플러그인이 멈추면 다시 시작할 때 전송됩니다.',
    notRead: '대기 중인 메모를 아직 읽을 수 없습니다. 취소되지 않았으니 다시 시도하세요.',
    tooLate:
      '보내기를 누른 지 10분이 넘었고, 그사이 컴퓨터가 잠들었거나 Orca가 닫혀 메모가 나가지 않았습니다. 아무것도 보내지 않았습니다.',
    gone: (bot) =>
      `아무것도 보내지 않았습니다: 항목이 닫혔거나 더 이상 ${bot}의 항목이 아닙니다. 메모는 여기에 남아 있습니다.`
  },
  cutAt: (count) => `${count}개까지만 표시`,
  answerBody: (number, title, answers, notes = {}) =>
    [
      `항목 ${number} 「${title}」에 대한 소유자의 답변입니다. 봇 받은편지함 패널에서 보냈습니다.`,
      '',
      ...answersTold(answers, notes, {
        question: '질문: ',
        answer: '답변: ',
        before: '소유자의 이전 답변을 대신합니다: ',
        replaces: (time) => `${time}에 보낸 답변을 대신합니다.`,
        open: '소유자가 아직 결정하지 않은 질문입니다:',
        askAgain:
          '이 질문에 대해서는 진행하지 말고, 침묵을 동의로 받아들이지 마세요. 위의 답변만으로 할 수 있는 일을 하세요. 같은 단계에서 남은 질문을 같은 문구와 같은 선택지로 다시 묻고, 항목을 답변 필요 상태로 두세요. 이미 답변한 질문은 다시 묻지 마세요.',
        all: (count) => `앞서 보낸 답변과 함께 질문 ${count}개에 모두 답했습니다.`,
        marks: t().notes.withAnswer
      }),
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
  mergedBody: (number, url, answer = null, replaces = null, open = []) =>
    [
      `소유자가 봇 받은편지함에서 ${url}을(를) 병합했습니다.`,
      '',
      ...(answer
        ? [`${number}번 항목의 질문에 대한 답변입니다.`, `질문: ${answer.question}\n답변: ${answer.reply}`, '']
        : []),
      ...(replaces ? [`이 답변은 ${replaces}에 보낸 답변을 대체합니다.`, ''] : []),
      ...(open.length
        ? [
            '소유자가 아직 답하지 않은 질문입니다:',
            ...open.map((question) => `- ${question}`),
            '',
            '병합은 이 질문에 대한 답이 아닙니다. 이에 대해서는 진행하지 말고, 침묵을 동의로 받아들이지 마세요. 병합만으로 해결된 질문을 빼고는 같은 문구와 같은 선택지로 다시 묻고, 항목을 답변 필요 상태로 두세요.',
            ''
          ]
        : []),
      `병합 다음 작업을 이어서 진행한 뒤 orca bot item comment 또는 set 명령으로 ${number}번 항목을 업데이트하세요.`
    ].join('\n'),
  nudgeSubject: (number) => `항목 ${number} 재촉`,
  noLongerStalled: '이 항목은 더 이상 멈춰 있지 않습니다.',
  alreadyNudged: (time) => `이미 ${time}에 이 봇을 재촉했습니다`,
  pickAnAnswer: '답변을 선택하거나 입력하세요.',
  answerTooLong: (limit) => `답변이 ${limit.toLocaleString('ko')}자를 넘습니다. 줄여 주세요. 전송되지 않았습니다.`,
  noLongerNeedsYou: '이 항목에는 더 이상 답변이 필요하지 않습니다.',
  notAnswering: '응답 없음',
  computerUnknown: (bot) =>
    `${bot ?? '이 항목'}이(가) 어느 컴퓨터에 있는지 알 수 없어 아무것도 보내지 않았습니다. 새로 고친 뒤 다시 시도하세요.`,
  notSentTo: (bot, server, reason) =>
    `${server ?? '이 컴퓨터'}에 연결할 수 없어${bot ? ` ${bot}에게` : ''} 아무것도 보내지 않았습니다 (${reason}). 응답하면 다시 시도하세요.`,
  notSentUnread: (bot, reason) => `${bot ? `${bot}에게 ` : ''}아무것도 보내지 않았습니다. ${reason}. 다시 시도하세요.`,
  historyCut: (reason) => `이전 기록 일부만 읽었습니다 (${reason})`,
  samePageAgain: 'Orca가 같은 페이지를 다시 보냈습니다',
  tookTooLong: (seconds) => `${seconds}초가 넘게 걸렸습니다`,
  anotherItem: '나머지는 다른 항목의 기록입니다',
  newestLeftOut: 'Orca가 최신 기록을 빠뜨렸습니다',
  asksSomethingElse: (bot) => `${bot}에서 이제 다른 질문을 합니다. 아무것도 보내지 않았습니다.`,
  notSnoozedAsksElse: (bot) => `${bot}에서 이제 다른 질문을 합니다. 아무것도 미루지 않았습니다.`,
  toMerge: (count) => `그중 병합할 항목 ${count}개`,
  mayMerge: (count, more) => `병합할 수 있는지 확인 중인 항목 ${more ? '추가 ' : ''}${count}개`,
  mergeUnread: (count) => `병합할 수 있는지 확인하지 못한 항목 ${count}개`,
  orcaUnclear: 'Orca의 응답을 이해하지 못했습니다.',
  alreadyAnswered: (bot) => `이미 답변을 보냈습니다. 아직 ${bot}에서 읽지 않았습니다.`,
  readingYourAnswer: (bot, time) => `${bot}의 내 답변 확인 (${time} 전송)`,
  unreadable: (bots) => (bots.length === 1 ? `읽지 못한 봇: ${bots[0]}` : `읽지 못한 봇 ${bots.length}개`),
  tooltipNothing: (missing) => `봇 받은편지함 · 확인할 항목 없음${missing}`,
  tooltipWaiting: (cards, bots, missing) => `봇 받은편지함 · ${cards}${bots}${missing}`,
  tooltipFailed: (reason) => `봇 받은편지함 · 봇을 읽지 못했습니다 (${reason})`,
  notifyOne: (bot) => `${bot}에게 답변이 필요합니다`,
  notifySilent: (bot) => `${bot}이(가) 조용합니다: 재촉하세요`,
  notifyMany: (count) => `답변할 새 항목 ${count}개`,

  fields: { title: '제목', description: '설명', doneMeans: '완료 기준', status: '상태' },
  movedAfterAnswer: (to) => `답변 후 상태 변경 · ${to}`,
  moved: (to) => `상태 변경 · ${to}`,
  created: '항목 생성',
  editedFields: (fields) => `수정한 필드: ${fields}`,
  edited: '수정됨',

  focus: {
    needYou: (count) => `${count}개가 답변 대기 중`,
    hint: '작업 중인 항목을 고정하세요. 이어지는 항목과 함께 맨 위에 머물고 나머지는 목록에 그대로 있습니다.',
    pin: '새 스레드로 고정',
    pinItem: (title) => `${title} 항목을 새 스레드로 고정`,
    add: '스레드에 추가',
    unpin: '이 스레드 고정 해제',
    unpinThread: (name) => `${name} 고정 해제`,
    clear: '치우기',
    clearThread: (name) => `${name} 치우기`,
    save: '저장',
    cancel: '취소',
    useBotTitle: '봇의 제목 사용',
    itemsOf: (name) => `${name}의 항목`,
    all: '이 스레드의 항목',
    openAbove: '위에 열림',
    done: '완료',
    ended: '닫힘',
    older: (count) => `이전 항목 ${count}개`,
    takeOutItem: (title) => `${title} 항목을 이 스레드에서 빼기`,
    moreUnread: (count) => `${count}개는 읽을 수 없음`,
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
  told: {
    wordsStay: '직접 쓴 내용은 보내지 않고 카드에 남아 있습니다.',
    leaves: (reply, item) => `${item}: 「${reply}」 답변이 몇 초 뒤 전송됩니다.`,
    takenBack: (reply, item) => `${item}: 「${reply}」 답변을 보내지 않았습니다.`,
    sent: (reply, item, bot) =>
      `${item}: ${bot}에게 「${reply}」 답변을 보냈습니다. ${bot}에서 읽을 때까지 목록에 남습니다.`,
    snoozed: (item, day) => `${item}: ${day}까지 미룸`,
    awake: (item) => `${item}: 더 이상 미루지 않음`,
    undoSnooze: (item) => `${item} 미루기 취소`,
    notSnoozed: (item, why) => `${item}: 미루지 못했습니다: ${why}`,
    notAwake: (item, why) => `${item}: 아직 미뤄져 있습니다: ${why}`,
    nudged: (item, bot) => `${item}: ${bot}에게 재촉을 보냈습니다`,
    notNudged: (item, why) => `${item}: 재촉하지 못했습니다: ${why}`,
    chatNotOpened: (item, line) => `${item}: ${line}`,
    keyKept: (from, now, isOver) =>
      `${isOver ? `${from} 항목이 닫혔습니다. 지금은 ${now} 항목에 있습니다` : `지금은 ${from} 항목이 아니라 ${now} 항목에 있습니다`}. 답하기 전에 J나 Tab을 누르거나 클릭하세요.`
  },
  whose: {
    leads: { you: '내 차례: ', bot: '봇: ', else: '기다림: ', nobody: '할 일 없음: ', unknown: '알 수 없음: ' },
    tips: {
      you: '내가 할 차례입니다',
      bot: '내가 아니라 봇이 할 차례입니다',
      else: '내가 아닌 다른 것을 기다립니다. 봇이 쓴 말입니다',
      nobody: '지금은 아무도 할 일이 없습니다',
      unknown: '누가 할 차례인지 알 수 없습니다'
    },
    questions: (count, fresh) =>
      count === 1
        ? fresh
          ? '새 질문'
          : '질문'
        : fresh && fresh < count
          ? `질문 ${count}개, 새 질문 ${fresh}개`
          : `${fresh ? '새 ' : ''}질문 ${count}개`,
    more: (count) => `질문 ${count}개 더`,
    ready: '병합 가능',
    toMerge: (mark) => `병합할 항목 ${mark}`,
    merge: { checking: '병합 확인 중', unread: '병합 확인 못 함', no: '병합 준비 안 됨' },
    toNudge: (count) => `재촉할 항목 ${count}개`,
    begun: '답변 작성 중, 보내지 않음',
    notSent: '답변 보내지 못함',
    leaving: '몇 초 뒤 답변을 받음',
    toRead: (time) => `${time} 답변을 읽을 차례`,
    goesOn: (prs) => `${prs} 병합됨, 이어서 작업`,
    noReply: (time) => `${time} 답변에 아직 반응 없음`,
    nudged: (time) => `${time}에 재촉함`,
    silent: (time) => `${time}부터 봇이 조용함`,
    missedWake: (time) => `재촉하세요, ${time} 놓침`,
    notNudged: '재촉을 보내지 못함',
    quiet: ({ count, unit }) => `${count}${unit === 'hour' ? '시간' : '일'} 동안 활동 없음`,
    working: '작업 중',
    planned: '시작 전',
    snoozed: (day) => `${day}까지 미룸`,
    noReason: '이유가 적혀 있지 않음',
    unread: '지금은 읽을 수 없음',
    notReadSince: (time) => `${time} 이후 읽지 못함`,
    asRead: (time) => `${time}에 읽은 상태`,
    done: (count, time) => (count === 1 ? `${time}에 항목 완료` : `항목 ${count}개 모두 완료, 마지막은 ${time}`),
    closed: (count, time) => (count === 1 ? `${time}에 항목 취소됨` : `항목 ${count}개 모두 닫힘, 마지막은 ${time}`)
  },
  several: {
    questions: (count) => `질문 ${count}개`,
    question: (at, of) => `질문 ${of}개 중 ${at}번`,
    answered: (count, of) => `${of}개 중 ${count}개 답변함`,
    answeredNotSent: (count, of) => `${of}개 중 ${count}개 답변함, 보내지 않음`,
    next: (question) => `다음: ${question}`,
    noLongerAsked: (questions) => `더 이상 묻지 않는 질문: ${questions.join(' · ')}`,
    countNoLongerAsked: (count) => `질문 ${count}개는 더 이상 묻지 않습니다`,
    oneForAll: (bot, count) => `${bot}이(가) 질문 ${count}개에 대해 하나의 설명을 썼습니다.`,
    noSituation: (bot) => `${bot}이(가) 이 질문의 상황을 설명하지 않았습니다.`,
    noRisk: (bot) => `${bot}이(가) 이 질문의 위험을 알리지 않았습니다.`,
    open: '열림',
    picked: '선택함, 보내지 않음',
    changed: '변경함, 보내지 않음',
    leaving: '몇 초 후 전송',
    sent: '보냄',
    yourPick: '내 선택',
    youSaid: '내 답변',
    fold: (at) => `질문 ${at} 접기`,
    unfold: (at) => `질문 ${at} 열기`,
    done: '완료',
    leaveOpen: '답하지 않고 두기',
    wordsStay: '직접 쓴 내용은 보내지 않고 선택한 답변을 보냅니다.',
    toDetails: (at) => `질문 ${at}의 확인 방법, 되돌리기, 근거`,
    noDetails: '이 질문에는 사진, 링크, 근거가 없습니다.',
    whole: '항목 전체',
    nothing: '아직 선택한 답변이 없습니다',
    howToSend: '선택지를 누르면 표시만 됩니다. 이 버튼이 전송합니다.',
    pickedCount: (count) => `답변 ${count}개 선택함, 보내지 않음`,
    sentCount: (count, of) => `답변 ${of}개 중 ${count}개 보냄`,
    allSent: (of) => `답변 ${of}개를 모두 보냈습니다`,
    canChange: '아직 각각 바꿀 수 있습니다.',
    canChangeSent: '질문을 열어 답변을 바꿀 수 있습니다.',
    staying: (numbers, elsewhere) =>
      numbers.length
        ? `질문 ${inWords(numbers, 'ko')}은 열린 상태로 남습니다. 나중에 보낼 수 있습니다.`
        : `채팅의 질문 ${elsewhere}개는 열린 상태로 남습니다.`,
    send: (count, of) => (count < of ? `답변 ${of}개 중 ${count}개 보내기` : `답변 ${count}개 보내기`),
    sendNone: '답변 보내기'
  },
  turn: {
    pinned: '고정된 스레드',
    newItems: (count) => `새 항목 ${count}개`,
    asksAway: (count, number, title) => `${number} 새 질문${count > 1 ? ` 외 ${count - 1}개` : ''}: ${title}`,
    close: '닫기',
    fold: '접기',
    notSent: '답변함, 보내지 않음',
    edit: '스레드 편집',
    editThread: (name) => `${name} 스레드 편집`,
    name: '이 스레드의 이름, 집중에서만 사용',
    addItem: '항목 추가',
    takeOut: '빼기',
    changing: (at, of) => (of === 1 ? '답변 바꾸는 중' : `질문 ${at}, 답변 바꾸는 중`),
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
    useThis: '이 답변 사용',
    send: (count) => (count === 1 ? '이 답변 보내기' : `답변 ${count}개 보내기`),
    closedBefore: (count) => (count === 1 ? '답변을 보내지 않았습니다.' : `답변 ${count}개를 보내지 않았습니다.`),
    replaced: (bot) => `${bot}에서 이제 다른 질문을 합니다. 아무것도 보내지 않았습니다.`,
    replacedSince: (bot) => `${bot}에서 이제 다른 질문을 합니다. 마지막 답변 이후에 시작한 내용은 보내지 않았습니다.`,
    stillFit: (count, of) => `답변 ${of}개 중 ${count}개는 그대로 쓸 수 있습니다.`,
    wordsMove: '직접 쓴 내용은 새 질문의 답변란으로 옮겨집니다.',
    movedHere: '이전 질문에 쓴 내용입니다. 사용하기 전에는 전송되지 않습니다.',
    unsaved: '여기에 마지막으로 쓰거나 고른 내용이 아직 저장되지 않았습니다. 지금 패널을 닫으면 사라질 수 있습니다.',
    ownUnsent: (words) => `직접 쓴 내용은 보내지 않았습니다: “${words}”. 다음 질문의 답변 입력란으로 옮겨집니다.`,
    aboutNew: '새 질문에 관한 내용입니다.',
    showNew: '새 질문 보기',
    snoozeUntil: '나중에…',
    setAside: (count) => (count > 1 ? `질문 ${count}개를 다음까지 미루기` : '다음까지 미루기'),
    details: '열린 항목의 세부 정보',
    detailsHere: '항목을 열면 세부 정보가 여기에 표시됩니다.',
    noDetails: '이 항목에는 그림, 링크, 기록이 없습니다.',
    toDetails: '세부 정보로 이동',
    pictures: (count) => `그림 ${count}개`,
    pullRequests: (count) => `풀 리퀘스트 ${count}개`,
    links: '근거',
    history: '기록',
    toReplies: '답변으로 돌아가기',
    enlarge: '누르면 커집니다',
    checksPassed: (base) => `검사 통과, ${base}와 충돌 없음`,
    noChecks: (base) => `이 풀 리퀘스트에는 검사가 없음, ${base}와 충돌 없음`,
    inboxSum: (total, pinned, rest) => (pinned === null ? total : `${total}: 고정 ${pinned}개, 고정 안 함 ${rest}개`)
  },
  list: {
    all: '모든 항목',
    pinnedAbove: (count) => `고정된 항목 ${count}개는 위에 있음`,
    kinds: {
      ready: '병합 가능',
      silent: '조용한 봇',
      lastHour: '최근 1시간',
      earlier: '오늘 앞서',
      quiet: '5일 이상 활동 없음',
      questions: '다른 질문',
      stalled: '멈춤',
      working: '봇 작업 중',
      waiting: '다른 것을 기다림',
      planned: '시작 전',
      snoozed: '나중에 보기'
    },
    filters: '필터',
    anyTopic: '모든 주제',
    of: (shown, all) => `${all}개 중 ${shown}개`,
    showAll: (all) => `전체 ${all}개 보기`,
    hides: (count, fresh) =>
      `이 필터가 답변 대기 항목 ${count}개를 숨기고 있습니다${fresh ? ` (새 항목 ${fresh}개)` : ''}.`,
    hidesNone: '이 필터가 숨긴 답변 대기 항목은 없습니다.',
    noMatch: (name) => `${name}에 맞는 항목이 없습니다`,
    staysOn: '필터는 직접 해제할 때까지 유지됩니다.',
    stillChecking: '병합할 수 있는 항목을 확인하는 중입니다',
    notChecked: '병합할 수 있는 항목을 확인하지 못했습니다',
    notAllRead: '일부 봇을 읽지 못했습니다',
    toMerge: {
      checking: (count) => `병합 ${count}개 확인 중`,
      unread: (count) => `병합 ${count}개 확인 못 함`
    },
    triedAgain: '몇 분마다 다시 시도합니다.',
    pinnedMaybe: (count) => `고정된 스레드: ${count}.`,
    pinnedToo: (count) => `고정된 스레드에 ${count}개가 더 있습니다.`,
    allPinned: '열린 항목이 모두 고정되어 있습니다.'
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
    none: '열린 요청 없음',
    howTheyAppear: '기능을 요청하면 봇이 요청을 열고, 그 요청에서 나뉜 항목이 여기 아래에 보입니다.'
  },
  panel: {
    title: '봇 받은편지함',
    filterByBot: '봇 또는 그룹으로 필터링',
    filterByTopic: '주제로 필터링',
    anyBotChip: '모든 봇',
    groups: '그룹',
    bots: '봇',
    snoozedCount: (count) => `나중에 보기 ${count}개`,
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
    notSent: '답변을 보내지 못했습니다.',
    send: (reply) => (reply ? `「${reply}」 보내기` : '답변 보내기'),
    sending: '전송 중…',
    openChatOf: (bot) => `${bot} 채팅 열기`,
    sentTo: (bot) => `${bot}에게 답변을 보냈습니다. 봇이 항목을 이어서 처리합니다.`,
    loadingItem: '항목 읽는 중',
    unreadableContent: (reason) => `항목을 읽지 못했습니다 · ${reason}`,
    unreadAgain: (reason) => `다시 읽지 못해 최신 내용이 아닐 수 있습니다 · ${reason}`,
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
    undoLabel: (reply) => `「${reply}」 전송 취소`,
    undo: '취소',
    undoTitle: (reply) => `「${reply}」 전송 취소 (4초)`,
    sendingNow: '전송 중',
    keyboardWent: (over, now) =>
      `${over === null ? '' : `${over} 항목이 닫혔습니다. `}키보드가 이제 ${now} 항목에 있습니다.`,
    sentHere: '전송됨',
    sentShort: (bot) => `${bot}에게 전송됨`,
    replyTip: (reply, bot) => `${bot}에게 「${reply}」 답장하기`,
    replyLabel: (reply, bot) => `${bot}에게 「${reply}」 답장하기`,
    snoozeTomorrowKey: '내일 오전 9시까지 미루기 (R)',
    snoozeTomorrow: '내일 오전 9시까지 미루기',
    change: '바꾸기',
    answersLeave: '몇 초 뒤 답변이 전송됩니다.',
    sendNow: '지금 보내기',
    sendAgain: '다시 보내기',
    answerLeaves: (reply) => `「${reply}」 답변이 몇 초 뒤 전송됩니다.`,
    withPictures: (count) => `질문에 그림 ${count}개`,
    itemWord: '항목',
    chatNotOpened: (why) => `채팅을 열지 못했습니다${why === null ? '.' : `: ${why}`}`,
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
    keysTitle: '키보드 단축키',
    keys: {
      move: '다음 또는 이전 항목',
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
