// The panel: a header with the Inbox and Requests switch, the oldest ask and one status line, the
// pinned threads, topic chips to filter by, then the items grouped by status. A press unfolds an item; its bot's chat is one more press away.
import { html, useEffect, useMemo, useRef, useState } from '../vendor/preact.mjs'
import { asksForYou, findItem, hasYourAnswer, itemKey, whenLabel, type ItemKey } from '../items'
import { t } from '../i18n'
import type { Board, BotItem, FocusRequest, LinkedPr, PrQuality, ThreadChange } from '../protocol'
import { plainText } from '../detail'
import { descriptionOpensFirst, detailsAfterBoardRead, detailsReading, type DetailState } from './details'
import { afterAnswer } from './answering'
import { InlineOrTable, LinkedText, Markdown } from './markdown-view'
import { HistoryEvent } from './history-view'
import { BriefScope, BriefSections, BriefWhy } from './brief-view'
import { FactoryChecks, NamePill, RowMeta, SentReplies, StallLine, YouSaid, type NudgeState } from './meta-view'
import { StatusLine, StatusPanel } from './status-view'
import { MergeButtons, nextMerge, requestMerge, type MergeEntry, type MergeStep } from './merge-view'
import { QuestionPictures } from './pictures-view'
import { mergeablePrs, prRef, saysMerged, type MergeablePr } from '../merge'
import { prKey } from '../quality'
import { BotMenu, EVERY_BOT, TopicChips, ViewSwitch, type Scope, type Tab } from './nav-view'
import { Icon } from './icon'
import { followBoard } from './live-updates'
import { readNotice } from './read-notice'
import { isFresh as isFreshAsk, isNewSince, markListed, markSeen as markRead, seenFrom, type Seen } from './seen'
import { keyRows } from './keys'
import { MAX_THREADS, itemOnCard, restLine, restOf, threadView, type ThreadEntry, type ThreadView } from '../focus'
import { RestSummary, RowActs, ThreadCard, ThreadChooser, ThreadRowText, type Choosing } from './focus-view'
import { buildRequests, partOfLine } from '../request'
import { PartOfLine, RequestsList, type ItemRef } from './requests-view'
import { topicOf, type Hue } from '../topic'
import {
  askOf,
  buildView,
  isSnoozed,
  moreAsks,
  moreAsksLabel,
  moreLabel,
  prSummary,
  snoozeChoices,
  type Oldest,
  type SectionKey,
  type SectionView
} from './view'

const REFRESH_EVERY_MS = 3 * 60_000
const SEEN_KEY = 'seen'
const LISTED_KEY = 'listed'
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
/** How long a thread's card says an answer was sent before it goes on to the thread's next question. */
const SENT_SHOWN_MS = 5_000
/** Several calls to GitHub, a message, and maybe another merge before this one: the longest Orca waits. */
const MERGE_TIMEOUT_MS = 120_000
const FIRST_READ_RETRIES = 3
const RETRY_AFTER_MS = 3_000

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

