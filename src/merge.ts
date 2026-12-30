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
/** Where a question speaks of a pull request: `owner/repo#12`, an address, "PR 12", "the docs PR", "this one", "merge 12". */
const MENTION =
  /(?:\b(?:pull requests?|merge requests?|PRs?|MRs?|branch(?:e|es)?|ones?)\b|풀 리퀘스트|브랜치)(?:[\s-]*(?:#|no\.?|n°|number|numéro)?\s*(?<named>\d+))?|(?<repo>[^\s"“«(]*?)(?:#|\/pull\/)(?<number>\d+)|\b(?:merged?|fusionnée?s?|fusionner)\s+(?<bare>\d+)/gi
/** More than one, as a mention says it. */
const PLURAL = /^(?:pull requests|merge requests|PRs|MRs|branches|ones)/i
/** Words before a mention that do not say which pull request it is; any other word may ("the docs PR"). */
const TELLS_NOTHING = new Set(
  `the this that these those your my our a an all both open linked is are was were did do does has have can may should
  if in on of with and or merge merged merging approve review see for to le la les cette ces ta tes ma mes une de du
  sur dans et ou si fusionner fusionné fusionnée 이 그 해당`.split(/\s+/)
)
/** Words after a mention that say which one it is: "the pull request for the docs". */
const TELLS_WHICH =
  /^\s*(?:["“«(]|(?:for|about|on|in|of|with|from|titled|called|named|that|which|des?|du|pour|sur|dans|qui)\s+\S)/i

/** Words after a number that may say another repository's: "PR 12 of seed-api". */
const TELLS_WHOSE = /^\s*(?:in|of|from|de|du|dans)\s+\S/i

/**
 * Whether the question can only be about these pull requests: every one it speaks of is one of them, by
 * its number, or is not told apart from any other ("the pull request"). A question that speaks of none
 * is about them; one that describes a pull request ("the docs PR") may be about another.
 */
function onlyAbout(question: string, prs: readonly PrRef[]): boolean {
  const same = (one: string, other: string) => one.toLowerCase() === other.toLowerCase()
  const ends = (word: string, end: string) => word.toLowerCase().endsWith(end.toLowerCase())
  let rest = question
  const mentions = [...question.matchAll(MENTION)]
  const known = mentions.every((mention) => {
    const [text] = mention
    const { repo, number, named, bare } = mention.groups!
    rest = rest.replace(text, ' ')
    const numbered = number ?? named ?? bare
    const those = numbered === undefined ? prs : prs.filter((pr) => pr.number === Number(numbered))
    const isRepo = (word: string) =>
      those.some(({ repo: slug }) => same(slug, word) || same(slug.split('/')[1]!, word) || ends(word, `/${slug}`))
    if (!those.length || (repo && !isRepo(repo))) return false
    if (PLURAL.test(text) && prs.length < 2) return false
    const before = /([^\s"“«(]+)\s*$/.exec(question.slice(0, mention.index))?.[1]
    const apart = before === undefined || /[.,:;!?…)]$/.test(before) || TELLS_NOTHING.has(before.toLowerCase())
    if (!apart && !isRepo(before)) return false
    const after = question.slice(mention.index + text.length)
    return !(numbered === undefined ? TELLS_WHICH : TELLS_WHOSE).test(after)
  })
  // "PRs 42 and 43": beside a pull request, a number of its own may be one more
  const others = mentions.length ? [...rest.matchAll(/(?<![\w.])\d+/g)] : []
  return known && others.every(([number]) => prs.some((pr) => pr.number === Number(number)))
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
