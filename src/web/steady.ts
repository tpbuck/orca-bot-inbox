// Keeps the open card where it is on screen while what stands over it comes, goes or changes height by itself, the head
// of its own thread too: an
// answer that left moves its row and sends its thread to the bots, and a press on its way to a reply must not land on
// the one beside it. A row pressed open stays under the pointer too, whatever card folds over it, and a question
// box or a card stays where it is as it folds, or comes into view when its top was over the panel. A button the pointer
// rests on in the card, or on a row below it, stays under it when what is over that button changes by itself.
// The room all this takes at the top or the end goes again once nobody needs it.
import { useEffect, useLayoutEffect, useRef } from '../vendor/preact.mjs'
import { movedUndrawn } from './at-hand'
import { isTypedIn, keyOf, openCard, openRow } from './keys'
import type { Room } from './layout'
import { ITEM, LIST, type Side } from './sides'

/** What of a card is read and pressed: its head over it may grow by itself. */
const BODY = '.detail'
/** What a pointer rests on to press it, and what a press was on. */
const BUTTONS = 'button, a, label, summary, select, textarea'
/** What a press is in, the nearest first: a question box, the card under its head, a thread, or a row of the list. */
const PRESSED_IN = ['.qb', BODY, '.thread, .pile-rows > li']
/** How far under the header a box or a row that folded out of view is put. */
const EDGE_PX = 8
/** For how long what is drawn after a press or a key counts as done by it. */
const BY_HAND_MS = 100
/** For how long the hand has to be still before added room goes. */
const STILL_MS = 600
/** What the hand does: the wait for it to be still starts anew. */
const STIRS = ['pointermove', 'pointerout', 'pointerdown', 'pointerup', 'pointercancel', 'wheel', 'keydown', 'keyup']
/**
 * Whether nothing on that side may move: a card is open there, as a press that comes back to it blindly would give
 * another answer; the pointer rests there, the person types there, or an answer can be taken back on its row, for which
 * the time runs out.
 */
const isNeeded = ({ card, column }: Side) => {
  const on = document.activeElement as HTMLElement | null
  const around = column()?.parentElement
  const types = document.hasFocus() && !!on && !!around?.contains(on) && isTypedIn(on)
  return types || !!card() || !!around?.matches(':hover') || !!column()?.querySelector('.row-undo')
}

/**
 * How a card that moved by that many px is put back: the page is scrolled along, and where that is at its start, a gap
 * over the column takes up the rest; where it is at its end, `below` is the room to add under everything. `most` is how
 * far the page can be scrolled, less than nothing by what is free under a short one.
 */
export function takeUp(
  by: number,
  { scrolled, most, gap }: { scrolled: number; most: number; gap: number }
): { scrolled: number; gap: number; below: number } {
  if (by < 0) {
    const up = Math.min(scrolled, -by)
    return { scrolled: scrolled - up, gap: gap - by - up, below: 0 }
  }
  const closed = Math.min(gap, by)
  const to = scrolled + by - closed
  return { scrolled: to, gap: gap - closed, below: Math.max(0, to - most) }
}

/** How much of an added room can go without anything moving: what of it is out of sight. */
export const unseen = (room: number, outOfSight: number): number => Math.max(0, Math.min(room, Math.floor(outOfSight)))

const topOf = (element: Element) => element.getBoundingClientRect().top
/** Where a card stands, and where its body does. */
const placeOf = (card: Element) => {
  const body = card.querySelector(BODY)
  return { card: topOf(card), body: body && topOf(body) }
}
/** What the card asks, by the board and by what was read of it since, and the rows as they follow each other. */
const askedBy = (card: Element) =>
  ['data-asks', 'data-asked'].map((by) => card.querySelector(`[${by}]`)?.getAttribute(by)).join('\n')
const rowsNow = (column: Element) =>
  [...column.querySelectorAll('li[id]')].map((row) => row.getAttribute('id')).join('\n')
