// Merges a pull request with the person's own `gh` login, once they pressed Merge and confirmed it:
// the pull request is read again first and merged only if it is still at the commit and base the person
// saw, and GitHub still finds it ready, the way its repo allows (squash first).
import { t } from '../i18n.ts'
import { changedSince, notReady } from '../merge.ts'
import type { SeenPr } from '../protocol.ts'
import type { PrRef } from '../quality.ts'
import { checksOf, mergeFactsOf, runsOf, viewPr } from './quality.ts'

type Gh = (args: string[]) => Promise<string>

/** The `gh pr merge` flag of each method, in the order one is picked: the first the repo allows. */
const METHODS = [
  ['squashMergeAllowed', '--squash'],
  ['mergeCommitAllowed', '--merge'],
  ['rebaseMergeAllowed', '--rebase']
] as const

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

/**
 * Merges the pull request if it is as the person saw it and GitHub finds it ready now; else, or when gh
 * fails, why not, as gh said it. `changed` when it is not, or not known to be, what they saw. `holds` is asked last,
 * when only the merge itself is left: why it is not to be made after all, or null.
 */
export async function mergePr(
  gh: Gh,
  pr: PrRef & SeenPr,
  holds: () => Promise<string | null>
): Promise<{ merged: true; base: string } | { merged: false; reason: string; changed?: true }> {
  const strings = t().merge
  // what a panel sends is not checked on its way: without what was seen, there is nothing to hold the merge to
  if (!pr.head || !pr.base) return { merged: false, changed: true, reason: strings.changed.unseen }
  try {
    // asked first, so that the read of the pull request is GitHub's last word before its merge
    const [repo, [run]] = await Promise.all([
      gh(['repo', 'view', pr.repo, '--json', METHODS.map(([field]) => field).join(',')]),
      runsOf(gh, pr.repo, pr.head)
    ])
    const allowed = JSON.parse(repo) as Record<string, unknown>
    const view = await viewPr(gh, pr)
    if (view.state !== 'OPEN') return { merged: false, reason: strings.notReady.closed }
    const checks = checksOf(view.statusCheckRollup)
    const merge = mergeFactsOf(view)
    const changed = merge && changedSince(pr, merge)
    if (changed) return { merged: false, changed: true, reason: changed }
    const why = notReady({
      repo: pr.repo,
      number: pr.number,
      state: view.isDraft === true ? 'draft' : run && run.status !== 'completed' ? 'running' : 'none',
      ...(checks ? { checks } : {}),
      ...(merge ? { merge } : {})
    })
    if (why) return { merged: false, reason: strings.notReady[why] }
    const method = METHODS.find(([field]) => allowed[field] === true)
    if (!method) return { merged: false, reason: strings.noMethod }
    const held = await holds()
    if (held !== null) return { merged: false, reason: held }
    // a push between that read and the merge is not merged either: gh refuses a head other than the one seen
    await gh(['pr', 'merge', String(pr.number), '-R', pr.repo, method[1], '--match-head-commit', pr.head])
    return { merged: true, base: pr.base }
  } catch (error) {
    return { merged: false, reason: reasonOf(error) }
  }
}
