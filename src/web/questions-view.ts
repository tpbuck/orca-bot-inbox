// The questions of an item that asks several, each complete in a box of its own: what explains it, its choices,
// words of one's own. They are answered in any order and a pick sends nothing: one button sends what is picked,
// and any number can stay open. A box folds by itself once its question is answered, which moves the ones under it,
// so a press acts only in the box the pointer was moved on (at-hand.ts).
import { html, useEffect, useRef, useState } from '../vendor/preact.mjs'
import { MAX_REPLY, plainText } from '../detail'
import { t } from '../i18n'
import { itemKey, type ItemKey } from '../items'
import type { BotItem, ItemDetail } from '../protocol'
import type { QuestionPart } from '../question-parts'
import { useAtHand } from './at-hand'
import { BriefFirst, BriefScope, BriefWhy } from './brief-view'
import { asked, isSeveral, picksOf, repliesIn, replyIn, ticksOf, unsentIn, type Answer, type Draft } from './drafts'
import {
  briefOf,
  hasLater,
  mayMark,
  PartLater,
  QuestionNumber,
  questionOf,
  wholeOf,
  Why,
  withFiles
} from './evidence-view'
import { QuestionFiles, withoutFileLines, type FileOpener } from './files-view'
import { Icon } from './icon'
import { answerField } from './keyboard'
import { hasKeys, inView, isTypedIn } from './keys'
import { InlineOrTable } from './markdown-view'
import { isSameQuestion, standOf } from './notes-state'
import { NotesBeside, NotesUnder, type NotesHere } from './notes-view'
import { QuestionPictures, SmallPictures } from './pictures-view'

/** The replies a question lists before it points to the chat for the rest. */
export const MAX_REPLIES = 5
/**
 * The replies a question shows, the recommended first, as Orca orders them; the others keep the bot's order. One
 * that takes several answers shows them all in the bot's order, which is the order they are sent in.
 */
export function shownReplies(ask: ItemDetail['decisions'][number]): ItemDetail['decisions'][number]['replies'] {
  const { replies } = ask
  if (isSeveral(ask)) return replies
  return [...replies.filter((reply) => reply.recommended), ...replies.filter((reply) => !reply.recommended)].slice(
    0,
    MAX_REPLIES
  )
}

/** By question: folded by hand, or since it is answered. */
type Folds = Record<string, 'hand' | 'answered' | undefined>
export type BoxFolds = Map<ItemKey, Folds>

/** Where the details of one question are: with those of the others under the card at the right, or in its own box. */
export type PartHere = { beside: true; onGo: (index: number) => void } | { beside: false }

