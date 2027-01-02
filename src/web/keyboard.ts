// The one rule for the keyboard: it stays where the person put it. What the panel does by itself (a read that ends, an
// answer that left, a bot's change) moves it only from nothing, or from where it was when that began, and only while
// nothing else was pressed since. Every move that is not the press itself asks here first. A text field is stricter: it
// gives the keyboard only to itself, drawn anew, and when it is gone the letters typed on do nothing.
// The row of the list a key brought it to keeps its place until the person leaves it, so J and K go on beside it there.
// One it came to by itself is only where they go on from: what else a key does there waits for the person (at-hand.ts).
import { useEffect, useLayoutEffect, useRef } from '../vendor/preact.mjs'
import { itemKey } from '../items'
import type { BotItem } from '../protocol'
import { isTypedIn, keyOf, keyRows, openCard, openRow } from './keys'

/** The keys that give the panel its keys back once a field is gone, as a press does: they are no part of a sentence. */
const GOES_ON = ['Tab', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown']

/** How long nothing was typed until the panel has its keys back. */
const QUIET_MS = 1_000

/**
 * Keeps the keys from the panel until none was pressed for a moment: what is typed on, or a key held down, was for the
 * file or picture that closed. A field takes its own at once: only the person puts the keyboard there.
 */
export function keepKeysQuiet() {
  let last = Date.now()
  const hush = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement
    if (isTypedIn(target) || Date.now() - last >= QUIET_MS) return globalThis.removeEventListener('keydown', hush, true)
    // a file opened meanwhile beside its card takes its own, and lets none through to the panel
    if (target.closest('.open-file')) return
    last = Date.now()
    event.stopPropagation()
  }
  globalThis.addEventListener('keydown', hush, true)
}

const holder = () => document.activeElement as HTMLElement | null
/** The keyboard is on nothing: what had it is gone, or nothing was given it. */
const onNothing = () => {
  const on = holder()
  return !on || on === document.body || !on.isConnected
}
const FIELD = 'data-field'
/**
 * The name of the field that answers a question, by the words of that question: asked again among others or alone it is
 * the same one, and what is typed goes on there. The field of another question never is.
 */
export const answerField = (question: string, item: BotItem) => `answer to ${question} of ${itemKey(item)}`
/** `data-field` names a field, one of a kind in the panel, however often it is drawn anew. */
const isSame = (one: HTMLElement | null, other: HTMLElement | null) => {
  const name = one?.getAttribute(FIELD)
  return one === other || (!!name && name === other?.getAttribute(FIELD))
}
/** Whether the person is in the field of that name now. */
export const isInField = (name: string) => !onNothing() && holder()!.getAttribute(FIELD) === name
/** The field where it is drawn now. */
const drawnNow = (field: HTMLElement) =>
  [...document.querySelectorAll<HTMLElement>(`[${FIELD}]`)].find((one) => isSame(one, field))

/** `from` names the item whose row or card the keyboard was in as it was asked. */
type MayMove = (() => boolean) & { from: string | null }

const ROW = 'button.item[data-key]'
/** What scrolls in the item that is open apart from its row. */
const BODY = '.ev-body'
const rowsNow = () => [...document.querySelectorAll<HTMLElement>(ROW)]
/** The row the keyboard is in: with its card, and the other parts of its thread. */
const rowWith = (on: HTMLElement | null): HTMLElement | null => on && keyRows(on).from

/** The item a key there acts on: none in the other parts of a thread's card. */
const actsOn = (on: HTMLElement | null) => (on && keyRows(on).own) ?? null
/** The item whose row or card that is in. */
const itemWith = (on: HTMLElement | null) => rowWith(on)?.getAttribute('data-key') ?? actsOn(on)
/** What orders a row among the others, as it is drawn: two rows that change places do not tell which of them moved. */
const orderOf = (row: HTMLElement | null | undefined) => row?.getAttribute('data-order') ?? null

/** The keys that go from row to row. */
const STEPS = /^(?:[jk]|ArrowUp|ArrowDown)$/i
/** The keys by which the person says where they are: these never act on an item. */
const CONFIRMS = /^(?:[jk]|ArrowUp|ArrowDown|ArrowLeft|Tab)$/i

