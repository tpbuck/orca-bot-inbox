// The pinned threads in the plugin's store, changed one at a time, and what Orca says of an item of
// theirs it no longer lists.
import { itemKey, type ItemKey } from '../items.ts'
import { missingItems, threadsFrom, withClosed } from '../focus.ts'
import type { Board, Thread, ThreadItem } from '../protocol'

const THREADS_KEY = 'threads'

type Store = { get(key: string): Promise<unknown>; set(key: string, value: Thread[]): Promise<unknown> }

/**
 * Keeps the threads: each change waits for the one before, and holds only once it is stored. Until the
 * store has been read, a change fails rather than write over what it holds.
 */
export function threadStore(store: Store): (make: (threads: Thread[]) => Thread[]) => Promise<Thread[]> {
  let held: Thread[] | null = null
  let last: Promise<unknown> = Promise.resolve()
  return (make) => {
    const next = last.then(async () => {
      held ??= threadsFrom(await store.get(THREADS_KEY))
      const made = make(held)
      if (made !== held) await store.set(THREADS_KEY, made)
      return (held = made)
    })
    last = next.catch(() => undefined)
    return next
  }
}

type Shown = {
  item?: { status?: unknown; uid?: unknown; closedAt?: unknown; owner?: { name?: unknown } | null }
}

/** How the item closed, when what Orca shows is that very item and it is closed; else null. */
function closingOf(one: ThreadItem, { item }: Shown): ThreadItem['closed'] {
  // the same number on another computer is another item: its bot and its uid tell
  if (item?.owner?.name !== one.bot || (one.uid !== null && item.uid !== one.uid)) return null
  if (item.status !== 'done' && item.status !== 'canceled') return null
  return { status: item.status, at: typeof item.closedAt === 'number' ? item.closedAt : Date.now() }
}

/** The threads with the items a bot no longer lists closed, when `show` says they are; one it can't show stays as it is. */
export async function closedSince(
  threads: Thread[],
  { bot, items }: { bot: string; items: Board['items'] },
  show: (item: ThreadItem) => Promise<Shown>
): Promise<(threads: Thread[]) => Thread[]> {
  const closed = new Map<ItemKey, NonNullable<ThreadItem['closed']>>()
  await Promise.all(
    missingItems(threads, { items, failures: [] }).map(async (one) => {
      if (one.bot !== bot) return
      const closing = await show(one).then(
        (shown) => closingOf(one, shown),
        () => null
      )
      if (closing) closed.set(itemKey(one), closing)
    })
  )
  return (latest) => withClosed(latest, closed)
}
