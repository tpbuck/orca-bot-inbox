// Keeps the notes of the drafts in the plugin's store, those of each item under a key of its own: all drafts share one
// value, which drops the oldest when it is full, and no note may go that way.
import { useEffect, useRef, useState } from '../vendor/preact.mjs'
import type { ItemKey } from '../items'
import { mergedDrafts, notesFrom, storedNotes, type DraftNote } from './draft-notes'
import { lastWins, startDraft, type Drafts } from './drafts'

/** Names the items that have notes. */
const INDEX_KEY = 'notes'
const keyOf = (item: ItemKey) => `notes ${item}`
const read = async (key: string) => (await orca.host.call('storage.get', { key })).value
const writer = (key: string) =>
  lastWins((value: string) => orca.host.call('storage.set', { key, value: JSON.parse(value) }))

/** Every item's stored notes, as drafts that hold nothing else. */
async function readAll(): Promise<Drafts> {
  const index = await read(INDEX_KEY)
  const items = Array.isArray(index) ? index.filter((one) => typeof one === 'string') : []
  const found = await Promise.all(items.map(async (item) => [item, notesFrom(await read(keyOf(item)))] as const))
  return Object.fromEntries(
    found.flatMap(([item, notes]) => (notes.length ? [[item, { ...startDraft(null, [], 0), notes }]] : []))
  )
}

/** Reads the notes into the drafts once, then stores each change of them; whether they were read, or can't be. */
export function useStoredNotes(drafts: Drafts, setDrafts: (change: (all: Drafts) => Drafts) => void): boolean {
  const [state, setState] = useState<'loading' | 'ready' | 'unavailable'>('loading')
  const stored = useRef(new Map<ItemKey, DraftNote[]>())
  const writers = useRef(new Map<string, (value: string) => void>())
  const write = (key: string, value: unknown) => {
    const own = writers.current.get(key) ?? writer(key)
    writers.current.set(key, own)
    own(JSON.stringify(value))
  }
  useEffect(() => {
    readAll().then(
      (found) => {
        stored.current = new Map(Object.entries(found).map(([item, { notes }]) => [item, notes!]))
        setDrafts((all) => mergedDrafts(found, all))
        setState('ready')
      },
      // nothing is written over what could not be read
      () => setState('unavailable')
    )
  }, [])
  useEffect(() => {
    if (state !== 'ready') return
    const now = new Map(Object.entries(drafts).flatMap(([item, { notes }]) => (notes?.length ? [[item, notes]] : [])))
    const before = stored.current
    stored.current = now
    for (const item of new Set([...before.keys(), ...now.keys()]))
      if (before.get(item) !== now.get(item)) write(keyOf(item), storedNotes(now.get(item) ?? []))
    if (before.size !== now.size || [...now.keys()].some((item) => !before.has(item))) write(INDEX_KEY, [...now.keys()])
  }, [drafts, state])
  return state !== 'loading'
}
