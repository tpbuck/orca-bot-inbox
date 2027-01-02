// The rows of the list move by themselves: a bot asks something, an answer leaves, an hour goes by. A press meant for
// one row must not act on the one that slid under the pointer, however long ago. So a row's buttons take a press only
// on the row the person last moved the pointer on; that one is marked, and the buttons of any other look off.
import { useEffect, useLayoutEffect, useRef } from '../vendor/preact.mjs'
import { UNDO_MS } from '../notes'
import type { ItemDetail } from '../protocol'
import { isTypedIn } from './keys'
import { isListScroll, isListWheel } from './sides'

/** A hand on the mouse trembles by this many px: it has not moved to the row that slid under the pointer. */
const TREMBLE_PX = 4
/** Whatever takes a press. */
const PRESSED = 'button, a, summary, label, select'
const MARK = 'data-at-hand'
const REFUSED = 'data-refused'
/** What only opens an item: brought under the pointer by the wheel, it takes a press too. An answer does not. */
const OPENS = '.item'
/** For how long after a turn of the wheel the list scrolls by it. */
const WHEEL_MS = 300

type About = { item: string | null; asks: string | null }

/** What a press on the row is about: its item, or the part of a card it is, and the question its check answers, the silence its nudge ends, or that it can be cleared, while it has one. */
const aboutRow = (row: Element): About => ({
  item: row.getAttribute('id'),
  asks: row.querySelector('.line-acts, .nudge, .clear')?.getAttribute('data-asks') ?? null
})

/**
 * Follows the pointer; the function it returns says whether an element is in the row the pointer was moved on, and that
 * row still is about what it was then.
 */
function useHand(rows: string, aboutOf: (row: Element) => About): (on: Element) => boolean {
  const rowOf = (element: Element | null) => element?.closest(rows) ?? null
  const hand = useRef<{ row: Element | null; about: About | null }>({ row: null, about: null })
  /** Where the pointer last moved with nothing slid under it, and where its row stood then. */
  const rest = useRef<{ x: number; y: number; top: number | undefined } | null>(null)
  const topOf = (row: Element | null) => row?.getBoundingClientRect().top
  const take = (row: Element | null) => {
    if (row !== hand.current.row) {
      hand.current.row?.removeAttribute(MARK)
      row?.setAttribute(MARK, '')
    }
    hand.current = { row, about: row && aboutOf(row) }
  }
  useEffect(() => {
    const moved = ({ clientX: x, clientY: y, target }: PointerEvent) => {
      const from = rest.current
      const { row } = hand.current
      // a browser also says the pointer moved when only what is under it did; a row that slid in part has its edge there
      const slid =
        from !== null && (rowOf(document.elementFromPoint(from.x, from.y)) !== row || topOf(row) !== from.top)
      if (slid && Math.hypot(x - from.x, y - from.y) <= TREMBLE_PX) return
      take(rowOf(target as Element))
      rest.current = { x, y, top: topOf(hand.current.row) }
    }
    let turning: ReturnType<typeof setTimeout> | undefined
    const turned = () => {
      clearTimeout(turning)
      turning = setTimeout(() => (turning = undefined), WHEEL_MS)
    }
    const scrolled = (event: Event) => {
      if (!isListScroll(event)) return
      const at = rest.current
      const row = turning !== undefined && at ? rowOf(document.elementFromPoint(at.x, at.y)) : null
      if (!row?.matches(OPENS)) return
      take(row)
      rest.current = { ...at!, top: topOf(row) }
    }
    // a finger comes down without having moved there
    document.addEventListener('pointermove', moved)
    document.addEventListener('pointerdown', moved)
    document.addEventListener('wheel', turned, { passive: true })
    // a side tells of its scroll only on the way down to it
    document.addEventListener('scroll', scrolled, { passive: true, capture: true })
    return () => {
      clearTimeout(turning)
      document.removeEventListener('pointermove', moved)
      document.removeEventListener('pointerdown', moved)
      document.removeEventListener('wheel', turned)
      document.removeEventListener('scroll', scrolled, true)
    }
  }, [])
  useLayoutEffect(() => {
    const { row, about } = hand.current
    if (!row || !about) return
    const now = aboutOf(row)
    // the same row goes on to another item or another question, or gets a button it had not: that was not what the
    // pointer was moved to
    if (now.item !== about.item || (now.asks !== null && now.asks !== about.asks)) take(null)
    else hand.current.about = { ...now, asks: now.asks ?? about.asks }
  })
  return (on) => rowOf(on) === hand.current.row
}

