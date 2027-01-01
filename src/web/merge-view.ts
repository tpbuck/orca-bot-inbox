// The card's Merge buttons, one per linked pull request ready to merge (src/merge.ts), each with what it
// changes and its checks, and why another one can't be merged yet. A press only
// asks to confirm, in one line naming the base; the confirm alone asks the worker to merge, with the
// person's gh login, for the commit and base the press was made on: when either changes, the confirm
// closes and says why. The card then says merged, or the error gh gave.
import { html } from '../vendor/preact.mjs'
import type { BotItem, ItemDetail, MergeOutcome, MergeRequest, PrQuality } from '../protocol'
import { plainText } from '../detail'
import { prKey, type PrRef } from '../quality'
import { changedSince, mergeAnswer, prRef, readyPrs, waitingPrs, type MergeablePr, type NotReady } from '../merge'
import { t } from '../i18n'
import { Icon } from './icon'

/**
 * A merge from the card: waiting on the confirm, under way, done (with why its bot was not told), refused
 * with why, or not made because the pull request `changed` since the press, with what changed.
 */
export type MergeState =
  'confirming' | 'merging' | { merged: true; note: string | null } | { error: string } | { changed: string }

/** A pull request this card asked about merging, and where that stands. */
export type MergeEntry = {
  /** As it was when its button was pressed: what the confirm names and sends. */
  pr: MergeablePr
  state: MergeState
  /**
   * What the item asked when its button was pressed, by the board and, last, by its card, whose question the merge
   * names: a merge is neither made for, nor said of, what it asks next.
   */
  asks: readonly (string | null)[]
}

/** Whether one of the card's merges is under way. */
export const isMerging = (entries: readonly MergeEntry[]) => entries.some((entry) => entry.state === 'merging')

/** The one sentence a bot asks a merge by when its card needs no more words: no other is taken for it. */
const ONLY_MERGE = 'merge this pull request?'

/**
 * Whether the card asks for the merge its button makes and for nothing else, by the word of its bot: `ONLY_MERGE` as its
 * one question, which that merge answers, nothing under "Your decision" but the scope and the line that calls one pull
 * request ready, and the button for that one there, not under way, made or called off.
 */
export function asksOnlyToMerge(
  item: BotItem,
  { questionId, decisions, brief }: Pick<ItemDetail, 'questionId' | 'decisions' | 'brief'>,
  quality: readonly PrQuality[],
  merges: readonly MergeEntry[]
): boolean {
  const [ready, ...others] = readyPrs(item, quality)
  return (
    questionId === item.questionId &&
    decisions.length === 1 &&
    decisions[0]!.question.trim().toLowerCase() === ONLY_MERGE &&
    !!brief?.saysNothing &&
    item.saidReady.length === 1 &&
    !!ready &&
    !others.length &&
    isAnsweredBy(ready, item, decisions) &&
    merges.every(({ state }) => state === 'confirming' || (typeof state === 'object' && 'error' in state))
  )
}

/** Whether the merge of `pr` answers what is asked, as the worker finds once it is made; a state nobody knows is open. */
const isAnsweredBy = (pr: PrRef, item: BotItem, decisions: ItemDetail['decisions']): boolean =>
  mergeAnswer(
    decisions.map(({ question, replies, several }) => ({
      several,
      question: plainText(question),
      replies: replies.map(({ label }) => plainText(label))
    })),
    item.prs.map((one) => {
      const isMerged = prKey(one) === prKey(pr) || one.state === 'merged' || item.merged.includes(prKey(one))
      return {
        repo: one.repo,
        number: one.number,
        state: isMerged ? 'merged' : one.state === 'closed' ? 'closed' : 'open'
      }
    })
  ) !== null

/** A step of a merge from the card: the press that asks to confirm, the confirm, taking the ask back, or looking again at what changed. */
export type MergeStep = 'ask' | 'confirm' | 'cancel' | 'look'

/**
 * What a step makes of the card's merge: null clears it; undefined leaves it as it is and sends nothing.
 * Only a confirm while the card asks to confirm turns to merging, the one state that sends the merge.
 */
export function nextMerge(now: MergeState | undefined, step: MergeStep): MergeState | null | undefined {
  const changed = typeof now === 'object' && 'changed' in now
  if (step === 'look') return changed ? null : undefined
  if (step === 'ask') return now === 'merging' || changed ? undefined : 'confirming'
  if (step === 'cancel') return now === 'confirming' ? null : undefined
  return now === 'confirming' ? 'merging' : undefined
}