/** `rows`: as they were, for a row of the list; null for a button of the card. */
type Rest = { on: Element; top: number; asked: string; rows: string | null }
/** The button in the body of the card, or the row under the card, that the pointer rests on, and where it stands. */
function restsOn(card: Element, column: Element): Rest | null {
  const button = [...column.querySelectorAll(':hover')].filter((one) => one.matches(BUTTONS)).at(-1)
  const isInCard = !!button && card.contains(button)
  const on = isInCard ? button.closest(BODY) && button : button?.closest('li[id]')
  if (!on || (!isInCard && topOf(on) < card.getBoundingClientRect().bottom)) return null
  return { on, top: topOf(on), asked: askedBy(card), rows: isInCard ? null : rowsNow(column) }
}
/**
 * How far that went by itself; null where it is gone, where the card is about to ask something else in its place, or
 * where the rows follow each other otherwise now: a row is not followed to another place.
 */
function wentUnder(card: Element, column: Element, { on, top, asked, rows }: Rest): number | null {
  const isSame = on.isConnected && asked === askedBy(card) && (rows === null || rows === rowsNow(column))
  return isSame ? topOf(on) - top : null
}
/** What ends with the last row, where room under everything is added: not what scrolls, whose sticky lines that moves. */
const under = ({ scroller, column }: Side) => (scroller() === document.documentElement ? document.body : column()!)
/** How far it can be scrolled; less than nothing where it ends over the end of the panel, by what is free there. */
const canScroll = (side: Side, page = side.scroller()) =>
  page.scrollHeight > page.clientHeight
    ? page.scrollHeight - page.clientHeight
    : under(side).getBoundingClientRect().bottom - side.top() + page.scrollTop - page.clientHeight
type End = 'paddingTop' | 'paddingBottom'
type Added = { to: HTMLElement; own: number; px: number }
/** What a place in the list or in the open card is known by, whatever the width makes of the rest. */
const READ = ['h3', 'h4', 'p', 'li', 'tr', 'pre', 'blockquote', 'button'].join(', ')
const ROW = 'button.item'
/** These stay in view however far it is scrolled: no place is known by them. */
const STUCK = '.send-bar, .to-replies'
/** What is read in the card, whose parts are drawn anew where the card comes to stand elsewhere. */
const readIn = (card: Element | null) => [...(card?.querySelector(BODY)?.querySelectorAll(READ) ?? [])]
/** Names a row by its item, and a part of the card by its words: the how many-th with just those. */
type Name = { row: string } | { words: string; nth: number }
const wordsOf = (one: Element) => `${one.localName} ${one.textContent}`
const sameAs = (card: Element | null, words: string) => readIn(card).filter((one) => wordsOf(one) === words)
function nameOf(one: Element): Name {
  if (one.matches(ROW)) return { row: one.getAttribute('data-key') ?? '' }
  const words = wordsOf(one)
  return { words, nth: sameAs(openCard(), words).indexOf(one) }
}
const named = (name: Name): Element | null =>
  'row' in name
    ? ([...document.querySelectorAll(ROW)].find((one) => one.getAttribute('data-key') === name.row) ?? null)
    : (sameAs(openCard(), name.words)[name.nth] ?? null)
/**
 * A place on a side: `into` of the height of what it is known by is `under` px under the edge of the view. `name` is
 * null where nothing is that it can be known by: then it is only as far from the top of the open card as it was, which
 * is `card` px under that edge, and with none open as far down as it was scrolled.
 */
type PlaceInView = { name: Name | null; into: number; under: number; card: number | null; scrolled: number }
const isKeyed = (row: Element | null) => !!row?.closest('li')?.contains(document.activeElement)
/**
 * In the list the row the keyboard is in where that is in view, else the head of the open card, else the first that
 * begins there, else what goes on over the whole of it, such as a long paragraph; in the item at the right only what
 * is read of it. Null at the very top, which stays the top.
 */