/** The button that took no press, which shows it until the pointer moves or presses again, and where that was. */
let refused: { on: Element; x: number; y: number } | null = null
/** Runs for a moment from each press that did nothing: one that was refused, or was on nothing that takes one. */
let pressing: ReturnType<typeof setTimeout> | undefined
const pressesOn = () => {
  clearTimeout(pressing)
  pressing = setTimeout(() => (pressing = undefined), SETTLE_MS)
}
const unmark = () => {
  refused?.on.removeAttribute(REFUSED)
  refused = null
}
/** Which press of a quick row of them is the first that may act: one that was refused did nothing. */
let first = 1
/**
 * Whether a press is the second of a double one, or a later one of a quick row: the same press as the one before, which
 * did something. The browser counts the refused ones too.
 */
export const isAgain = ({ detail }: MouseEvent): boolean => {
  if (detail <= 1) first = 1
  return detail > first
}
const didNothing = (event: MouseEvent) => {
  if (!isAgain(event)) first = event.detail + 1
}
/** On the Undo of an answer, while it can be taken back: the item that was answered. */
const UNDOES = 'data-undoes'
const undoRefused = new Set<(item: string) => void>()
const tellOfUndo = (on: Element) => {
  const item = on.closest(`[${UNDOES}]`)?.getAttribute(UNDOES)
  if (item) undoRefused.forEach((hear) => hear(item))
}
/** `hear` is told of each press and key that was kept from the Undo of an answer, with the item that was answered. */
export function useRefusedUndo(hear: (item: string) => void): void {
  const latest = useRef(hear)
  latest.current = hear
  useEffect(() => {
    const tell = (item: string) => latest.current(item)
    undoRefused.add(tell)
    return () => void undoRefused.delete(tell)
  }, [])
}
const refuse = (on: Element, event: MouseEvent, mark = '') => {
  const { clientX: x, clientY: y } = event
  // it is none for the other guards either
  event.preventDefault()
  didNothing(event)
  pressesOn()
  unmark()
  on.setAttribute(REFUSED, mark)
  refused = { on, x, y }
  tellOfUndo(on)
}

/**
 * The function it returns makes a press act only on the row the pointer was moved on. `rows` picks what counts as one:
 * the rows of the list, or the question boxes of a card, which fold and move likewise.
 */
export function useAtHand(rows = 'li'): (act: () => void) => (event: MouseEvent) => void {
  const isAtHand = useHand(rows, aboutRow)
  // a key on a button is a click without a count: it acts where the keyboard is. The second press of a double one is
  // the same press: it does not take back what the first did
  return (act) => (event) => {
    if (isAgain(event)) return
    const on = event.target as Element
    if (!event.detail || isAtHand(on)) act()
    else refuse(on.closest(PRESSED) ?? on, event)
  }
}

/** Keeps the keyboard where the first press of a double one took it: the second is the same press. */
export const keepsKeyboard = (event: MouseEvent): void => {
  if (isAgain(event) && !(event.target as Element).matches('textarea')) event.preventDefault()
}

/**
 * A button for an aimed press alone: one that answers, or takes an answer back, one of several choices, or a row of the
 * list. Its attribute says which one it is, `ASKED` around it to what.
 */
const AIMED = '[data-aimed]'
const ASKED = 'data-asked'
const aboutAimed = (button: Element): About => ({
  item: button.getAttribute('data-aimed'),
  asks: button.closest(`[${ASKED}]`)?.getAttribute(ASKED) ?? null
})

/** What a card asks, for `data-asked`: the item, its question, and every reply there is to it. */
export const askedOn = (item: string, question: string | null, asks: ItemDetail['decisions']): string =>
  JSON.stringify([item, question, ...asks.map((ask) => [ask.question, ...ask.replies.map(({ label }) => label)])])

/** For how long a press or a key does nothing once what it acts on became something else: it was meant for what was there before. */
const SETTLE_MS = 600
/** How near to where the pointer was when something moved under it a press is still one for what was there, while an answer could be taken back, unless the pointer has left that place or a press was refused there. */
const NEAR_PX = 24
/** By then what a press asked for is drawn, and scrolled to. */
const DRAWN_MS = 200