/**
 * A card's merges, by pull request, once its pull requests were read again: an open confirm closes, and
 * says why, when the last commit or the base is no longer the one it was pressed for. It also closes
 * when the pull request is no longer one of the card's `ready` ones, as the card then says, and when the item asks
 * another question, by the board or by its card (`asking`): the press was made on the one before.
 */
export function closeConfirms(
  entries: Record<string, MergeEntry>,
  qualities: readonly PrQuality[],
  ready: readonly MergeablePr[],
  asking: MergeEntry['asks']
): Record<string, MergeEntry> {
  const closed = Object.entries(entries).flatMap(([key, entry]): [string, MergeEntry | null][] => {
    if (entry.state !== 'confirming') return []
    if (!asking.every((question) => entry.asks.includes(question))) return [[key, null]]
    const now = qualities.find((one) => prKey(one) === prKey(entry.pr))
    const changed = now?.merge && changedSince(entry.pr, now.merge)
    if (changed) return [[key, { ...entry, state: { changed } }]]
    return ready.some((one) => prKey(one) === prKey(entry.pr)) ? [] : [[key, null]]
  })
  if (!closed.length) return entries
  const next: Record<string, MergeEntry | null> = { ...entries, ...Object.fromEntries(closed) }
  return Object.fromEntries(Object.entries(next).filter((one): one is [string, MergeEntry] => one[1] !== null))
}

/**
 * Asks the worker to merge the item's pull request, once confirmed on the question `asked`, and reads what came of it.
 * `answered` when the merge was the answer to what the item asks.
 */
export async function requestMerge(
  request: (input: MergeRequest) => Promise<MergeOutcome>,
  item: Pick<BotItem, 'number' | 'bot' | 'server'>,
  pr: MergeablePr,
  asked: string | null
): Promise<{ state: Exclude<MergeState, 'confirming' | 'merging'>; answered: boolean }> {
  try {
    const { repo, number, head, base } = pr
    const answer = await request({
      number: item.number,
      bot: item.bot,
      server: item.server,
      asked,
      repo,
      pr: number,
      head,
      base
    })
    if (!answer.merged)
      return { state: answer.changed ? { changed: answer.reason } : { error: answer.reason }, answered: false }
    const note = answer.told ? null : t().merge.notTold(item.bot, answer.reason ?? '')
    return { state: { merged: true, note }, answered: answer.answered }
  } catch (failure) {
    return { state: { error: failure instanceof Error ? failure.message : String(failure) }, answered: false }
  }
}

