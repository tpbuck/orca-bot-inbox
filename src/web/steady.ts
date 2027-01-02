// Keeps the open card where it is on screen while what stands over it comes, goes or changes height by itself, the head
// of its own thread too: an
// answer that left moves its row and sends its thread to the bots, and a press on its way to a reply must not land on
// the one beside it. A row pressed open stays under the pointer too, whatever card folds over it, and a question
// box or a card stays where it is as it folds, or comes into view when its top was over the panel. A button the pointer
// rests on in the card, or on a row below it, stays under it when what is over that button changes by itself.
// The room all this takes at the top or the end goes again once nobody needs it.
import { useEffect, useLayoutEffect, useRef } from '../vendor/preact.mjs'
import { TREMBLE_PX } from './at-hand'
import { isTypedIn, keyRows } from './keys'
import type { Room } from './layout'
import { isListScroll, listScroller, scrollerTop, listViewTop } from './sides'

const CARD = '.left li.expanded'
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
/** For how long the hand has to be still before added room goes, and a press after that is no longer one on its way. */
const STILL_MS = 600
/** What only a hand does: where the keyboard is changes with what is drawn too, and is no sign of one. */
const ACTS = ['pointerdown', 'pointerup', 'pointercancel', 'wheel', 'keydown', 'keyup']
/** A browser says these too when only what is under the pointer changed. */
const MOVES = ['pointermove', 'pointerout']
/** These take an answer or a note back, for a few seconds only. */
const UNDO = '.row-undo, [data-aimed^="undo"], [data-aimed^="restore"]'
/**
 * Whether nothing on the left side may move: the pointer rests there, the person types there, or something can be taken
 * back there, for which the time runs out. An Undo whose time is over keeps its place, and is off.
 */
const isNeeded = () => {
  const on = document.activeElement as HTMLElement | null
  const types = document.hasFocus() && !!on?.closest('.left-side') && isTypedIn(on)
  const undos = document.querySelector('.left-side')?.querySelectorAll(UNDO) ?? []
  return (
    types ||
    !!document.querySelector('.left-side:hover') ||
    [...undos].some((one) => one.getAttribute('disabled') === null)
  )
}
/** On what a press shows that it came too soon. */
const TOO_SOON = 'data-too-soon'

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
const rowsNow = () => [...document.querySelectorAll('.left li[id]')].map((row) => row.getAttribute('id')).join('\n')
/** `rows`: as they were, for a row of the list; null for a button of the card. */
type Rest = { on: Element; top: number; asked: string; rows: string | null }
/** The button in the body of the card, or the row under the card, that the pointer rests on, and where it stands. */
function restsOn(card: Element): Rest | null {
  const button = [...document.querySelectorAll('.left :hover')].filter((one) => one.matches(BUTTONS)).at(-1)
  const isInCard = !!button && card.contains(button)
  const on = isInCard ? button.closest(BODY) && button : button?.closest('li[id]')
  if (!on || (!isInCard && topOf(on) < card.getBoundingClientRect().bottom)) return null
  return { on, top: topOf(on), asked: askedBy(card), rows: isInCard ? null : rowsNow() }
}
/**
 * How far that went by itself; null where it is gone, where the card is about to ask something else in its place, or
 * where the rows follow each other otherwise now: a row is not followed to another place.
 */
function wentUnder(card: Element, { on, top, asked, rows }: Rest): number | null {
  const isSame = on.isConnected && asked === askedBy(card) && (rows === null || rows === rowsNow())
  return isSame ? topOf(on) - top : null
}
/** What ends with the last row, where room under everything is added: not what scrolls, whose sticky lines that moves. */
const under = () =>
  listScroller() === document.documentElement ? document.body : document.querySelector<HTMLElement>('.left')!