/** For how long after the keyboard was given to another row J and K are still for the place of the one before. */
const PLACE_MS = 600
/** For how long what was asked for may take to be drawn. */
const EXPECT_MS = 600
/** Where `row` stood, which went while the keyboard was in it: what came after and before it there. */
type Place = { row: HTMLElement; on: HTMLElement | null; after: HTMLElement[]; before: HTMLElement[]; until: number }

/**
 * Whether that row left its place: it is gone, or was given another order and stands on the other side of one it stood
 * beside, while the others are in the order they were.
 */
function hasLeft(
  row: HTMLElement,
  order: string | null,
  before: readonly HTMLElement[],
  now: readonly HTMLElement[]
): boolean {
  if (!now.includes(row)) return true
  if (order === orderOf(row)) return false
  const [was, is] = [before.filter((one) => now.includes(one)), now.filter((one) => before.includes(one))]
  const others = (all: HTMLElement[]) => all.filter((one) => one !== row)
  return was.indexOf(row) !== is.indexOf(row) && others(was).every((one, at) => one === others(is)[at])
}

/**
 * Asked as something begins, each gives whether its end may still move the keyboard: `afterPress` for what a press asks
 * for, `byItself` for all else, which never goes on from a text field, not even one that went. `asked` counts the
 * changes a press asked for that are not drawn yet: what they take away does not go on by itself.
 *
 * `keptRow` names the item whose row is to keep its place: the one the keyboard is in, when a key brought it there. A
 * hand on the mouse leaves its row behind, and that one goes as it always did. `beside` gives the row that came after
 * or before one that went all the same, and `hasPlace` whether there is one.
 *
 * `onGiven` hears that the keyboard came to another item by itself: the panel gave it to that row, or the row it is on
 * went on to that item, as a pinned thread does. With null it hears that the person went on since, by a key that goes
 * from row to row or a press. `isGiven` says so until then, and `give` is for what a press asked for and the panel does
 * once that is drawn. `expect` names an item the person asked for, or went back to, just now: the keyboard does not
 * come to that one by itself.
 */
