// The factory's checks on an item's pull requests: each check GitHub runs, by name when the worker
// read them, else as Orca last saw them, with what the pull request does to the code health counts
// (src/quality.ts). Only a failed check or a count made worse is loud: on the card, on the row's one
// marker, and rolled up on the item's request.
import type { BotItem, LinkedPr, PrCheck, PrQuality } from './protocol'
import { count, metricName } from './codehealth.ts'
import { prKey, qualityLines, type QualityLineView } from './quality.ts'
import { t } from './i18n.ts'

/** A part of a checks line, loud when a check failed. */
export type CheckPart = { text: string; warn: boolean }

/** An open pull request in the card's Factory checks section: its checks, and its quality when it was read. */
export type FactoryPr = Pick<LinkedPr, 'repo' | 'number' | 'url' | 'title'> & {
  checks: CheckPart[]
  quality: QualityLineView | null
}

const stillOpen = (pr: LinkedPr) => pr.state !== 'merged' && pr.state !== 'closed'
const qualityOf = (pr: LinkedPr, qualities: readonly PrQuality[]) =>
  qualities.find((quality) => prKey(quality) === prKey(pr))

/** The named checks: what failed by name, what runs by name while nothing failed, then how many passed, skipped, were cancelled. */
function namedParts(checks: readonly PrCheck[]): CheckPart[] {
  const strings = t().factory
  if (!checks.length) return [{ text: strings.none, warn: false }]
  const of = (state: PrCheck['state']) => checks.filter((check) => check.state === state).map((check) => check.name)
  const failed = of('fail')
  const running = of('running')
  return [
    ...(failed.length ? [{ text: strings.failed(failed.length, failed.join(', ')), warn: true }] : []),
    ...(running.length
      ? [{ text: strings.running(running.length, failed.length ? null : running.join(', ')), warn: false }]
      : []),
    ...(['pass', 'skipped', 'cancelled'] as const).flatMap((state) => {
      const found = of(state).length
      return found ? [{ text: strings.counted[state](found), warn: false }] : []
    })
  ]
}

/** What Orca last saw of a pull request's checks, when the worker does not read them by name. */
function orcaParts(pr: LinkedPr): CheckPart[] {
  const strings = t().factory
  if (pr.checks === null) return [{ text: strings.notRead, warn: false }]
  return [{ text: strings.orca[pr.checks], warn: pr.checks === 'failure' }]
}

/** Each open pull request of the card, its checks and its quality; the ones with something loud first. */
export function factoryPrs(prs: readonly LinkedPr[], qualities: readonly PrQuality[]): FactoryPr[] {
  const shown = prs.filter(stillOpen).map((pr) => {
    const quality = qualityOf(pr, qualities)
    return {
      repo: pr.repo,
      number: pr.number,
      url: pr.url,
      title: pr.title,
      checks: quality?.checks ? namedParts(quality.checks) : orcaParts(pr),
      quality: quality && !quality.mergeOnly ? qualityLines([quality])[0]! : null
    }
  })
  const loud = (one: FactoryPr) =>
    one.checks.some((part) => part.warn) || Boolean(one.quality?.parts.some((part) => part.warn))
  return [...shown.filter(loud), ...shown.filter((one) => !loud(one))]
}

/** What one open pull request failed or made worse: failed checks by name, or only that some failed, and each count that rose. */
type PrProblems = {
  number: number
  url: string
  failed: string[]
  /** Orca saw failing checks the worker does not read by name. */
  failedUnnamed: boolean
  worse: { key: string; by: number }[]
}

function problemsOf(item: BotItem, qualities: readonly PrQuality[]): PrProblems[] {
  return item.prs.filter(stillOpen).flatMap((pr) => {
    const quality = qualityOf(pr, qualities)
    const failed = (quality?.checks ?? []).filter((check) => check.state === 'fail').map((check) => check.name)
    const failedUnnamed = !quality?.checks && pr.checks === 'failure'
    const worse =
      quality?.state === 'measured'
        ? quality.metrics
            .filter((metric) => metric.worse && metric.current !== null)
            .map((metric) => ({ key: metric.key, by: metric.current! - (metric.base ?? 0) }))
        : []
    return failed.length || failedUnnamed || worse.length
      ? [{ number: pr.number, url: pr.url, failed, failedUnnamed, worse }]
      : []
  })
}

/** "design errors up 6", in the count's plain name. */
const countUp = (key: string, by: number) => {
  const name = metricName(key)
  return `${name.charAt(0).toLowerCase()}${name.slice(1)} ${t().codeHealth.up(count(by))}`
}

function wordsOf(problems: PrProblems): string {
  const strings = t().factory
  return [
    ...(problems.failed.length ? [strings.checkFailed(problems.failed.length, problems.failed.join(', '))] : []),
    ...(problems.failedUnnamed ? [strings.checksFailed] : []),
    ...problems.worse.map((one) => countUp(one.key, one.by))
  ].join(', ')
}

/** The row's one marker: a check failed, else a count got worse; null when neither. */
export function factoryMarker(item: BotItem, qualities: readonly PrQuality[]): { label: string; title: string } | null {
  const problems = problemsOf(item, qualities)
  if (!problems.length) return null
  const failed = problems.some((one) => one.failed.length || one.failedUnnamed)
  return {
    label: failed ? t().factory.marker : t().quality.worse,
    title: problems.map((one) => t().factory.onPr(one.number, wordsOf(one))).join(' · ')
  }
}

/** A request's items' pull requests that failed a check or made a count worse: in words, then by item and pull request. */
export type FactoryWords = {
  summary: string[]
  items: { bot: string; number: number; title: string; prs: { number: number; url: string; words: string }[] }[]
}

export function factoryWords(entries: readonly { item: BotItem; qualities: readonly PrQuality[] }[]): FactoryWords {
  const strings = t().factory
  const found = entries.map((entry) => ({ item: entry.item, problems: problemsOf(entry.item, entry.qualities) }))
  const all = found.flatMap((entry) => entry.problems)
  const named = all.reduce((total, one) => total + one.failed.length, 0)
  const unnamed = all.some((one) => one.failedUnnamed)
  const worse = new Map<string, number>()
  for (const one of all) for (const rose of one.worse) worse.set(rose.key, (worse.get(rose.key) ?? 0) + rose.by)
  return {
    summary: [
      ...(unnamed ? [strings.checksFailed] : named ? [strings.countFailed(named)] : []),
      ...[...worse].map(([key, by]) => countUp(key, by))
    ],
    items: found
      .filter((entry) => entry.problems.length)
      .map(({ item, problems }) => ({
        bot: item.bot,
        number: item.number,
        title: item.title,
        prs: problems.map((one) => ({ number: one.number, url: one.url, words: wordsOf(one) }))
      }))
  }
}