/** How far it can be scrolled; less than nothing where it ends over the end of the panel, by what is free there. */
const canScroll = (page: HTMLElement) =>
  page.scrollHeight > page.clientHeight
    ? page.scrollHeight - page.clientHeight
    : under().getBoundingClientRect().bottom - scrollerTop() + page.scrollTop - page.clientHeight
type Side = 'paddingTop' | 'paddingBottom'
type Added = { to: HTMLElement; own: number; px: number }
/** What a place in the list or in the open card is known by, whatever the width makes of the rest. */
const READ = [
  '.left button.item',
  ...['h3', 'h4', 'p', 'li', 'tr', 'pre', 'blockquote', 'button'].map((one) => `.left li.expanded ${one}`)
].join(', ')
/** These stay in view however far it is scrolled: no place is known by them. */
const STUCK = '.send-bar, .to-replies'
/**
 * A place in the list: `into` of the height of what it is known by is `under` px under the edge of the view. `on` is
 * null where nothing is that it can be known by: then it is only as far down as it was scrolled.
 */
type PlaceInView = { on: Element | null; into: number; under: number; scrolled: number }
/**
 * The row the keyboard is in where that is in view, else the head of the open card, else the first that begins there,
 * else what goes on over the whole of it, such as a long paragraph; null at the very top, which stays the top.
 */
const placeInView = (): PlaceInView | null => {
  const scrolled = listScroller().scrollTop
  if (!scrolled) return null
  const from = listViewTop()
  const begins = (one: Element | null) => !!one && topOf(one) >= from && topOf(one) < globalThis.innerHeight
  const goesOn = (one: Element) => topOf(one) < from && one.getBoundingClientRect().bottom > from
  const keyed = document.activeElement && keyRows(document.activeElement as HTMLElement).own
  const open = document.querySelector(`${CARD} button.item`)
  const all = [...document.querySelectorAll(READ)].filter((one) => !one.closest(STUCK))
  const first = [keyed, open].find(begins) ?? all.find(begins)
  if (first) return { on: first, into: 0, under: topOf(first) - from, scrolled }
  // the innermost of those one in another
  const around = all.filter(goesOn).at(-1)
  if (!around) return { on: null, into: 0, under: 0, scrolled }
  return { on: around, into: (from - topOf(around)) / around.getBoundingClientRect().height, under: 0, scrolled }
}
/** How far what scrolls now has to be scrolled to have that place where it was. */
const scrollTo = (place: PlaceInView | null): number => {
  if (!place?.on?.isConnected) return place?.scrolled ?? 0
  const { top, height } = place.on.getBoundingClientRect()
  return listScroller().scrollTop + top + place.into * height - listViewTop() - place.under
}

/**
 * Holds the open card; the function it returns says that what is drawn next is not done by the last press. `asked` counts
 * the changes a press asked for that are not drawn yet: a card they put elsewhere did not move by itself. Another `room`
 * may have another scroll: what was in view there is in view here.
 */