type Point = { x: number; y: number }
/** Where a button stood, and which one it was. */
type Stood = { box: DOMRect; is: string }
type Change = {
  /** Where each button stood that moved, came or came to be another one; null for one that was not there. */
  stood: Map<Element, DOMRect | null>
  /** It happened just now: no hand has followed it. */
  fresh: boolean
  /** Where the pointer was then, until it leaves that place or a press was refused there. */
  near: Point | null
  /** A card folded after a merge: presses that go on there are still for its button, until they pause. */
  merged: boolean
  /** A press was refused since. */
  refused: boolean
}
const between = (one: Point, other: Point) => Math.hypot(one.x - other.x, one.y - other.y)
const holds = ({ left, right, top, bottom }: DOMRect, { x, y }: Point) =>
  x >= left && x <= right && y >= top && y <= bottom
const whichIs = (button: Element): string => {
  const { item, asks } = aboutAimed(button)
  const acts = button.closest('.line-acts, .nudge, .clear')?.getAttribute('data-asks')
  return JSON.stringify([item, asks, acts, button.closest('li[id]')?.getAttribute('id')])
}

let lookAgain = () => {}
/** Says that something moved without anything being drawn. */
export const movedUndrawn = (): void => lookAgain()

/** What the person's own presses move, told as it happens. */
type OwnMoves = Record<'setsAside' | 'foldsMerged', () => () => void>

/**
 * `hasJustMoved` says of a press whether it can't have been meant for the button it is on: what stands at that very place came there
 * just now, or while the pointer rested there. It counts from the moment the button of the mouse goes down. What did not
 * move takes each press, and so does what a press of the person's own brought that was nowhere before, as a menu.
 *
 * `setsAside` is for a press that takes a row out of the list to go on with the next one: the pointer stays there for that
 * one. `foldsMerged` is for the card that folds after a merge: nobody goes on with the next row by pressing at that place.
 * Both return what ends this, once the change is drawn.
 */
