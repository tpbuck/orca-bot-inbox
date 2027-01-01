// Keeps the notes of the drafts in the plugin's store, those of each item under a key of its own: all drafts share one
// value, which drops the oldest when it is full, and no note may go that way. Another panel may store notes too, so
// what is there is read before each save and joined.
import { useEffect, useRef, useState } from '../vendor/preact.mjs'
import type { ItemKey } from '../items'
import type { Note } from '../notes'
import type { NoteSending } from '../protocol'
import {
  joinedNotes,
  lockedNotes,
  putNote,
  removeNote,
  sameNotes,
  storedFrom,
  storedNotes,
  withStored,
  type DraftNote
} from './draft-notes'
import type { Drafts } from './drafts'

const PREFIX = 'notes '
const keyOf = (item: ItemKey) => `${PREFIX}${item}`
/** After this long a read or a save that failed is tried again. */
const RETRY_MS = 5_000

/**
 * How an item's notes stand: not read yet, as stored, holding words whose save failed and is tried again, or stored
 * but not to be read for now. None is put before they are read.
 */
export type NotesState = 'reading' | 'saved' | 'unsaved' | 'unreadable'

const NONE: DraftNote[] = []

type SetDrafts = (change: (all: Drafts) => Drafts) => void

/** `changed` is called as the state of an item changes, or more notes were read. */
function notesKeeper(setDrafts: SetDrafts, changed: () => void) {
  let shown = new Map<ItemKey, DraftNote[]>()
  /** What the store held of an item when it was last read or written here. */
  const known = new Map<ItemKey, DraftNote[]>()
  /** The notes removed here that the store may still hold, and when. */
  const removed = new Map<ItemKey, Record<string, number>>()
  let listing: 'reading' | 'done' | 'failed' = 'reading'
  const unread = new Set<ItemKey>()
  const unsaved = new Set<ItemKey>()
  const saving = new Set<ItemKey>()
  let reads = 0
  let retry: ReturnType<typeof setTimeout> | undefined
  let isClosed = false

  const notesOf = (item: ItemKey) => shown.get(item) ?? NONE
  const removedOf = (item: ItemKey) => removed.get(item) ?? {}
  const read = async (item: ItemKey) =>
    storedFrom((await orca.host.call('storage.get', { key: keyOf(item) })).value, Date.now())
  const isBehind = (item: ItemKey) =>
    Object.keys(removedOf(item)).length > 0 || !sameNotes(storedNotes(notesOf(item)), known.get(item) ?? [])

  function tryAgain(): void {
    if (isClosed) return
    retry ??= setTimeout(() => {
      retry = undefined
      if (listing !== 'done' || unread.size) void readAll()
      unsaved.forEach((item) => void save(item))
    }, RETRY_MS)
  }

  async function save(item: ItemKey): Promise<void> {
    if (saving.has(item) || listing !== 'done' || unread.has(item)) return
    saving.add(item)
    try {
      let mine: DraftNote[]
      do {
        mine = notesOf(item)
        const gone = { ...removedOf(item) }
        const theirs = await read(item)
        const all = joinedNotes(known.get(item) ?? [], { notes: mine, removed: gone }, theirs)
        const next = { notes: storedNotes(all.notes), removed: all.removed }
        if (JSON.stringify(next) !== JSON.stringify(theirs))
          await orca.host.call('storage.set', { key: keyOf(item), value: next })
        known.set(item, next.notes)
        const since = Object.entries(removedOf(item)).filter(([id, at]) => gone[id] !== at)
        removed.set(item, Object.fromEntries(since))
        setDrafts((drafts) => withStored(drafts, item, mine, all.notes, Date.now()))
      } while (notesOf(item) !== mine || Object.keys(removedOf(item)).length)
      if (unsaved.delete(item)) changed()
    } catch {
      if (!unsaved.has(item)) {
        unsaved.add(item)
        changed()
      }
      tryAgain()
    } finally {
      saving.delete(item)
    }
  }

  /** Reads what was not read yet into the drafts. */
  async function readAll(): Promise<void> {
    try {
      const items =
        listing === 'done'
          ? [...unread]
          : (await orca.host.call('storage.keys', {})).keys.flatMap((key) =>
              key.startsWith(PREFIX) ? [key.slice(PREFIX.length) as ItemKey] : []
            )
      await Promise.all(
        items.map(async (item) => {
          try {
            const { notes, removed: gone } = await read(item)
            known.set(item, notes)
            unread.delete(item)
            if (notes.length) setDrafts((drafts) => withStored(drafts, item, [], notes, Date.now()))
            else if (!Object.keys(gone).length)
              await orca.host.call('storage.delete', { key: keyOf(item) }).catch(() => undefined)
          } catch {
            unread.add(item)
          }
        })
      )
      listing = 'done'
    } catch {
      listing = 'failed'
    }
    reads++
    changed()
    if (listing === 'failed' || unread.size) tryAgain()
  }
  void readAll()

  return {
    /** Takes the drafts as they are now, and stores what changed in their notes. */
    keep(drafts: Drafts): void {
      const before = shown
      shown = new Map(
        Object.entries(drafts).flatMap(([item, { notes }]): [ItemKey, DraftNote[]][] =>
          notes?.length ? [[item, notes]] : []
        )
      )
      for (const item of new Set([...before.keys(), ...shown.keys()])) {
        const notes = notesOf(item)
        if (before.get(item) === shown.get(item)) continue
        const ids = new Set(notes.map(({ id }) => id))
        const gone = (before.get(item) ?? [])
          .filter(({ id }) => !ids.has(id))
          .map(({ id }) => [id, Date.now()] as const)
        const still = Object.entries(removedOf(item)).filter(([id]) => !ids.has(id))
        removed.set(item, Object.fromEntries([...still, ...gone]))
        if (isBehind(item)) void save(item)
      }
    },
    stateOf: (item: ItemKey): NotesState =>
      listing === 'reading'
        ? 'reading'
        : listing === 'failed' || unread.has(item)
          ? 'unreadable'
          : unsaved.has(item)
            ? 'unsaved'
            : 'saved',
    /** How often notes were read into the drafts: 0 until they were for the first time, or can't be. */
    reads: () => reads,
    close(): void {
      isClosed = true
      clearTimeout(retry)
    }
  }
}

/** Reads the stored notes into the drafts, then stores each change of them; and what puts, changes and removes one. */
export function useStoredNotes(drafts: Drafts, setDrafts: SetDrafts, sendings: readonly NoteSending[]) {
  const [, redraw] = useState(0)
  const own = useRef<ReturnType<typeof notesKeeper> | null>(null)
  own.current ??= notesKeeper(setDrafts, () => redraw((count) => count + 1))
  const keeper = own.current
  useEffect(() => () => keeper.close(), [])
  useEffect(() => keeper.keep(drafts), [drafts])
  const locked = lockedNotes(sendings)
  const isOpen = (item: ItemKey) => ['saved', 'unsaved'].includes(keeper.stateOf(item))
  return {
    reads: keeper.reads(),
    stateOf: keeper.stateOf,
    /** Puts the note, or changes it: not before the item's notes are read, nor while it is sent. */
    put: (item: ItemKey, note: Note) => {
      if (isOpen(item)) setDrafts((all) => putNote(all, item, note, Date.now(), locked))
    },
    remove: (item: ItemKey, id: string) => {
      if (isOpen(item)) setDrafts((all) => removeNote(all, item, id, locked))
    }
  }
}