export function MergeButtons({
  title,
  ready,
  merges,
  merged = [],
  onAsk,
  onConfirm,
  onCancel,
  onLook
}: {
  /** The item's, which the confirm names where that of the pull request is not known. */
  title: string
  /** The item's pull requests ready to merge now. */
  ready: readonly MergeablePr[]
  /** The merges this card asked about; one no longer ready still says merged, merging, or why it failed. */
  merges: readonly MergeEntry[]
  /** The pull requests merged from this panel for what the item asks now, as the worker keeps them. */
  merged?: readonly string[]
  onAsk: (pr: MergeablePr) => void
  onConfirm: (pr: MergeablePr) => void
  onCancel: (pr: MergeablePr) => void
  /** Reads again a pull request that changed since its button was pressed. */
  onLook: (pr: MergeablePr) => void
}) {
  const strings = t().merge
  const entryOf = (pr: PrRef) => merges.find((entry) => prKey(entry.pr) === prKey(pr))
  const stateOf = (pr: PrRef) => entryOf(pr)?.state
  const readyKeys = new Set(ready.map(prKey))
  // the worker knows what was merged even when its answer to the press was lost
  const known = new Set(merged.map((ref) => ref.toLowerCase()))
  // a confirm or a retry is only offered while the pull request is ready; what happened stays said
  const shown = [
    ...ready,
    ...merges
      .filter((entry) => !readyKeys.has(prKey(entry.pr)) && entry.state !== 'confirming')
      .map((entry) => entry.pr)
  ].filter((pr) => {
    const state = stateOf(pr)
    return !known.has(prRef(pr).toLowerCase()) || (typeof state === 'object' && 'merged' in state)
  })
  const said = new Set(shown.map((pr) => prRef(pr).toLowerCase()))
  const kept = merged.filter((ref) => !said.has(ref.toLowerCase()))
  if (!shown.length && !kept.length) return null
  return html`<section class="merge" aria-label=${strings.section}>
    ${kept.map((ref) => html`<p class="merge-line merge-done">${strings.merged(ref)}</p>`)}
    ${shown.map((pr) => {
      const ref = prRef(pr)
      const state = stateOf(pr)
      const isReady = readyKeys.has(prKey(pr))
      /** What a press does to it, as it is now (at-hand.ts). */
      const step = (does: MergeStep, { head, base } = pr) => `${does} ${ref} ${head} ${base}`
      if (state === 'confirming') {
        const seen = entryOf(pr)!.pr
        return html`<p class="merge-line merge-confirm">
          <span>${strings.confirm(ref, seen.base)}<span class="merge-what">${pr.title || title}</span></span>
          <button class="merge-button" data-aimed=${step('confirm', seen)} onClick=${() => onConfirm(seen)}>
            ${strings.yes}
          </button>
          <button class="link" data-aimed=${step('cancel', seen)} onClick=${() => onCancel(seen)}>
            ${strings.cancel}
          </button>
        </p>`
      }
      if (state === 'merging') return html`<p class="merge-line muted" aria-busy="true">${strings.merging(ref)}</p>`
      if (state && 'merged' in state)
        return html`<p class="merge-line merge-done" role="status">
          ${strings.merged(ref)}${state.note ? html` <span class="merge-note">${state.note}</span>` : null}
        </p>`
      if (state && 'changed' in state)
        return html`<div class="merge-line merge-changed">
          <p class="merge-error" role="alert">
            ${strings.changed.since(ref)} ${state.changed} ${strings.changed.nothing}
          </p>
          <button class="small-button" data-aimed=${step('look')} onClick=${() => onLook(pr)}>
            ${strings.changed.look}
          </button>
        </div>`
      return html`<div class="merge-line">
        ${
          state
            ? html`<p class="merge-error" role="alert">
                ${strings.failed(ref)} <span title=${state.error}>${state.error}</span>
              </p>`
            : null
        }
        ${
          isReady
            ? html`<button
                  class="merge-button"
                  data-aimed=${step('ask')}
                  title=${strings.tip(ref, pr.base)}
                  onClick=${() => onAsk(pr)}
                >
                  <${Icon} name="prMerged" size=${14} />${strings.button(ref)}</button
                ><span class="merge-facts"
                  >${pr.title ? html`<span class="merge-title">${pr.title}</span>` : null}<span class="muted"
                    >${pr.passed ? html`<${Icon} name="check" size=${12} />` : null}${(pr.passed ? t().turn.checksPassed : t().turn.noChecks)(pr.base)}</span
                  ></span
                >`
            : null
        }
      </div>`
    })}
  </section>`
}

/**
 * Why a pull request its bot says can be merged has no button, a line each, in its place; those of `merges` say more.
 * `uncounted`: those its bot says so of on a line that does not count.
 */
export function NotReadyLines({
  item,
  quality,
  merges,
  uncounted
}: {
  item: BotItem
  quality: readonly PrQuality[]
  merges: readonly MergeEntry[]
  uncounted: ItemDetail['uncounted']
}) {
  const waiting = waitingPrs(item, quality).filter(
    ({ pr }) => !merges.some((entry) => entry.state !== 'confirming' && prKey(entry.pr) === prKey(pr))
  )
  if (!waiting.length && !uncounted.length) return null
  const strings = t().merge
  const reason = (why: (typeof waiting)[number]['why']) => {
    const { over, notReady } = strings
    return why in over ? over[why as keyof typeof over] : notReady[why as NotReady]
  }
  return html`<ul class="not-ready">
    ${waiting.map(
      ({ pr, why }) =>
        html`<li key=${prKey(pr)} aria-busy=${why === 'checking' ? 'true' : undefined}>
          <${Icon} name=${why === 'checking' ? 'refresh' : 'blocked'} size=${13} /><span
            >${prRef(pr)} · ${reason(why)}</span
          >
        </li>`
    )}
    ${uncounted.map(
      ({ number, why }) =>
        html`<li key=${`line ${number}`}>
          <${Icon} name="blocked" size=${13} /><span>#${number} · ${strings.uncounted[why]}</span>
        </li>`
    )}
  </ul>`
}