function useJustMoved(): OwnMoves & {
  hasJustMoved: (button: Element, at: Point) => boolean
  undosStoodAt: (at: Point) => Element[]
} {
  const places = useRef(new Map<Element, Stood>())
  const changes = useRef(new Set<Change>())
  /** Those that count for the press under way, however long it is held. */
  const held = useRef<Change[]>([])
  const isDown = useRef(false)
  const byHand = useRef(false)
  const isTouch = useRef(false)
  /** The presses that are setting a row aside. */
  const aside = useRef(0)
  /** The cards that are folding after a merge. */
  const merges = useRef(0)
  const pointer = useRef<Point | null>(null)
  const isNear = ({ near }: Change, at: Point) => near !== null && between(near, at) <= NEAR_PX
  const counts = (change: Change, at: Point) =>
    change.fresh || (isNear(change, at) && (!change.refused || pressing !== undefined))
  const read = () => {
    const before = places.current
    places.current = new Map(
      [...document.querySelectorAll(PRESSED)].map((on) => [on, { box: on.getBoundingClientRect(), is: whichIs(on) }])
    )
    return before
  }
  const look = () => {
    const before = read()
    const stood: Change['stood'] = new Map()
    for (const [on, { box, is }] of places.current) {
      const was = before.get(on)
      if (was?.is !== is) {
        if (!byHand.current) stood.set(on, null)
      } else if (
        ['left', 'top', 'right', 'bottom'].some((side) => Math.abs(was.box[side as 'top'] - box[side as 'top']) >= 1)
      )
        stood.set(on, was.box)
    }
    if (!stood.size) return
    const near = aside.current ? null : pointer.current
    const change: Change = { stood, fresh: true, near, merged: merges.current > 0, refused: false }
    changes.current.add(change)
    if (isDown.current) held.current.push(change)
    setTimeout(() => (change.fresh = false), SETTLE_MS)
    setTimeout(() => changes.current.delete(change), UNDO_MS)
  }
  useLayoutEffect(look)
  useEffect(() => {
    const moved = ({ clientX: x, clientY: y, pointerType }: PointerEvent) => {
      isTouch.current = pointerType === 'touch'
      // a finger is nowhere once it is lifted
      pointer.current = isTouch.current ? null : { x, y }
      for (const change of changes.current) if (!isNear(change, { x, y })) change.near = null
    }
    const pressed = (event: PointerEvent) => {
      moved(event)
      isDown.current = true
      held.current = [...changes.current].filter((change) => counts(change, { x: event.clientX, y: event.clientY }))
    }
    const letGo = () => (isDown.current = false)
    /** What the person scrolls just now: the list, or the details and what else scrolls beside it. */
    const scrolling = { list: 0, other: 0 }
    const scrolls = (what: keyof typeof scrolling) => {
      scrolling[what]++
      setTimeout(() => scrolling[what]--, WHEEL_MS)
    }
    const turned = (event: Event) => {
      const isList = isListWheel(event)
      // what it brings under the pointer is looked for; over the details it brings nothing to the list
      if (isList) changes.current.forEach((change) => (change.near = null))
      scrolls(isList ? 'list' : 'other')
    }
    // each also scrolls by itself, as what it holds gets shorter: that moves everything under the pointer
    const scrolled = (event: Event) => {
      const what = isListScroll(event) ? 'list' : 'other'
      if (!scrolling[what] && !isDown.current && !isTouch.current) return look()
      scrolls(what)
      read()
    }
    const acted = (event: Event) => {
      // a key on a button is a click without a count
      if (event.type === 'click' && !(event as MouseEvent).detail) return
      if (event.type === 'keydown') {
        scrolls('list')
        scrolls('other')
      }
      byHand.current = true
      // by then what it changed is drawn
      setTimeout(() => {
        read()
        byHand.current = false
      })
    }
    lookAgain = look
    // a picture takes its place once it is read, without anything being drawn here
    document.addEventListener('load', look, true)
    document.addEventListener('scroll', scrolled, { capture: true, passive: true })
    document.addEventListener('pointermove', moved)
    document.addEventListener('pointerdown', pressed)
    document.addEventListener('pointerup', letGo)
    document.addEventListener('pointercancel', letGo)
    document.addEventListener('wheel', turned, { passive: true })
    document.addEventListener('click', acted, true)
    document.addEventListener('keydown', acted, true)
    globalThis.addEventListener('resize', read)
    return () => {
      lookAgain = () => {}
      document.removeEventListener('load', look, true)
      document.removeEventListener('scroll', scrolled, true)
      document.removeEventListener('pointermove', moved)
      document.removeEventListener('pointerdown', pressed)
      document.removeEventListener('pointerup', letGo)
      document.removeEventListener('pointercancel', letGo)
      document.removeEventListener('wheel', turned)
      document.removeEventListener('click', acted, true)
      document.removeEventListener('keydown', acted, true)
      globalThis.removeEventListener('resize', read)
    }
  }, [])
  /** Each Undo of an answer that stood there until just now: with several, nobody can tell which one a press was for. */
  const undosStoodAt = (at: Point) =>
    [...held.current, ...[...changes.current].filter((change) => counts(change, at))]
      .flatMap(({ stood }) => [...stood])
      .filter(([on, box]) => box && holds(box, at) && on.matches(`[${UNDOES}]`))
      .map(([on]) => on)
  const hasJustMoved = (button: Element, at: Point) => {
    const now = [...changes.current].filter((change) => counts(change, at))
    const isOther = [...held.current, ...now].some(({ stood }) => {
      const box = stood.get(button)
      return box !== undefined && !(box && holds(box, at))
    })
    // the refusal is shown there: once the pointer moved, the next press is for what stands there now
    if (isOther)
      for (const change of changes.current) {
        change.refused = true
        if (!change.merged) change.near = null
      }
    return isOther
  }
  const during = (moves: { current: number }) => () => {
    moves.current++
    return () => void setTimeout(() => moves.current--, DRAWN_MS)
  }
  return { hasJustMoved, undosStoodAt, setsAside: during(aside), foldsMerged: during(merges) }
}

/**
 * Keeps a press from every such button unless the pointer was moved on that very button, while it
 * answered the same: one that slid under a resting pointer, or came to mean something else there, would send an answer
 * nobody gave. Keeps it from any button at all that just moved there. The one refused is marked until the pointer moves.
 * Keys and typing go on as usual.
 *
 * Returns `setsAside` and `foldsMerged` of `useJustMoved`.
 */
