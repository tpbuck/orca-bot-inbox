// The last good copy of each bot in the plugin's own store, so the panel opens at once after a restart.
// Orca takes 256 KiB for one value: each bot's items have a value of their own, beside one that names the
// bots and says when each was read. The store is one file written whole, so only what changed is stored.
import { createHash } from 'node:crypto'
import type { ClosedItem, MachineWatchdog } from '../protocol.ts'
import type { BotCopy } from './bot-reads.ts'

/** Raised with every change to what a copy or an item holds: copies of another shape are not read. */
const FORMAT = 1
const INDEX_KEY = 'board'
/** Below the 256 KiB Orca takes. */
const MAX_BYTES = 250 * 1024
/** The times alone are stored no more often than this. */
const TIMES_EVERY_MS = 60_000

export type Saved = {
  at: number
  copies: BotCopy[]
  closed: ClosedItem[]
  watchdogs: MachineWatchdog[]
}
type Index = { format: number; at: number; bots: Omit<BotCopy, 'items'>[] } & Pick<Saved, 'watchdogs'>

type Store = {
  get(key: string): Promise<unknown>
  set(key: string, value: never): Promise<unknown>
  delete(key: string): Promise<unknown>
}

const CLOSED_KEY = 'board-closed'
const keyOf = ({ environment, name }: Pick<BotCopy, 'environment' | 'name'>) =>
  `board-${createHash('sha256')
    .update(JSON.stringify([environment, name]))
    .digest('hex')
    .slice(0, 16)}`

const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value))

/** The items that fit in one value: those that wait on the person first, then the latest. */
function fitting<T extends { status: string; activityAt: number }>(items: T[]): T[] {
  if (bytes(items) <= MAX_BYTES) return items
  const first = (item: T) => (item.status === 'needs_you' ? 0 : 1)
  let room = MAX_BYTES
  return [...items]
    .sort((a, b) => first(a) - first(b) || b.activityAt - a.activityAt)
    .filter((item) => (room -= bytes(item) + 1) > 0)
}

export function savedBoard(store: Store, now: () => number = Date.now) {
  // what each value holds, so that the same is not stored again
  const held = new Map<string, string>()
  let timesAt = -Infinity

  async function put(key: string, value: unknown): Promise<void> {
    const text = JSON.stringify(value)
    if (held.get(key) === text) return
    await store.set(key, value as never)
    held.set(key, text)
  }

  return {
    /** What was saved, or null when nothing was, or by a version that kept something else. */
    async load(): Promise<Saved | null> {
      const index = (await store.get(INDEX_KEY)) as Partial<Index> | null
      if (index?.format !== FORMAT || !Array.isArray(index.bots) || typeof index.at !== 'number') return null
      const read = async (key: string) => {
        const value = await store.get(key)
        if (Array.isArray(value)) held.set(key, JSON.stringify(value))
        return Array.isArray(value) ? value : null
      }
      const copies = await Promise.all(
        index.bots.map(async (bot) => {
          const items = await read(keyOf(bot))
          return items ? [{ ...bot, items }] : []
        })
      )
      return {
        at: index.at,
        copies: copies.flat(),
        closed: (await read(CLOSED_KEY)) ?? [],
        watchdogs: index.watchdogs ?? []
      }
    },
    async save({ at, copies, closed, watchdogs }: Saved): Promise<void> {
      // a bot never read well has nothing to save
      const read = copies.filter((copy) => copy.at !== null)
      const keys = new Set([CLOSED_KEY, ...read.map(keyOf)])
      for (const copy of read) await put(keyOf(copy), fitting(copy.items))
      await put(CLOSED_KEY, fitting(closed))
      const gone = [...held.keys()].filter((key) => key !== INDEX_KEY && !keys.has(key))
      const bots = read.map(({ items: _, ...bot }) => bot)
      const names = JSON.stringify(bots.map(({ at: _, ...bot }) => bot))
      if (held.get(INDEX_KEY) !== names || now() - timesAt >= TIMES_EVERY_MS) {
        await store.set(INDEX_KEY, { format: FORMAT, at, bots, watchdogs } satisfies Index as never)
        held.set(INDEX_KEY, names)
        timesAt = now()
      }
      for (const key of gone) {
        await store.delete(key)
        held.delete(key)
      }
    }
  }
}