export function useSteadyCards(asked: { current: number }, room: Room): () => void {
  /** Where the person was in the list as it was last drawn or scrolled: a browser lays a new width out before it says so. */
  const last = useRef<{ room: Room; width: number; place: PlaceInView | null }>({
    room,
    width: 0,
    place: null
  })
  const pressed = useRef<{ on: Element | null; at: number; key?: boolean }>({ on: null, at: -BY_HAND_MS })
  const added = useRef(new Map<Side, Added>())
  const addedTo = (to: HTMLElement, side: Side) => {
    const one = added.current.get(side)
    return one?.to === to ? one : null
  }
  const roomIn = (to: HTMLElement, side: Side) => addedTo(to, side)?.px ?? 0
  const add = (to: HTMLElement, side: Side, px: number) => {
    const own = addedTo(to, side)?.own ?? parseFloat(getComputedStyle(to)[side])
    if (px) added.current.set(side, { to, own, px })
    else added.current.delete(side)
    to.style[side] = px ? `${own + px}px` : ''
  }
  useEffect(() => {
    const heard = (event: Event) => {
      pressed.current = { on: event.target as Element, at: Date.now(), key: event.type === 'keydown' }
    }
    const look = () => {
      if (last.current.width === globalThis.innerWidth) last.current.place = placeInView()
    }
    // what of added room was scrolled out of sight goes at once, as nothing moves
    const scrolled = (event: Event) => {
      if (!isListScroll(event)) return
      look()
      const page = listScroller()
      const below = roomIn(under(), 'paddingBottom')
      const past = below && unseen(below, page.scrollHeight - page.clientHeight - page.scrollTop)
      if (past) add(under(), 'paddingBottom', below - past)
      const left = document.querySelector<HTMLElement>('.left')
      const gap = left ? roomIn(left, 'paddingTop') : 0
      const over = left && gap ? unseen(gap, scrollerTop() - topOf(left)) : 0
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
  const untilAimed = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  /** Takes all added room away: what is in view moves by what of it was in view. */
  const closeRoom = () => {
    const left = document.querySelector<HTMLElement>('.left')
    if (!left || !added.current.size) return
    const page = listScroller()
    const gap = roomIn(left, 'paddingTop')
    const to = Math.max(0, page.scrollTop - gap)
    const was = topOf(left) + gap
    for (const [side, one] of [...added.current]) add(one.to, side, 0)
    page.scrollTop = to
    last.current.place = placeInView()
    if (Math.abs(topOf(left) - was) < 1) return
    clearTimeout(untilAimed.current)
    untilAimed.current = setTimeout(() => (untilAimed.current = undefined), STILL_MS)
  }
  const closeOnceStill = () => {
    clearTimeout(untilStill.current)
    untilStill.current = setTimeout(() => {
      untilStill.current = undefined
      if (!isHeld.current && !isNeeded()) closeRoom()
    }, STILL_MS)
  }
  useEffect(() => {
    const at = { x: NaN, y: NaN }
    const acted = ({ buttons }: Event & { buttons?: number }) => {
      if (buttons !== undefined) isHeld.current = buttons > 0
      closeOnceStill()
    }
    const stirred = (event: Event) => {
      const { clientX: x, clientY: y } = event as PointerEvent
      if (x === at.x && y === at.y) return
      Object.assign(at, { x, y })
      acted(event)
    }
    const hidden = () => {
      if (document.visibilityState === 'hidden') closeRoom()
    }
    /** Whether the button went down before the person can have seen that the room went, and what it was kept from. */
    let isTooSoon = false
    let kept: { on: Element | null; x: number; y: number } | null = null
    const unmark = () => {
      kept?.on?.removeAttribute(TOO_SOON)
      kept = null
    }
    const down = ({ target }: PointerEvent) => {
      unmark()
      const on = target as Element
      isTooSoon = untilAimed.current !== undefined && !!on.closest('.left-side') && !on.closest(UNDO)
    }
    const pressed = (event: MouseEvent) => {
      // a key on a button is a click without a count
      if (!isTooSoon || !event.detail) return
      event.preventDefault()
      event.stopPropagation()
      kept = { on: (event.target as Element).closest(BUTTONS), x: event.clientX, y: event.clientY }
      kept.on?.setAttribute(TOO_SOON, '')
    }
    const wentOn = ({ clientX, clientY }: PointerEvent) => {
      if (kept && Math.hypot(clientX - kept.x, clientY - kept.y) > TREMBLE_PX) unmark()
    }
    const early = { passive: true, capture: true }
    ACTS.forEach((type) => document.addEventListener(type, acted, early))
    MOVES.forEach((type) => document.addEventListener(type, stirred, early))
    document.addEventListener('visibilitychange', hidden)
    document.addEventListener('pointerdown', down, true)
    document.addEventListener('pointermove', wentOn)
    document.addEventListener('click', pressed, true)
    return () => {
      clearTimeout(untilStill.current)
      clearTimeout(untilAimed.current)
      ACTS.forEach((type) => document.removeEventListener(type, acted, true))
      MOVES.forEach((type) => document.removeEventListener(type, stirred, true))
      document.removeEventListener('visibilitychange', hidden)
      document.removeEventListener('pointerdown', down, true)
      document.removeEventListener('pointermove', wentOn)
      document.removeEventListener('click', pressed, true)
    }
  }, [])
  // read while the panel is still drawn as it was: what was pressed, else the open card
  const byHand = Date.now() - pressed.current.at < BY_HAND_MS
  const card = document.querySelector<HTMLElement>(CARD)
  // a digit answers the open card with the keyboard on nothing
  const places =
    byHand && pressed.current.on !== document.body
      ? PRESSED_IN.map((part) => pressed.current.on?.closest(part))
      : [card?.closest('.thread') ?? card]
  const before = {
    places: places.flatMap((on) => (on ? [{ on, top: topOf(on) }] : [])),
    // pressed in its body, or by a key that may come from anywhere: its row may be out of view
    inCard: byHand && card !== null && (pressed.current.key || !!pressed.current.on?.closest(BODY)),
    id: card?.id,
    place: card && placeOf(card),
    rest: card && !byHand ? restsOn(card) : null,
    width: globalThis.innerWidth,
    edge: scrollerTop()
  }
  useLayoutEffect(() => {
    const was = last.current
    const roomNow = () => [...added.current.values()].reduce((all, { px }) => all + px, 0)
    const had = roomNow()
    last.current = { room, width: globalThis.innerWidth, place: null }
    hold(was.room === room ? null : was)
    last.current.place = placeInView()
    // an open card may be read, wherever the keyboard is: it moves only after the person did something since
    const isRead = !!document.querySelector(CARD)
    if (isRead && !byHand && roomNow() > had) {
      clearTimeout(untilStill.current)
      untilStill.current = undefined
    }
    if (added.current.size && !untilStill.current && !isRead) closeOnceStill()
  })
  const hold = (other: { place: PlaceInView | null } | null) => {
    const now = document.querySelector<HTMLElement>(CARD)
    const { id, place, rest, width, edge } = before
    const left = document.querySelector<HTMLElement>('.left')
    if (!left || width !== globalThis.innerWidth) return
    const page = listScroller()
    const below = added.current.get('paddingBottom')
    // the page of a wide panel has no end to add room to
    if (below && below.to !== under()) add(below.to, 'paddingBottom', 0)
    // with another room the list may be scrolled by something else: what was in view there is in view here
    if (other) {
      page.scrollTop = scrollTo(other.place)
      return
    }
    // what comes over both sides, or goes, moves no row of a list that is scrolled
    const pushed = scrollerTop() - edge
    const holdsNothing = byHand ? !before.places.some(({ on }) => left.contains(on)) : !before.places.length
    if (holdsNothing && pushed && page.scrollTop) page.scrollTop += pushed
    if (!before.places.length || (!byHand && now?.id !== id)) return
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
      const top = isShut ? Math.max(held.top, listViewTop() + EDGE_PX) : held.top
      return topOf(held.on) - top
    }
    // an open card that went to another place by itself, into a thread or out of it, is held as it was
    const moved = !asked.current && now !== card && now?.id === id && (!byHand || !held)
    const rested = now && rest && wentUnder(now, rest)
    const by = rested ?? (now && place && (moved || (!byHand && now === card)) ? went() : pressedOn())
    if (Math.abs(by) < 1) return
    const to = takeUp(by, {
      scrolled: page.scrollTop,
      most: canScroll(page),
      gap: roomIn(left, 'paddingTop')
    })
    add(left, 'paddingTop', to.gap)
    if (to.below) add(under(), 'paddingBottom', roomIn(under(), 'paddingBottom') + Math.ceil(to.below))
    page.scrollTop = to.scrolled
  }
  return () => {
    pressed.current = { on: null, at: -BY_HAND_MS }
  }
}