export function useAimedPresses(): OwnMoves {
  const isAtHand = useHand(AIMED, aboutAimed)
  const { hasJustMoved, undosStoodAt, ...ownMoves } = useJustMoved()
  const latest = useRef(isAtHand)
  latest.current = isAtHand
  useEffect(() => {
    // before any button hears of it
    const pressed = (event: MouseEvent) => {
      // `useOnePress` may have kept it
      if (!event.detail) return
      const undos = undosStoodAt({ x: event.clientX, y: event.clientY })
      if (event.defaultPrevented) return undos.forEach(tellOfUndo)
      const on = event.target as Element
      const [pressable, aimed] = [on.closest('label') ?? on.closest(PRESSED), on.closest(AIMED)]
      // the second press of a double one is the same press
      const isSame = isAgain(event) && pressable !== null && refused?.on === pressable
      const came = pressable && (isSame || hasJustMoved(pressable, { x: event.clientX, y: event.clientY }))
      const button = came ? pressable : aimed && !latest.current(aimed) ? aimed : null
      unmark()
      if (!pressable) pressesOn()
      // what the press did not reach was an Undo that stood there
      if (button || !pressable) undos.forEach(tellOfUndo)
      if (!button) return
      event.stopPropagation()
      refuse(button, event)
    }
    const moved = ({ clientX, clientY }: PointerEvent) => {
      if (refused && Math.hypot(clientX - refused.x, clientY - refused.y) > TREMBLE_PX) unmark()
    }
    document.addEventListener('click', pressed, true)
    document.addEventListener('pointermove', moved)
    return () => {
      unmark()
      document.removeEventListener('click', pressed, true)
      document.removeEventListener('pointermove', moved)
    }
  }, [])
  return ownMoves
}

const KEY_REFUSED = 'data-key-refused'
/** On a button that sends the words in a field of its card. */
const SENDS = 'data-sends'
/** For how long a press or a key that was kept is marked. */
const MARKED_MS = 1_000

/**
 * Keeps Enter in a field, and a press that sends its words, while `isUnread`: another open panel changed them just now,
 * and nobody can have read what would be sent. `field` is the name of the field, null for any of the item.
 */
export function useReadFirst(isUnread: (item: string, field: string | null) => boolean): void {
  const latest = useRef(isUnread)
  latest.current = isUnread
  useEffect(() => {
    let unmark = () => {}
    const keep = (event: Event, on: Element, mark: string, value = '') => {
      event.preventDefault()
      event.stopPropagation()
      on.setAttribute(mark, value)
      const timer = setTimeout(() => unmark(), MARKED_MS)
      unmark = () => {
        clearTimeout(timer)
        on.removeAttribute(mark)
        unmark = () => {}
      }
    }
    const rowOf = (element: Element) => element.closest('li[id^="item-"]')
    const isNews = (row: Element, field: string | null) =>
      latest.current(row.getAttribute('id')!.slice('item-'.length), field)
    const keyed = (event: KeyboardEvent) => {
      unmark()
      // with the keyboard on nothing it is the document
      if (event.key !== 'Enter' || event.isComposing || event.target === document) return
      const on = event.target as HTMLElement
      const row = rowOf(on)
      if (row && isNews(row, on.getAttribute('data-field') ?? '')) keep(event, row, KEY_REFUSED)
    }
    const pressed = (event: MouseEvent) => {
      unmark()
      const button = (event.target as Element).closest(`[${SENDS}]`)
      const row = button && rowOf(button)
      if (!row || !isNews(row, null)) return
      // a key on a button is a click without a count
      if (event.detail) keep(event, button, REFUSED, 'unread')
      else keep(event, row, KEY_REFUSED)
    }
    globalThis.addEventListener('keydown', keyed, true)
    document.addEventListener('click', pressed, true)
    return () => {
      unmark()
      globalThis.removeEventListener('keydown', keyed, true)
      document.removeEventListener('click', pressed, true)
    }
  }, [])
}

/** The keys that open, answer, snooze or go to the chat. Those that only move on are never kept. */
const ACTS = /^(?:[1-9rc ]|Enter|ArrowRight)$/i

const DIGIT = /^[1-9]$/

/** How near to a press the next one is the same hand pressing again, while that may still be meant for the first. */
const AGAIN_PX = 24

/**
 * Keeps a second press from what came under the pointer as the first one folded or opened a card: a double one, and one
 * more because nothing seemed to happen. Near an answer that folded its card nothing takes one while it can be taken
 * back, which `canUndo` says of its row, nor later until the pointer has left that place; only its own Undo does once
 * the pointer moved there. The press refused is marked. A finger leaves as it is lifted.
 *
 * The function it returns says, during a press, that the card changes by it; `folded` is the row an answer folded.
 */
