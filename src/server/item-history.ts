// Reads an item with its whole history. `orca bot item show` gives the oldest 50 events first, so on an item with a
// long history the event of its newest question, with its pictures and files, is on a later page.
import { t } from '../i18n.ts'
import type { RawShow } from '../detail.ts'
import { cli, onServer, type Environment, type Runner } from './bot-reads.ts'

/** What `orca bot item show` gives at once: some events, and while there are more the id of the last of them. */
type ShowPage = RawShow & { nextCursor?: unknown }

/** The most the pages of one item may take together: the panel waits 30 s for an item. */
const WHOLE_MS = 25_000

/** One page of an item, the oldest of its events unless `after` says from which: the item itself is whole on each. */
export const readShow = (
  runner: Runner,
  number: number,
  environment: Environment,
  after: string[] = [],
  timeoutMs?: number
): Promise<ShowPage> => cli(runner, onServer(['bot', 'item', 'show', String(number), ...after], environment), timeoutMs)

/** Only the older part of an item's history could be read. */
export class HistoryCut extends Error {}

/** The item as it is now with the oldest of its events, enough for its status and its question, and the way to the rest. */
export async function readFirst(runner: Runner, number: number, environment: Environment) {
  const startedAt = performance.now()
  const first = await readShow(runner, number, environment)
  return {
    first,
    /**
     * The item with all of its events. Events are only ever added, so the item of the last page is the one they all
     * belong to: it may ask something else than the first page said. Fails when any page can't be read.
     */
    async whole(): Promise<RawShow> {
      let page = first
      const events = [...(first.events ?? [])]
      const asked = new Set<string>()
      while (page.nextCursor !== undefined && page.nextCursor !== null) {
        const after = String(page.nextCursor)
        if (asked.has(after)) throw new HistoryCut(t().historyCut(t().samePageAgain))
        asked.add(after)
        const left = Math.floor(WHOLE_MS - (performance.now() - startedAt))
        if (left <= 0) throw new HistoryCut(t().historyCut(t().tookTooLong(WHOLE_MS / 1000)))
        try {
          page = await readShow(runner, number, environment, ['--after', after], left)
        } catch (error) {
          throw new HistoryCut(t().historyCut((error as Error).message))
        }
        if (!page.item || page.item.uid !== first.item?.uid) throw new HistoryCut(t().historyCut(t().anotherItem))
        events.push(...(page.events ?? []))
      }
      return page === first ? first : { item: page.item, events }
    }
  }
}

export const readWhole = async (runner: Runner, number: number, environment: Environment): Promise<RawShow> =>
  (await readFirst(runner, number, environment)).whole()
