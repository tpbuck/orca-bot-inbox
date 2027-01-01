// Which of an item's pull requests are ready to merge, by the one rule everything goes by (`readyPrs`): its bot
// asks the person something now, that question says so of this very pull request (src/ready-lines.ts), it has had no
// new commit since (src/asked-commits.ts), and GitHub agrees: open, not a draft, no conflict with its base, every check passed or skipped, no quality run under way, and no
// review asking for changes. The worker asks its bot and GitHub again by the same rule before it merges, so a button
// drawn from an older read never merges what is not ready.
import { t } from './i18n.ts'
import type { BotItem, LinkedPr, PrQuality, SeenPr } from './protocol'
import { asksForYou } from './items.ts'
import { prKey, type PrRef } from './quality.ts'

/**
 * Why a pull request is not ready to merge: `checking` while it is read or GitHub still works it out, `unread`
 * when what the rule needs could not be read, `cancelled` when checks were and none failed, `commits` when it has
 * new ones since its bot called it ready, `unsure` when it can't be known whether it has.
 */
export type NotReady =
  | 'checking'
  | 'draft'
  | 'commits'
  | 'conflict'
  | 'unknown'
  | 'checks'
  | 'cancelled'
  | 'running'
  | 'changes'
  | 'unread'
  | 'unsure'

/** Why GitHub, as last read, does not find the pull request ready to merge, or null when it does. */
export function notReady(quality: PrQuality): NotReady | null {
  if (quality.state === 'draft') return 'draft'
  if (quality.state === 'reading' || quality.checking) return 'checking'
  if (quality.newCommits) return 'commits'
  if (quality.unsure) return 'unsure'
  if (!quality.checks || !quality.merge?.head) return 'unread'
  if (quality.merge.mergeable === 'CONFLICTING') return 'conflict'
  if (quality.merge.mergeable !== 'MERGEABLE') return 'unknown'
  const open = quality.checks.filter((check) => check.state !== 'pass' && check.state !== 'skipped')
  if (open.some((check) => check.state === 'fail')) return 'checks'
  if (open.some((check) => check.state === 'cancelled')) return 'cancelled'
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

/** Those of the pull requests that GitHub finds ready to merge, in their order: one part of the rule. */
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

type Asking = Pick<BotItem, 'status' | 'prs' | 'saidReady' | 'merged' | 'readyFor' | 'part'>

const isIn = (refs: readonly string[], pr: PrRef) => refs.some((ref) => ref.toLowerCase() === prKey(pr))
/** The item's pull requests that the question it asked last calls ready. */
export const calledReadyPrs = (item: Pick<BotItem, 'prs' | 'saidReady'>): LinkedPr[] =>
  item.prs.filter((pr) => isIn(item.saidReady, pr))

const toMerge = (item: Asking): LinkedPr[] =>
  asksForYou(item) ? calledReadyPrs(item).filter((pr) => !isIn(item.merged, pr)) : []

/**
 * Why the bot's word on the pull request holds no more once some of its several questions are answered: the one it
 * is about is `answered`, or it is `unclear` which that is; null while it holds.
 */
function wordOver({ part, readyFor }: Asking, pr: PrRef): 'answered' | 'unclear' | null {
  if (!part) return null
  const about = readyFor[prKey(pr)]
  if (about === undefined) return 'unclear'
  return part.open.includes(about) ? null : 'answered'
}

/**
 * The pull requests the item's bot says can be merged, in the question it asks the person now, less those merged
 * from the panel since: none once the person answered that question, or while the item waits on something else.
 */
export const saidReadyPrs = (item: Asking): LinkedPr[] => toMerge(item).filter((pr) => wordOver(item, pr) === null)
/** Whether the bot's word on this pull request is over since the person answered. */
export const isWordOver = (item: Asking, pr: PrRef): boolean =>
  isIn(toMerge(item).map(prRef), pr) && !isIn(saidReadyPrs(item).map(prRef), pr)

/** The item's pull requests ready to merge: the one rule every label, count, filter and button goes by. */
export const readyPrs = (item: Asking, qualities: readonly PrQuality[] = []): MergeablePr[] =>
  mergeablePrs(saidReadyPrs(item), qualities)

/** The pull requests the item's bot says can be merged and GitHub does not find ready, or that are over, with why. */
export function waitingPrs(
  item: Asking,
  qualities: readonly PrQuality[]
): { pr: LinkedPr; why: NotReady | 'merged' | 'closed' | 'answered' | 'unclear' }[] {
  return toMerge(item).flatMap((pr): ReturnType<typeof waitingPrs> => {
    if (pr.state === 'merged' || pr.state === 'closed') return [{ pr, why: pr.state }]
    const quality = qualities.find((one) => prKey(one) === prKey(pr))
    const why = wordOver(item, pr) ?? (quality ? notReady(quality) : 'checking')
    return why ? [{ pr, why }] : []
  })
}

/**
 * What keeps the number of items ready to merge from being known: how many more may be, `checking` while a pull
 * request its bot calls ready is read, `unread` when it could not be; and bots that may have called others ready since,
 * `reading` while some are read for the first time since the start, `away` when some can't be. What is not so is left out.
 */
export type Unsettled = { checking?: number; unread?: number; reading?: true; away?: true }

/** What is not known of that number, in words; `more` when some are known. */
export function unsettledWords({ checking, unread, reading, away }: Unsettled, more: boolean): string {
  const strings = t().merge.count
  const parts = [
    checking ? strings.checking(checking, more) : null,
    unread ? strings.unread(unread) : null,
    reading ? strings.reading : null,
    away ? strings.away : null
  ]
  return parts.filter((part) => part !== null).join(', ')
}

/** How many items are ready to merge, in words that never give a number not known yet as 0. */
export function readyCount(count: number, unsettled: Unsettled): string {
  const words = unsettledWords(unsettled, count > 0)
  return [count || !words ? String(count) : null, words || null].filter((part) => part !== null).join(', ')
}

/** The same in a sign or two, for where the number has little room: "2…" while more may come, "2?" when it can't be told. */
export function readyMark(count: number, { checking, unread, reading, away }: Unsettled): string {
  const sign = checking || reading ? '…' : unread || away ? '?' : ''
  return `${count || !sign ? count : ''}${sign}`
}
/** The longest mark of any number likely: what holds a mark keeps this room, so that nothing beside it ever moves. */
export const MARK_ROOM = '88…'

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
export function onlyAbout(question: string, prs: readonly PrRef[]): boolean {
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
