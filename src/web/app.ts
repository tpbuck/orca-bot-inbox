// The panel: a header that says what waits on you, a strip of bot tiles to filter by, then the
// items grouped by status. A press unfolds an item; its bot's chat is one more press away.
import { html, useEffect, useMemo, useRef, useState } from '../vendor/preact.mjs'
import { asksForYou, findItem, hasYourAnswer, itemKey, whenLabel, type ItemKey } from '../items'
import { t } from '../i18n'
import type { Board, BotItem, FocusRequest, LinkedPr, PrQuality } from '../protocol'
import { plainText } from '../detail'
import { detailsAfterBoardRead, detailsReading, type DetailState } from './details'
import { afterAnswer } from './answering'
import { parseInline } from './markdown'
import { InlineText, LinkedText, Markdown } from './markdown-view'
import { HistoryEvent } from './history-view'
import { BriefScope, BriefSections, BriefWhy } from './brief-view'
import type { CodeHealthView } from '../codehealth'
import { NamePill, QualityLines, RowMeta, SentReplies, StallLine, YouSaid, type NudgeState } from './meta-view'
import { readNotice } from './read-notice'
import { isFresh as isFreshAsk, markSeen as markRead, seenFrom, type Seen } from './seen'
import { buildRequests, partOfLine } from '../request'
import { PartOfLine, RequestsList, type ItemRef } from './requests-view'
import { topicOf, type Hue } from '../topic'
import {
  askOf,
  buildView,
  isSnoozed,
  moreLabel,
  prSummary,
  snoozeChoices,
  type BotChip,
  type Choices,
  type GroupChip,
  type Oldest,
  type SectionKey,
  type SectionView,
  type TopicChip
} from './view'

const REFRESH_EVERY_MS = 3 * 60_000
const SEEN_KEY = 'seen'
const SHOW_ALL_KEY = 'showAll'
const TAB_KEY = 'tab'
/** The replies a question lists before it points to the chat for the rest. */
const MAX_REPLIES = 5
/** The replies a question shows, the recommended first, as Orca orders them; the others keep the bot's order. */
function shownReplies<Reply extends { recommended: boolean }>(replies: Reply[]): Reply[] {
  return [...replies.filter((reply) => reply.recommended), ...replies.filter((reply) => !reply.recommended)].slice(
    0,
    MAX_REPLIES
  )
}
/** How long a reply sent from a row can still be taken back. */
const UNDO_MS = 4_000
const FIRST_READ_RETRIES = 3
const RETRY_AFTER_MS = 3_000

