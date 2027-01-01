// Keeps the notes of the drafts in the plugin's store, those of each item under a key of its own: all drafts share one
// value, which drops the oldest when it is full, and no note may go that way. Another panel may store notes too, so
// what is there is read before each save and joined, and read again whenever it changed.
import { useEffect, useRef, useState } from '../vendor/preact.mjs'
import type { ItemKey } from '../items'
import type { Note } from '../notes'
import type { NoteSending } from '../protocol'
import {
  isRemoved,
  joinedNotes,
  lockedNotes,
  notesRemoving,
  ofLate,
  putNote,
  removedAt,
  removeNote,
  sameNotes,
  storedFrom,
  storedNotes,
  withStored,
  type DraftNote,
  type StoredNotes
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
const NOTHING: StoredNotes = { notes: NONE, removed: {} }

type SetDrafts = (change: (all: Drafts) => Drafts) => void

/** `changed` is called as the state of an item changes, or more notes were read. */
function notesKeeper(setDrafts: SetDrafts, changed: () => void) {
  let shown = new Map<ItemKey, DraftNote[]>()
  /** What the store held of an item when it was last read or written here. */
  const known = new Map<ItemKey, StoredNotes>()
  /** The notes removed here that the store may still hold, and when. */
  const removed = new Map<ItemKey, Record<string, number>>()
  let listing: 'reading' | 'done' | 'failed' = 'reading'
  const unread = new Set<ItemKey>()
  const unsaved = new Set<ItemKey>()
  const saving = new Set<ItemKey>()
  /** The items whose key changed since it was last read, by this panel or another. */
  const stale = new Set<ItemKey>()
  let reads = 0
  let retry: ReturnType<typeof setTimeout> | undefined
  let isClosed = false

  const notesOf = (item: ItemKey) => shown.get(item) ?? NONE
  const removedOf = (item: ItemKey) => removed.get(item) ?? {}
  const knownOf = (item: ItemKey) => known.get(item) ?? NOTHING
  const listed = async () =>
    (await orca.host.call('storage.keys', {})).keys.flatMap((key) =>
      key.startsWith(PREFIX) ? [key.slice(PREFIX.length) as ItemKey] : []
    )
  /** What the store holds of the item; fails when that can't be told, so that nothing is written over it. */
  async function read(item: ItemKey): Promise<StoredNotes> {
    stale.delete(item)
    const { value } = await orca.host.call('storage.get', { key: keyOf(item) })
    // Orca also says that there is nothing when it can't read its store for a moment
    if (value === null && !(await listed()).includes(item)) return NOTHING
    const stored = storedFrom(value, Date.now())
    if (!stored) throw new Error(`no notes in ${keyOf(item)}`)
    return stored
  }
  const isBehind = (item: ItemKey) =>
    Object.keys(removedOf(item)).length > 0 || !sameNotes(storedNotes(notesOf(item)), knownOf(item).notes)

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
        // another panel may have written over what was known to be removed
        const all = joinedNotes(
          { notes: mine, removed: { ...ofLate(knownOf(item).removed, Date.now()), ...gone } },
          theirs
        )
        const next = { notes: storedNotes(all.notes), removed: all.removed }
        if (JSON.stringify(next) !== JSON.stringify(theirs))
          await orca.host.call('storage.set', { key: keyOf(item), value: next })
        known.set(item, next)
        const since = Object.entries(removedOf(item)).filter(([id, at]) => gone[id] !== at)
        removed.set(item, Object.fromEntries(since))
        setDrafts((drafts) => withStored(drafts, item, mine, all, Date.now()))
      } while (notesOf(item) !== mine || Object.keys(removedOf(item)).length || stale.has(item))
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
      const items = listing === 'done' ? [...unread] : await listed()
      await Promise.all(
        items.map(async (item) => {
          try {
            const stored = await read(item)
            known.set(item, stored)
            unread.delete(item)
            if (stored.notes.length) setDrafts((drafts) => withStored(drafts, item, [], stored, Date.now()))
            // it was read, and remembers nothing any more
            else if (stored !== NOTHING && !Object.keys(stored.removed).length)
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
    stale.forEach((item) => void save(item))
  }
  void readAll()
  // two panels that save in the same instant may each write over what the other did: both look again
  const changes = orca.storage.onDidChange(({ key }) => {
    if (!key.startsWith(PREFIX)) return
    const item = key.slice(PREFIX.length) as ItemKey
    stale.add(item)
    void save(item)
  })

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
        // one another panel removed is known to be
        const gone = (before.get(item) ?? [])
          .filter((note) => !ids.has(note.id) && !isRemoved(note, knownOf(item).removed))
          .map((note) => [note.id, removedAt(note, note.removing ?? Date.now())] as const)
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
      changes.dispose()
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
    /** Begins to remove notes, or takes that back. */
    removing: (item: ItemKey, ids: readonly string[], isOn: boolean) => {
      if (isOpen(item)) setDrafts((all) => notesRemoving(all, item, ids, isOn, Date.now(), locked))
    },
    remove: (item: ItemKey, id: string) => {
      if (isOpen(item)) setDrafts((all) => removeNote(all, item, id, locked))
    }
  }
}
