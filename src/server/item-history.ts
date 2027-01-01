// Reads an item with its whole history. `orca bot item show` gives the oldest 50 events first, so on an item with a
// long history the event of its newest question, with its pictures and files, is on a later page.
import { t } from '../i18n.ts'
import type { RawShow } from '../detail.ts'
import { COMMAND_MS } from '../time-limits.ts'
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

/**
 * The item as it is now with the oldest of its events, enough for its status and its question, and the way to the
 * rest. All of it may take `withinMs`, where that is less than an item has anyway.
 */
export async function readFirst(runner: Runner, number: number, environment: Environment, withinMs = WHOLE_MS) {
  const startedAt = performance.now()
  const wholeMs = Math.min(withinMs, WHOLE_MS)
  const first = await readShow(runner, number, environment, [], Math.min(wholeMs, COMMAND_MS))
  return {
    first,
    /**
     * The item with all of its events. Events are only ever added, so the item of the last page is the one they all
     * belong to: it may ask something else than the first page said. Fails when any page can't be read, and when they
     * end before the last event the item names: Orca ends the history without a word after an event it does not know.
     */
    async whole(): Promise<RawShow> {
      let page = first
      const events = [...(first.events ?? [])]
      const asked = new Set<string>()
      while (page.nextCursor !== undefined && page.nextCursor !== null) {
        const after = String(page.nextCursor)
        if (asked.has(after)) throw new HistoryCut(t().historyCut(t().samePageAgain))
        asked.add(after)
        const left = Math.floor(wholeMs - (performance.now() - startedAt))
        if (left <= 0) throw new HistoryCut(t().historyCut(t().tookTooLong(Math.round(wholeMs / 1000))))
        try {
          page = await readShow(runner, number, environment, ['--after', after], left)
        } catch (error) {
          throw new HistoryCut(t().historyCut((error as Error).message))
        }
        if (!page.item || page.item.uid !== first.item?.uid) throw new HistoryCut(t().historyCut(t().anotherItem))
        events.push(...(page.events ?? []))
      }
      const last = page.item?.lastEventId
      // one that came since the item was looked up may follow it
      if (typeof last === 'string' && last && !events.some(({ id }) => id === last))
        throw new HistoryCut(t().historyCut(t().newestLeftOut))
      return page === first ? first : { item: page.item, events }
    }
  }
}

export const readWhole = async (runner: Runner, number: number, environment: Environment): Promise<RawShow> =>
  (await readFirst(runner, number, environment)).whole()
