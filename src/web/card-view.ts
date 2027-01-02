// An opened card: what its bot asks, one question at a time, with what is read before deciding between the
// question and its replies, then what else can be done with it. The answers given so far live in a draft the
// panel keeps (drafts.ts); nothing here is lost when the page closes, and nothing is sent by that.
import { html, useEffect, useRef, useState } from '../vendor/preact.mjs'
import { asksForYou, isSnoozed, itemKey } from '../items'
import { t } from '../i18n'
import type { BotItem, FocusRequest, ItemDetail, PrQuality } from '../protocol'
import { MAX_REPLY, plainText } from '../detail'
import { askedOn } from './at-hand'
import { readyPrs, saysMerged, type MergeablePr } from '../merge'
import type { Hue } from '../topic'
import type { DetailState } from './details'
import {
  answersOf,
  asked,
  begun,
  carried,
  detailFor,
  detailWith,
  draftOn,
  isSetAside,
  isSeveral,
  looseWords,
  picksOf,
  picksText,
  repliesIn,
  startDraft,
  unsentWords,
  type Answer,
  type Draft
} from './drafts'
import type { QuestionFile } from '../files'
import type { Note } from '../notes'
import { evidenceLabel, Later, mayMark, questionOfFile, wholeOf, Why } from './evidence-view'
import { withoutFileLines, type FileOpener } from './files-view'
import { SmallPictures } from './pictures-view'
import { Icon } from './icon'
import { answerField } from './keyboard'
import { hasKeys, inView, isTypedIn } from './keys'
import { NotesBeside, NotesUnder, type NotesHere } from './notes-view'
import { MAX_REPLIES, Questions, shownReplies } from './questions-view'
import { InlineOrTable, LinkedText } from './markdown-view'
import { asksOnlyToMerge, isMerging, MergeButtons, NotReadyLines, type MergeEntry, type MergeStep } from './merge-view'
import { NamePill, SentReplies, YouSaid } from './meta-view'
import { snoozeChoices } from './view'

/** An answer given from the panel: waiting out its undo delay, under way, gone, or refused with why. */
export type QuickState = 'pending' | 'sending' | 'sent' | { error: string }

/**
 * The merges a card asked about, and the steps of one: a press asks, the confirm merges. `isAnswer`: one answered what
 * the card asks, which the board does not show yet.
 */
export type MergeActions = {
  entries: MergeEntry[]
  isAnswer: boolean
  onStep: (pr: MergeablePr, step: MergeStep) => void
}

/** Where the details of a card are, by the room the panel has: with the item at the right, or in the card by a press. */
export type EvidenceHere = {
  /** Opens a file of a card for the question it is marked for there. */
  onFile: (file: QuestionFile, question: Note['question'] | null) => void
} & (
  | {
      beside: true
      /** Brings the pictures into view there. */
      onPictures: () => void
      /** Brings the details of that question into view, by where it stands among several, with the keyboard. */
      onQuestion: (index: number) => void
    }
  | { beside: false; open: boolean; onToggle: () => void }
)

const dayLabel = (at: number) => t().dayLabel(at)

/**
 * Sets the item aside until a later morning, or brings it back; a snooze made in Orca is only
 * shown. Its menu names each day and hour.
 */
