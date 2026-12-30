// Which of an item's pull requests the card offers to merge: open, not a draft, no conflict with its
// base, every check passed or skipped, no quality run under way, and no review asking for changes. The worker asks GitHub again
// by the same rule before it merges, so a button drawn from an older read never merges what is not ready.
import { t } from './i18n.ts'
import type { BotItem, LinkedPr, PrQuality, SeenPr } from './protocol'
import { prKey, type PrRef } from './quality.ts'

/**
 * Why a pull request is not ready to merge: `checking` while it is read or GitHub still works it out, `unread`
 * when what the rule needs could not be read.
 */
export type NotReady = 'checking' | 'draft' | 'conflict' | 'unknown' | 'checks' | 'running' | 'changes' | 'unread'

/** Why the pull request's last read is not ready to merge, or null when it is. */
export function notReady(quality: PrQuality): NotReady | null {
  if (quality.state === 'draft') return 'draft'
  if (quality.state === 'reading' || quality.checking) return 'checking'
  if (!quality.checks || !quality.merge?.head) return 'unread'
  if (quality.merge.mergeable === 'CONFLICTING') return 'conflict'
  if (quality.merge.mergeable !== 'MERGEABLE') return 'unknown'
  const open = quality.checks.filter((check) => check.state !== 'pass' && check.state !== 'skipped')
  if (open.some((check) => check.state !== 'running')) return 'checks'
  // a quality run just started may not be listed among the checks yet
  if (open.length || quality.state === 'running') return 'running'
  if (quality.merge.changesRequested) return 'changes'
  return null
}

/** What changed in a pull request since the person saw it, as the card says it; null when its commit and base are the same. */
export function changedSince(seen: SeenPr, now: SeenPr): string | null {
  const strings = t().merge.changed
  const changes = [
    ...(now.head === seen.head ? [] : [strings.commits]),
    ...(now.base === seen.base ? [] : [strings.base(seen.base, now.base)])
  ]
  return changes.join(' ') || null
}

/** A pull request the card offers to merge, with the commit and base it stands at: the ones its confirm sends. */
export type MergeablePr = Pick<LinkedPr, 'repo' | 'number' | 'url' | 'title'> &
  SeenPr & {
    /** Checks ran on it, and passed; false when it lists none. */
    passed: boolean
  }

const isOver = (pr: LinkedPr) => pr.state === 'merged' || pr.state === 'closed'

/** The item's linked pull requests ready to merge, in the item's order. */
export function mergeablePrs(prs: readonly LinkedPr[], qualities: readonly PrQuality[]): MergeablePr[] {
  return prs.flatMap((pr) => {
    // GitHub's last word decides, not what Orca saw, which may be missing or old; but merged is merged
    if (isOver(pr)) return []
    const quality = qualities.find((one) => prKey(one) === prKey(pr))
    if (!quality?.merge || notReady(quality) !== null) return []
    const { repo, number, url, title } = pr
    const { base, head } = quality.merge
    return [{ repo, number, url, title, base, head, passed: (quality.checks ?? []).length > 0 }]
  })
}

/** The item's open pull requests with no merge to offer, with why. */
export function waitingPrs(
  prs: readonly LinkedPr[],
  qualities: readonly PrQuality[]
): { pr: LinkedPr; why: NotReady }[] {
  return prs.flatMap((pr) => {
    const quality = qualities.find((one) => prKey(one) === prKey(pr))
    const why = quality && !isOver(pr) ? notReady(quality) : null
    return why ? [{ pr, why }] : []
  })
}

/** The item's pull requests still to merge from the panel: ready, and not merged there a moment ago. */
export function readyPrs(item: Pick<BotItem, 'prs' | 'merged'>, qualities: readonly PrQuality[] = []): MergeablePr[] {
  const merged = new Set(item.merged.map((ref) => ref.toLowerCase()))
  return mergeablePrs(item.prs, qualities).filter((pr) => !merged.has(prRef(pr).toLowerCase()))
}

/** A pull request as people and `gh` name it: `owner/repo#12`. */
export const prRef = (pr: PrRef) => `${pr.repo}#${pr.number}`

/** A reply that says the merge is made, or asks for it, and nothing else: "Yes, I merged it", "Merge it". */
const SAYS_MERGED =
  /^(?:(?:yes|oui)[,.!]?\s+)?(?:i(?:['’]ve| have)?(?: just)? merged(?: (?:it|this|them|both|all))?|merge(?: (?:it|this|them|both|all))?(?: now)?|je (?:l['’]ai|les ai) fusionnée?s?|병합했습니다)[.!]?$/i