const placeInView = (side: Side): PlaceInView | null => {
  const scrolled = side.scroller().scrollTop
  if (!scrolled) return null
  const from = side.viewTop()
  const begins = (one: Element | null) => !!one && topOf(one) >= from && topOf(one) < globalThis.innerHeight
  const goesOn = (one: Element) => topOf(one) < from && one.getBoundingClientRect().bottom > from
  const card = side.card()
  const body = card?.querySelector(BODY)
  const at = { scrolled, card: body ? topOf(body) - from : null }
  const inList = [...(side.column()?.querySelectorAll(READ) ?? [])].filter(
    (one) => one.matches(ROW) || (card !== one && card?.contains(one))
  )
  const all = (side === LIST ? inList : readIn(card)).filter((one) => !one.closest(STUCK))
  const rows = all.filter((one) => one.matches(ROW))
  const first =
    [rows.find(isKeyed) ?? null, rows.find((row) => row === openRow()) ?? null].find(begins) ?? all.find(begins)
  if (first) return { ...at, name: nameOf(first), into: 0, under: topOf(first) - from }
  // the innermost of those one in another
  const around = all.filter(goesOn).at(-1)
  if (!around) return { ...at, name: null, into: 0, under: 0 }
  const into = (from - topOf(around)) / around.getBoundingClientRect().height
  return { ...at, name: nameOf(around), into, under: 0 }
}
type Places = { list: PlaceInView | null; item: PlaceInView | null }
const NOWHERE: Places = { list: null, item: null }
/** How far that side has to be scrolled to have that place where it was. */
const scrollTo = (side: Side, place: PlaceInView): number => {
  const on = place.name && named(place.name)
  const body = openCard()?.querySelector(BODY)
  const from = side.scroller().scrollTop - side.viewTop()
  if (!on) return place.card !== null && body ? from + topOf(body) - place.card : place.scrolled
  // a pinned thread stands over the list there
  if (!side.column()?.contains(on)) return 0
  const { top, height } = on.getBoundingClientRect()
  return from + top + place.into * height - place.under
}
/**
 * Takes what was in view to where it stands with another width. The open card goes from its row to the right side and
 * back: what was read of it is in view there, and its row at the left.
 */
function crossTo(list: PlaceInView | null, item: PlaceInView | null): void {
  const to = (side: Side, place: PlaceInView | null) => {
    side.scroller().scrollTop = place ? scrollTo(side, place) : 0
  }
  const row = openRow()
  const head = row && { name: nameOf(row), into: 0, under: 0, card: null, scrolled: 0 }
  const isOnCard = (place: PlaceInView | null) => !!place && (place.name ? 'words' in place.name : place.card !== null)
  if (ITEM.card()) {
    if (isOnCard(list)) to(ITEM, list)
    return to(LIST, isOnCard(list) ? head : list)
  }
  const at = list?.name && named(list.name)
  // with the keyboard in the list, or on its open row, that is what is looked at
  if (!openCard() || at === row || isKeyed(at ?? null)) return to(LIST, list)
  to(LIST, item ?? (list && head))
}

/**
 * Holds the open card on a side, and what was pressed there; the function it returns says that what is drawn next is not
 * done by the last press. `asked` counts the changes a press asked for that are not drawn yet: a card they put elsewhere
 * did not move by itself. Another `room` may have another scroll: what was in view there is in view here.
 */