function Snooze({
  item,
  questions,
  local,
  onSnooze
}: {
  item: BotItem
  /** How many questions it sets aside. */
  questions: number
  local: boolean
  onSnooze: (until: number | null) => void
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
  if (isSnoozed(item, now))
    return local
      ? html`<button class="act" onClick=${() => onSnooze(null)}>
          <${Icon} name="clock" size=${13} />${strings.snoozedBringBack(dayLabel(item.snoozedUntil!))}
        </button>`
      : html`<span class="act static"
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
      class="act"
      ref=${trigger}
      aria-expanded=${open}
      aria-controls=${`snooze-${itemKey(item)}`}
      onClick=${() => setOpen(!open)}
    >
      <${Icon} name="clock" size=${13} />${t().turn.snoozeUntil}
    </button>
    ${
      open
        ? html`<span class="menu" id=${`snooze-${itemKey(item)}`} role="group" aria-label=${strings.snoozeMenu}>
            <span class="menu-head">${t().turn.setAside(questions)}</span>
            ${snoozeChoices(now).map(
              (choice) =>
                html`<button
                  data-aimed=${`snooze ${choice.until}`}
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

export function Detail({
  item,
  room,
  state,
  openNote,
  chatNote,
  quick,
  answers,
  draft: kept,
  unsaved,
  onDraft,
  onAnswer,
  onUndo,
  onFold,
  evidence,
  snoozedHere = false,
  onSnooze,
  onOpenChat,
  folds = [],
  quality,
  merge,
  notes,
  closed = false,
  foot = null
}: {
  item: BotItem
  /** The group whose room the item was raised in, by name. */
  room: string | null
  state: DetailState | undefined
  openNote: string | null
  /** That the chat could not be opened: told by its button. */
  chatNote: string | null
  /** The answer given from this panel, while it waits out its undo delay, leaves, or is refused. */
  quick: QuickState | undefined
  answers: Answer[] | undefined
  /** What was answered and typed here so far, and its change: null drops it. */
  draft: Draft | undefined
  /** What was written or picked last is not stored, and goes with the panel. */
  unsaved: boolean
  onDraft: (draft: Draft | null) => void
  /** The answers, and the question of the bot they are for. */
  onAnswer: (answers: Answer[], question: string | null) => void
  onUndo: () => void
  /** Something on the card is about to fold or open. */
  onFold: () => void
  evidence: EvidenceHere
  /** Set aside from this panel, which can bring it back. */
  snoozedHere?: boolean
  onSnooze: (until: number | null) => void
  onOpenChat: () => void
  folds?: FocusRequest['open']
  /** The checks of the item's pull requests and what they do to the code health counts: shown beside them. */
  quality: PrQuality[]
  merge: MergeActions
  /** The notes put on its pictures. */
  notes: NotesHere
  /** The item is over: it is there to read, and takes nothing. */
  closed?: boolean
  /** What else the end of the card offers. */
  foot?: unknown
}) {
  const strings = t().panel
  const turn = t().turn
  const now = Date.now()
  const detail: ItemDetail | null = state?.status === 'ready' ? detailWith(state, kept, item.questionId) : null
  // until the item is read there is no question on screen, so nothing to answer
  const { draft, asks, replaced } = detail
    ? draftOn(kept, detail, now)
    : { draft: kept ?? startDraft(item.questionId, [], now), asks: [], replaced: false }
  // the answer, once given, belongs to the panel: it leaves after the undo delay even if this card folds
  const given = quick !== undefined && typeof quick === 'string'
  const failed = quick !== undefined && typeof quick !== 'string' ? quick.error : null
  // several questions stand in boxes of their own while they can be answered, or an answer to them changed
  const inBoxes = asks.length > 1 && (item.status === 'needs_you' || item.answeredAt !== null)
  const canAnswer = item.status === 'needs_you' && asks.length > 0 && !given && !inBoxes
  // your answer its bot has not read: marked among the replies, where another pick changes it
  const sentHere = item.answeredAt !== null && !given && !inBoxes ? item.yourAnswer : null
  // a merge gave it: no other answer can take it back
  const isMerged = !!sentHere?.merged
  // what left to these very questions: the board may not say so yet of the answer that just did
  const isSentBefore = replaced && item.yourAnswer?.asked === draft.question
  const isTheirs =
    isSentBefore || ((item.answeredAt !== null || item.part !== null) && detail?.questionId === item.questionId)
  const sentInBoxes = [
    ...((isTheirs && item.yourAnswer?.answers) || []).filter(
      ({ question }) => quick !== 'sent' || !answers?.some((one) => one.question === question)
    ),
    ...((quick === 'sent' && answers) || [])
  ]
  const textAt = (index: number) => asked(asks[index]!)
  const heldAt = (index: number): string | undefined => draft.held[textAt(index)]
  const replyAt = (index: number) =>
    given && answers ? answers.find((answer) => answer.question === textAt(index))?.reply : heldAt(index)
  const save = (change: Partial<Draft>) => {
    // what is cleared in the field of a question no longer asked brings no other one under the cursor
    const next = { ...draft, ...change, ...(replaced ? { stays: true as const } : {}), at: Date.now() }
    onDraft(next)
    return next
  }

  // the question without a reply, or the one reopened to change it
  const next = asks.findIndex((_, index) => heldAt(index) === undefined)
  const reopened = draft.reopened === null ? -1 : asks.findIndex((ask) => asked(ask) === draft.reopened)
  const open = canAnswer ? (reopened >= 0 ? reopened : next) : -1
  const openIndex = open >= 0 ? open : null
  const held = answersOf(draft, asks)
  const complete = asks.length > 0 && held.length === asks.length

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
          root?.querySelector<HTMLElement>(
            '.ask-block.open button.reply, .ask-block.open .reply input, .ask-block.open textarea'
          ))
    target?.focus()
    setFocusNext(null)
  })
  const toUndo = () => {
    // at the right a digit answers from the row, or from the text, and the keyboard goes on from there
    const on = document.activeElement
    const isElsewhere = on && on !== document.body && !rootRef.current?.contains(on)
    if (!evidence.beside || !isElsewhere) setFocusNext('undo')
  }
  /** The bot's new questions in the place of the ones begun, with the answers that still fit. */
  const goOn = (from: Draft) => {
    onDraft(carried(from, detail!.questionId, detail!.decisions, Date.now()))
    setFocusNext('open')
  }
  // while a merge runs no reply is given: it would reach the bot after it was told of the merge
  // at the right what the bot no longer asks only stands there to read, until the new question is asked for
  const resting = isMerging(merge.entries) || merge.isAnswer || closed || (evidence.beside && replaced)
  function leave(from: Draft): void {
    if (resting) return
    // what the bot no longer asks is never sent: the last answer only brings its new questions
    if (replaced) return goOn(from)
    onAnswer(answersOf(from, asks), from.question)
    toUndo()
  }
  function hold(index: number, reply: string): void {
    if (resting) return
    const text = textAt(index)
    const before = draft.held[text]
    const after = save({
      held: { ...draft.held, [text]: reply },
      reopened: null,
      changed: before === undefined || before === reply ? draft.changed : [...new Set([...draft.changed, text])]
    })
    // the last open question answered: the whole answer leaves, with a few seconds to take it back
    if (answersOf(after, asks).length === asks.length) leave(after)
    else setFocusNext('open')
  }
  // of a question that takes several answers: what is ticked and added so far, or what was sent and is not changed yet
  const sentParts = (index: number) => picksOf(asks[index]!, sentReply(index) ?? '')
  const pickedAt = (index: number) => draft.picked?.[textAt(index)] ?? sentParts(index).picked
  const wordsAt = (index: number) =>
    draft.typed[textAt(index)] ?? (isSeveral(asks[index]) ? sentParts(index).words : '')
  /** The ticks and words of a question that takes several, as one answer: words of an earlier question only once used. */
  const severalAt = (index: number) =>
    picksText(asks[index]!, pickedAt(index), isSetAside(draft, textAt(index)) ? '' : wordsAt(index))
  function tick(index: number, label: string): void {
    const picked = pickedAt(index)
    const next = picked.includes(label) ? picked.filter((one) => one !== label) : [...picked, label]
    save({ picked: { ...draft.picked, [textAt(index)]: next } })
  }
  function holdOwn(index: number): void {
    const words = draft.typed[textAt(index)]?.trim()
    const recommended = asks[index]?.replies.find((reply) => reply.recommended)
    if (words) hold(index, words)
    else if (recommended && !readyFirst) hold(index, plainText(recommended.label))
  }
  function change(index: number): void {
    if (quick === 'pending') onUndo()
    save({ reopened: textAt(index) })
    setFocusNext('open')
  }
  function undo(): void {
    onUndo()
    setFocusNext('open')
  }
  const sentReply = (index: number) => sentHere?.answers.find((answer) => answer.question === textAt(index))?.reply
  /** What a card already answered says now: the boxes and words as they stand, a change not taken yet, or what was sent. */
  const saysNow = (index: number): string | undefined =>
    (isSeveral(asks[index]) ? severalAt(index) : heldAt(index)) || sentReply(index)
  /** Another reply to a question whose answer already left: all the card says is sent again with it. */
  function changeSent(index = -1, reply = ''): void {
    if (resting) return
    const replies = asks.flatMap((ask, at): [string, string][] => {
      const answer = at === index ? reply : saysNow(at)
      return answer ? [[asked(ask), answer]] : []
    })
    const after = save({ held: Object.fromEntries(replies) })
    onAnswer(answersOf(after, asks), after.question)
    toUndo()
  }
  const inUse = (text: string) =>
    draft.unused?.includes(text) ? { unused: draft.unused.filter((one) => one !== text) } : {}
  const isWaiting = (index: number) => isSetAside(draft, textAt(index)) && !!draft.typed[textAt(index)]?.trim()
  const waitingNote = (index: number) =>
    isWaiting(index) ? html`<p class="moved muted small">${turn.movedHere}</p>` : null
  const ownInput = (index: number, label: string, placeholder: string, className = 'own inline') =>
    html`<textarea
      class=${className}
      data-own=${index}
      data-field=${answerField(textAt(index), item)}
      rows="1"
      maxlength=${MAX_REPLY}
      aria-label=${label}
      placeholder=${placeholder}
      value=${wordsAt(index)}
      onInput=${(event: Event) => {
        const { value } = event.target as HTMLTextAreaElement
        const text = textAt(index)
        // of a question that takes several, words that are changed are part of its answer
        const settled = draft.moved === text && (!value.trim() || isSeveral(asks[index]))
        save({
          typed: { ...draft.typed, [text]: value },
          ...(settled ? { moved: null } : {}),
          ...inUse(text)
        })
      }}
      onKeyDown=${(event: KeyboardEvent) => {
        if (event.key !== 'Enter' || event.isComposing) return
        event.preventDefault()
        // several answers leave by their button alone
        if (!isSeveral(asks[index])) holdOwn(index)
      }}
    ></textarea>`
  const useOwn = (index: number) =>
    draft.typed[textAt(index)]?.trim()
      ? html`<button
          class="small-button"
          data-aimed="own"
          data-sends
          disabled=${resting}
          onClick=${() => holdOwn(index)}
        >
          ${turn.useThis}
        </button>`
      : null
  // a digit answers the open question in view that has the keyboard, in the order its replies are listed, or ticks
  // one of several; the next digit writes your own
  const pick = (index: number, label: string) => (isSeveral(asks[index]) ? tick : hold)(index, label)
  const latestAsk = useRef({ asks, openIndex, pick })
  latestAsk.current = { asks, openIndex, pick }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const { asks: listed, openIndex: at, pick: answer } = latestAsk.current
      const target = event.target as HTMLElement
      if (at === null || event.defaultPrevented || event.repeat) return
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || !/^[1-9]$/.test(event.key)) return
      if (isTypedIn(target)) return
      const block = rootRef.current?.querySelector<HTMLElement>('.ask-block.open')
      if (!block || !hasKeys(block, target)) return
      const digit = Number(event.key)
      const replies = shownReplies(listed[at]!)
      // an answer is given to a question and a reply that can be read
      if (!replies.length || !inView(block.querySelector('.replies')?.children[digit - 1])) return
      if (digit <= replies.length) answer(at, plainText(replies[digit - 1]!.label))
      else if (digit === replies.length + 1)
        rootRef.current?.querySelector<HTMLTextAreaElement>(`textarea[data-own="${at}"]`)?.focus()
      else return
      event.preventDefault()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  // choices ticked and not taken yet would be left out
  const picking = openIndex !== null && isSeveral(asks[openIndex]) && pickedAt(openIndex).length > 0
  const pendingLabel = (answers ?? []).map((answer) => answer.reply).join(', ')
  // several replies are already listed above it: the line only says they are leaving
  const leaves = (answers?.length ?? 0) > 1 ? strings.answersLeave : strings.answerLeaves(pendingLabel)
  const unsent = begun(kept) && !given && !replaced && complete && openIndex === null
  const submit =
    quick === 'pending'
      ? html`<p class="pending">
          <span>${leaves}</span>
          <button
            class="answer take-back"
            data-aimed="undo"
            onClick=${undo}
            aria-label=${strings.undoLabel(pendingLabel)}
          >
            ${strings.undo}
          </button>
        </p>`
      : quick === 'sending'
        ? html`<p class="pending">${strings.sending}</p>`
        : failed && canAnswer && !picking && reopened < 0 && !replaced && held.length
          ? html`<button
              class="answer"
              data-aimed="again"
              data-sends
              disabled=${resting}
              onClick=${() => onAnswer(held, draft.question)}
            >
              ${strings.sendAgain}
            </button>`
          : unsent
            ? // the panel closed while they were leaving: they never leave by themselves
              html`<p class="pending" role="status">
                <span>${turn.closedBefore(held.length)}</span>
                <button
                  class="answer"
                  data-aimed="send"
                  data-sends
                  disabled=${resting}
                  onClick=${() => (sentHere ? changeSent() : leave(draft))}
                >
                  ${turn.send(held.length)}
                </button>
                ${sentHere ? html`<button class="small-button" data-aimed="keep" onClick=${() => onDraft(unsentWords(draft, held, now))}>${turn.keepAnswer}</button>` : null}
              </p>`
            : null
  const actions = submit && !inBoxes ? html`<div class="actions">${submit}</div>` : null
  if (!detail)
    return html`<div class="detail">
      ${
        state?.status === 'failed'
          ? html`<p class="note error" role="alert">${strings.unreadableContent(state.reason)}</p>
              ${item.question ? html`<p class="q">${plainText(item.question)}</p>` : null}
              ${item.yourAnswer ? html`<${YouSaid} answer=${item.yourAnswer} now=${now} />` : null}
              <${NotesBeside} here=${notes} asked=${[]} />`
          : html`<div class="skeleton small" role="status" aria-label=${strings.loadingItem}></div>`
      }
      ${given ? actions : null}
    </div>`

  // what explains the questions on the card, which the bot may have replaced since
  const shown = detailFor(detail, asks, replaced)
  const asksNow = asks.length > 0
  const several = asks.length > 1
  // with a merge to make that a reply only reports, the button is the press to make: the replies stay plain
  const readyFirst =
    readyPrs(item, quality).length > 0 &&
    asks.some((ask) => !isSeveral(ask) && ask.replies.some((reply) => saysMerged(plainText(reply.label))))
  // the title and the button say what such a question does
  const saysOnlyMerge = !replaced && asksOnlyToMerge(item, detail, quality, merge.entries)
  const mergeButtons = html`<${MergeButtons}
      title=${item.title}
      ready=${readyPrs({ ...item, merged: [] }, quality)}
      merges=${merge.entries}
      merged=${item.merged}
      onAsk=${(pr: MergeablePr) => merge.onStep(pr, 'ask')}
      onConfirm=${(pr: MergeablePr) => merge.onStep(pr, 'confirm')}
      onCancel=${(pr: MergeablePr) => merge.onStep(pr, 'cancel')}
      onLook=${(pr: MergeablePr) => merge.onStep(pr, 'look')}
    />
    <${NotReadyLines}
      item=${item}
      quality=${quality}
      merges=${merge.entries}
      uncounted=${asksForYou(item) && !replaced ? detail.uncounted : []}
    />`
  // a merge that may not be all the question asks leaves it open: one press says so, unless a reply already does, or
  // the question takes several answers
  const openAsk = openIndex === null || replaced ? undefined : asks[openIndex]
  const mergedReply =
    openAsk &&
    !isSeveral(openAsk) &&
    item.merged.length &&
    !openAsk.replies.some((reply) => saysMerged(plainText(reply.label)))
      ? html`<button
          class="nudge merged-reply"
          data-aimed="merged"
          disabled=${resting}
          title=${t().merge.iMergedTip(plainText(openAsk.question))}
          onClick=${() => hold(openIndex!, t().merge.iMerged)}
        >
          ${t().merge.iMerged}
        </button>`
      : null
  // where the answer stands without a field: those a choice is sent over, from its press on and also when it did not
  // leave, or that a merge came before
  const standing = given ? answers : complete && openIndex === null && !replaced ? held : null
  const besideGiven = standing && !inBoxes ? unsentWords(draft, standing, now) : null
  const besideSent = besideGiven
    ? Object.values(besideGiven.typed).map((one) => one.trim())
    : sentHere
      ? asks.flatMap((ask) => (isSeveral(ask) ? [] : (draft.typed[asked(ask)]?.trim() ?? [])))
      : []
  const ownUnsent = (isMerged ? looseWords(draft, []) : besideSent).filter(Boolean).join('\n')
  const begunOn = inBoxes ? repliesIn(draft, asks) : held
  const replacedText = (isSentBefore ? turn.replacedSince : turn.replaced)(item.bot)
  const goesOn = replaced ? carried(draft, detail.questionId, detail.decisions, now) : null
  const fits = goesOn ? (inBoxes ? repliesIn(goesOn, detail.decisions) : answersOf(goesOn)).length : 0
  const label = asksNow || evidence.beside ? evidenceLabel(item, inBoxes ? wholeOf(shown) : shown) : null
  const later = !evidence.beside && (evidence.open || !asksNow)
  const onFile: FileOpener = {
    over: !evidence.beside,
    open: (file) => evidence.onFile(file, questionOfFile(shown, file))
  }
  // in the card, the evidence opens under the replies: the picture pressed comes into view
  const showPicture = () => {
    if (evidence.beside) return evidence.onPictures()
    if (!evidence.open) evidence.onToggle()
    setTimeout(() => rootRef.current?.querySelector('.ev-pictures')?.scrollIntoView({ block: 'nearest' }), 100)
  }
  // always here, whatever stands beside: the card keeps its height. What the brief says of questions not on the card
  // yet is said with the rest of it, marked as about those
  const reasons = html`<${Why} item=${item} detail=${shown} newer=${replaced} onFile=${onFile} /> ${
      label && shown.pictures.length
        ? html`<${SmallPictures}
            item=${item}
            pictures=${shown.pictures}
            shown=${evidence.beside || evidence.open}
            onShow=${showPicture}
          />`
        : null
    }`

  const noted = (index: number) => ({ id: draft.question ?? '', text: textAt(index) })
  const notesBeside = html`<${NotesBeside}
    here=${notes}
    asked=${asks.map((_, index) => noted(index))}
    next=${replaced ? detail.questionId : null}
    pictures=${mayMark(detail)}
    resting=${resting}
  />`
  // while none of its questions is open, under what was answered
  const notesBelow =
    openIndex === null && !inBoxes
      ? html`${asks.map(
          (_, index) =>
            html`<${NotesUnder}
              key=${textAt(index)}
              here=${notes}
              question=${noted(index)}
              withAnswer=${false}
              resting=${resting}
            />`
        )}${notesBeside}`
      : null

  const answeredRow = (index: number, reply: string) => {
    const question = textAt(index)
    return html`<div class="answered" key=${question}>
      ${several ? html`<span class="q-n tabular">${index + 1}</span>` : null}
      <span class="aq">${question}</span>
      <span class="ar"
        >${reply}${draft.changed.includes(question) ? html` <span class="muted">${turn.changed}</span>` : null}</span
      >
      ${
        canAnswer || quick === 'pending'
          ? html`<button
              class="small-button"
              data-aimed=${`change ${question}`}
              aria-label=${turn.changeAnswerTo(question)}
              onClick=${() => change(index)}
            >
              ${turn.changeAnswer}
            </button>`
          : null
      }
    </div>`
  }
  /** The choices of a question that takes several answers, what may be added, and the one button that takes them. */
  const picksForm = (index: number) => {
    const ask = asks[index]!
    const question = textAt(index)
    const reply = severalAt(index)
    return html`<div role="group" aria-label=${`${question} ${turn.pickSeveral}`}>
        <p class="muted small pick-hint">${turn.pickSeveral}</p>
        <ol class="replies">
          ${shownReplies(ask).map((option, at) => {
            const label = plainText(option.label)
            const picked = pickedAt(index).includes(label)
            return html`<li key=${label}>
              <label class=${`reply${picked ? ' picked' : ''}`} data-aimed=${`${index} ${label}`}>
                <input
                  type="checkbox"
                  checked=${picked}
                  aria-keyshortcuts=${String(at + 1)}
                  onChange=${() => tick(index, label)}
                />
                <span class="label">${label}</span>
                ${
                  option.recommended
                    ? html`<span class="mark"><${Icon} name="star" size=${13} />${turn.recommended}</span>`
                    : null
                }
              </label>
            </li>`
          })}
          <li class="other">
            <label class="reply">${ownInput(index, turn.addWords, turn.addWords)}</label>${
              isWaiting(index)
                ? html`<button
                    class="small-button"
                    data-aimed="own"
                    disabled=${resting}
                    onClick=${() => save({ moved: null, ...inUse(question) })}
                  >
                    ${turn.useThis}
                  </button>`
                : null
            }
          </li>
        </ol>
      </div>
      ${waitingNote(index)}
      <div class="actions">
        <button
          class="answer send-picks"
          data-aimed=${`${index} picks`}
          data-sends
          disabled=${!reply || replaced || resting || reply === sentReply(index)}
          onClick=${() => (sentHere ? changeSent : hold)(index, reply)}
        >
          ${turn.sendPicks}
        </button>
      </div>`
  }
  /** The question less the names of its files, whose buttons stand under it, unless it is only those. */
  const shownAsk = (question: string) => withoutFileLines(question, shown.files.attached) || question
  const openBlock = (index: number) => {
    const ask = asks[index]!
    const changing = reopened >= 0
    const before = heldAt(index)
    const replies = shownReplies(ask)
    return html`<div class="ask-block open" key=${textAt(index)}>
      <p class="q-at">${changing ? turn.changing(index + 1, asks.length) : null}</p>
      <div class=${`q${saysOnlyMerge ? ' visually-hidden' : ''}`}>
        <${InlineOrTable} source=${shownAsk(ask.question)} />
      </div>
      ${reasons}
      <${NotesUnder} here=${notes} question=${noted(index)} withAnswer=${!replaced} resting=${resting} />
      ${notesBeside}
      ${
        isSeveral(ask)
          ? picksForm(index)
          : replies.length
            ? html`<ol
                  class=${`replies${readyFirst ? ' plain' : ''}`}
                  aria-label=${textAt(index)}
                  title=${saysOnlyMerge ? textAt(index) : undefined}
                >
                  ${replies.map((option, at) => {
                    const label = plainText(option.label)
                    const chosen = before === label
                    const filled = option.recommended && !changing && !readyFirst
                    return html`<li>
                      <button
                        class=${`reply${chosen ? ' chosen' : ''}${filled ? ' recommended' : ''}`}
                        data-aimed=${`${index} ${label}`}
                        aria-pressed=${chosen}
                        disabled=${resting}
                        aria-keyshortcuts=${String(at + 1)}
                        onClick=${() => hold(index, label)}
                      >
                        <span class="label">${label}</span>
                        ${
                          option.recommended && !readyFirst
                            ? html`<span class="mark"><${Icon} name="star" size=${13} />${turn.recommended}</span>`
                            : null
                        }
                        ${chosen ? html`<span class="mark"><${Icon} name="check" size=${13} />${turn.yourAnswer}</span>` : null}
                      </button>
                    </li>`
                  })}
                  <li class="other">
                    <label class="reply">${ownInput(index, strings.ownAnswer, turn.ownWords)}</label>${useOwn(index)}
                  </li>
                </ol>
                ${ask.replies.length > MAX_REPLIES ? html`<p class="muted small">${strings.moreReplies(ask.replies.length - MAX_REPLIES)}</p>` : null}`
            : html`<div class="own-line">
                ${ownInput(index, strings.yourAnswer, strings.write, 'own')}${useOwn(index)}
              </div>`
      }
      ${isSeveral(ask) ? null : waitingNote(index)}
      ${
        changing && before !== undefined
          ? html`<p class="keep">
              <button
                class="small-button"
                data-aimed="keep"
                disabled=${resting}
                onClick=${() => {
                  // the answer stays as it was, whatever was ticked or written meanwhile
                  const { picked, words } = picksOf(ask, before)
                  const asItWas = isSeveral(ask) && {
                    picked: { ...draft.picked, [textAt(index)]: picked },
                    // words that came from another question are not of this answer
                    ...(isSetAside(draft, textAt(index)) ? {} : { typed: { ...draft.typed, [textAt(index)]: words } })
                  }
                  const back = save({ reopened: null, ...asItWas })
                  if (complete) leave(back)
                  else setFocusNext('open')
                }}
              >
                ${turn.keepAnswer}
              </button>
              <span class="muted">${turn.notWhileOpen}</span>
            </p>`
          : null
      }
    </div>`
  }
  const saidTo = (index: number) => item.yourAnswer?.answers.filter((one) => one.question === textAt(index)) ?? []
  // your last answer, less what is said at its own question below
  const saidBefore =
    canAnswer || (inBoxes && !isTheirs)
      ? (item.yourAnswer?.answers ?? [])
      : (item.yourAnswer?.answers.filter((one) => !asks.some((ask) => asked(ask) === one.question)) ?? [])
  const questions = inBoxes
    ? html`<${Questions}
        item=${item}
        detail=${shown}
        asks=${asks}
        draft=${draft}
        sent=${sentInBoxes}
        leaving=${(quick === 'pending' || quick === 'sending') && answers ? answers : []}
        sending=${quick === 'sending'}
        replaced=${replaced ? replacedText : null}
        resting=${resting}
        plain=${(reply: string) => readyPrs(item, quality).length > 0 && saysMerged(reply)}
        here=${evidence.beside ? { beside: true, onGo: evidence.onQuestion } : { beside: false }}
        notes=${notes}
        onFile=${onFile}
        onPictures=${showPicture}
        picturesShown=${evidence.beside || evidence.open}
        onDraft=${(change: Partial<Draft>) => save({ asks, ...change })}
        onSend=${(given: Answer[]) => onAnswer(given, draft.question)}
        onUndo=${onUndo}
        onFold=${onFold}
      />`
    : sentHere
      ? asks.map(
          (ask, index) =>
            html`<div class="ask-block" key=${asked(ask)}>
              <div class="q">
                ${several ? html`<span class="q-n tabular">${index + 1}.</span>` : null}<${InlineOrTable}
                  source=${ask.question}
                />
              </div>
              ${
                isSeveral(ask)
                  ? html`${saidTo(index).length ? html`<${YouSaid} answer=${{ at: sentHere.at, answers: saidTo(index) }} now=${now} underQuestion />` : null}
                    ${picksForm(index)}`
                  : html`<${SentReplies}
                      replies=${shownReplies(ask)}
                      sent=${sentReply(index)}
                      at=${sentHere.at}
                      now=${now}
                      disabled=${resting || isMerged}
                      onPick=${(reply: string) => changeSent(index, reply)}
                    />`
              }
            </div>`
        )
      : asks.map((ask, index) => {
          if (index === openIndex) return openBlock(index)
          const reply = replyAt(index)
          if (reply !== undefined) return answeredRow(index, reply)
          // nothing to answer here now: what is asked is still said, with your answer to it
          if (!canAnswer)
            return html`<div class="ask-block" key=${asked(ask)}>
              <div class="q">
                ${several ? html`<span class="q-n tabular">${index + 1}.</span>` : null}<${InlineOrTable}
                  source=${ask.question}
                />
              </div>
              ${saidTo(index).length ? html`<${YouSaid} answer=${{ at: item.yourAnswer!.at, answers: saidTo(index) }} now=${now} underQuestion />` : null}
            </div>`
          return null
        })

  return html`<div class="detail" ref=${rootRef} data-asked=${askedOn(itemKey(item), draft.question, asks)}>
    <p class="visually-hidden" role="status" aria-live="polite">
      ${quick === 'pending' ? leaves : quick === 'sent' ? strings.sentTo(item.bot) : ''}
    </p>
    ${saidBefore.length ? html`<${YouSaid} answer=${{ at: item.yourAnswer!.at, answers: saidBefore }} now=${now} />` : null}
    ${item.noLongerAsked.length ? html`<p class="no-longer">${t().several.noLongerAsked(item.noLongerAsked)}</p>` : null}
    <section class="decision" aria-label=${asksNow ? strings.botAsks : strings.itemStands}>
      ${closed ? null : mergeButtons}
      ${
        replaced
          ? html`<div class="replaced" role="status">
              <p>
                ${replacedText}${begunOn.length ? ` ${turn.stillFit(fits, begunOn.length)}` : null}${looseWords(draft, detail.decisions).length ? ` ${turn.wordsMove}` : null}
              </p>
              <button class="small-button" onClick=${() => goOn(draft)}>${turn.showNew}</button>
            </div>`
          : null
      }
      ${asksNow ? questions : item.waitsOn ? html`<p class="q waits"><${LinkedText} text=${item.waitsOn} /></p>` : null}
      ${notesBelow} ${ownUnsent ? html`<p class="muted small own-unsent">${turn.ownUnsent(ownUnsent)}</p>` : null}
      ${sentHere && !isMerged && asks.some((ask) => !isSeveral(ask)) ? html`<p class="muted small">${strings.changeAnswer}</p>` : null}
      ${shown.moreDecisions && !inBoxes ? html`<p class="muted small">${strings.moreQuestions(shown.moreDecisions)}</p>` : null}
      ${actions}
      ${unsaved && kept && (kept.question !== null || begun(kept)) ? html`<p class="note error" role="status">${turn.unsaved}</p>` : null}
      ${
        quick === 'sent'
          ? html`<p class="sent"><${Icon} name="check" size=${12} />${strings.sentTo(item.bot)}</p>`
          : failed
            ? html`<p class="note error" role="alert">${isMerged ? t().merge.hasAnswered(item.bot) : failed}</p>`
            : null
      }
      ${openNote ? html`<p class="note error" role="status">${openNote}</p>` : null} ${mergedReply}
      ${state?.status === 'ready' && state.unread !== undefined ? html`<p class="note error unread-again" role="status">${strings.unreadAgain(state.unread)}</p>` : null}
      ${/* under what was answered and its Undo, which leave in seconds */ openIndex === null && !inBoxes ? reasons : null}
    </section>
    <div class="acts">
      ${
        // setting aside is for what waits on you, and not once it is answered
        !closed && (item.status === 'needs_you' || isSnoozed(item, now)) && (!given || (inBoxes && quick === 'sent'))
          ? html`<${Snooze}
              key=${itemKey(item)}
              item=${item}
              questions=${(inBoxes ? asks.length - sentInBoxes.length : asks.length) + (asksNow ? detail.moreDecisions : 0)}
              local=${snoozedHere}
              onSnooze=${onSnooze}
            />`
          : null
      }
      ${
        item.chatId
          ? html`<button class="act" data-aimed="chat" onClick=${onOpenChat}>
              <${Icon} name="chat" size=${13} />${room ? strings.openGroupChat(room) : strings.openChatOf(item.bot)}
            </button>`
          : null
      }
      ${
        !evidence.beside && label
          ? html`<button
              class=${`act evidence-link${evidence.open ? ' on' : ''}`}
              aria-expanded=${evidence.open}
              onClick=${evidence.onToggle}
            >
              <span class="chevron"><${Icon} name="chevron" size=${12} /></span>${label}
            </button>`
          : null
      }
      ${foot} ${chatNote ? html`<p class="note chat-note" role="status">${chatNote}</p>` : null}
    </div>
    ${later ? html`<${Later} item=${item} detail=${inBoxes ? wholeOf(shown) : shown} quality=${quality} folds=${folds} onFile=${onFile} onLarge=${notes.onLarge} />` : null}
    ${
      later && label
        ? html`<div class="to-replies">
            <button
              class="small-button"
              onClick=${() => rootRef.current?.querySelector('.decision')?.scrollIntoView({ block: 'start' })}
            >
              <span class="chevron up"><${Icon} name="chevron" size=${12} /></span>${turn.toReplies}
            </button>
            <span class="muted clamp1">${openAsk ? plainText(openAsk.question) : item.title}</span>
          </div>`
        : null
    }
  </div>`
}
