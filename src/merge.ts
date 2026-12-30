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

/** One of the item's pull requests is neither ready nor known not to be: GitHub works it out, or its read failed. */
export const undecided = (item: Pick<BotItem, 'prs' | 'merged'>, qualities: readonly PrQuality[] = []) =>
  waitingPrs(item.prs, qualities).some(
    ({ pr, why }) => !item.merged.includes(prRef(pr)) && (why === 'checking' || why === 'unknown' || why === 'unread')
  )

/** A pull request as people and `gh` name it: `owner/repo#12`. */
export const prRef = (pr: PrRef) => `${pr.repo}#${pr.number}`

/** A reply that says the merge is made, or asks for it, and nothing else: "Yes, I merged it", "Merge it". */
const SAYS_MERGED =
  /^(?:(?:yes|oui)[,.!]?\s+)?(?:i(?:['’]ve| have)?(?: just)? merged(?: (?:it|this|them|both|all))?|merge(?: (?:it|this|them|both|all))?(?: now)?|je (?:l['’]ai|les ai) fusionnée?s?|병합했습니다)[.!]?$/i
const SAYS_SEVERAL = /\b(?:them|both|all|les)\b/i
/** "Merge it" asks for a merge, of anything; "I merged it" says one was made. */
const ASKS_TO_MERGE = /^(?:(?:yes|oui)[,.!]?\s+)?merge\b/i
const SPEAKS_OF_A_PR = /#\d|\/pull\/\d|\bpull requests?\b|\bPRs?\b/i
// The ways a question points at a pull request, each with its number and, when it says so, its repo.
/** What a pull request is called, up to its number: "PR 12", "pull request no. 12", "GH-12". */
const CALLED = String.raw`(?:\b(?:pull requests?|merge requests?|PRs?|MRs?|GH)|풀 리퀘스트)[\s-]*(?:#|no\.?|n°|number|numéro)?\s*`
/** A whole number, no part of a version: "1.3.1" holds none. */
const NUMBER = String.raw`(?<![\d.])\d+(?!\.?\d)`
/** What follows a number that stands for a pull request; "3 fixes", "3 upgrade" and "75%" count or version something. */
const ENDS = String.raw`(?=\s*(?:[^\s\p{L}\p{N}%]|$)|\s+(?:in|into|to|on|and|or|ready|merged|live|now|yet|already|first|dans|et|ou|déjà)(?!\p{L}))`
/** A word written as a repository's name is: "seed-api", "example/garden". */
const REPO = String.raw`(?<repo>[a-z\d.]+(?:[-_/]+[a-z\d.]+)+)`
const POINTERS = [
  // "#12", "seed-api#12", an address
  String.raw`(?:(?<repo>[\w./:-]*\w))?(?:#|/pull/)(?<number>\d+)`,
  String.raw`(?:(?<repo>[\w.-]+/[\w.-]+)\s+)?${CALLED}(?<number>${NUMBER})`,
  // "seed-api 12", "seed-api #12"
  String.raw`(?<![\w./-])${REPO}\s+#?(?<number>${NUMBER})${ENDS}`,
  // "PR 12 of seed-api"
  String.raw`(?<number>${NUMBER})\s+(?:of|in|from|de|du|dans)\s+${REPO}`,
  // "Did you merge 12?"
  String.raw`\b(?:merged?|fusionnée?s?|fusionner)\s+(?<number>${NUMBER})${ENDS}`,
  // "PRs 12 and 13", "PRs 12/13", "#12, 13 and 14": each number after the first
  String.raw`(?<=(?:#|${CALLED})\d+(?:\s*(?:[,&/+]|and|plus|et|or|ou)\s*#?\d+)*\s*(?:[,&/+]|and|plus|et|or|ou)\s*)(?<number>${NUMBER})${ENDS}`
].map((pointer) => new RegExp(pointer, 'giu'))
/** What stands before a "#" and is no repo: "PR#12". */
const NO_REPO = /^(?:prs?|mrs?|gh|requests?)$/i

/**
 * Whether every pull request the question points at, by its number or repo, is one of these. A question
 * that only describes one ("the docs change") is taken to be about them: the item links them, and one
 * of its replies says just that the merge is made.
 */
function onlyAbout(question: string, prs: readonly PrRef[]): boolean {
  const isRepo = (word: string, { repo }: PrRef) => {
    const [said, slug] = [word.toLowerCase(), repo.toLowerCase()]
    return said === slug || said === slug.split('/')[1] || said.endsWith(`/${slug}`)
  }
  return POINTERS.flatMap((pointer) => [...question.matchAll(pointer)]).every(({ groups }) => {
    const repo = groups!.repo && !NO_REPO.test(groups!.repo) ? groups!.repo : null
    return prs.some((pr) => pr.number === Number(groups!.number) && (!repo || isRepo(repo, pr)))
  })
}

export const saysMerged = (reply: string): boolean => SAYS_MERGED.test(reply.trim())

/** Where a pull request linked to an item stands once one was merged; `open` also when nobody knows. */
export type Settled = 'merged' | 'closed' | 'open'

/**
 * The reply a merge gives to what the item asks, or null when it can't be sure: the item asks one
 * question, which takes one answer, one of its replies says the merge is made and nothing more, no pull request the item links
 * is left to merge, and the question can't be about another one (`onlyAbout`). A reply that speaks of several needs several
 * merged, and one that asks to merge needs a question about a pull request.
 */
export function mergeAnswer(
  asks: readonly { question: string; replies: readonly string[]; several?: boolean }[],
  prs: readonly (PrRef & { state: Settled })[]
): { question: string; reply: string } | null {
  const [ask] = asks
  if (!ask || ask.several || asks.length > 1 || prs.some((pr) => pr.state === 'open')) return null
  const [reply, ...others] = ask.replies.filter(saysMerged)
  if (!reply || others.length) return null
  const merged = prs.filter((pr) => pr.state === 'merged')
  if (SAYS_SEVERAL.test(reply) && merged.length < Math.max(2, prs.length)) return null
  if (ASKS_TO_MERGE.test(reply) && !SPEAKS_OF_A_PR.test(ask.question)) return null
  if (!onlyAbout(ask.question, merged)) return null
  return { question: ask.question, reply }
}
