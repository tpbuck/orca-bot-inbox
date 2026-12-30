// The card's Merge buttons, one per linked pull request ready to merge (src/merge.ts), each with what it
// changes and its checks, and why another one can't be merged yet. A press only
// asks to confirm, in one line naming the base; the confirm alone asks the worker to merge, with the
// person's gh login. The card then says merged, or the error gh gave.
import { html } from '../vendor/preact.mjs'
import type { BotItem, LinkedPr, PrQuality } from '../protocol'
import { prKey, type PrRef } from '../quality'
import { prRef, waitingPrs, type MergeablePr } from '../merge'
import { t } from '../i18n'
import { Icon } from './icon'

/** A merge from the card: waiting on the confirm, under way, done (with why its bot was not told), or refused with why. */
export type MergeState = 'confirming' | 'merging' | { merged: true; note: string | null } | { error: string }

/** A pull request this card asked about merging, and where that stands. */
export type MergeEntry = {
  pr: MergeablePr
  state: MergeState
  /** What the item asked then, by the board and by its card: a merge made is not said of what it asks next. */
  asks: readonly (string | null)[]
}

/** A step of a merge from the card: the press that asks to confirm, the confirm, or taking the ask back. */
export type MergeStep = 'ask' | 'confirm' | 'cancel'

/**
 * What a step makes of the card's merge: null clears it; undefined leaves it as it is and sends nothing.
 * Only a confirm while the card asks to confirm turns to merging, the one state that sends the merge.
 */
export function nextMerge(now: MergeState | undefined, step: MergeStep): MergeState | null | undefined {
  if (step === 'ask') return now === 'merging' ? undefined : 'confirming'
  if (step === 'cancel') return now === 'confirming' ? null : undefined
  return now === 'confirming' ? 'merging' : undefined
}

/**
 * Asks the worker to merge the item's pull request, once confirmed, and reads what came of it.
 * `answered` when the merge was the answer to what the item asks.
 */
export async function requestMerge(
  request: (input: {
    number: number
    bot: string
    repo: string
    pr: number
  }) => Promise<
    { merged: true; told: boolean; answered: boolean; reason?: string } | { merged: false; reason: string }
  >,
  item: Pick<BotItem, 'number' | 'bot'>,
  pr: MergeablePr
): Promise<{ state: Exclude<MergeState, 'confirming' | 'merging'>; answered: boolean }> {
  try {
    const answer = await request({ number: item.number, bot: item.bot, repo: pr.repo, pr: pr.number })
    if (!answer.merged) return { state: { error: answer.reason }, answered: false }
    const note = answer.told ? null : t().merge.notTold(item.bot, answer.reason ?? '')
    return { state: { merged: true, note }, answered: answer.answered }
  } catch (failure) {
    return { state: { error: failure instanceof Error ? failure.message : String(failure) }, answered: false }
  }
}

export function MergeButtons({
  ready,
  merges,
  merged = [],
  onAsk,
  onConfirm,
  onCancel
}: {
  /** The item's pull requests ready to merge now. */
  ready: readonly MergeablePr[]
  /** The merges this card asked about; one no longer ready still says merged, merging, or why it failed. */
  merges: readonly MergeEntry[]
  /** The pull requests merged from this panel for what the item asks now, as the worker keeps them. */
  merged?: readonly string[]
  onAsk: (pr: MergeablePr) => void
  onConfirm: (pr: MergeablePr) => void
  onCancel: (pr: MergeablePr) => void
}) {
  const strings = t().merge
  const stateOf = (pr: PrRef) => merges.find((entry) => prKey(entry.pr) === prKey(pr))?.state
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
      if (state === 'confirming')
        return html`<p class="merge-line merge-confirm">
          <span
            >${strings.confirm(ref, pr.base)}${pr.title ? html`<span class="merge-what">${pr.title}</span>` : null}</span
          >
          <button class="merge-button" onClick=${() => onConfirm(pr)}>${strings.yes}</button>
          <button class="link" onClick=${() => onCancel(pr)}>${strings.cancel}</button>
        </p>`
      if (state === 'merging') return html`<p class="merge-line muted" aria-busy="true">${strings.merging(ref)}</p>`
      if (state && 'merged' in state)
        return html`<p class="merge-line merge-done" role="status">
          ${strings.merged(ref)}${state.note ? html` <span class="merge-note">${state.note}</span>` : null}
        </p>`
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
            ? html`<button class="merge-button" title=${strings.tip(ref, pr.base)} onClick=${() => onAsk(pr)}>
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

/** Why the item's other open pull requests have no button, a line each, in its place. */
export function NotReadyLines({ prs, quality }: { prs: readonly LinkedPr[]; quality: readonly PrQuality[] }) {
  const waiting = waitingPrs(prs, quality)
  if (!waiting.length) return null
  return html`<ul class="not-ready">
    ${waiting.map(
      ({ pr, why }) =>
        html`<li key=${prKey(pr)} aria-busy=${why === 'checking' ? 'true' : undefined}>
          <${Icon} name=${why === 'checking' ? 'refresh' : 'blocked'} size=${13} /><span
            >${prRef(pr)} · ${t().merge.notReady[why]}</span
          >
        </li>`
    )}
  </ul>`
}