const SAYS_SEVERAL = /\b(?:them|both|all|les)\b/i
/** "Merge it" asks for a merge, of anything; "I merged it" says one was made. */
const ASKS_TO_MERGE = /^(?:(?:yes|oui)[,.!]?\s+)?merge\b/i
const SPEAKS_OF_A_PR = /#\d|\/pull\/\d|\bpull requests?\b|\bPRs?\b/i
/** A pull request written with its repo or address: `owner/repo#12`, `…/pull/12`. */
const REFERENCE = /(?<repo>[^\s"“«(]*?)(?:#|\/pull\/)(?<number>\d+)/g
/** What a question calls a pull request, up to the number after it: "PR 12", "pull request no. 12", "GH-12", "this one". */
const NOUN =
  /(?:\b(?:pull requests?|merge requests?|PRs?|MRs?|GH|branch(?:e|es)?|ones?)\b|풀 리퀘스트|브랜치)(?:[\s-]*(?:#|no\.?|n°|number|numéro)?\s*(?=\d))?/gi
/** Said of more than one. */
const SEVERAL = /\b(?:pull requests|merge requests|PRs|MRs|branches|ones|both|all|them)\b/i
/** The words of a question that only asks whether it is in: any other word may name something else, "the docs change". */
const NAMES_NOTHING = new Set(
  `the this that these those your my our a an all both it its them they you i we to in on of with and or if so
  is are was were be been do does did done have has had can could may should shall will want
  ready go goes going live out now yet still already please ok okay open linked
  merge merged merging approve approved review reviewed see
  small little fix fixes change changes update updates part parts work
  le la les l un une de du des ce cet cette ces ta ton tes ma mon mes tu je il elle elles as-tu est-elle sont-elles
  sur dans en ligne et ou si est sont prête prêt prêtes prêts à déjà maintenant
  fusionner fusionné fusionnée fusionnés fusionnées petit petits petite petites correctif correctifs changement changements
  이 그 해당 을 를 은 는 가 병합했나요 병합할까요 병합해도 될까요`.split(/\s+/)
)

/**
 * Whether the question can only be about these pull requests: it names them by number, or speaks of
 * none in particular ("the pull request", "the small fixes"). Any other number, and any word that may
 * name something, leaves it open: asked once more is better than answered for something else.
 */
function onlyAbout(question: string, prs: readonly PrRef[]): boolean {
  if (prs.length < 2 && SEVERAL.test(question)) return false
  // in Korean a particle is written against the number it follows
  const named = question.replace(NOUN, ' ').replace(/(\d)(?=[가-힣])/g, '$1 ')
  const isRepo = (word: string, { repo }: PrRef) => {
    const [is, slug] = [word.toLowerCase(), repo.toLowerCase()]
    return is === slug || is === slug.split('/')[1] || is.endsWith(`/${slug}`)
  }
  const isOneOf = (repo: string, number: string) =>
    prs.some((pr) => pr.number === Number(number) && (!repo || isRepo(repo, pr)))
  if (![...named.matchAll(REFERENCE)].every(({ groups }) => isOneOf(groups!.repo!, groups!.number!))) return false
  const words = named.replace(REFERENCE, ' ').match(/[\p{L}\p{N}](?:[\p{L}\p{N}'’_./-]*[\p{L}\p{N}])?/gu) ?? []
  return words.every(
    (word) => NAMES_NOTHING.has(word.toLowerCase()) || isOneOf('', word) || prs.some((pr) => isRepo(word, pr))
  )
}

export const saysMerged = (reply: string): boolean => SAYS_MERGED.test(reply.trim())

/** Where a pull request linked to an item stands once one was merged; `open` also when nobody knows. */
export type Settled = 'merged' | 'closed' | 'open'

/**
 * The reply a merge gives to what the item asks, or null when it can't be sure: the item asks one
 * question, one of its replies says the merge is made and nothing more, no pull request the item links
 * is left to merge, and the question can't be about another one (`onlyAbout`). A reply that speaks of several needs several
 * merged, and one that asks to merge needs a question about a pull request.
 */
export function mergeAnswer(
  asks: readonly { question: string; replies: readonly string[] }[],
  prs: readonly (PrRef & { state: Settled })[]
): { question: string; reply: string } | null {
  const [ask] = asks
  if (!ask || asks.length > 1 || prs.some((pr) => pr.state === 'open')) return null
  const [reply, ...others] = ask.replies.filter(saysMerged)
  if (!reply || others.length) return null
  const merged = prs.filter((pr) => pr.state === 'merged')
  if (SAYS_SEVERAL.test(reply) && merged.length < Math.max(2, prs.length)) return null
  if (ASKS_TO_MERGE.test(reply) && !SPEAKS_OF_A_PR.test(ask.question)) return null
  if (!onlyAbout(ask.question, merged)) return null
  return { question: ask.question, reply }
}
