// The drafts as the whole panel holds them. They are read from the plugin's store and joined with it before every save
// and whenever another panel changed it (kept-drafts.ts), so that no panel writes over what another holds.
import { useEffect, useLayoutEffect, useRef, useState } from '../vendor/preact.mjs'
import type { ItemKey } from '../items'
import type { Board } from '../protocol'
import { begun, lastWins, type Drafts } from './drafts'
import type { JsonValue } from 'orca'
import { isSameStored, joinDrafts, keptFrom, NO_KEPT, stampDrafts, storedForm } from './kept-drafts'

const DRAFTS_KEY = 'drafts'
/** For how long words that came in from another panel are taken as not read yet. */
const READ_MS = 1_000

/** `drawn` is called as the drafts change, or how they stand with the store. */
function draftsKeeper(drawn: () => void) {
  /** This page among all that change the drafts. */
  const me = crypto.randomUUID().slice(0, 8)
  let mine = NO_KEPT
  /** What the store held when it was last read or written here; null before it was read. */
  let known: Drafts | null = null
  let syncedAt = 0
  let hasFailed = false
  let isFailing = false
  let isClosed = false
  /** How often the drafts changed here, and up to which change they are stored. */
  let changes = 0
  let stored = 0
  /** The items with an answer on its way, by until when: from here, and from another open panel. */
  const leaving = new Map<ItemKey, number>()
  const leavingThere = new Map<ItemKey, number>()
  /** The field the keyboard is in, and what stands before and behind its cursor: words of another panel go to either side. */
  let caret: { field: HTMLTextAreaElement; before: string; behind: number } | null = null

  /** By item, the questions whose words another panel changed just now, each until it can have been read. */
  const cameIn = new Map<ItemKey, Map<string, ReturnType<typeof setTimeout>>>()
  function wordsCome(key: ItemKey, question: string): void {
    const all = cameIn.get(key) ?? new Map<string, ReturnType<typeof setTimeout>>()
    clearTimeout(all.get(question))
    const read = setTimeout(() => all.delete(question), READ_MS)
    cameIn.set(key, all.set(question, read))
  }

  /** What the store holds; fails when that can't be told, so that nothing is written over it. */
  async function read(): Promise<unknown> {
    const { value } = await orca.host.call('storage.get', { key: DRAFTS_KEY })
    if (value !== null) return value
    // Orca also says that there is nothing when it can't read its store for a moment: then it may name no key either
    const { keys } = await orca.host.call('storage.keys', {})
    if (keys.includes(DRAFTS_KEY) || (!keys.length && Object.keys(known ?? {}).length)) throw new Error('not read')
    return {}
  }
  function take(next: typeof mine): void {
    if (next.drafts !== mine.drafts) {
      const field = document.activeElement as HTMLTextAreaElement | null
      if (field?.localName === 'textarea') {
        const before = field.value.slice(0, field.selectionEnd)
        caret = { field, before, behind: field.value.length - before.length }
      }
      for (const [key, { typed }] of Object.entries({ ...mine.drafts, ...next.drafts })) {
        const [was, now] = [mine.drafts[key]?.typed ?? {}, next.drafts[key]?.typed ?? {}]
        for (const question of Object.keys({ ...was, ...typed }))
          // what was kept from before stands in a field that is only now drawn
          if ((was[question] ?? '') !== (now[question] ?? '') && (known || was[question])) wordsCome(key, question)
      }
      drawn()
    }
    mine = next
  }
  async function sync(): Promise<void> {
    if (isClosed) return
    try {
      const value = await read()
      const upTo = changes
      const all = joinDrafts({ mine, theirs: keptFrom(value), known, syncedAt, leaving })
      take(all.here)
      for (const key of all.leavingThere) {
        const until = mine.drafts[key]!.leaving!
        leavingThere.set(key, until)
        setTimeout(drawn, Math.max(0, until - Date.now()))
      }
      const next = storedForm(all.store)
      if (!isSameStored(next, value)) await orca.host.call('storage.set', { key: DRAFTS_KEY, value: next as JsonValue })
      if (!known) drawn()
      known = all.known
      syncedAt = Date.now()
      stored = upTo
    } catch (failure) {
      if (!hasFailed) drawn()
      hasFailed = true
      throw failure
    }
  }
  const save = lastWins<void>(sync, (isNow) => {
    isFailing = isNow
    drawn()
  })
  const changedTo = (next: typeof mine) => {
    if (next === mine) return
    mine = next
    changes++
    drawn()
    save()
  }
  return {
    drafts: () => mine.drafts,
    /** Changes them: by the person, or by what the board says. */
    change: (change: (all: Drafts) => Drafts) => changedTo(stampDrafts(mine, change(mine.drafts), Date.now(), me)),
    follow: (change: (all: Drafts) => Drafts) => changedTo(stampDrafts(mine, change(mine.drafts), null, me)),
    close: () => void (isClosed = true),
    /** Joins them with the store. */
    save: () => save(),
    /** An answer of the item is on its way from here, until then at the latest: other panels don't offer to send it. */
    leaves: (key: ItemKey, until: number) => {
      leaving.set(key, until)
      save()
    },
    /** It left, or stays. */
    stays: (key: ItemKey) => {
      leaving.delete(key)
      const { leaving: until, ...draft } = mine.drafts[key] ?? {}
      if (until !== undefined) mine = { ...mine, drafts: { ...mine.drafts, [key]: draft as Drafts[ItemKey] } }
      save()
    },
    isLeavingThere: (key: ItemKey): boolean => {
      const until = leavingThere.get(key)
      return until !== undefined && !leaving.has(key) && mine.drafts[key]?.leaving === until && Date.now() < until
    },
    /** How often they were first read: 0 before the store answered, 1 once it failed to, 2 when they are. */
    reads: () => (known ? 2 : hasFailed ? 1 : 0),
    /** What was begun here is not stored: the store has not answered yet, or a save failed more than once. */
    isUnsaved: () => (known ? isFailing && stored !== changes : Object.values(mine.drafts).some(begun)),
    /** The questions of the item whose words came in from another panel within the last second. */
    unread: (key: ItemKey): string[] => [...(cameIn.get(key)?.keys() ?? [])],
    /** The field the keyboard was in when other drafts were taken in, once. */
    caret: () => {
      const was = caret
      caret = null
      return was
    }
  }
}

/** Reads the stored drafts, then stores each change of them, and takes in those of other panels as they change. */
export function useDrafts(board: Board | null) {
  const [, redraw] = useState(0)
  const own = useRef<ReturnType<typeof draftsKeeper> | null>(null)
  own.current ??= draftsKeeper(() => redraw((count) => count + 1))
  const keeper = own.current
  useEffect(() => {
    const changes = orca.storage.onDidChange(({ key }) => {
      if (key === DRAFTS_KEY) keeper.save()
    })
    return () => {
      changes.dispose()
      keeper.close()
    }
  }, [])
  // also with each board: the store may not have answered yet, or this panel may have slept as it changed
  useEffect(() => keeper.save(), [board])
  const drafts = keeper.drafts()
  useLayoutEffect(() => {
    const was = keeper.caret()
    if (!was || document.activeElement !== was.field) return
    const now = was.field.value
    const at = now.startsWith(was.before) ? was.before.length : Math.max(0, now.length - was.behind)
    was.field.setSelectionRange(at, at)
  }, [drafts])
  return keeper
}