export function useOnePress(canUndo: (row: string) => boolean): (folded?: string) => void {
  type Place = { x: number; y: number }
  const pressing = useRef<(Place & { finger: boolean }) | null>(null)
  const done = useRef<(Place & { at: number; folded: string | undefined; moved: boolean; left: boolean }) | null>(null)
  useEffect(() => {
    const between = (one: Place, { clientX, clientY }: MouseEvent) => Math.hypot(clientX - one.x, clientY - one.y)
    const comesAgain = (event: MouseEvent) => {
      const one = done.current
      if (!one || !event.detail) return false
      const [far, since] = [between(one, event), Date.now() - one.at]
      if (since < SETTLE_MS) return far <= AGAIN_PX
      const isUndo = (event.target as Element).closest('.row-undo')?.closest('li')?.getAttribute('id') === one.folded
      if (one.folded === undefined || isUndo) return !one.moved && far <= TREMBLE_PX
      return (!one.left || canUndo(one.folded)) && far <= AGAIN_PX
    }
    // it takes the keyboard nowhere either
    const down = (event: MouseEvent) => {
      if (comesAgain(event)) event.preventDefault()
    }
    const clicked = (event: MouseEvent) => {
      if (comesAgain(event)) {
        event.preventDefault()
        event.stopPropagation()
        const on = (event.target as Element).closest('button')
        // sooner it is the same press still, which did what it was for
        if (!on || Date.now() - done.current!.at < SETTLE_MS) return didNothing(event)
        return refuse(on, event, 'again')
      }
      if (!event.detail) return
      const before = done.current
      pressing.current = { x: event.clientX, y: event.clientY, finger: (event as PointerEvent).pointerType === 'touch' }
      setTimeout(() => {
        pressing.current = null
        // one that another guard kept did nothing: the next one is still near the answer
        if (!event.defaultPrevented && done.current === before) done.current = null
      })
    }
    const moved = (event: PointerEvent) => {
      const one = done.current
      if (!one) return
      const far = between(one, event)
      if (far > TREMBLE_PX && Date.now() - one.at >= SETTLE_MS) one.moved = true
      if (far > AGAIN_PX) one.left = true
    }
    // what it brings under the pointer is looked for; over the details it brings nothing to the list
    const turned = (event: Event) => {
      if (done.current && isListWheel(event)) done.current.left = true
    }
    document.addEventListener('mousedown', down, true)
    document.addEventListener('click', clicked, true)
    document.addEventListener('pointermove', moved)
    document.addEventListener('pointerdown', moved)
    document.addEventListener('wheel', turned, { passive: true })
    return () => {
      document.removeEventListener('mousedown', down, true)
      document.removeEventListener('click', clicked, true)
      document.removeEventListener('pointermove', moved)
      document.removeEventListener('pointerdown', moved)
      document.removeEventListener('wheel', turned)
    }
  }, [])
  return (folded) => {
    const by = pressing.current
    if (by) done.current = { x: by.x, y: by.y, at: Date.now(), folded, moved: false, left: by.finger }
    // by a key: what the press before it folded is open again
    else if (done.current && folded === undefined) done.current.folded = undefined
  }
}

/** The item's row or card that a key acts on: the one the keyboard is in, or with the keyboard on nothing the open one. */
function keyedRow(): Element | null {
  const on = document.activeElement
  // each reply, and each item of a thread's list, stands in an `li` of its own
  if (on?.closest('li')) return on.closest('li[id^="item-"]')
  return on?.closest('button, a, summary, [tabindex]') ? null : document.querySelector('li.expanded')
}
/** What a key there is about: the item, the question its bot asks, and what its open card asks. */
const aboutKeys = (): (string | null)[] => {
  const row = keyedRow()
  return [
    row?.getAttribute('id') ?? null,
    row?.querySelector('button.item')?.getAttribute('data-asks') ?? null,
    row?.querySelector(`[${ASKED}]`)?.getAttribute(ASKED) ?? null
  ]
}

/** A card that opens, or is read, has become nothing else. */
const isOther = (before: readonly (string | null)[], now: readonly (string | null)[]) =>
  now.some((one, at) => one !== null && (before[at] ?? one) !== one)

/**
 * Keeps the keys that act from a row or a card for a moment once it went by itself from one item or question to
 * another: nobody can have read it yet. The row shows a key it did not take. What the person changed themselves, by a
 * key or a press, takes the next key at once, unless the key brought other questions to the card: it was meant for the
 * ones before, and may be pressed twice. A key held down never acts again. While `isGiven`, the keyboard came to
 * another item by itself and the person has not gone on from there: no time ends that wait, and `onKept` hears of each
 * key it kept. Runs after the keyboard was put back where it was (keyboard.ts).
 *
 * The function it returns says that a key just folded or opened a card: pressed twice, it does nothing there either.
 */