export function Detail({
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
  quality,
  merge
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
  /** The checks of the item's pull requests and what they do to the code health counts: shown beside them. */
  quality: PrQuality[]
  /** The merges this card asked about, and the steps of one: a press asks, the confirm merges. */
  merge: MergeActions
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
  const { brief } = detail
  const showDescription = descriptionOpen ?? descriptionOpensFirst(detail)
  const showHistory = historyOpen ?? brief !== null
  const history = historyAll ? detail.history : detail.history.slice(0, HISTORY_SHOWN)
  // beside what you decide: under the replies, or first on a card that asks nothing
  const mergeButtons = html`<${MergeButtons}
    ready=${mergeablePrs(item.prs, quality)}
    merges=${merge.entries}
    merged=${item.merged}
    onAsk=${(pr: MergeablePr) => merge.onStep(pr, 'ask')}
    onConfirm=${(pr: MergeablePr) => merge.onStep(pr, 'confirm')}
    onCancel=${(pr: MergeablePr) => merge.onStep(pr, 'cancel')}
  />`
  // a merge that may not be all the question asks leaves it open: one press says so, unless a reply already does
  const openAsk = openIndex === null ? undefined : decisions[openIndex]
  const mergedReply =
    openAsk && item.merged.length && !openAsk.replies.some((reply) => saysMerged(plainText(reply.label)))
      ? html`<button
          class="nudge merged-reply"
          title=${t().merge.iMergedTip(plainText(openAsk.question))}
          onClick=${() => hold(openIndex!, t().merge.iMerged)}
        >
          ${t().merge.iMerged}
        </button>`
      : null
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
      ${asks ? null : mergeButtons} ${brief ? html`<${BriefScope} brief=${brief} />` : null}
      <${QuestionPictures} item=${item} pictures=${detail.pictures} />
      ${
        asks
          ? detail.decisions.map((decision, index) => {
              const several = detail.decisions.length > 1
              const number = several ? html`<span class="q-n tabular">${index + 1}.</span>` : null
              if (sentHere)
                return html`<div class="ask-block">
                  <div class="q">${number}<${InlineOrTable} source=${decision.question} /></div>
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
                <div class="q">${number}<${InlineOrTable} source=${decision.question} /></div>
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
          ? html`${actions} ${sentNote} ${openNote ? html`<p class="note error" role="status">${openNote}</p>` : null}
            ${mergeButtons} ${mergedReply}`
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
    <${FactoryChecks} prs=${item.prs} qualities=${quality} />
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

export function Row({
  item,
  thread = null,
  acts = null,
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
  merge,
  colors
}: {
  item: BotItem
  /** The pinned thread whose card this row is in: the card says its name and turn, the row the rest. */
  thread?: ThreadView | null
  /** The row's plus and pin, and what they ask; none in a thread. */
  acts?: unknown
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
  merge: MergeActions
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
      ${
        thread
          ? html`<${ThreadRowText}
              view=${thread}
              item=${item}
              room=${room}
              expanded=${expanded}
              now=${now}
              colors=${colors}
            />`
          : html` <span class=${fresh ? 'unread on' : 'unread'} title=${fresh ? strings.newSince : undefined}
                >${fresh ? html`<span class="visually-hidden">${strings.newPrefix}</span>` : null}</span
              >
              <span class="title"
                >${expanded ? html`<span class="number tabular">${item.number}</span>` : null}${item.title}</span
              >
              <span class="age tabular">${whenLabel(item.activityAt, now)}</span>
              ${
                expanded || !ask
                  ? null
                  : html`<span class="ask clamp3">${ask}</span>${
                        moreAsks(item) ? html`<span class="more-asks">${moreAsksLabel(moreAsks(item))}</span>` : null
                      }`
              }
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
              }`
      }
    </button>
    ${acts}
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
                ? html`<${Snooze}
                    key=${itemKey(item)}
                    item=${item}
                    local=${snoozedHere}
                    onSnooze=${onSnooze}
                    compact=${true}
                  />`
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
            key=${`${itemKey(item)} ${folds?.seq ?? 0}`}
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
            merge=${merge}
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
  merges: (item: BotItem) => MergeEntry[]
  onMerge: (item: BotItem, pr: MergeablePr, step: MergeStep) => void
  /** A row's plus and pin, and what they ask. */
  acts: (item: BotItem) => unknown
}

type MergeActions = { entries: MergeEntry[]; onStep: (pr: MergeablePr, step: MergeStep) => void }

/** An item's row with what the panel holds for it, listed or in the card of its thread. */
function rowOf(
  item: BotItem,
  board: Board,
  showStatus: boolean,
  actions: RowActions,
  thread: ThreadView | null = null
) {
  // a card's row stays the same one as the thread goes on to its next item, so the keyboard stays on it
  return html`<${Row}
    key=${thread ? undefined : itemKey(item)}
    item=${item}
    thread=${thread}
    acts=${thread ? null : actions.acts(item)}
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
    merge=${{
      entries: actions.merges(item),
      onStep: (pr: MergeablePr, step: MergeStep) => actions.onMerge(item, pr, step)
    }}
  />`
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
    ${items.map((item) => rowOf(item, board, showStatus, actions))}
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
  const [tab, setTab] = useState<Tab>('inbox')
  useEffect(() => {
    orca.host.call('storage.get', { key: TAB_KEY }).then(
      (stored) => setTab(stored.value === 'requests' ? 'requests' : 'inbox'),
      () => undefined
    )
  }, [])
  function switchTab(next: Tab): void {
    setTab(next)
    void orca.host.call('storage.set', { key: TAB_KEY, value: next }).catch(() => undefined)
  }
  const [unfoldedRequests, setUnfoldedRequests] = useState<string[]>([])
  const [releasedOpen, setReleasedOpen] = useState(false)
  // the status line opens on its checks; a project shows every count only when asked
  const [statusOpen, setStatusOpen] = useState(false)
  const [allCounts, setAllCounts] = useState<string[]>([])
  /** An item a request or a check names, shown unfolded in the list, the way another surface asks for one. */
  function showInInbox(item: ItemRef): void {
    switchTab('inbox')
    setFocus(item)
  }
  // the pinned threads: what their cards have open, and the line the rest folds into
  const [listsOpen, setListsOpen] = useState<string[]>([])
  const [renaming, setRenaming] = useState<string | null>(null)
  const [restOpen, setRestOpen] = useState(false)
  const [choosing, setChoosing] = useState<{ key: ItemKey; kind: Choosing } | null>(null)
  const [answering, setAnswering] = useState<ItemKey[]>([])
  const [threadError, setThreadError] = useState<string | null>(null)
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

  // new: in the folded list, what was not there or asked something else when it was last on screen
  const [listed, setListed] = useState<Seen | null>(null)
  const [listedRead, setListedRead] = useState(false)
  useEffect(() => {
    orca.host.call('storage.get', { key: LISTED_KEY }).then(
      (stored) => {
        setListed(seenFrom(stored.value))
        setListedRead(true)
      },
      // without the store, nothing is said to be new
      () => undefined
    )
  }, [])
  const listOnScreen = tab === 'inbox' && board !== null && (!board.threads.length || restOpen)
  useEffect(() => {
    if (!listedRead || !listOnScreen) return
    const mark = () => {
      if (document.visibilityState !== 'visible') return
      const next = markListed(listed ?? {}, board.items)
      if (next === listed) return
      setListed(next)
      void orca.host.call('storage.set', { key: LISTED_KEY, value: next }).catch(() => undefined)
    }
    mark()
    // what came in while the panel was hidden is seen once it shows again
    document.addEventListener('visibilitychange', mark)
    return () => document.removeEventListener('visibilitychange', mark)
  }, [board, listed, listedRead, listOnScreen])

  // a reply from the row leaves after a few seconds, so a slip of the finger can still be taken back
  const [quick, setQuick] = useState<Record<string, QuickState>>({})
  const [quickAnswers, setQuickAnswers] = useState<Record<string, Answer[]>>({})
  const quickKey = (item: BotItem) => `${itemKey(item)}:${item.questionId ?? ''}`
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({})
  const isLeaving = (item: BotItem) => quick[quickKey(item)] === 'pending'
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
    stopAnswering(item)
    setAnswering((list) => [...list, itemKey(item)])
    setQuickAnswers((all) => ({ ...all, [key]: given }))
    setQuick((all) => ({ ...all, [key]: 'pending' }))
    // an unfolded card says it itself; a folded row has only this line to say so
    if (expanded !== itemKey(item)) say(t().panel.answerLeaves(given.map((answer) => answer.reply).join(', ')))
    timers.current[key] = setTimeout(() => void deliver(item, key, given), UNDO_MS)
  }
  // by item: when its card goes on after an answer sent, called off when the item is answered again. A refused
  // answer keeps its card, so that it is not missed
  const sentTimers = useRef<Record<ItemKey, ReturnType<typeof setTimeout>>>({})
  function stopAnswering(item: BotItem): void {
    clearTimeout(sentTimers.current[itemKey(item)])
    setAnswering((list) => list.filter((key) => key !== itemKey(item)))
  }
  function undoQuick(item: BotItem): void {
    const key = quickKey(item)
    clearTimeout(timers.current[key])
    delete timers.current[key]
    stopAnswering(item)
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
        sentTimers.current[itemKey(item)] = setTimeout(() => stopAnswering(item), SENT_SHOWN_MS)
        // the list keeps its place: once the card has folded, the row after it is in view, with the keyboard if it had it;
        // a thread's card stays, and goes on to the thread's next question
        const next = rows[at]?.closest('.thread') ? rows[at] : (rows[at + 1] ?? rows[at - 1])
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

  // by item key, then by pull request: what each card asked about merging, kept while the panel is open
  const [merges, setMerges] = useState<Record<string, Record<string, MergeEntry>>>({})
  const setMerge = (item: BotItem, pr: MergeablePr, state: MergeEntry['state'] | null) =>
    setMerges((all) => {
      const entries = { ...all[itemKey(item)] }
      if (state) entries[prKey(pr)] = { pr, state, question: item.questionId }
      else delete entries[prKey(pr)]
      return { ...all, [itemKey(item)]: entries }
    })
  // the merges under way, by item and pull request: a second press before the card redraws sends nothing
  const mergingNow = useRef(new Set<string>())
  /** A press asks to confirm; only the confirm merges, and the card then says how it went. */
  async function mergeStep(item: BotItem, pr: MergeablePr, step: MergeStep): Promise<void> {
    const key = `${itemKey(item)} ${prKey(pr)}`
    const next = nextMerge(mergingNow.current.has(key) ? 'merging' : merges[itemKey(item)]?.[prKey(pr)]?.state, step)
    if (next === undefined) return
    setMerge(item, pr, next)
    if (next !== 'merging') return
    mergingNow.current.add(key)
    try {
      const { state, answered } = await requestMerge(
        (input) => orca.plugin.request('pr.merge', input, { timeoutMs: MERGE_TIMEOUT_MS }),
        item,
        pr
      )
      setMerge(item, pr, state)
      if (!answered) return
      // the merge was the answer: the card leaves Needs you as after an answer sent, and says so for a moment
      say(t().merge.answered(prRef(pr), item.bot))
      stopAnswering(item)
      setAnswering((list) => [...list, itemKey(item)])
      sentTimers.current[itemKey(item)] = setTimeout(() => stopAnswering(item), SENT_SHOWN_MS)
      const after = afterAnswer(latest.current.expanded, itemKey(item), 'sent')
      setExpanded(after.expanded)
      if (after.readBoard) void refresh()
    } finally {
      mergingNow.current.delete(key)
    }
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

  /** The element once the change it follows is drawn, with the keyboard, the panel staying where it is. */
  const focusSoon = (find: () => HTMLElement | null | undefined) =>
    setTimeout(() => find()?.focus({ preventScroll: true }), 100)
  const inCard = (thread: string, part: string) =>
    document.querySelector<HTMLElement>(`[data-thread="${CSS.escape(thread)}"] ${part}`)
  /** Changes the pinned threads, as the worker keeps them; the board with them, or null when it failed. */
  async function changeThread(change: ThreadChange): Promise<Board | null> {
    setChoosing(null)
    try {
      const next = await orca.plugin.request('thread.change', change)
      setBoard(next)
      setThreadError(null)
      return next
    } catch (failure) {
      setThreadError(failure instanceof Error ? failure.message : String(failure))
      return null
    }
  }
  /** Whether a thread holds the item: one that closed in the meantime can't be pinned or added. */
  const isPinned = (next: Board | null, item: BotItem) =>
    next?.threads.some((thread) => thread.items.some((one) => itemKey(one) === itemKey(item))) ?? false
  async function pinItem(item: BotItem, replace?: string): Promise<void> {
    const { bot, number, title } = item
    // the first pin folds the rest away; with others pinned, an open list stays open
    if (!board?.threads.length) setRestOpen(false)
    // Orca refuses a request holding an undefined value, so `replace` is left out when there is none
    const change: ThreadChange = { do: 'pin', bot, number, ...(replace === undefined ? {} : { replace }) }
    if (!isPinned(await changeThread(change), item)) return
    say(t().focus.pinned(title))
    if (expanded === itemKey(item)) setExpanded(null)
    setTimeout(() => {
      rowButton(item)?.focus()
      rowButton(item)?.closest('.thread')?.scrollIntoView({ block: 'nearest' })
    }, 100)
  }
  async function addItem(item: BotItem, thread: { id: string; name: string }, fromCard = false): Promise<void> {
    const rows = [...document.querySelectorAll<HTMLButtonElement>('button.item[data-key]')]
    const at = rows.findIndex((row) => row.dataset.key === itemKey(item))
    const { bot, number, title } = item
    if (!isPinned(await changeThread({ do: 'add', thread: thread.id, bot, number }), item)) return
    say(t().focus.added(title, thread.name))
    if (expanded === itemKey(item)) setExpanded(null)
    focusSoon(() =>
      fromCard
        ? inCard(thread.id, '.items-toggle')
        : (rows[at + 1] ?? document.querySelector<HTMLElement>('.rest-main'))
    )
  }
  async function unpin(thread: ThreadView): Promise<void> {
    if (!(await changeThread({ do: 'unpin', thread: thread.id }))) return
    if (!thread.done) say(t().focus.backInList(thread.name))
    focusSoon(() => document.querySelector<HTMLElement>('.thread .item, .rest-main, button.item'))
  }
  async function takeOut(thread: ThreadView, { bot, number, title, item }: ThreadEntry): Promise<void> {
    if (!(await changeThread({ do: 'take_out', thread: thread.id, bot, number }))) return
    if (item) say(t().focus.backInList(title))
    if (expanded === itemKey({ bot, number })) setExpanded(null)
    focusSoon(
      () => inCard(thread.id, '.items-toggle') ?? document.querySelector<HTMLElement>('.rest-main, button.item')
    )
  }
  async function leaveOut(thread: ThreadView, { bot, number }: BotItem): Promise<void> {
    if (await changeThread({ do: 'leave_out', thread: thread.id, bot, number }))
      focusSoon(() => inCard(thread.id, '.items-toggle'))
  }
  /** Ends the name's form: a name is kept, null takes the bot's title back, none leaves it as it was. */
  async function endRename(thread: ThreadView, name?: string | null): Promise<void> {
    // refused, the form stays with what was typed
    if (name !== undefined && !(await changeThread({ do: 'rename', thread: thread.id, name }))) return
    setRenaming(null)
    focusSoon(() => inCard(thread.id, '.pencil'))
  }

  // the worker reads the bots on its own and says when what they show changed
  useEffect(() => {
    const subscription = followBoard(
      (changed) => orca.plugin.on('board.changed', changed),
      () => orca.plugin.request('board.latest'),
      setBoard
    )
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
    const thread = board.threads.find((one) => one.items.some((each) => itemKey(each) === itemKey(item)))
    if (thread) setTab('inbox')
    else if (board.threads.length) setRestOpen(true)
    if (isSnoozed(item, Date.now())) setSnoozedOpen(true)
    else if (!mine && !item.stalled && !board.threads.length) setShowAll(true)
    const key: SectionKey = mine ? 'needs_you' : item.stalled ? 'stalled' : 'other'
    setUncapped((list) => (list.includes(key) ? list : [...list, key]))
    // unfold: false only selects the card, as J and K do, so its triage bar shows
    // a card shows one item of its thread: another one is only seen unfolded
    const card = thread && itemOnCard(threadView(thread, board, answering), isLeaving, expanded)
    const drawn = !card || itemKey(card) === itemKey(item)
    if (focus.unfold === false && drawn) {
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

  const pinned = (board?.threads.length ?? 0) > 0
  // with threads pinned, the list is the rest: everything in none of them
  const view = useMemo(
    () => (board ? buildView(restOf(board), { ...scope, topic, showAll: showAll || pinned, uncapped, keep }) : null),
    [board, scope, topic, showAll, pinned, uncapped, keep]
  )
  // the status line and the Inbox count speak for the whole board, the threads included
  const whole = useMemo(
    () =>
      board && pinned ? buildView(board, { ...EVERY_BOT, topic: null, showAll: true, uncapped: [], keep: null }) : view,
    [board, pinned, view]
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
      const { own, from, onRow } = keyRows(target)
      const at = from ? rows.indexOf(from) : -1
      const { board: current, expanded: open, selected: picked } = latest.current
      const item = own ? current?.items.find((one) => itemKey(one) === own.dataset.key) : undefined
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
        onRow &&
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

  if (!board || !view || !whole) {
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

  const notice = readNotice(board)
  const threads = board.threads.map((thread) => threadView(thread, board, answering))
  const threadsNeedYou = threads.reduce((sum, thread) => sum + thread.needsYou, 0)
  /** A thread's card, showing the item unfolded in it, else the one that matters most. */
  const cardOf = (thread: ThreadView) => {
    const item = itemOnCard(thread, isLeaving, expanded)
    const openItem = ({ bot, number }: ItemRef) => setFocus({ bot, number })
    return html`<${ThreadCard}
      key=${thread.id}
      view=${thread}
      now=${board.loadedAt}
      colors=${board.colors}
      row=${item ? rowOf(item, board, false, actions, thread) : null}
      listOpen=${listsOpen.includes(thread.id)}
      renaming=${renaming === thread.id}
      onOpen=${() => item && void toggleItem(item)}
      onOpenItem=${openItem}
      onToggleList=${() =>
        setListsOpen((list) =>
          list.includes(thread.id) ? list.filter((one) => one !== thread.id) : [...list, thread.id]
        )}
      onRename=${() => setRenaming(thread.id)}
      onRenamed=${(name?: string | null) => void endRename(thread, name)}
      onUnpin=${() => void unpin(thread)}
      onTakeOut=${(one: ThreadEntry) => void takeOut(thread, one)}
      onAdd=${(one: BotItem) => void addItem(one, thread, true)}
      onLeaveOut=${(one: BotItem) => void leaveOut(thread, one)}
    />`
  }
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
    onNudge: nudge,
    merges: (item: BotItem) =>
      Object.values(merges[itemKey(item)] ?? {}).filter(
        ({ state, question }) =>
          item.questionId === null || question === item.questionId || !(typeof state === 'object' && 'merged' in state)
      ),
    onMerge: (item: BotItem, pr: MergeablePr, step: MergeStep) => void mergeStep(item, pr, step),
    acts: (item: BotItem) => {
      const kind = choosing?.key === itemKey(item) ? choosing.kind : null
      const ask = (next: Choosing) => {
        setChoosing(kind === next ? null : { key: itemKey(item), kind: next })
        if (kind !== next) focusSoon(() => document.querySelector<HTMLElement>('.chooser button'))
      }
      const cancel = () => {
        setChoosing(null)
        focusSoon(() => rowButton(item))
      }
      const pick = (id: string) =>
        void (kind === 'pin'
          ? pinItem(item, id)
          : addItem(
              item,
              threads.find((one) => one.id === id)!
            ))
      return html`<${RowActs}
          title=${item.title}
          threads=${threads.length}
          choosing=${kind}
          onAdd=${() => (threads.length > 1 ? ask('add') : void addItem(item, threads[0]!))}
          onPin=${() => (threads.length >= MAX_THREADS ? ask('pin') : void pinItem(item))}
        />
        ${kind ? html`<${ThreadChooser} kind=${kind} threads=${threads} onPick=${pick} onCancel=${cancel} />` : null}`
    }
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
  return html`<main>
    <div class="header">
      <${ViewSwitch} tab=${tab} inbox=${whole.needsYou} requests=${requests?.open.length ?? 0} onPick=${switchTab} />
      <div class="header-tools">
        ${
          // with threads pinned, the folded rest always holds all the work
          pinned && tab === 'inbox'
            ? null
            : html`<button class="switch" role="switch" aria-checked=${showAll} onClick=${switchShowAll}>
                <span class="track" aria-hidden="true"><span class="thumb"></span></span>${strings.showAll}
              </button>`
        }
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
    ${
      !pinned && (view.oldest || view.answered)
        ? html`<p class="since">
            ${
              view.oldest
                ? html`${view.oldest.before}<a
                      href=${`#item-${itemKey(view.oldest)}`}
                      onClick=${(event: Event) => {
                        event.preventDefault()
                        openOldest(view.oldest!)
                      }}
                      >${view.oldest.title}</a
                    >${view.oldest.after}`
                : null
            }${view.oldest && view.answered ? ' ' : ''}${view.answered ?? ''}
          </p>`
        : null
    }
    <${StatusLine} status=${whole.status} open=${statusOpen} onToggle=${() => setStatusOpen(!statusOpen)} />
    ${
      statusOpen
        ? html`<${StatusPanel}
            status=${whole.status}
            showAll=${allCounts}
            onShowAll=${(name: string) =>
              setAllCounts((list) => (list.includes(name) ? list.filter((one) => one !== name) : [...list, name]))}
            onOpenItem=${(item: ItemRef) => {
              setStatusOpen(false)
              showInInbox(item)
            }}
          />`
        : null
    }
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
              onOpenItem=${showInInbox}
            />`
        : html`${pinned ? notices : null}
          ${
            threadError
              ? html`<div class="notice danger" role="alert"><strong>${t().focus.notSaved}</strong>${threadError}</div>`
              : null
          }
          ${
            pinned
              ? html`<section class="focus" aria-label=${t().focus.title}>
                    <h2 class="focus-head">
                      <${Icon} name="pin" size=${12} />${t().focus.title}${
                        threadsNeedYou ? html`<span class="muted">${t().focus.needYou(threadsNeedYou)}</span>` : null
                      }
                    </h2>
                    <ul class="threads">
                      ${threads.map(cardOf)}
                    </ul>
                  </section>
                  <${RestSummary}
                    line=${restLine(board, (item) => isNewSince(listed, item))}
                    open=${restOpen}
                    onToggle=${() => setRestOpen(!restOpen)}
                    onOpenItem=${showInInbox}
                  />`
              : board.items.length
                ? html`<p class="focus-hint"><${Icon} name="pin" size=${12} /><span>${t().focus.hint}</span></p>`
                : null
          }
          ${
            pinned && !restOpen
              ? null
              : html`<div class="filters">
                    <${TopicChips}
                      topics=${view.topics}
                      total=${view.total}
                      current=${view.topic}
                      onPick=${setTopic}
                      last=${html`<${BotMenu}
                        bots=${view.bots}
                        teams=${view.teams}
                        current=${{ bot: view.bot, group: view.team }}
                        onPick=${setScope}
                      />`}
                    />
                  </div>
                  ${pinned ? null : notices}
                  ${
                    view.empty && (!pinned || view.empty === 'filtered')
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
                              titled=${showAll || pinned || view.sections.length > 1 || section.key !== 'needs_you'}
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
          }`
    }
  </main>`
}