export function Questions({
  item,
  detail,
  asks,
  draft,
  sent,
  leaving,
  sending,
  replaced,
  resting,
  plain,
  here,
  notes,
  onFile,
  onPictures,
  picturesShown,
  onDraft,
  onSend,
  onUndo,
  onFold,
  kept
}: {
  item: BotItem
  detail: ItemDetail
  asks: ItemDetail['decisions']
  draft: Draft
  /** The answers to these questions that left already. */
  sent: readonly Answer[]
  /** Those waiting out the time to take them back, or on their way. */
  leaving: readonly Answer[]
  /** They can't be taken back any more. */
  sending: boolean
  /** That the bot asks something else since, as the card says it: nothing more is sent to these. */
  replaced: string | null
  /** A merge of the item runs: what is picked meanwhile stays here, as it would reach the bot after it was told of the merge. */
  resting: boolean
  /** A press on a merge button is the one to make: no reply is recommended beside it. */
  plain: (label: string) => boolean
  here: PartHere
  notes: NotesHere
  onFile: FileOpener
  /** Brings the pictures of the whole item into view. */
  onPictures: () => void
  picturesShown: boolean
  onDraft: (change: Partial<Draft>) => void
  onSend: (answers: Answer[]) => void
  onUndo: () => void
  /** A box is about to fold or open: the panel is drawn again with it, so that the page stays where it is. */
  onFold: () => void
  /** Keeps which boxes are folded, for when the card is drawn anew as it was. */
  kept?: BoxFolds
}) {
  const strings = t().several
  const atHand = useAtHand('.qb, .send-bar')
  const root = useRef<HTMLDivElement | null>(null)
  const names = asks.map(asked)
  const sentTo = (name: string) => sent.find((one) => one.question === name)?.reply
  const leavingTo = (name: string) => leaving.find((one) => one.question === name)?.reply
  const picked = (index: number) => replyIn(draft, asks[index]!)
  /** What the question is answered with now: what is picked, else what was sent. */
  const replyAt = (index: number) => picked(index) ?? sentTo(names[index]!)
  // by question: folded by hand, or folded since it is answered; one that is asked again without an answer is open
  const [folds, setFolds] = useState<Folds>(
    () =>
      kept?.get(itemKey(item)) ??
      Object.fromEntries(asks.map((_, at) => [names[at], replyAt(at) === undefined ? undefined : 'answered']))
  )
  useEffect(() => void kept?.set(itemKey(item), folds), [folds])
  const isFolded = (index: number) =>
    folds[names[index]!] === 'hand' || (folds[names[index]!] === 'answered' && replyAt(index) !== undefined)
  const [laterOpen, setLaterOpen] = useState<string[]>([])
  const fold = (change: Folds) => {
    onFold()
    setFolds((all) => ({ ...all, ...change }))
  }
  /** The person goes on elsewhere on the card: every other question that has an answer is done with. */
  const goOn = (to: string) => {
    const done = asks.flatMap((_, at) =>
      names[at] !== to && !isFolded(at) && replyAt(at) !== undefined ? [names[at]!] : []
    )
    if (done.length) fold(Object.fromEntries(done.map((name) => [name, 'answered' as const])))
  }

  // a box that folds takes its buttons with it: the keyboard, if it was there, goes to what opens it again
  const [focusOn, setFocusOn] = useState<string | null>(null)
  useEffect(() => {
    if (focusOn === null) return
    root.current?.querySelector<HTMLElement>(focusOn)?.focus({ preventScroll: true })
    setFocusOn(null)
  }, [focusOn])
  const byKey = (event: MouseEvent | KeyboardEvent) => !('detail' in event) || event.detail === 0
  /**
   * Changes what the question is answered with. An answer on its way is not to leave as it was: all of them stay, as
   * by Undo. While words are `typing`, they are not done yet even when they say the same.
   */
  const edit = (index: number, change: Partial<Draft>, typing = false) => {
    const goes = leavingTo(names[index]!)
    if (!sending && goes !== undefined && (typing || replyIn({ ...draft, ...change }, asks[index]!) !== goes)) onUndo()
    onDraft(change)
  }
  /** The question is answered: its box folds. */
  const finish = (index: number, withKeys: boolean, change: Partial<Draft> = {}) => {
    if (Object.keys(change).length) edit(index, change)
    fold({ [names[index]!]: 'answered' })
    if (withKeys) setFocusOn(`[data-at="${index}"] .fold-q`)
  }
  const pick = (index: number, label: string, withKeys: boolean) =>
    finish(index, withKeys, { held: { ...draft.held, [names[index]!]: label } })
  const without = <T>(all: Record<string, T>, name: string) =>
    Object.fromEntries(Object.entries(all).filter(([one]) => one !== name)) as Record<string, T>
  /** The choices ticked: here, or in the answer sent while it is not changed. */
  const ticks = (index: number) => {
    const ask = asks[index]!
    const own = picked(index) !== undefined || draft.picked?.[names[index]!] !== undefined
    return own ? ticksOf(draft, ask) : picksOf(ask, sentTo(names[index]!) ?? '').picked
  }
  const wordsAt = (index: number) => {
    const name = names[index]!
    const ask = asks[index]!
    const typed = draft.typed[name]
    if (typed !== undefined) return typed
    // words that were the answer, or part of it, stay so as it is changed
    const reply = draft.held[name] ?? sentTo(name) ?? ''
    if (isSeveral(ask)) return picksOf(ask, reply).words
    return ask.replies.some((one) => plainText(one.label) === reply) ? '' : reply
  }
  const tick = (index: number, label: string) => {
    const name = names[index]!
    const before = ticks(index)
    const next = before.includes(label) ? before.filter((one) => one !== label) : [...before, label]
    edit(index, {
      picked: { ...draft.picked, [name]: next },
      typed: { ...draft.typed, [name]: wordsAt(index) },
      held: without(draft.held, name)
    })
  }
  const isUnused = (name: string) => !!draft.unused?.includes(name)
  /** The words of the question become its answer, or part of it. */
  const inUse = (name: string) => (isUnused(name) ? { unused: draft.unused!.filter((one) => one !== name) } : {})
  /** Its field holds words that are no answer, and nothing else was said to it. */
  const isWaiting = (index: number) => {
    const name = names[index]!
    return !!draft.typed[name]?.trim() && (draft.moved === name || (isUnused(name) && replyAt(index) === undefined))
  }
  const type = (index: number, value: string) => {
    const name = names[index]!
    edit(
      index,
      {
        typed: { ...draft.typed, [name]: value },
        ...(isSeveral(asks[index]) ? { picked: { ...draft.picked, [name]: ticks(index) } } : {}),
        // words are the answer in the place of a choice, but not while they are those of another question
        held: draft.moved === name ? draft.held : without(draft.held, name),
        ...(draft.moved === name && !value.trim() ? { moved: null } : {}),
        ...inUse(name)
      },
      true
    )
  }
  /** Takes the words that wait in its field as the answer to this one, then folds it. */
  const done = (index: number, withKeys: boolean) => {
    const name = names[index]!
    const used = isWaiting(index)
    finish(
      index,
      withKeys,
      used ? { ...(draft.moved === name ? { moved: null } : {}), ...inUse(name), held: without(draft.held, name) } : {}
    )
  }
  /** Leaves the question open again, words typed staying in their field, or its answer as it was sent. */
  const clear = (index: number) => {
    const name = names[index]!
    const back = sentTo(name) !== undefined && !isUnused(name) && { typed: without(draft.typed, name) }
    edit(index, { ...back, held: without(draft.held, name), picked: without(draft.picked ?? {}, name) })
  }

  const latest = useRef({ asks, isFolded, replyAt, pick, tick })
  latest.current = { asks, isFolded, replyAt, pick, tick }
  useEffect(() => {
    const card = root.current!
    // a digit answers the question the keyboard is in, else the first one open, in the order its choices are listed
    const onKey = (event: KeyboardEvent) => {
      const { asks: listed, isFolded: folded, replyAt: reply, pick: hold, tick: mark } = latest.current
      const target = event.target as HTMLElement
      if (event.defaultPrevented || event.repeat) return
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || !/^[1-9]$/.test(event.key)) return
      if (isTypedIn(target)) return
      const own = target.closest('.qb')
      const index = own
        ? Number(own.getAttribute('data-at'))
        : listed.findIndex((_, at) => !folded(at) && reply(at) === undefined)
      const box = index < 0 ? null : card.querySelector(`[data-at="${index}"]`)
      if (!box || !card.contains(own ?? card) || folded(index) || !hasKeys(box, target)) return
      const digit = Number(event.key)
      const ask = listed[index]!
      const replies = shownReplies(ask)
      if (!replies.length || !inView(box.querySelector('.replies')?.children[digit - 1])) return
      if (digit > replies.length + 1) return
      if (digit === replies.length + 1) box.querySelector<HTMLTextAreaElement>('textarea')?.focus()
      else if (isSeveral(ask)) mark(index, plainText(replies[digit - 1]!.label))
      else hold(index, plainText(replies[digit - 1]!.label), true)
      event.preventDefault()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  // the keyboard going on to another question is told from a press by whether the pointer is down: what it is
  // pressed on must not move before it is let go
  const pointer = useRef(false)
  const boxOf = (event: Event) => (event.target as Element).closest('.qb')?.getAttribute('data-name') ?? null
  /** The first press of a double one folded its box: the second is the same press, whatever is under it by now. */
  const folded = useRef(false)
  useEffect(() => {
    const up = () => (pointer.current = false)
    const heard = (event: MouseEvent) => {
      if (event.detail > 1 && folded.current) {
        event.preventDefault()
        event.stopPropagation()
      } else folded.current = false
    }
    document.addEventListener('click', heard, true)
    document.addEventListener('pointerup', up)
    document.addEventListener('pointercancel', up)
    return () => {
      document.removeEventListener('click', heard, true)
      document.removeEventListener('pointerup', up)
      document.removeEventListener('pointercancel', up)
    }
  }, [])
  const byHand = (act: () => void) => atHand(() => ((folded.current = true), act()))

  /** The question of that name as a note on it holds it. */
  const noted = (text: string) => ({ id: draft.question ?? '', text })
  const notesOn = (name: string) => notes.notes.filter(({ question }) => isSameQuestion(question, noted(name)))
  const toSend = unsentIn(draft, asks, sent)
  const of = asks.length + detail.moreDecisions
  const stillOpen = asks.flatMap((_, at) => (replyAt(at) === undefined ? [at + 1] : []))
  const left = stillOpen.length + detail.moreDecisions
  const whole = wholeOf(detail)
  const draw = withFiles(detail.files.attached, onFile)
  const shared = html`<div class="shared">
    ${detail.parts ? html`<${BriefScope} brief=${{ scope: detail.parts.scope }} />` : null}
    ${
      !detail.parts && detail.explanation
        ? html`<p class="muted small one-note">${strings.oneForAll(item.bot, asks.length)}</p>`
        : null
    }
    <${Why} item=${item} detail=${whole} newer=${replaced !== null} onFile=${onFile} />
    ${
      !detail.parts && detail.pictures.length
        ? html`<${SmallPictures}
            item=${item}
            pictures=${detail.pictures}
            shown=${picturesShown}
            onShow=${onPictures}
          />`
        : null
    }
    <${NotesBeside}
      here=${notes}
      asked=${names.map(noted)}
      next=${replaced === null ? null : detail.questionId}
      pictures=${mayMark(detail)}
      resting=${resting}
    />
  </div>`

  const picturesOf = (part: QuestionPart) => detail.pictures.filter(({ id }) => part.pictures.includes(id))
  const explained = (part: QuestionPart, index: number) => {
    const brief = briefOf(part)
    const pictures = picturesOf(part)
    const files = detail.files.attached.filter(({ id }) => part.files.includes(id))
    return html`<${BriefWhy} brief=${brief} />
      <div class="why-first">
        ${part.situation || detail.parts?.brief ? null : html`<p class="muted missing">${strings.noSituation(item.bot)}</p>`}
        <${BriefFirst} brief=${brief} draw=${draw} />
        ${part.risk || detail.parts?.brief ? null : html`<p class="muted missing">${strings.noRisk(item.bot)}</p>`}
      </div>
      <${QuestionFiles} files=${files} onFile=${onFile} />
      ${
        pictures.length
          ? html`<${SmallPictures}
              item=${item}
              pictures=${pictures}
              among=${here.beside ? detail.pictures : pictures}
              shown=${here.beside || laterOpen.includes(names[index]!)}
              onShow=${() => (here.beside ? onPictures() : showLater(index, true))}
            />`
          : null
      }`
  }
  const showLater = (index: number, show: boolean) =>
    setLaterOpen((all) => [...all.filter((name) => name !== names[index]), ...(show ? [names[index]!] : [])])
  /** What can wait of the question: a way to it beside the card, else opened under its choices. */
  const later = (part: QuestionPart, index: number) => {
    const open = laterOpen.includes(names[index]!)
    const pictures = picturesOf(part)
    if (here.beside && !hasLater(part)) return null
    if (here.beside)
      return html`<button class="act more" onClick=${() => here.onGo(index)}>${strings.toDetails(index + 1)} →</button>`
    return html`<button
        class=${`act more evidence-link${open ? ' on' : ''}`}
        aria-expanded=${open}
        onClick=${() => showLater(index, !open)}
      >
        <span class="chevron"><${Icon} name="chevron" size=${12} /></span>${strings.toDetails(index + 1)}
      </button>
      ${
        open
          ? html`<div class="later">
              ${
                pictures.length
                  ? html`<${QuestionPictures}
                      item=${item}
                      pictures=${pictures}
                      onLarge=${(all: ItemDetail['pictures'], id: string) =>
                        notes.onLarge(all, id, questionOf(detail, index))}
                    />`
                  : null
              }
              <${PartLater} item=${item} detail=${detail} part=${part} onFile=${onFile} />
            </div>`
          : null
      }`
  }

  const ownInput = (index: number) => {
    const ask = asks[index]!
    const label = isSeveral(ask) ? t().turn.addWords : ask.replies.length ? t().turn.ownWords : t().panel.write
    return html`<textarea
      class=${ask.replies.length ? 'own inline' : 'own'}
      data-field=${answerField(names[index]!, item)}
      rows="1"
      maxlength=${MAX_REPLY}
      aria-label=${label}
      placeholder=${label}
      value=${wordsAt(index)}
      onInput=${(event: Event) => type(index, (event.target as HTMLTextAreaElement).value)}
      onKeyDown=${(event: KeyboardEvent) => {
        if (event.key !== 'Enter' || event.isComposing) return
        event.preventDefault()
        if (wordsAt(index).trim()) done(index, true)
      }}
    ></textarea>`
  }
  const choices = (index: number) => {
    const ask = asks[index]!
    const several = isSeveral(ask)
    const chosen = several ? ticks(index) : [picked(index) ?? sentTo(names[index]!)]
    return html`<ol class="replies" aria-label=${names[index]}>
      ${shownReplies(ask).map((option, at) => {
        const label = plainText(option.label)
        const on = chosen.includes(label)
        return html`<li key=${label}>
          <button
            class=${`reply${on ? ' chosen' : ''}`}
            data-aimed=${`${index} ${label}`}
            role=${several ? 'checkbox' : 'radio'}
            aria-checked=${on}
            aria-keyshortcuts=${String(at + 1)}
            onClick=${
              several
                ? atHand(() => tick(index, label))
                : (event: MouseEvent) => byHand(() => pick(index, label, byKey(event)))(event)
            }
          >
            <span class=${`pick-mark${several ? ' box' : ''}`}
              >${on ? html`<${Icon} name="check" size=${11} />` : null}</span
            >
            <span class="label">${label}</span>
            ${
              option.recommended && !ask.replies.some((reply) => plain(plainText(reply.label)))
                ? html`<span class="mark rec"><${Icon} name="star" size=${13} />${t().turn.recommended}</span>`
                : null
            }
          </button>
        </li>`
      })}
      <li class="other">
        <label class="reply"><span class="pick-mark none"></span>${ownInput(index)}</label>
      </li>
    </ol>`
  }

  const box = (index: number) => {
    const ask = asks[index]!
    const name = names[index]!
    const part = detail.parts?.parts[index]
    const shut = isFolded(index)
    const now = picked(index)
    const was = sentTo(name)
    const reply = now ?? was
    const goes = leavingTo(name) !== undefined && leavingTo(name) === reply
    const changed = was !== undefined && now !== undefined && now !== was
    const state = goes
      ? strings.leaving
      : changed
        ? strings.changed
        : was !== undefined
          ? strings.sent
          : now !== undefined
            ? strings.picked
            : strings.open
    const words = draft.typed[name]?.trim()
    const waiting = isWaiting(index)
    const unsaid =
      !!words && (isUnused(name) || (!isSeveral(ask) && draft.held[name] !== undefined && draft.held[name] !== words))
    const note = waiting ? t().turn.movedHere : unsaid ? strings.wordsStay : null
    const rating = part?.risk?.rating
    const unsentNotes = shut
      ? notesOn(name).filter((one) => one.text.trim() && standOf(one, notes.sendings).is === 'unsent').length
      : 0
    const recommended = ask.replies.find((one) => one.recommended && !plain(plainText(one.label)))
    const toggle = byHand(() => fold({ [name]: shut ? undefined : reply === undefined ? 'hand' : 'answered' }))
    return html`<section
      key=${name}
      id=${`question-${itemKey(item)}-${index}`}
      class=${`qb${reply === undefined ? '' : was !== undefined && !changed ? ' has-sent' : ' picked'}${shut ? ' shut' : ''}`}
      data-at=${index}
      data-name=${name}
      aria-label=${strings.question(index + 1, asks.length)}
      onClick=${shut ? toggle : undefined}
    >
      <div
        class="qb-top"
        onClick=${shut ? undefined : (event: MouseEvent) => (event.target as Element).closest('a') || toggle(event)}
      >
        <${QuestionNumber} at=${index} done=${reply !== undefined} />
        <div class="q">
          <${InlineOrTable} source=${withoutFileLines(ask.question, detail.files.attached) || ask.question} />
        </div>
        <span class="qb-state">${state}</span>
        <button
          class="fold-q"
          aria-expanded=${!shut}
          aria-label=${shut ? strings.unfold(index + 1) : strings.fold(index + 1)}
        >
          <${Icon} name="chevron" size=${12} />
        </button>
      </div>
      ${
        shut
          ? html`<p class="qb-short">
              ${
                reply !== undefined
                  ? html`<b>${was !== undefined && !changed ? strings.youSaid : strings.yourPick}:</b>
                      <span class="said">${reply}</span>`
                  : recommended
                    ? html`<span class="rec"><${Icon} name="star" size=${13} />${t().turn.recommended}:</span>
                        ${plainText(recommended.label)}`
                    : null
              }
              ${
                rating
                  ? html`<span class="risk-short"
                      >${t().panel.brief.risk}
                      <span class=${`badge ${rating}`}>${t().panel.brief.rating[rating]}</span></span
                    >`
                  : null
              }
              ${note ? html`<span class="muted">${note}</span>` : null}
              ${
                unsentNotes
                  ? html`<span class="muted"
                      >${(now !== undefined && !goes && !replaced ? t().marks.goWithIt : t().marks.onRow)(unsentNotes)}</span
                    >`
                  : null
              }
            </p>`
          : html`${part ? explained(part, index) : null}
              <${NotesUnder} here=${notes} question=${noted(name)} withAnswer=${!replaced} resting=${resting} />
              <div>
                ${isSeveral(ask) ? html`<p class="muted small pick-hint">${t().turn.pickSeveral}</p>` : null}
                ${ask.replies.length ? choices(index) : ownInput(index)}
                ${
                  ask.replies.length > MAX_REPLIES && !isSeveral(ask)
                    ? html`<p class="muted small">${t().panel.moreReplies(ask.replies.length - MAX_REPLIES)}</p>`
                    : null
                }
              </div>
              ${note ? html`<p class="moved muted small">${note}</p>` : null}
              ${
                now !== undefined || waiting
                  ? html`<div class="qb-acts">
                      ${
                        waiting || draft.held[name] === undefined
                          ? html`<button
                              class="small-button done"
                              data-aimed=${`${index} done`}
                              onClick=${(event: MouseEvent) => byHand(() => done(index, byKey(event)))(event)}
                            >
                              ${strings.done}
                            </button>`
                          : null
                      }
                      ${
                        (was === undefined ? draft.held[name] !== undefined || ticks(index).length : changed)
                          ? html`<button
                              class="act"
                              data-aimed=${`${index} clear`}
                              onClick=${atHand(() => clear(index))}
                            >
                              ${was === undefined ? strings.leaveOpen : t().turn.keepAnswer}
                            </button>`
                          : null
                      }
                    </div>`
                  : null
              }
              ${part ? later(part, index) : null}`
      }
    </section>`
  }

  const staying = strings.staying(stillOpen, detail.moreDecisions)
  const send = byHand(() => {
    if (resting) return
    fold(Object.fromEntries(toSend.map(({ question }) => [question, 'answered' as const])))
    onSend(toSend)
  })
  // another id once its button does something else: a press that comes too late for one is not for the other
  const bar = leaving.length
    ? html`<div class="send-bar" key="bar" id=${`send-${itemKey(item)}-${sending ? 'sending' : 'undo'}`} role="status">
        <p>
          <b
            >${sending ? t().panel.sending : leaving.length > 1 ? t().panel.answersLeave : t().panel.answerLeaves(leaving[0]!.reply)}</b
          >
          ${
            sending
              ? null
              : html`<button
                  class="answer take-back undo"
                  data-aimed="undo"
                  aria-label=${t().panel.undoLabel(leaving.map((one) => one.reply).join(', '))}
                  onClick=${atHand(onUndo)}
                >
                  ${t().panel.undo}
                </button>`
          }
        </p>
      </div>`
    : html`<div class=${`send-bar${replaced ? ' stale' : ''}`} key="bar" id=${`send-${itemKey(item)}`}>
        <p role="status">
          <b
            >${toSend.length ? strings.pickedCount(toSend.length) : left ? (sent.length ? strings.sentCount(sent.length, of) : strings.nothing) : strings.allSent(of)}</b
          >
          <span
            >${/* the notice above the boxes may be out of sight */ replaced ?? (toSend.length || (sent.length && left) ? (left ? staying : strings.canChange) : left ? strings.howToSend : strings.canChangeSent)}</span
          >
        </p>
        ${
          toSend.length || left
            ? html`<button
                class="answer send"
                data-aimed="send"
                data-sends
                disabled=${!toSend.length || replaced !== null || resting}
                onClick=${send}
              >
                ${toSend.length ? strings.send(toSend.length, toSend.length + left) : strings.sendNone}
              </button>`
            : null
        }
      </div>`

  return html`<div
    class="several"
    ref=${root}
    onPointerDown=${() => (pointer.current = true)}
    onClickCapture=${(event: MouseEvent) => {
      const to = boxOf(event)
      if (to !== null) goOn(to)
    }}
    onFocusIn=${(event: FocusEvent) => {
      const to = boxOf(event)
      if (!pointer.current && to !== null) goOn(to)
    }}
  >
    ${shared}${asks.map((_, index) => box(index))}
    ${detail.moreDecisions ? html`<p class="muted small">${t().panel.moreQuestions(detail.moreDecisions)}</p>` : null}
    ${bar}
  </div>`
}