export function useSettledKeys(isGiven: () => boolean, onKept: () => void): () => void {
  const about = useRef<(string | null)[]>([])
  /** What the person is doing something with just now. */
  const byHand = useRef<'key' | 'pointer' | null>(null)
  /** The wait is for what a key brought: Enter waits in a field too. */
  const byKey = useRef(false)
  const settling = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  /** The last thing the person used was the keyboard. */
  const withKeys = useRef(false)
  const refused = useRef<Element | null>(null)
  const kept = useRef(onKept)
  kept.current = onKept
  const unmark = () => {
    refused.current?.removeAttribute(KEY_REFUSED)
    refused.current = null
  }
  const settled = () => {
    clearTimeout(settling.current)
    settling.current = undefined
    byKey.current = false
    if (!isGiven()) unmark()
  }
  const look = () => {
    if (settling.current === undefined && !isGiven()) unmark()
    const [before, now] = [about.current, aboutKeys()]
    about.current = now
    if (!isOther(before, now)) return
    settled()
    unmark()
    const isSwapped = before[0] === now[0] && before[2] !== null && now[2] !== null && before[2] !== now[2]
    byKey.current = byHand.current === 'key' && isSwapped
    if (!byHand.current || byKey.current) settling.current = setTimeout(settled, SETTLE_MS)
  }
  useLayoutEffect(look)
  useEffect(() => {
    const hand = (by: 'key' | 'pointer') => {
      if (settling.current === undefined && !isGiven()) unmark()
      byHand.current = by
      withKeys.current = by === 'key'
      // by then a key or a press has moved the keyboard, and drawn what it changed here
      setTimeout(() => {
        look()
        byHand.current = null
      })
    }
    const pointed = () => hand('pointer')
    // a key on a button is a click without a count
    const clicked = (event: MouseEvent) => {
      if (event.detail) pointed()
    }
    const refuse = (event: KeyboardEvent, row: Element | null) => {
      event.preventDefault()
      event.stopPropagation()
      if (settling.current === undefined && !isGiven()) return
      unmark()
      row?.setAttribute(KEY_REFUSED, '')
      refused.current = row
      if (/^(?: |Enter)$/.test(event.key)) tellOfUndo(event.target as Element)
      if (isGiven()) kept.current()
    }
    /** What Space was pressed on: a button hears of it once the key is let go. */
    let space: (string | null)[] | null = null
    const pressed = (event: KeyboardEvent) => {
      const acts = ACTS.test(event.key) && !event.metaKey && !event.ctrlKey && !event.altKey
      const waits = settling.current !== undefined || event.repeat || isGiven()
      // Enter in a field gives an answer too: it is the one key there that may come twice
      const twice = event.key === 'Enter' && !event.isComposing && (byKey.current || event.repeat)
      const row = waits && acts && (twice || !isTypedIn(event.target as HTMLElement)) ? keyedRow() : null
      if (event.key === ' ' && !event.repeat) space = aboutKeys()
      // with the keyboard on nothing only a digit acts
      if (row && (row.contains(document.activeElement) || DIGIT.test(event.key))) {
        refuse(event, row)
      } else hand('key')
    }
    const letGo = (event: KeyboardEvent) => {
      if (event.key !== ' ') return
      if (space && !isTypedIn(event.target as HTMLElement) && isOther(space, aboutKeys())) refuse(event, keyedRow())
      else hand('key')
      space = null
    }
    globalThis.addEventListener('keydown', pressed, true)
    globalThis.addEventListener('keyup', letGo, true)
    globalThis.addEventListener('pointerdown', pointed, true)
    document.addEventListener('click', clicked, true)
    document.addEventListener('focusin', look)
    return () => {
      settled()
      globalThis.removeEventListener('keydown', pressed, true)
      globalThis.removeEventListener('keyup', letGo, true)
      globalThis.removeEventListener('pointerdown', pointed, true)
      document.removeEventListener('click', clicked, true)
      document.removeEventListener('focusin', look)
    }
  }, [])
  return () => {
    if (!withKeys.current) return
    settled()
    byKey.current = true
    settling.current = setTimeout(settled, SETTLE_MS)
  }
}
