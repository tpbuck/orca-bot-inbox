// Merges a pull request with the person's own `gh` login, once they pressed Merge and confirmed it:
// the pull request is read again first and merged only if GitHub still finds it ready, at the head it
// found ready, the way its repo allows (squash first).
import { t } from '../i18n.ts'
import { notReady } from '../merge.ts'
import type { PrRef } from '../quality.ts'
import { checksOf, mergeFactsOf, viewPr } from './quality.ts'

type Gh = (args: string[]) => Promise<string>

/** The `gh pr merge` flag of each method, in the order one is picked: the first the repo allows. */
const METHODS = [
  ['squashMergeAllowed', '--squash'],
  ['mergeCommitAllowed', '--merge'],
  ['rebaseMergeAllowed', '--rebase']
] as const

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** Merges the pull request if GitHub finds it ready now; else, or when gh fails, why not, as gh said it. */
export async function mergePr(
  gh: Gh,
  pr: PrRef
): Promise<{ merged: true; base: string } | { merged: false; reason: string }> {
  const strings = t().merge
  try {
    const view = await viewPr(gh, pr)
    if (view.state !== 'OPEN') return { merged: false, reason: strings.notReady.closed }
    const checks = checksOf(view.statusCheckRollup)
    const merge = mergeFactsOf(view)
    const why = notReady({
      repo: pr.repo,
      number: pr.number,
      state: view.isDraft === true ? 'draft' : 'none',
      ...(checks ? { checks } : {}),
      ...(merge ? { merge } : {})
    })
    if (why || !merge?.head) return { merged: false, reason: strings.notReady[why ?? 'unread'] }
    const allowed = JSON.parse(
      await gh(['repo', 'view', pr.repo, '--json', METHODS.map(([field]) => field).join(',')])
    ) as Record<string, unknown>
    const method = METHODS.find(([field]) => allowed[field] === true)
    if (!method) return { merged: false, reason: strings.noMethod }
    // the pull request read is the one merged, by its repo and number; a push between the read and the
    // merge is not merged either: gh refuses a head other than the one found ready
    await gh(['pr', 'merge', String(pr.number), '-R', pr.repo, method[1], '--match-head-commit', merge.head])
    return { merged: true, base: merge.base }
  } catch (error) {
    return { merged: false, reason: reasonOf(error) }
  }
}