const PATHS = {
  refresh: [
    'M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8',
    'M21 3v5h-5',
    'M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16',
    'M8 16H3v5'
  ],
  chevron: ['m9 18 6-6-6-6'],
  keyboard: [
    'M10 8h.01',
    'M12 12h.01',
    'M14 8h.01',
    'M16 12h.01',
    'M18 8h.01',
    'M6 8h.01',
    'M7 16h10',
    'M8 12h.01',
    'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z'
  ],
  clock: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z', 'M12 7v5l3 2'],
  check: ['M20 6 9 17l-5-5'],
  star: [
    'M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z'
  ],
  pr: [
    'M21 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
    'M9 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
    'M13 6h3a2 2 0 0 1 2 2v7',
    'M6 9v12'
  ],
  prDraft: [
    'M21 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
    'M9 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
    'M18 6V5',
    'M18 11v-1',
    'M6 9v12'
  ],
  prMerged: ['M21 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z', 'M9 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z', 'M6 21V9a9 9 0 0 0 9 9'],
  prClosed: [
    'M21 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
    'M9 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
    'M6 9v12',
    'm21 3-6 6',
    'm21 9-6-6',
    'M18 11.5V15'
  ],
  cross: ['M18 6 6 18', 'm6 6 12 12'],
  chat: [
    'M22 17a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 21.286V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2z'
  ],
  external: ['M15 3h6v6', 'M10 14 21 3', 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6']
} as const

function Icon({ name, size = 14, spin = false }: { name: keyof typeof PATHS; size?: number; spin?: boolean }) {
  return html`<svg
    class=${`icon${spin ? ' spin' : ''}`}
    width=${size}
    height=${size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    ${PATHS[name].map((d) => html`<path d=${d} />`)}
  </svg>`
}

/** The list's narrowing: one bot, one group, or neither for every bot. */
type Scope = Pick<Choices, 'bot' | 'group'>
const EVERY_BOT: Scope = { bot: null, group: null }

/** The main filter: All, then each topic the list holds, each with how many rows it has. They wrap. */
function TopicChips({
  topics,
  total,
  current,
  onPick
}: {
  topics: TopicChip[]
  total: number
  current: string | null
  onPick: (topic: string | null) => void
}) {
  const strings = t().panel
  return html`<div class="topics" role="group" aria-label=${strings.filterByTopic}>
    <button class="topic" aria-pressed=${current === null} onClick=${() => onPick(null)}>
      ${strings.all}<span class="n tabular">${total}</span>
    </button>
    ${topics.map(
      (chip) =>
        html`<button
          class="topic"
          aria-pressed=${current === chip.name}
          onClick=${() => onPick(current === chip.name ? null : chip.name)}
        >
          ${chip.name}<span class="n tabular">${chip.count}</span>
        </button>`
    )}
  </div>`
}

/** The second filter, under the chips: any bot, one group, or one bot, by its full name. */
function BotMenu({
  bots,
  teams,
  current,
  onPick
}: {
  bots: BotChip[]
  teams: GroupChip[]
  current: Scope
  onPick: (scope: Scope) => void
}) {
  const strings = t().panel
  const value = current.group !== null ? `group:${current.group}` : current.bot !== null ? `bot:${current.bot}` : ''
  const pick = (chosen: string) =>
    onPick(
      chosen.startsWith('group:')
        ? { bot: null, group: chosen.slice('group:'.length) }
        : chosen.startsWith('bot:')
          ? { bot: chosen.slice('bot:'.length), group: null }
          : EVERY_BOT
    )
  return html`<label class="from">
    <span>${strings.from}</span>
    <span class="from-pick">
      <select
        value=${value}
        aria-label=${strings.filterByBot}
        onChange=${(event: Event) => pick((event.currentTarget as HTMLSelectElement).value)}
      >
        <option value="">${strings.anyBot}</option>
        ${
          teams.length
            ? html`<optgroup label=${strings.groups}>
                ${teams.map((team) => html`<option value=${`group:${team.id}`}>${team.name}</option>`)}
              </optgroup>`
            : null
        }
        <optgroup label=${strings.bots}>
          ${bots.map((bot) => html`<option value=${`bot:${bot.name}`}>${bot.name}</option>`)}
        </optgroup>
      </select>
      <span class="caret" aria-hidden="true">▾</span>
    </span>
  </label>`
}

/** Past this many characters the description folds under "Details", so the decision stays on screen. */
const LONG_DESCRIPTION = 480
const HISTORY_SHOWN = 5

/** A fold with its label and a count, as the groups have: closed until the person opens it. */
function Fold({
  label,
  note,
  open,
  onToggle,
  children
}: {
  label: string
  note?: string
  open: boolean
  onToggle: () => void
  children: unknown
}) {
  return html`<section class="fold">
    <button class="fold-head" aria-expanded=${open} onClick=${onToggle}>
      <span class="chevron"><${Icon} name="chevron" size=${11} /></span>
      <span class="fold-label">${label}</span>
      ${note ? html`<span class="muted tabular">${note}</span>` : null}
    </button>
    ${open ? html`<div class="fold-body">${children}</div>` : null}
  </section>`
}

/** The pull requests a card lists before folding the rest behind a count. */
const PRS_SHOWN = 5
const PR_ICONS = { open: 'pr', draft: 'prDraft', merged: 'prMerged', closed: 'prClosed' } as const

/**
 * The pull requests linked to the item, as Orca lists an item's links: a state glyph, the title or
 * "PR #n", the repository named once when they share one, CI only where it can still change. What
 * needs a look comes first; past five, the rest folds behind a count. Each opens on GitHub.
 */
function PullRequests({ prs }: { prs: LinkedPr[] }) {
  const [all, setAll] = useState(false)
  if (!prs.length) return null
  const strings = t().panel
  const repos = new Set(prs.map((pr) => pr.repo))
  const oneRepo = repos.size === 1 ? prs[0]!.repo.split('/').pop()! : null
  const sorted = [...prs].sort((a, b) => prSummary(a).rank - prSummary(b).rank || a.number - b.number)
  const shown = all ? sorted : sorted.slice(0, PRS_SHOWN)
  return html`<section class="prs" aria-label=${strings.linkedPrs}>
    <p class="prs-head">${oneRepo ? strings.prsIn(oneRepo) : strings.prsHead}</p>
    ${shown.map((pr) => {
      const summary = prSummary(pr)
      const where = `${oneRepo ? '' : pr.repo}#${pr.number}`
      const stateLabel = pr.state ? t().pr[pr.state] : strings.prNotRead
      const ci = (pr.state === 'open' || pr.state === 'draft') && (pr.checks === 'success' || pr.checks === 'failure')
      return html`<button
        class="pr"
        title=${[stateLabel, pr.checks ? summary.label : null, pr.repo].filter(Boolean).join(' · ')}
        aria-label=${strings.openPr(`${pr.repo}#${pr.number}`, pr.state ? summary.label : null)}
        onClick=${() => void orca.shell?.openExternal(pr.url)}
      >
        <span class=${`pr-state ${pr.state ?? 'unread'}`}
          ><${Icon} name=${PR_ICONS[pr.state ?? 'open']} size=${14}
        /></span>
        <span class=${`pr-title clamp1${pr.title ? '' : ' muted'}`}>${pr.title ?? strings.prNumber(pr.number)}</span>
        <span class="muted tabular">${pr.title ? where : oneRepo ? '' : pr.repo}</span>
        ${ci ? html`<span class=${`pr-ci ${pr.checks}`}><${Icon} name=${pr.checks === 'success' ? 'check' : 'cross'} size=${12} /></span>` : html`<span></span>`}
      </button>`
    })}
    ${
      sorted.length > PRS_SHOWN
        ? html`<button class="link prs-more" aria-expanded=${all} onClick=${() => setAll(!all)}>
            ${all ? strings.showLess : strings.morePrs(sorted.length - PRS_SHOWN)}
          </button>`
        : null
    }
  </section>`
}

/**
 * Sets the item aside until a later morning, or brings it back; a snooze made in Orca is only
 * shown. A quiet action beside the answer, never its equal: its menu names each day and hour.
 */
function Snooze({
  item,
  local,
  onSnooze,
  compact = false
}: {
  item: BotItem
  local: boolean
  onSnooze: (until: number | null) => void
  /** An icon in the card's corner, its words in its tooltip; the menu opens towards the card. */
  compact?: boolean
}) {
  const [open, setOpen] = useState(false)
  const anchor = useRef<HTMLSpanElement | null>(null)
  const trigger = useRef<HTMLButtonElement | null>(null)
  const now = Date.now()
  const strings = t().panel
  const close = (refocus: boolean) => {
    setOpen(false)
    if (refocus) trigger.current?.focus()
  }
  useEffect(() => {
    if (!open) return
    anchor.current?.querySelector<HTMLButtonElement>('.menu button')?.focus()
    const outside = (event: PointerEvent) => {
      if (!anchor.current?.contains(event.target as Node)) close(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])
  if (isSnoozed(item, now) && compact) {
    const label = local
      ? strings.snoozedBringBack(dayLabel(item.snoozedUntil!))
      : strings.snoozedInOrca(dayLabel(item.snoozedUntil!))
    return local
      ? html`<button class="icon-button small on" onClick=${() => onSnooze(null)} title=${label} aria-label=${label}>
          <${Icon} name="clock" size=${14} />
        </button>`
      : html`<span class="icon-button small on static" title=${label} role="img" aria-label=${label}
          ><${Icon} name="clock" size=${14}
        /></span>`
  }
  if (isSnoozed(item, now))
    return local
      ? html`<button class="quiet" onClick=${() => onSnooze(null)}>
          <${Icon} name="clock" size=${13} />${strings.snoozedBringBack(dayLabel(item.snoozedUntil!))}
        </button>`
      : html`<span class="quiet static"
          ><${Icon} name="clock" size=${13} />${strings.snoozedInOrca(dayLabel(item.snoozedUntil!))}</span
        >`
  return html`<span
    class="menu-anchor"
    ref=${anchor}
    onKeyDown=${(event: KeyboardEvent) => {
      if (event.key === 'Escape' && open) {
        event.stopPropagation()
        close(true)
      }
    }}
    onFocusOut=${(event: FocusEvent) => {
      if (open && !anchor.current?.contains(event.relatedTarget as Node | null)) close(false)
    }}
  >
    <button
      class=${compact ? 'icon-button small' : 'quiet'}
      ref=${trigger}
      aria-expanded=${open}
      aria-controls=${`snooze-${itemKey(item)}`}
      aria-label=${compact ? strings.snooze : undefined}
      title=${compact ? strings.snooze : undefined}
      onClick=${() => setOpen(!open)}
    >
      <${Icon} name="clock" size=${compact ? 14 : 13} />${compact ? null : strings.snooze}
    </button>
    ${
      open
        ? html`<span
            class=${`menu${compact ? ' end' : ''}`}
            id=${`snooze-${itemKey(item)}`}
            aria-label=${strings.snoozeMenu}
          >
            ${snoozeChoices(now).map(
              (choice) =>
                html`<button
                  aria-label=${choice.name}
                  onClick=${() => {
                    setOpen(false)
                    onSnooze(choice.until)
                  }}
                >
                  <span>${choice.label[0]!.toUpperCase()}${choice.label.slice(1)}</span>
                  <span class="muted tabular">${choice.when}</span>
                </button>`
            )}
          </span>`
        : null
    }
  </span>`
}

/** The detail's first line after the bot's name: what the bot does with the card now. */
function waitLine(item: BotItem): string {
  const line = t().panel.waitLine
  if (item.status === 'needs_you') return line.needsYou
  if (item.status === 'waiting') return item.answeredAt ? line.answered : line.waiting
  if (item.status === 'in_progress') return line.working
  return line.planned
}

const dayLabel = (at: number) => t().dayLabel(at)

function Detail({
  item,
  room,
  state,
  openNote,
  quick,
  answers,
  onAnswer,
  onUndo,
  folds = [],
  colors,
  quality
}: {
  item: BotItem
  /** The group whose room the item was raised in, by name. */
  room: string | null
  state: DetailState | undefined
  openNote: string | null
  /** The answer given from this panel, while it waits out its undo delay, leaves, or is refused. */
  quick: QuickState | undefined
  answers: Answer[] | undefined
  onAnswer: (answers: Answer[]) => void
  onUndo: () => void
  folds?: FocusRequest['open']
  /** The colours the Bot colors setting chooses, by name in lower case. */
  colors: Readonly<Record<string, Hue>>
  /** What the item's pull requests do to the code health counts: shown beside what the bot asks before a merge. */
  quality: PrQuality[]
}) {
  const strings = t().panel
  const [explained, setExplained] = useState(false)
  // "Read more" only when three lines really cut the text, measured once it is drawn
  const clampRef = useRef<HTMLDivElement | null>(null)
  const [clipped, setClipped] = useState(false)
  useEffect(() => {
    const element = clampRef.current
    if (element && !explained) setClipped(element.scrollHeight > element.clientHeight + 1)
  })
  const [descriptionOpen, setDescriptionOpen] = useState<boolean | null>(folds.includes('detail') ? true : null)
  const [historyOpen, setHistoryOpen] = useState<boolean | null>(folds.includes('history') ? true : null)
  const [historyAll, setHistoryAll] = useState(false)
  const now = Date.now()
  const decisions = state?.status === 'ready' ? state.detail.decisions : []
  // the answer, once given, belongs to the panel: it leaves after the undo delay even if this card folds
  const given = quick !== undefined && typeof quick === 'string'
  const failed = quick !== undefined && typeof quick !== 'string' ? quick.error : null
  const canAnswer = item.status === 'needs_you' && decisions.length > 0 && !given
  // your answer its bot has not read: marked among the replies, where another pick changes it
  const sentHere = item.answeredAt !== null && !given ? item.yourAnswer : null
  const sentReply = (index: number) =>
    sentHere?.answers.find((answer) => answer.question === plainText(decisions[index]!.question))?.reply
  function changeSent(index: number, reply: string): void {
    onAnswer(
      decisions.flatMap((decision, at) => {
        const kept = at === index ? reply : sentReply(at)
        return kept ? [{ question: plainText(decision.question), reply: kept }] : []
      })
    )
    setFocusNext('undo')
  }
  // per question, the reply held for it, picked or typed; the rest stays open
  const [held, setHeld] = useState<Record<number, string>>(() =>
    Object.fromEntries(
      (answers ?? []).flatMap((answer) => {
        const at = decisions.findIndex((decision) => plainText(decision.question) === answer.question)
        return at >= 0 ? [[at, answer.reply]] : []
      })
    )
  )
  const [typed, setTyped] = useState<Record<number, string>>({})
  const [reopened, setReopened] = useState<number | null>(null)
  const replyAt = (index: number): string | undefined => {
    if (given && answers)
      return answers.find((answer) => answer.question === plainText(decisions[index]!.question))?.reply
    return held[index]
  }
  // one question at a time, as Orca steps them: the first without a reply, or the one reopened to change it
  const open = canAnswer ? (reopened ?? decisions.findIndex((_, index) => held[index] === undefined)) : -1
  const openIndex = open >= 0 ? open : null
  const answersOf = (replies: Record<number, string>): Answer[] =>
    decisions.flatMap((decision, index) =>
      replies[index] ? [{ question: plainText(decision.question), reply: replies[index]! }] : []
    )
  // after a pick the keyboard lands on what comes next: the next question, or Undo once all is answered
  const rootRef = useRef<HTMLDivElement | null>(null)
  const [focusNext, setFocusNext] = useState<'open' | 'undo' | null>(null)
  useEffect(() => {
    if (!focusNext) return
    const root = rootRef.current
    const target =
      focusNext === 'undo'
        ? root?.querySelector<HTMLElement>('.pending button')
        : (root?.querySelector<HTMLElement>('.ask-block.open .reply.chosen') ??
          root?.querySelector<HTMLElement>('.ask-block.open button.reply, .ask-block.open input'))
    target?.focus()
    setFocusNext(null)
  })
  function hold(index: number, reply: string): void {
    const next = { ...held, [index]: reply }
    setHeld(next)
    setTyped((all) => ({ ...all, [index]: '' }))
    setReopened(null)
    // the last open question answered: the whole answer leaves, with a few seconds to take it back
    if (decisions.every((_, at) => next[at] !== undefined)) {
      onAnswer(answersOf(next))
      setFocusNext('undo')
    } else setFocusNext('open')
  }
  function holdOwn(index: number): void {
    const words = typed[index]?.trim()
    const recommended = decisions[index]?.replies.find((reply) => reply.recommended)
    if (words) hold(index, words)
    else if (recommended) hold(index, plainText(recommended.label))
  }
  function change(index: number): void {
    if (quick === 'pending') onUndo()
    setReopened(index)
    setFocusNext('open')
  }
  function undo(): void {
    onUndo()
    // all answered, the last one reopens; sent early, the first left open does
    setReopened(decisions.every((_, index) => held[index] !== undefined) ? decisions.length - 1 : null)
    setFocusNext('open')
  }
  const ownInput = (index: number, label: string, placeholder: string, className = 'own inline') =>
    html`<input
      class=${className}
      data-own=${index}
      type="text"
      maxlength="1000"
      aria-label=${label}
      placeholder=${placeholder}
      value=${typed[index] ?? ''}
      onInput=${(event: Event) => {
        const value = (event.target as HTMLInputElement).value
        setTyped((all) => ({ ...all, [index]: value }))
      }}
      onKeyDown=${(event: KeyboardEvent) => {
        if (event.key !== 'Enter' || event.isComposing) return
        event.preventDefault()
        holdOwn(index)
      }}
    />`
  // the digits answer the open question, as the keycaps beside its replies promise; the next digit writes your own
  const latestAsk = useRef({ decisions, openIndex, hold })
  latestAsk.current = { decisions, openIndex, hold }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const { decisions: asked, openIndex: at, hold: answer } = latestAsk.current
      const target = event.target as HTMLElement
      if (at === null || event.defaultPrevented || event.repeat) return
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || !/^[1-9]$/.test(event.key)) return
      if (target.closest('input, textarea, select, [role="menu"]')) return
      const digit = Number(event.key)
      const replies = shownReplies(asked[at]!.replies)
      if (!replies.length) return
      if (digit <= replies.length) answer(at, plainText(replies[digit - 1]!.label))
      else if (digit === replies.length + 1)
        rootRef.current?.querySelector<HTMLInputElement>(`input[data-own="${at}"]`)?.focus()
      else return
      event.preventDefault()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])
  const heldCount = Object.keys(held).length
  const pendingLabel = (answers ?? []).map((answer) => answer.reply).join(', ')
  // several replies are already listed above it: the line only says they are leaving
  const leaves = (answers?.length ?? 0) > 1 ? strings.answersLeave : strings.answerLeaves(pendingLabel)
  // no Send button: the last pick is the answer; Undo stands in its place while it waits
  const submit =
    quick === 'pending'
      ? html`<p class="pending">
          <span>${leaves}</span>
          <button class="answer" onClick=${undo} aria-label=${strings.undoLabel(pendingLabel)}>${strings.undo}</button>
        </p>`
      : quick === 'sending'
        ? html`<p class="pending">${strings.sending}</p>`
        : failed && canAnswer && heldCount
          ? html`<button class="answer" onClick=${() => onAnswer(answersOf(held))}>${strings.sendAgain}</button>`
          : canAnswer && decisions.length > 1 && heldCount > 0 && openIndex !== null && reopened === null
            ? html`<button class="quiet" onClick=${() => onAnswer(answersOf(held))}>${strings.sendNow}</button>`
            : null
  // opening the chat and setting the card aside live in its corner, beside its age: the row under it is the answer's
  const actions = submit ? html`<div class="actions">${submit}</div>` : null
  const sentNote =
    quick === 'sent'
      ? html`<p class="sent"><${Icon} name="check" size=${12} />${strings.sentTo(item.bot)}</p>`
      : failed
        ? html`<p class="note error" role="alert">${failed}</p>`
        : null
  if (!state || state.status === 'loading')
    return html`<div class="detail">
      <div class="skeleton small" role="status" aria-label=${strings.loadingItem}></div>
      ${actions}
    </div>`
  if (state.status === 'failed')
    return html`<div class="detail">
      <p class="note error" role="alert">${strings.unreadableContent(state.reason)}</p>
      ${actions}
    </div>`
  const { detail } = state
  const asks = detail.decisions.length > 0
  const longDescription = (detail.description?.length ?? 0) > LONG_DESCRIPTION
  const { brief } = detail
  // a brief unfolds everything; otherwise, with an explanation above, the description folds even
  // when short: the same facts are not shown twice
  const showDescription = descriptionOpen ?? (brief !== null || (!longDescription && !detail.explanation))
  const showHistory = historyOpen ?? brief !== null
  const history = historyAll ? detail.history : detail.history.slice(0, HISTORY_SHOWN)
  return html`<div class="detail" ref=${rootRef}>
    <p class="visually-hidden" role="status" aria-live="polite">
      ${quick === 'pending' ? leaves : quick === 'sent' ? strings.sentTo(item.bot) : ''}
    </p>
    ${item.yourAnswer && item.answeredAt === null ? html`<${YouSaid} answer=${item.yourAnswer} now=${now} />` : null}
    <section
      class=${`decision${brief ? ' brief-box' : ''}${sentHere ? ' settled' : ''}`}
      aria-label=${asks ? strings.botAsks : strings.itemStands}
    >
      <p class="who">
        <span class=${`dot ${item.status}`}></span
        ><${NamePill} name=${item.bot} label=${room ? strings.inGroup(item.bot, room) : item.bot} colors=${colors} />
        ${waitLine(item)}
      </p>
      ${brief ? html`<${BriefScope} brief=${brief} />` : null}
      <${QualityLines} qualities=${quality} />
      ${
        asks
          ? detail.decisions.map((decision, index) => {
              const several = detail.decisions.length > 1
              const number = several ? html`<span class="q-n tabular">${index + 1}.</span>` : null
              if (sentHere)
                return html`<div class="ask-block">
                  <p class="q">${number}<${InlineText} parts=${parseInline(decision.question)} /></p>
                  <${SentReplies}
                    replies=${shownReplies(decision.replies)}
                    sent=${sentReply(index)}
                    at=${sentHere.at}
                    now=${now}
                    onPick=${(reply: string) => changeSent(index, reply)}
                  />
                </div>`
              const reply = replyAt(index)
              const isOpen = index === openIndex
              // an answered question folds to one line, and stays one press away from a change
              if (!isOpen && reply !== undefined)
                return html`<div class="answered-line">
                  ${
                    canAnswer || quick === 'pending'
                      ? html`<button class="answered" onClick=${() => change(index)} title=${strings.change}>
                          <${Icon} name="check" size=${13} />
                          <span class="aq">${number}${plainText(decision.question)}</span>
                          <span class="ar">${reply}</span>
                          <span class="change">${strings.change}</span>
                        </button>`
                      : html`<p class="answered">
                          <${Icon} name="check" size=${13} />
                          <span class="aq">${number}${plainText(decision.question)}</span>
                          <span class="ar">${reply}</span>
                        </p>`
                  }
                </div>`
              // a question still to come, or left without an answer, waits as one muted line
              if (!isOpen && (canAnswer || given))
                return html`<p class="upcoming">${number}<${LinkedText} text=${plainText(decision.question)} /></p>`
              const keyClass = `k tabular${isOpen ? ' key' : ''}`
              const replies = shownReplies(decision.replies)
              return html`<div class=${`ask-block${isOpen ? ' open' : ''}`}>
                <p class="q">${number}<${InlineText} parts=${parseInline(decision.question)} /></p>
                ${
                  replies.length
                    ? html`<ol class="replies" aria-label=${plainText(decision.question)}>
                          ${replies.map((option, at) => {
                            const label = plainText(option.label)
                            const chosen = reply === label
                            const inner = html`<span class=${keyClass} aria-hidden="true">${at + 1}</span>
                              <span class="label" title=${label}>${label}</span>
                              ${
                                option.recommended
                                  ? html`<span
                                      class="star"
                                      role="img"
                                      aria-label=${strings.recommended}
                                      title=${strings.recommended}
                                      ><${Icon} name="star" size=${13}
                                    /></span>`
                                  : null
                              }
                              ${chosen ? html`<span class="picked"><${Icon} name="check" size=${13} /></span>` : null}`
                            return html`<li class=${option.recommended ? 'recommended' : ''}>
                              ${
                                isOpen
                                  ? html`<button
                                      class=${`reply${chosen ? ' chosen' : ''}`}
                                      aria-pressed=${chosen}
                                      aria-keyshortcuts=${String(at + 1)}
                                      onClick=${() => hold(index, label)}
                                    >
                                      ${inner}
                                    </button>`
                                  : html`<div class=${`reply static${chosen ? ' chosen' : ''}`}>
                                      ${inner}${chosen ? html`<span class="visually-hidden">${strings.answeredMark}</span>` : null}
                                    </div>`
                              }
                            </li>`
                          })}
                          ${
                            isOpen
                              ? html`<li class="other">
                                  <label class="reply">
                                    <span class=${keyClass} aria-hidden="true">${replies.length + 1}</span>
                                    ${ownInput(index, strings.ownAnswer, strings.writeOwn)}
                                    ${
                                      typed[index]?.trim()
                                        ? html`<button
                                            class="enter"
                                            onClick=${() => holdOwn(index)}
                                            aria-label=${strings.send(null)}
                                          >
                                            <span class="k tabular key" aria-hidden="true">↵</span>
                                          </button>`
                                        : null
                                    }
                                  </label>
                                </li>`
                              : null
                          }
                        </ol>
                        ${decision.replies.length > MAX_REPLIES ? html`<p class="muted small">${strings.moreReplies(decision.replies.length - MAX_REPLIES)}</p>` : null}`
                    : isOpen
                      ? ownInput(index, strings.yourAnswer, strings.write, 'own')
                      : html`<p class="free muted">${strings.freeAnswer}</p>`
                }
              </div>`
            })
          : item.waitsOn
            ? html`<p class="q waits"><${LinkedText} text=${item.waitsOn} /></p>`
            : null
      }
      ${sentHere && asks ? html`<p class="muted small">${strings.changeAnswer}</p>` : null}
      ${detail.moreDecisions ? html`<p class="muted small">${strings.moreQuestions(detail.moreDecisions)}</p>` : null}
      ${
        asks
          ? html`${actions} ${sentNote} ${openNote ? html`<p class="note error" role="status">${openNote}</p>` : null}`
          : null
      }
      ${brief ? html`<${BriefWhy} brief=${brief} />` : null}
    </section>
    ${brief ? html`<${BriefSections} brief=${brief} />` : null}
    ${
      detail.explanation && !brief
        ? html`<div class=${`explanation${asks ? '' : ' news'}`}>
            <div class=${explained ? '' : 'clamp3'} ref=${clampRef}><${Markdown} source=${detail.explanation} /></div>
            ${
              explained || clipped
                ? html`<button class="link" aria-expanded=${explained} onClick=${() => setExplained(!explained)}>
                    ${explained ? strings.showLess : strings.readMore}
                  </button>`
                : null
            }
          </div>`
        : null
    }
    ${asks ? null : html`${actions}${openNote ? html`<p class="note error" role="status">${openNote}</p>` : null}`}
    <${PullRequests} prs=${item.prs} />
    ${
      detail.description
        ? html`<${Fold}
            label=${strings.details}
            open=${showDescription}
            onToggle=${() => setDescriptionOpen(!showDescription)}
          >
            <${Markdown} source=${detail.description} />
          <//>`
        : null
    }
    ${
      detail.history.length
        ? html`<${Fold}
            label=${strings.history}
            note=${String(detail.history.length)}
            open=${showHistory}
            onToggle=${() => setHistoryOpen(!showHistory)}
          >
            <ol class="events">
              ${history.map((event) => html`<${HistoryEvent} event=${event} now=${now} />`)}
            </ol>
            ${
              detail.history.length > HISTORY_SHOWN
                ? html`<button class="link" onClick=${() => setHistoryAll(!historyAll)}>
                    ${historyAll ? strings.showLess : strings.older(detail.history.length - HISTORY_SHOWN)}
                  </button>`
                : null
            }
          <//>`
        : null
    }
  </div>`
}

function Row({
  item,
  room,
  topic,
  partOf,
  showStatus,
  now,
  expanded,
  detail,
  openNote,
  folds,
  snoozedHere,
  quality,
  fresh,
  quick,
  answers,
  selected,
  onToggle,
  onOpenChat,
  onSnooze,
  onQuick,
  onAnswer,
  onUndo,
  nudge,
  onNudge,
  colors
}: {
  item: BotItem
  /** The group whose room the item was raised in, by name. */
  room: string | null
  topic: string
  /** The request the item is part of, by title, when its description names one. */
  partOf: { title: string; found: boolean } | null
  /** Its status beside the stage, in Other work, where statuses mix. */
  showStatus: boolean
  now: number
  expanded: boolean
  detail: DetailState | undefined
  openNote: string | null
  folds: { open: FocusRequest['open']; seq: number } | null
  snoozedHere: boolean
  /** What the item's pull requests do to the code health counts. */
  quality: PrQuality[]
  fresh: boolean
  quick: QuickState | undefined
  answers: Answer[] | undefined
  selected: boolean
  onToggle: () => void
  onOpenChat: () => void
  onSnooze: (until: number | null) => void
  onQuick: () => void
  onAnswer: (answers: Answer[]) => void
  onUndo: () => void
  nudge: NudgeState | undefined
  onNudge: () => void
  /** The colours the Bot colors setting chooses, by name in lower case. */
  colors: Readonly<Record<string, Hue>>
}) {
  // what waits on you gets a bar under the row, shown on hover or keyboard focus: one card moves at a time
  const triage = !expanded && item.status === 'needs_you' && !isSnoozed(item, now)
  const ask = askOf(item, now)
  const strings = t().panel
  return html`<li
    id=${`item-${itemKey(item)}`}
    class=${[expanded ? 'expanded' : triage ? 'triage' : '', selected ? 'selected' : ''].join(' ').trim()}
  >
    <button
      class="item"
      data-key=${itemKey(item)}
      aria-expanded=${expanded}
      title=${`${item.number} ${item.title}${ask ? `\n${ask}` : ''}`}
      onClick=${onToggle}
    >
      <span class=${fresh ? 'unread on' : 'unread'} title=${fresh ? strings.newSince : undefined}
        >${fresh ? html`<span class="visually-hidden">${strings.newPrefix}</span>` : null}</span
      >
      <span class="title"
        >${expanded ? html`<span class="number tabular">${item.number}</span>` : null}${item.title}</span
      >
      <span class="age tabular">${whenLabel(item.activityAt, now)}</span>
      ${expanded || !ask ? null : html`<span class="ask clamp2">${ask}</span>`}
      ${partOf ? html`<${PartOfLine} line=${partOf} />` : null}
      ${
        expanded
          ? null
          : html`<${RowMeta}
              item=${item}
              topic=${topic}
              room=${room}
              showStatus=${showStatus}
              now=${now}
              colors=${colors}
              quality=${quality}
            />`
      }
    </button>
    ${
      item.stalled
        ? html`<${StallLine} stalled=${item.stalled} bot=${item.bot} now=${now} nudge=${nudge} onNudge=${onNudge} />`
        : null
    }
    ${
      expanded
        ? html`<div class="cardbar">
            ${
              item.chatId
                ? html`<button
                    class="icon-button small"
                    onClick=${onOpenChat}
                    title=${strings.openChat}
                    aria-label=${room ? strings.openGroupChat(room) : strings.openChatOf(item.bot)}
                  >
                    <${Icon} name="chat" size=${14} />
                  </button>`
                : null
            }
            ${
              // setting aside is for what waits on you, and not once it is answered
              (item.status === 'needs_you' || isSnoozed(item, now)) &&
              (quick === undefined || typeof quick !== 'string')
                ? html`<${Snooze} item=${item} local=${snoozedHere} onSnooze=${onSnooze} compact=${true} />`
                : null
            }
          </div>`
        : null
    }
    ${
      triage
        ? html`<div class=${`quickbar${quick ? ' active' : ''}`}>
            ${
              quick === 'pending'
                ? html`<button
                    class="icon-button small undo"
                    onClick=${onUndo}
                    title=${strings.undoTitle(answers?.map((answer) => answer.reply).join(', ') ?? '')}
                    aria-label=${strings.undoLabel(answers?.map((answer) => answer.reply).join(', ') ?? '')}
                  >
                    ${strings.undo}
                  </button>`
                : quick === 'sending'
                  ? html`<span class="quick-note" role="status" aria-label=${strings.sendingNow}>…</span>`
                  : quick === 'sent'
                    ? html`<span class="quick-note sent" role="status" aria-label=${strings.sentShort(item.bot)}
                        ><${Icon} name="check" size=${14}
                      /></span>`
                    : html`${
                          quick
                            ? html`<span
                                class="quick-note error"
                                role="alert"
                                title=${(quick as { error: string }).error}
                                >!</span
                              >`
                            : item.quickReply
                              ? html`<button
                                  class="icon-button small send"
                                  onClick=${onQuick}
                                  data-tip=${strings.replyTip(item.quickReply.label, item.bot)}
                                  aria-label=${strings.replyLabel(item.quickReply.label, item.bot)}
                                >
                                  <${Icon} name="check" size=${14} />
                                </button>`
                              : null
                        }
                        <button
                          class="icon-button small"
                          onClick=${() => onSnooze(snoozeChoices(Date.now())[0]!.until)}
                          title=${strings.snoozeTomorrowKey}
                          aria-label=${strings.snoozeTomorrow}
                        >
                          <${Icon} name="clock" size=${14} />
                        </button>`
            }
          </div>`
        : null
    }
    ${
      expanded
        ? html`<${Detail}
            key=${folds?.seq ?? 0}
            item=${item}
            room=${room}
            state=${detail}
            openNote=${openNote}
            quick=${quick}
            answers=${answers}
            onAnswer=${onAnswer}
            onUndo=${onUndo}
            folds=${folds?.open ?? []}
            colors=${colors}
            quality=${quality}
          />`
        : null
    }
  </li>`
}

/** An answer given from the panel: waiting out its undo delay, under way, gone, or refused with why. */
type QuickState = 'pending' | 'sending' | 'sent' | { error: string }
type Answer = { question: string; reply: string }

type RowActions = {
  fresh: (item: BotItem) => boolean
  quick: (item: BotItem) => QuickState | undefined
  answers: (item: BotItem) => Answer[] | undefined
  onQuick: (item: BotItem, answers?: Answer[]) => void
  onUndo: (item: BotItem) => void
  selected: ItemKey | null
  expanded: ItemKey | null
  details: Record<ItemKey, DetailState>
  openNote: { key: ItemKey; text: string } | null
  foldsOpen: { key: ItemKey; open: FocusRequest['open']; seq: number } | null
  onToggle: (item: BotItem) => void
  onOpenChat: (item: BotItem) => void
  onSnooze: (item: BotItem, until: number | null) => void
  nudge: (item: BotItem) => NudgeState | undefined
  onNudge: (item: BotItem) => void
}

/** One list of rows, as a section's day or the snoozed items show them. */
function Rows({
  items,
  label,
  board,
  showStatus,
  actions
}: {
  items: BotItem[]
  label: string
  board: Board
  showStatus: boolean
  actions: RowActions
}) {
  return html`<ul class="rows" aria-label=${label}>
    ${items.map(
      (item) =>
        html`<${Row}
          key=${itemKey(item)}
          item=${item}
          room=${board.groups.find((entry) => entry.id === item.groupId)?.name ?? null}
          topic=${topicOf(item, board.areas)}
          partOf=${partOfLine(item, board)}
          colors=${board.colors}
          showStatus=${showStatus}
          now=${board.loadedAt}
          expanded=${actions.expanded === itemKey(item)}
          detail=${actions.details[itemKey(item)]}
          openNote=${actions.openNote?.key === itemKey(item) ? actions.openNote.text : null}
          folds=${actions.foldsOpen?.key === itemKey(item) ? actions.foldsOpen : null}
          snoozedHere=${board.snoozedHere.includes(itemKey(item))}
          quality=${board.quality[itemKey(item)] ?? []}
          fresh=${actions.fresh(item)}
          quick=${actions.quick(item)}
          answers=${actions.answers(item)}
          selected=${actions.selected === itemKey(item)}
          onToggle=${() => actions.onToggle(item)}
          onOpenChat=${() => actions.onOpenChat(item)}
          onSnooze=${(until: number | null) => actions.onSnooze(item, until)}
          onQuick=${() => actions.onQuick(item)}
          onAnswer=${(answers: Answer[]) => actions.onQuick(item, answers)}
          onUndo=${() => actions.onUndo(item)}
          nudge=${actions.nudge(item)}
          onNudge=${() => actions.onNudge(item)}
        />`
    )}
  </ul>`
}

/** Needs you, Stalled or Other work: rows newest first under their day, the section's name only beside another one. */
function Section({
  section,
  board,
  titled,
  actions,
  onMore
}: {
  section: SectionView
  board: Board
  titled: boolean
  actions: RowActions
  onMore: () => void
}) {
  const strings = t()
  return html`<section class="group" aria-label=${section.label}>
    ${
      titled
        ? html`<h2 class="section-head">
            <span class="group-label">${section.label}</span>
            <span class="group-count tabular">${section.count}</span>
          </h2>`
        : null
    }
    ${
      section.key === 'other'
        ? html`<p class="legend">
            ${(['in_progress', 'waiting', 'planned'] as const).map(
              (status) => html`<b>${strings.status[status]}</b>: ${strings.panel.legend[status]} `
            )}
          </p>`
        : null
    }
    ${section.days.map(
      (day) =>
        html`<h3 class="day">${day.label}</h3>
          <${Rows}
            items=${day.rows}
            label=${`${section.label}, ${day.label}`}
            board=${board}
            showStatus=${section.key === 'other'}
            actions=${actions}
          />`
    )}
    ${
      section.machineStalls.length
        ? html`<ul class="rows" aria-label=${t().health.watchdogStalls}>
            ${section.machineStalls.map(
              (stall) =>
                html`<li key=${stall.key}>
                  <details class="machine-stall" title=${stall.detail}>
                    <summary>
                      <span class="stall-why">${stall.label}</span><span class="muted">${stall.machine}</span>
                    </summary>
                    ${stall.detail ? html`<p>${stall.detail}</p>` : null}
                  </details>
                </li>`
            )}
          </ul>`
        : null
    }
    ${
      section.hidden > 0 || section.canCollapse
        ? html`<button class="more" onClick=${onMore}>
            ${section.hidden > 0 ? moreLabel(section.hidden) : strings.panel.showLess}
          </button>`
        : null
    }
  </section>`
}
/** A project's code health on one line; unfolded, each count with its 30-day change and the commits that raised it. */
function CodeHealthLine({ line }: { line: CodeHealthView }) {
  const summary = html`<span class="code-name">${line.name}</span>${line.parts.map(
      (part) =>
        html` · <span class=${part.warn ? 'part warn' : 'part'} title=${part.title ?? undefined}>${part.text}</span>`
    )}`
  if (!line.details.length) return html`<p class="code-health">${summary}</p>`
  return html`<details class="code-health">
    <summary>${summary}</summary>
    <ul class="code-metrics" aria-label=${t().codeHealth.title}>
      ${line.details.map(
        (metric) =>
          html`<li key=${metric.key}>
            <span class=${metric.warn ? 'warn' : ''}
              ><code>${metric.key}</code> ${metric.value} · ${metric.change}</span
            >
            ${metric.rises.map(
              (rise) =>
                html`<div class="rise">
                  ${rise.by}${' '}<a
                    href=${rise.url}
                    title=${rise.url}
                    onClick=${(event: MouseEvent) => {
                      event.preventDefault()
                      void orca.shell?.openExternal(rise.url)
                    }}
                    >${rise.title}</a
                  >
                </div>`
            )}
          </li>`
      )}
    </ul>
  </details>`
}

/** An item's row button, which the keyboard moves between. */
const rowButton = (item: BotItem) =>
  document.querySelector<HTMLButtonElement>(`button.item[data-key="${CSS.escape(itemKey(item))}"]`)

const toggle = (list: SectionKey[], key: SectionKey) =>
  list.includes(key) ? list.filter((one) => one !== key) : [...list, key]

export function App() {
  const [board, setBoard] = useState<Board | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [scope, setScope] = useState<Scope>(EVERY_BOT)
  const [topic, setTopic] = useState<string | null>(null)
  const [uncapped, setUncapped] = useState<SectionKey[]>([])
  const [snoozedOpen, setSnoozedOpen] = useState(false)
  // only what needs you, until the person asks for all the work; remembered in the plugin's store
  const [showAll, setShowAll] = useState(false)
  useEffect(() => {
    orca.host.call('storage.get', { key: SHOW_ALL_KEY }).then(
      (stored) => setShowAll(stored.value === true),
      () => undefined
    )
  }, [])
  function switchShowAll(): void {
    const next = !showAll
    setShowAll(next)
    void orca.host.call('storage.set', { key: SHOW_ALL_KEY, value: next }).catch(() => undefined)
  }
  // the list of items, or the requests they belong to; remembered in the plugin's store, as Show all work
  const [tab, setTab] = useState<'inbox' | 'requests'>('inbox')
  useEffect(() => {
    orca.host.call('storage.get', { key: TAB_KEY }).then(
      (stored) => setTab(stored.value === 'requests' ? 'requests' : 'inbox'),
      () => undefined
    )
  }, [])
  function switchTab(next: 'inbox' | 'requests'): void {
    setTab(next)
    void orca.host.call('storage.set', { key: TAB_KEY, value: next }).catch(() => undefined)
  }
  const [unfoldedRequests, setUnfoldedRequests] = useState<string[]>([])
  const [releasedOpen, setReleasedOpen] = useState(false)
  /** An item a request names, shown unfolded in the list, the way another surface asks for one. */
  function openFromRequest(item: ItemRef): void {
    switchTab('inbox')
    setFocus(item)
  }
  const [expanded, setExpanded] = useState<ItemKey | null>(null)
  const [details, setDetails] = useState<Record<ItemKey, DetailState>>({})
  const [openNote, setOpenNote] = useState<{ key: ItemKey; text: string } | null>(null)

  const retry = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  /** A worker that restarts (an update, a reload) drops the first read: retried a few times, quickly. */
  async function refresh(attempt = 0): Promise<void> {
    setLoading(true)
    let retrying = false
    try {
      const next = await orca.plugin.request('board.load', undefined, { timeoutMs: 45_000 })
      setBoard(next)
      // the unfolded card keeps its detail while it is read again; the others are read when they unfold
      const open = latest.current.expanded
      setDetails((all) => detailsAfterBoardRead(all, next.items, open))
      const openItem = next.items.find((item) => itemKey(item) === open)
      if (openItem) void readDetail(openItem)
      setError(null)
    } catch (failure) {
      if (attempt < FIRST_READ_RETRIES) {
        retrying = true
        retry.current = setTimeout(() => void refresh(attempt + 1), RETRY_AFTER_MS)
        return
      }
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      // between attempts the read is still under way, so the refresh button stays busy
      if (!retrying) setLoading(false)
    }
  }

  // unread: a card whose current question was never opened, answered or set aside here
  const [seen, setSeen] = useState<Seen | null>(null)
  const isFresh = (item: BotItem) =>
    seen !== null && item.status === 'needs_you' && !isSnoozed(item, Date.now()) && isFreshAsk(seen, item)
  function markSeen(item: BotItem): void {
    setSeen((all) => {
      const next = all && markRead(all, item)
      if (!next || next === all) return all
      void orca.host.call('storage.set', { key: SEEN_KEY, value: next }).catch(() => undefined)
      return next
    })
  }
  // null until read; 'first' when the store never held anything, so what already waits starts read
  const [seenState, setSeenState] = useState<'loading' | 'first' | 'ready' | 'unavailable'>('loading')
  useEffect(() => {
    orca.host.call('storage.get', { key: SEEN_KEY }).then(
      (stored) => {
        const found = seenFrom(stored.value)
        setSeen(found ?? {})
        setSeenState(found ? 'ready' : 'first')
      },
      // without the store, nothing is marked unread rather than everything
      () => setSeenState('unavailable')
    )
  }, [])
  useEffect(() => {
    if (seenState !== 'first' || !board) return
    const first = board.items.filter((item) => item.status === 'needs_you').reduce<Seen>(markRead, {})
    setSeen(first)
    setSeenState('ready')
    void orca.host.call('storage.set', { key: SEEN_KEY, value: first }).catch(() => undefined)
  }, [board, seenState])

  // a reply from the row leaves after a few seconds, so a slip of the finger can still be taken back
  const [quick, setQuick] = useState<Record<string, QuickState>>({})
  const [quickAnswers, setQuickAnswers] = useState<Record<string, Answer[]>>({})
  const quickKey = (item: BotItem) => `${itemKey(item)}:${item.questionId ?? ''}`
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({})
  const [announce, setAnnounce] = useState<string | null>(null)
  function say(text: string): void {
    setAnnounce(text)
    setTimeout(() => setAnnounce((current) => (current === text ? null : current)), 6_000)
  }
  /** The row's one gesture sends the recommended reply; the card sends what was picked for each question. */
  function quickAnswer(item: BotItem, answers?: Answer[]): void {
    const key = quickKey(item)
    const given =
      answers ?? (item.quickReply ? [{ question: item.quickReply.question, reply: item.quickReply.label }] : [])
    // a refused answer can be sent again; one waiting or gone cannot be sent twice
    if (!given.length || (quick[key] && typeof quick[key] === 'string')) return
    markSeen(item)
    setQuickAnswers((all) => ({ ...all, [key]: given }))
    setQuick((all) => ({ ...all, [key]: 'pending' }))
    // an unfolded card says it itself; a folded row has only this line to say so
    if (expanded !== itemKey(item)) say(t().panel.answerLeaves(given.map((answer) => answer.reply).join(', ')))
    timers.current[key] = setTimeout(() => void deliver(item, key, given), UNDO_MS)
  }
  function undoQuick(item: BotItem): void {
    const key = quickKey(item)
    clearTimeout(timers.current[key])
    delete timers.current[key]
    setAnnounce(null)
    setExpanded(afterAnswer(expanded, itemKey(item), 'undone').expanded)
    setQuick((all) => {
      const next = { ...all }
      delete next[key]
      return next
    })
    // an unfolded card puts the keyboard back on the question itself
    if (expanded !== itemKey(item)) rowButton(item)?.focus()
  }
  async function deliver(item: BotItem, key: string, answers: Answer[]): Promise<void> {
    delete timers.current[key]
    setQuick((all) => ({ ...all, [key]: 'sending' }))
    // the card is about to leave Needs you: the keyboard goes on with the next one
    const rows = [...document.querySelectorAll<HTMLButtonElement>('button.item[data-key]')]
    const at = rows.findIndex((row) => row.dataset.key === itemKey(item))
    const hadFocus = at >= 0 && rows[at]!.closest('li')?.contains(document.activeElement)
    try {
      const answer = await orca.plugin.request('item.answer', {
        number: item.number,
        bot: item.bot,
        answers
      })
      setQuick((all) => ({
        ...all,
        [key]: answer.sent ? 'sent' : { error: answer.reason ?? t().panel.notSent }
      }))
      const after = afterAnswer(latest.current.expanded, itemKey(item), answer.sent ? 'sent' : 'refused')
      setExpanded(after.expanded)
      if (after.readBoard) void refresh()
      if (answer.sent) {
        say(t().panel.quickSent(answers.map((answer) => answer.reply).join(', '), item.bot, item.number))
        // the list keeps its place: once the card has folded, the row after it is in view, with the keyboard if it had it
        const next = rows[at + 1] ?? rows[at - 1]
        if (hadFocus) next?.focus({ preventScroll: true })
        if (hadFocus || after.readBoard) setTimeout(() => next?.scrollIntoView({ block: 'nearest' }))
      }
    } catch (failure) {
      setQuick((all) => ({ ...all, [key]: { error: failure instanceof Error ? failure.message : String(failure) } }))
    }
  }

  // a card opened while it needed you stays in Needs you until folded, so an answer does not move it out of sight
  const [openedFromNeedsYou, setOpenedFromNeedsYou] = useState<ItemKey | null>(null)
  const keep = expanded !== null && expanded === openedFromNeedsYou ? expanded : null
  async function toggleItem(item: BotItem): Promise<void> {
    const key = itemKey(item)
    if (expanded === key) return setExpanded(null)
    markSeen(item)
    setExpanded(key)
    setOpenedFromNeedsYou(item.status === 'needs_you' ? key : null)
    setOpenNote(null)
    if (details[key]?.status !== 'ready') await readDetail(item)
  }

  /** The header's oldest ask, unfolded where it sits in Needs you, past the section's cap and any other topic. */
  function openOldest(oldest: Oldest): void {
    const item = board ? findItem(board.items, oldest) : undefined
    if (!item) return
    if (topic !== null && topicOf(item, board!.areas) !== topic) setTopic(null)
    setUncapped((list) => (list.includes('needs_you') ? list : [...list, 'needs_you']))
    if (expanded !== itemKey(item)) void toggleItem(item)
    setTimeout(() => document.getElementById(`item-${itemKey(item)}`)?.scrollIntoView({ block: 'start' }), 100)
  }

  async function readDetail(item: BotItem): Promise<void> {
    const key = itemKey(item)
    setDetails((all) => detailsReading(all, key))
    try {
      const detail = await orca.plugin.request('item.show', { number: item.number, bot: item.bot })
      setDetails((all) => ({ ...all, [key]: { status: 'ready', detail } }))
    } catch (failure) {
      const reason = failure instanceof Error ? failure.message : String(failure)
      setDetails((all) => ({ ...all, [key]: { status: 'failed', reason } }))
    }
  }

  async function openChat(item: BotItem): Promise<void> {
    if (!item.chatId) return
    try {
      const answer = await orca.plugin.request('chat.open', { chatId: item.chatId, bot: item.bot })
      setOpenNote(answer.opened ? null : { key: itemKey(item), text: answer.reason ?? t().panel.chatNotOpened })
    } catch (failure) {
      setOpenNote({ key: itemKey(item), text: failure instanceof Error ? failure.message : String(failure) })
    }
  }

  const [nudges, setNudges] = useState<Record<string, NudgeState>>({})
  /** Asks a stalled item's bot to pick it back up; the row then says when, from the board the worker sends. */
  async function nudge(item: BotItem): Promise<void> {
    const key = itemKey(item)
    if (nudges[key] === 'sending') return
    setNudges((all) => ({ ...all, [key]: 'sending' }))
    let outcome: NudgeState | null
    try {
      const answer = await orca.plugin.request('item.nudge', { number: item.number, bot: item.bot })
      outcome = answer.sent ? null : { error: answer.reason ?? t().stall.notNudged }
    } catch (failure) {
      outcome = { error: failure instanceof Error ? failure.message : String(failure) }
    }
    setNudges((all) => {
      const next = { ...all }
      if (outcome) next[key] = outcome
      else delete next[key]
      return next
    })
  }

  async function snooze(item: BotItem, until: number | null): Promise<void> {
    if (until !== null) markSeen(item)
    try {
      setBoard(await orca.plugin.request('item.snooze', { number: item.number, bot: item.bot, until }))
      // set aside, it leaves its group: fold it rather than follow it to Snoozed
      if (until !== null) setExpanded(null)
    } catch (failure) {
      setOpenNote({ key: itemKey(item), text: failure instanceof Error ? failure.message : String(failure) })
    }
  }

  // the worker reads the bots on its own and says when what they show changed
  useEffect(() => {
    const subscription = orca.plugin.on('board.changed', (next) => setBoard(next))
    return () => subscription.dispose()
  }, [])

  // an item another surface asked to show: unfolded once the board holds it
  const [focus, setFocus] = useState<FocusRequest | null>(null)
  const [foldsOpen, setFoldsOpen] = useState<{ key: ItemKey; open: FocusRequest['open']; seq: number } | null>(null)
  useEffect(() => {
    const subscription = orca.plugin.on('item.focus', (request) => setFocus(request))
    return () => subscription.dispose()
  }, [])
  useEffect(() => {
    if (focus === null || !board) return
    const item = findItem(board.items, focus, board.servers)
    // an item no longer open is dropped rather than unfolded on a later refresh
    if (!item) return setFocus(null)
    setFoldsOpen({ key: itemKey(item), open: focus.open ?? [], seq: Date.now() })
    setFocus(null)
    setScope(EVERY_BOT)
    setTopic(null)
    // the list widens to hold it, without changing what the switch remembers
    const mine = asksForYou(item) || hasYourAnswer(item)
    if (isSnoozed(item, Date.now())) setSnoozedOpen(true)
    else if (!mine && !item.stalled) setShowAll(true)
    const key: SectionKey = mine ? 'needs_you' : item.stalled ? 'stalled' : 'other'
    setUncapped((list) => (list.includes(key) ? list : [...list, key]))
    // unfold: false only selects the card, as J and K do, so its triage bar shows
    if (focus.unfold === false) {
      setSelected(itemKey(item))
      setTimeout(() => rowButton(item)?.focus(), 100)
      return
    }
    if (expanded !== itemKey(item)) void toggleItem(item)
    setTimeout(() => document.getElementById(`item-${itemKey(item)}`)?.scrollIntoView({ block: 'start' }), 100)
  }, [focus, board])

  useEffect(() => {
    void refresh()
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void refresh(FIRST_READ_RETRIES)
    }, REFRESH_EVERY_MS)
    return () => {
      clearInterval(timer)
      clearTimeout(retry.current)
    }
  }, [])

  const view = useMemo(
    () => (board ? buildView(board, { ...scope, topic, showAll, uncapped, keep }) : null),
    [board, scope, topic, showAll, uncapped, keep]
  )
  const requests = useMemo(() => (board ? buildRequests(board, board.loadedAt) : null), [board])

  // the keyboard walks the rows on screen, top to bottom; a row's own keys act on the selected card
  const [keysShown, setKeysShown] = useState(false)
  // the card J and K reached: Enter sends only there, never on a card focused by a click or Tab
  const [selected, setSelected] = useState<ItemKey | null>(null)
  const latest = useRef({ view, board, expanded, selected })
  latest.current = { view, board, expanded, selected }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement
      if (event.metaKey || event.ctrlKey || event.altKey || target.closest('input, textarea, select, [role="menu"]'))
        return
      const rows = [...document.querySelectorAll<HTMLButtonElement>('button.item[data-key]')]
      const own = target.closest('li')?.querySelector<HTMLButtonElement>('button.item[data-key]')
      const at = own ? rows.indexOf(own) : -1
      const { board: current, expanded: open, selected: picked } = latest.current
      const item = at >= 0 ? current?.items.find((one) => itemKey(one) === rows[at]!.dataset.key) : undefined
      const move = (step: number) => {
        const next = rows[at < 0 ? (step > 0 ? 0 : rows.length - 1) : Math.max(0, Math.min(rows.length - 1, at + step))]
        if (!next) return
        next.focus()
        next.scrollIntoView({ block: 'nearest' })
        setSelected(next.dataset.key ?? null)
      }
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key
      // arrows scroll the panel as usual until a card has the focus; J and K start from the top
      if (key === 'j' || (key === 'ArrowDown' && at >= 0)) move(1)
      else if (key === 'k' || (key === 'ArrowUp' && at >= 0)) move(-1)
      else if (key === '?') setKeysShown((shown) => !shown)
      else if (key === 'Escape' && keysShown) setKeysShown(false)
      else if (!item) return
      else if (
        key === 'Enter' &&
        !event.repeat &&
        picked === itemKey(item) &&
        open !== itemKey(item) &&
        item.quickReply
      )
        quickAnswer(item)
      else if (key === 'ArrowRight' && open !== itemKey(item)) void toggleItem(item)
      else if ((key === 'ArrowLeft' || key === 'Escape') && open === itemKey(item)) void toggleItem(item)
      else if (key === 'r' && item.status === 'needs_you') void snooze(item, snoozeChoices(Date.now())[0]!.until)
      else if (key === 'c' && item.chatId) void openChat(item)
      else return
      event.preventDefault()
    }
    // a click elsewhere ends the keyboard selection, so Enter goes back to unfolding
    const onPointer = () => setSelected(null)
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onPointer)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('pointerdown', onPointer)
    }
  })

  const strings = t().panel
  const refreshButton = html`<button
    class="icon-button"
    aria-label=${strings.refresh}
    title=${strings.refresh}
    aria-disabled=${loading}
    aria-busy=${loading}
    onClick=${() => !loading && void refresh(FIRST_READ_RETRIES)}
  >
    <${Icon} name="refresh" spin=${loading} />
  </button>`

  if (!board || !view) {
    return html`<main>
      <div class="header">
        <div style="flex:1">
          <p class="headline">${strings.title}</p>
          <p class="since">${error ? strings.readFailed : strings.reading}</p>
        </div>
        ${refreshButton}
      </div>
      ${
        error
          ? html`<div class="notice danger" role="alert"><strong>${strings.cannotRead}</strong>${error}</div>`
          : html`<div class="skeleton"></div>
              <div class="skeleton"></div>
              <div class="skeleton"></div>`
      }
    </main>`
  }

  const fresh = board.items.filter((item) => isFresh(item) && !isSnoozed(item, board.loadedAt))
  const notice = readNotice(board)
  const actions: RowActions = {
    expanded,
    details,
    openNote,
    foldsOpen,
    fresh: isFresh,
    quick: (item: BotItem) => quick[quickKey(item)],
    answers: (item: BotItem) => quickAnswers[quickKey(item)],
    onQuick: quickAnswer,
    onUndo: undoQuick,
    selected,
    onToggle: toggleItem,
    onOpenChat: openChat,
    onSnooze: snooze,
    nudge: (item: BotItem) => nudges[itemKey(item)],
    onNudge: nudge
  }
  // why some bots could not be read, and why the last refresh failed: above the list or the requests
  const notices = html`${
    notice
      ? html`<div class="notice" role="status">
          ${notice.heading ? html`<strong>${notice.heading}</strong>` : null}${notice.lines.map(
            (line) => html`<div>${line}</div>`
          )}
        </div>`
      : null
  }
  ${error ? html`<div class="notice danger" role="alert"><strong>${strings.refreshFailed}</strong>${error}</div>` : null}`
  const scopeName = view.bot ?? view.teams.find((team) => team.id === view.team)?.name ?? null
  return html`<main>
    <div class="header">
      <div class="header-text">
        <p class="headline">${view.headline ?? (scopeName ? strings.nothingFor(scopeName) : strings.nothing)}</p>
        <p class="since">
          ${fresh.length ? html`<strong class="fresh-count">${strings.unread(fresh.length)}</strong>${view.oldest ? ' · ' : ''}` : null}${
            view.oldest
              ? html`${fresh.length ? view.oldest.before.charAt(0).toLowerCase() + view.oldest.before.slice(1) : view.oldest.before}<a
                    href=${`#item-${itemKey(view.oldest)}`}
                    onClick=${(event: Event) => {
                      event.preventDefault()
                      openOldest(view.oldest!)
                    }}
                    >${view.oldest.title}</a
                  >${view.oldest.after}`
              : fresh.length
                ? null
                : strings.carryOn
          }
        </p>
        ${view.answered ? html`<p class="since">${view.answered}</p>` : null}
      </div>
      <div class="header-tools">
        <button class="switch" role="switch" aria-checked=${showAll} onClick=${switchShowAll}>
          <span class="track" aria-hidden="true"><span class="thumb"></span></span>${strings.showAll}
        </button>
        <button
          class="icon-button"
          aria-label=${strings.keysTitle}
          title=${`${strings.keysTitle} (?)`}
          aria-expanded=${keysShown}
          onClick=${() => setKeysShown(!keysShown)}
        >
          <${Icon} name="keyboard" />
        </button>
        ${refreshButton}
      </div>
    </div>
    <div class="health" role="group" aria-label=${t().health.title}>
      <p>${view.health.stalled}</p>
      ${view.health.watchdogs.map(
        (line) =>
          html`<p class=${line.warn ? 'warn' : ''}>${line.text}</p>
            ${line.note ? html`<p class="warn">${line.note}</p>` : null}`
      )}
      ${view.health.codeHealth.map((line) => html`<${CodeHealthLine} line=${line} />`)}
      ${view.health.codeHealthHint ? html`<p class="code-health">${view.health.codeHealthHint}</p>` : null}
    </div>
    ${
      keysShown
        ? html`<dl class="keys" aria-label=${strings.keysTitle}>
            <dt><kbd>J</kbd> <kbd>K</kbd></dt>
            <dd>${strings.keys.move}</dd>
            <dt><kbd>↵</kbd></dt>
            <dd>${strings.keys.send}</dd>
            <dt><kbd>1</kbd>…<kbd>9</kbd></dt>
            <dd>${strings.keys.pick}</dd>
            <dt><kbd>→</kbd> <kbd>←</kbd></dt>
            <dd>${strings.keys.fold}</dd>
            <dt><kbd>R</kbd></dt>
            <dd>${strings.keys.snooze}</dd>
            <dt><kbd>C</kbd></dt>
            <dd>${strings.keys.chat}</dd>
            <dt><kbd>?</kbd></dt>
            <dd>${strings.keys.help}</dd>
          </dl>`
        : null
    }
    <p class="announce" role="status" aria-live="polite">${announce ?? ''}</p>
    <div class="tabs" role="tablist" aria-label=${t().requests.views}>
      <button
        class="topic"
        role="tab"
        aria-selected=${tab === 'inbox'}
        aria-pressed=${tab === 'inbox'}
        onClick=${() => switchTab('inbox')}
      >
        ${t().requests.inbox}
      </button>
      <button
        class="topic"
        role="tab"
        aria-selected=${tab === 'requests'}
        aria-pressed=${tab === 'requests'}
        onClick=${() => switchTab('requests')}
      >
        ${t().requests.tab}${requests?.open.length ? html`<span class="n">${requests.open.length}</span>` : null}
      </button>
    </div>
    ${
      tab === 'requests'
        ? html`${notices}
            <${RequestsList}
              view=${requests!}
              unfolded=${unfoldedRequests}
              releasedOpen=${releasedOpen}
              colors=${board.colors}
              chevron=${html`<${Icon} name="chevron" size=${12} />`}
              onToggle=${(uid: string) =>
                setUnfoldedRequests((list) =>
                  list.includes(uid) ? list.filter((one) => one !== uid) : [...list, uid]
                )}
              onToggleReleased=${() => setReleasedOpen(!releasedOpen)}
              onOpenItem=${openFromRequest}
            />`
        : html`<div class="filters">
              <${TopicChips} topics=${view.topics} total=${view.total} current=${view.topic} onPick=${setTopic} />
              <${BotMenu}
                bots=${view.bots}
                teams=${view.teams}
                current=${{ bot: view.bot, group: view.team }}
                onPick=${setScope}
              />
            </div>
            ${notices}
            ${
              view.empty
                ? html`<div class="empty">
                    <strong>${view.empty === 'filtered' ? strings.noneFiltered : strings.nothing}</strong>
                    <span class="muted">${view.empty === 'filtered' ? strings.pickOther : strings.carryOn}</span>
                  </div>`
                : view.sections.map(
                    (section) =>
                      html`<${Section}
                        key=${section.key}
                        section=${section}
                        board=${board}
                        titled=${showAll || view.sections.length > 1 || section.key !== 'needs_you'}
                        actions=${actions}
                        onMore=${() => setUncapped((list) => toggle(list, section.key))}
                      />`
                  )
            }
            ${
              view.snoozed.length
                ? html`<section class="snoozed">
                    <button
                      class="snoozed-head"
                      aria-expanded=${snoozedOpen}
                      onClick=${() => setSnoozedOpen(!snoozedOpen)}
                    >
                      <span class="chevron"><${Icon} name="chevron" size=${12} /></span>
                      <${Icon} name="clock" size=${13} />${strings.snoozedCount(view.snoozed.length)}
                    </button>
                    ${
                      snoozedOpen
                        ? html`<${Rows}
                            items=${view.snoozed}
                            label=${t().snoozedGroup}
                            board=${board}
                            showStatus=${true}
                            actions=${actions}
                          />`
                        : null
                    }
                  </section>`
                : null
            }`
    }
  </main>`
}
