// Which commit each pull request stood at when its bot called it ready to merge: a commit pushed after that was not
// part of what the bot asked about, and is not offered on the word given for the one before. The commit is the one of
// the first read made since the question was seen; one that lands before that read is taken for it.
import { isItemKey, itemKey, wasRead, type ItemKey } from './items.ts'
import { calledReadyPrs } from './merge.ts'
import { prKey, type PrRef } from './quality.ts'
import type { Board, BotItem, PrQuality } from './protocol'

/** By item key: the question asked, the bot whose item it is, and the commit of each pull request, by `prKey`. */
export type AskedCommits = Record<ItemKey, { question: string; bot: string; heads: Record<string, string> }>

/** The commits the plugin's store holds, less any record not in the shape `withCommits` writes. */
export function askedCommitsFrom(stored: unknown): AskedCommits {
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return {}
  return Object.fromEntries(
    Object.entries(stored as Record<string, Partial<AskedCommits[string]> | null>).filter(
      ([key, entry]) =>
        isItemKey(key) &&
        !!entry &&
        typeof entry.question === 'string' &&
        typeof entry.bot === 'string' &&
        !!entry.heads &&
        typeof entry.heads === 'object' &&
        !Array.isArray(entry.heads) &&
        Object.values(entry.heads).every((head) => typeof head === 'string')
    )
  ) as AskedCommits
}

/** The commit the item's question was asked about, as far as it is known. */
export const askedCommit = (kept: AskedCommits | null, item: BotItem, pr: PrRef): string | undefined => {
  const entry = kept?.[itemKey(item)]
  return entry && entry.question === item.questionId ? entry.heads[prKey(pr)] : undefined
}

/**
 * The commits with those first read now. A commit stays for as long as its question does; a record goes once its bot
 * was read and its item is not open any more. `readNow` gives a read made since the question was seen, or none.
 */
export function withCommits(
  kept: AskedCommits,
  board: Pick<Board, 'items' | 'failures' | 'reading' | 'readAt'>,
  readNow: (pr: PrRef) => PrQuality | undefined
): AskedCommits {
  const open = new Set(board.items.map(itemKey))
  const next = Object.fromEntries(
    Object.entries(kept).filter(([key, { bot }]) => open.has(key) || !wasRead(board, bot))
  )
  for (const item of board.items) {
    // an item kept from an earlier read may ask something else by now
    if (item.questionId === null || !wasRead(board, item.bot)) continue
    const found = calledReadyPrs(item).flatMap((pr): [string, string][] => {
      const head = askedCommit(kept, item, pr) === undefined && readNow(pr)?.merge?.head
      return head ? [[prKey(pr), head]] : []
    })
    if (!found.length) continue
    const before = next[itemKey(item)]
    const heads = before?.question === item.questionId ? before.heads : {}
    next[itemKey(item)] = {
      question: item.questionId,
      bot: item.bot,
      heads: { ...heads, ...Object.fromEntries(found) }
    }
  }
  return next
}

/**
 * What was read of the item's pull requests, marked where the commit is not the one its question was asked about, or
 * where that one is not known yet, or can't be; `kept` is null while the store can't be read. `awaited` tells whether
 * a read still to come may say which it is.
 */
export function withNewCommits(
  item: BotItem,
  qualities: readonly PrQuality[],
  kept: AskedCommits | null,
  awaited: (pr: PrRef) => boolean = () => true
): PrQuality[] {
  const called = new Set(calledReadyPrs(item).map(prKey))
  return qualities.map((quality) => {
    if (!called.has(prKey(quality)) || !quality.merge?.head) return quality
    const head = askedCommit(kept, item, quality)
    if (head === undefined) return { ...quality, ...(awaited(quality) ? { checking: true } : { unsure: true }) }
    return head === quality.merge.head ? quality : { ...quality, newCommits: true }
  })
}