export function useKeyboard(
  asked: { current: number },
  onGiven: (given: { from: string; to: string } | null) => void
): {
  afterPress: () => MayMove
  byItself: () => MayMove
  keptRow: () => string | null
  hasPlace: () => boolean
  beside: (step: number) => HTMLElement | null
  isGiven: () => boolean
  give: (to: HTMLElement | null | undefined, mayMove: MayMove, scrolls?: boolean) => void
  expect: (item: string) => void
} {
  /** The last thing the person used was the keyboard. */
  const byKey = useRef(false)
  /** What the panel put the keyboard on, for want of what had it. */
  const put = useRef<HTMLElement | null>(null)
  const place = useRef<Place | null>(null)
  /** The row of another item that the keyboard came to by itself, until the person goes on from it. */
  const given = useRef<HTMLElement | null>(null)
  const expected = useRef({ item: '', until: 0 })
  const noteGiven = (from: string | null, to: HTMLElement | null) => {
    const item = actsOn(to)
    if (item === null || (item === expected.current.item && Date.now() <= expected.current.until)) return confirm()
    if (from === null || from === item) return
    given.current = rowWith(to)
    onGiven({ from, to: item })
  }
  const confirm = () => {
    if (!given.current) return
    given.current = null
    onGiven(null)
  }
  const presses = useRef(0)
  /** The text field the keyboard is in, or was in when the field went, until the person goes on elsewhere. */
  const field = useRef<HTMLElement | null>(null)
  const look = () => {
    if (!onNothing()) field.current = isTypedIn(holder()!) ? holder() : null
  }
  useEffect(() => {
    const pressed = () => {
      presses.current++
      field.current = null
      byKey.current = false
      place.current = null
      confirm()
    }
    const typed = (event: KeyboardEvent) => {
      byKey.current = true
      if (!STEPS.test(event.key)) place.current = null
      if (CONFIRMS.test(event.key) && !event.metaKey && !event.ctrlKey && !event.altKey) confirm()
      look()
      if (!field.current || !onNothing()) return
      if (GOES_ON.includes(event.key)) return void (field.current = null)
      event.stopPropagation()
      // the page would scroll by it
      if (event.key === ' ') event.preventDefault()
    }
    globalThis.addEventListener('focusin', look)
    globalThis.addEventListener('pointerdown', pressed, true)
    globalThis.addEventListener('keydown', typed, true)
    return () => {
      globalThis.removeEventListener('focusin', look)
      globalThis.removeEventListener('pointerdown', pressed, true)
      globalThis.removeEventListener('keydown', typed, true)
    }
  }, [])

  // read while the panel is still drawn as it was: a card that moves is taken out of the page or drawn anew
  look()
  const on = onNothing() ? null : (holder() as HTMLElement & Partial<HTMLTextAreaElement>)
  const card = openCard()?.contains(on) ? openCard() : null
  const had = on && {
    on,
    card,
    key: keyOf(card),
    typing: isTypedIn(on),
    row: rowWith(on),
    item: itemWith(on),
    order: orderOf(rowWith(on)),
    rows: rowsNow(),
    caret: { selectionStart: on.selectionStart, selectionEnd: on.selectionEnd }
  }
  const give = (to: HTMLElement | null | undefined) => {
    put.current = to ?? null
    to?.focus({ preventScroll: true })
  }
  useLayoutEffect(() => {
    if (!had) return
    const { row, rows } = had
    const isLeft = !asked.current && !had.typing && row && hasLeft(row, had.order, rows, rowsNow())
    if (isLeft) {
      const at = rows.indexOf(row)
      // one that went on from where it stood is still gone from there
      const { after, before } =
        place.current?.row === row ? place.current : { after: rows.slice(at + 1), before: rows.slice(0, at).reverse() }
      place.current = { row, on: null, after, before, until: byKey.current ? Date.now() + PLACE_MS : Infinity }
      // gone from under a key, it leaves the keyboard to the row beside it: it is to be seen where it is
      if (byKey.current && onNothing()) {
        give([...after, ...before].find((one) => one.isConnected))
      }
    }
    if (onNothing()) goOn()
    if (isLeft) place.current!.on = onNothing() ? null : holder()
    const now = onNothing() ? null : actsOn(holder())
    if (now !== null && now !== had.item) noteGiven(had.item, holder())
    // gone with nothing beside it
    else if (given.current && !given.current.isConnected) confirm()
  })
  /** What had the keyboard is gone, or was taken out of the page as it moved. */
  const goOn = () => {
    if (!had) return
    if (had.typing) {
      const again = had.on.isConnected ? had.on : drawnNow(had.on)
      again?.focus({ preventScroll: true })
      if (again?.matches('input, textarea')) Object.assign(again, had.caret)
      return
    }
    if (had.on.isConnected) return had.on.focus({ preventScroll: true })
    const now = openCard()
    if (asked.current) return
    // a button of an item that is open apart from its row went: what it stood in is there still
    const around = had.card?.isConnected ? had.card.querySelector<HTMLElement>(BODY) : null
    if (around) return give(around)
    // a button of the row or its card went: the row is there still
    if (had.row?.isConnected) return give(had.row)
    // the row is drawn anew with another width of the panel
    if (!had.card) return give(rowsNow().find((row) => row.getAttribute('data-key') === had.item))
    if (had.card.isConnected || keyOf(now) !== had.key) return
    openRow()?.focus({ preventScroll: true })
  }

  const since = (typingToo: boolean): MayMove => {
    look()
    const [from, count, typedIn] = [holder(), presses.current, field.current]
    const mayMove = () =>
      (typingToo || !typedIn) &&
      count === presses.current &&
      (onNothing() ? isSame(field.current, typedIn) : isSame(holder(), from) || holder() === put.current)
    return Object.assign(mayMove, { from: itemWith(from) })
  }
  const hasPlace = () =>
    !!place.current && Date.now() <= place.current.until && place.current.on === (onNothing() ? null : holder())
  return {
    afterPress: () => since(true),
    byItself: () => since(false),
    keptRow: () => (byKey.current && !onNothing() ? (rowWith(holder())?.getAttribute('data-key') ?? null) : null),
    hasPlace,
    beside: (step) => {
      const was = hasPlace() ? place.current : null
      place.current = null
      if (!was) return null
      const [first, second] = step > 0 ? [was.after, was.before] : [was.before, was.after]
      return [...first, ...second].find((one) => one.isConnected) ?? null
    },
    isGiven: () => !!given.current && rowWith(holder()) === given.current,
    expect: (item) => void (expected.current = { item, until: Date.now() + EXPECT_MS }),
    give: (to, mayMove, scrolls = false) => {
      if (!to || !mayMove()) return
      to.focus({ preventScroll: !scrolls })
      noteGiven(mayMove.from, to)
    }
  }
}