function useSteadySide(side: Side, asked: { current: number }, room: Room): () => void {
  /** What is in view on both sides is kept by one of them: with another width one goes on in the other. */
  const nowInView = (): Places => (side === LIST ? { list: placeInView(LIST), item: placeInView(ITEM) } : NOWHERE)
  /** Where the person was in the list as it was last drawn or scrolled: a browser lays a new width out before it says so. */
  const last = useRef<{ room: Room; width: number; place: Places }>({ room, width: 0, place: NOWHERE })
  const pressed = useRef<{ on: Element | null; at: number; key?: boolean }>({ on: null, at: -BY_HAND_MS })
  const added = useRef(new Map<End, Added>())
  const addedTo = (to: HTMLElement, end: End) => {
    const one = added.current.get(end)
    return one?.to === to ? one : null
  }
  const roomIn = (to: HTMLElement, end: End) => addedTo(to, end)?.px ?? 0
  const add = (to: HTMLElement, end: End, px: number) => {
    const own = addedTo(to, end)?.own ?? parseFloat(getComputedStyle(to)[end])
    if (px) added.current.set(end, { to, own, px })
    else added.current.delete(end)
    to.style[end] = px ? `${own + px}px` : ''
  }
  useEffect(() => {
    const heard = (event: Event) => {
      pressed.current = { on: event.target as Element, at: Date.now(), key: event.type === 'keydown' }
    }
    const look = () => {
      if (last.current.width === globalThis.innerWidth) last.current.place = nowInView()
    }
    // what of added room was scrolled out of sight goes at once, as nothing moves
    const scrolled = (event: Event) => {
      if (side === LIST && ITEM.isScroll(event)) look()
      if (!side.isScroll(event)) return
      look()
      const page = side.scroller()
      const below = roomIn(under(side), 'paddingBottom')
      const past = below && unseen(below, page.scrollHeight - page.clientHeight - page.scrollTop)
      if (past) add(under(side), 'paddingBottom', below - past)
      const left = side.column()
      const gap = left ? roomIn(left, 'paddingTop') : 0
      const over = left && gap ? unseen(gap, side.top() - topOf(left)) : 0
      if (!left || !over) return
      const to = page.scrollTop - over
      add(left, 'paddingTop', gap - over)
      page.scrollTop = to
    }
    document.addEventListener('click', heard, true)
    document.addEventListener('keydown', heard, true)
    document.addEventListener('focusin', look)
    // a side tells of its scroll only on the way down to it
    document.addEventListener('scrollend', scrolled, true)
    return () => {
      document.removeEventListener('click', heard, true)
      document.removeEventListener('keydown', heard, true)
      document.removeEventListener('focusin', look)
      document.removeEventListener('scrollend', scrolled, true)
    }
  }, [])
  const isHeld = useRef(false)
  const untilStill = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  /** Takes all added room away: what is in view moves by what of it was in view. */
  const closeRoom = () => {
    const left = side.column()
    if (!left || !added.current.size) return
    const page = side.scroller()
    const gap = roomIn(left, 'paddingTop')
    const to = Math.max(0, page.scrollTop - gap)
    for (const [end, one] of [...added.current]) add(one.to, end, 0)
    page.scrollTop = to
    last.current.place = nowInView()
    movedUndrawn()
  }
  const closeOnceStill = () => {
    clearTimeout(untilStill.current)
    untilStill.current = setTimeout(() => {
      untilStill.current = undefined
      if (!isHeld.current && !isNeeded(side)) closeRoom()
    }, STILL_MS)
  }
  useEffect(() => {
    const stirred = ({ buttons }: Event & { buttons?: number }) => {
      if (buttons !== undefined) isHeld.current = buttons > 0
      closeOnceStill()
    }
    // no browser says that the pointer left a panel that was hidden
    const hidden = () => {
      if (document.visibilityState === 'hidden' && !side.card()) closeRoom()
    }
    const early = { passive: true, capture: true }
    STIRS.forEach((type) => document.addEventListener(type, stirred, early))
    document.addEventListener('visibilitychange', hidden)
    return () => {
      clearTimeout(untilStill.current)
      STIRS.forEach((type) => document.removeEventListener(type, stirred, true))
      document.removeEventListener('visibilitychange', hidden)
    }
  }, [])
  // read while the panel is still drawn as it was: what was pressed, else the open card
  const byHand = Date.now() - pressed.current.at < BY_HAND_MS
  const card = side.card()
  // a digit answers the open card with the keyboard on nothing
  const places =
    byHand && pressed.current.on !== document.body
      ? PRESSED_IN.map((part) => pressed.current.on?.closest(part))
      : [card?.closest('.thread') ?? card]
  const before = {
    places: places.flatMap((on) => (on ? [{ on, top: topOf(on) }] : [])),
    // pressed in its body, or by a key that may come from anywhere: its row may be out of view
    inCard: byHand && card !== null && (pressed.current.key || !!pressed.current.on?.closest(BODY)),
    key: keyOf(card),
    place: card && placeOf(card),
    rest: card && !byHand ? restsOn(card, side.column()!) : null,
    width: globalThis.innerWidth,
    edge: side.top()
  }
  useLayoutEffect(() => {
    const was = last.current
    last.current = { room, width: globalThis.innerWidth, place: NOWHERE }
    hold(was.room === room ? null : was)
    last.current.place = nowInView()
    if (added.current.size && !untilStill.current) closeOnceStill()
  })
  const hold = (other: { place: Places } | null) => {
    const now = side.card()
    const { key, place, rest, width, edge } = before
    const left = side.column()
    if (!left || width !== globalThis.innerWidth) return
    const page = side.scroller()
    const below = added.current.get('paddingBottom')
    // the page of a wide panel has no end to add room to
    if (below && below.to !== under(side)) add(below.to, 'paddingBottom', 0)
    // with another room the list may be scrolled by something else: what was in view there is in view here
    if (other) {
      if (side === LIST) crossTo(other.place.list, other.place.item)
      return
    }
    // what comes over both sides, or goes, moves no row of a list that is scrolled
    const pushed = side.top() - edge
    const holdsNothing = byHand ? !before.places.some(({ on }) => left.contains(on)) : !before.places.length
    // another item at the right opens where it was left
    const isSameItem = side === LIST || keyOf(now) === key
    if (holdsNothing && isSameItem && pushed && page.scrollTop) page.scrollTop += pushed
    if (!before.places.length || (!byHand && keyOf(now) !== key)) return
    const held = before.places.find(({ on }) => left.contains(on))
    /** How far the open card went by itself, its body where it had one. */
    const went = () => {
      const to = placeOf(now!)
      return to.body !== null && place!.body !== null ? to.body - place!.body : to.card - place!.card
    }
    const pressedOn = () => {
      if (!held) return 0
      // its choices were on screen, its top was not: folded, all of it would be out of view
      const isShut = held.on.matches('.qb.shut') || (before.inCard && !now)
      const top = isShut ? Math.max(held.top, side.viewTop() + EDGE_PX) : held.top
      return topOf(held.on) - top
    }
    // an open card that went to another place by itself, into a thread or out of it, is held as it was
    const moved = !asked.current && now !== card && now && keyOf(now) === key && (!byHand || !held)
    const rested = now && rest && wentUnder(now, left, rest)
    const by = rested ?? (now && place && (moved || (!byHand && now === card)) ? went() : pressedOn())
    if (Math.abs(by) < 1) return
    const to = takeUp(by, {
      scrolled: page.scrollTop,
      most: canScroll(side),
      gap: roomIn(left, 'paddingTop')
    })
    add(left, 'paddingTop', to.gap)
    if (to.below) add(under(side), 'paddingBottom', roomIn(under(side), 'paddingBottom') + Math.ceil(to.below))
    page.scrollTop = to.scrolled
  }
  return () => {
    pressed.current = { on: null, at: -BY_HAND_MS }
  }
}

/** Holds what is on each side. */
export function useSteadyCards(asked: { current: number }, room: Room): () => void {
  const sides = [useSteadySide(LIST, asked, room), useSteadySide(ITEM, asked, room)]
  return () => sides.forEach((holds) => holds())
}
