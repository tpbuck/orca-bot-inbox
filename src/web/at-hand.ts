// The rows of the list move by themselves: a bot asks something, an answer leaves, an hour goes by. A press meant for
// one row must not act on the one that slid under the pointer, however long ago. So a row's buttons take a press only
// on the row the person last moved the pointer on; that one is marked, and the buttons of any other look off.
import { useEffect, useLayoutEffect, useRef } from '../vendor/preact.mjs'
import type { ItemDetail } from '../protocol'
import { isTypedIn } from './keys'
import { isListScroll, isListWheel } from './sides'

/** A hand on the mouse trembles by this many px: it has not moved to the row that slid under the pointer. */
export const TREMBLE_PX = 4
const MARK = 'data-at-hand'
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

/**
 * The function it returns makes a press act only on the row the pointer was moved on. `rows` picks what counts as one:
 * the rows of the list, or the question boxes of a card, which fold and move likewise.
 */
export function useAtHand(rows = 'li'): (act: () => void) => (event: MouseEvent) => void {
  const isAtHand = useHand(rows, aboutRow)
  // a key on a button is a click without a count: it acts where the keyboard is. The second press of a double one is
  // the same press: it does not take back what the first did
  return (act) => (event) => {
    if (event.detail > 1) return
    if (!event.detail || isAtHand(event.target as Element)) act()
  }
}

/** Keeps the keyboard where the first press of a double one took it: the second is the same press. */
export const keepsKeyboard = (event: MouseEvent): void => {
  if (event.detail > 1 && !(event.target as Element).matches('textarea')) event.preventDefault()
}

/**
 * A button for an aimed press alone: one that answers, or takes an answer back, one of several choices, or a row of the
 * list. Its attribute says which one it is, `ASKED` around it to what.
 */
const AIMED = '[data-aimed]'
const ASKED = 'data-asked'
const REFUSED = 'data-refused'
const KEY_REFUSED = 'data-key-refused'
const aboutAimed = (button: Element): About => ({
  item: button.getAttribute('data-aimed'),
  asks: button.closest(`[${ASKED}]`)?.getAttribute(ASKED) ?? null
})

/** What a card asks, for `data-asked`: the item, its question, and every reply there is to it. */
export const askedOn = (item: string, question: string | null, asks: ItemDetail['decisions']): string =>
  JSON.stringify([item, question, ...asks.map((ask) => [ask.question, ...ask.replies.map(({ label }) => label)])])

/**
 * Keeps a press from every such button unless the pointer was moved on that very button, while it
 * answered the same: one that slid under a resting pointer, or came to mean something else there, would send an answer
 * nobody gave. The one refused is marked until the pointer moves. Keys and typing go on as usual.
 */
export function useAimedPresses(): void {
  const isAtHand = useHand(AIMED, aboutAimed)
  const latest = useRef(isAtHand)
  latest.current = isAtHand
  useEffect(() => {
    let refused: Element | null = null
    let from = { x: 0, y: 0 }
    const forget = () => {
      refused?.removeAttribute(REFUSED)
      refused = null
    }
    // before any button hears of it
    const pressed = (event: MouseEvent) => {
      const button = (event.target as Element).closest(AIMED)
      if (!button || !event.detail || latest.current(button)) return
      event.preventDefault()
      event.stopPropagation()
      forget()
      refused = button
      from = { x: event.clientX, y: event.clientY }
      button.setAttribute(REFUSED, '')
    }
    const moved = ({ clientX, clientY }: PointerEvent) => {
      if (Math.hypot(clientX - from.x, clientY - from.y) > TREMBLE_PX) forget()
    }
    document.addEventListener('click', pressed, true)
    document.addEventListener('pointermove', moved)
    return () => {
      document.removeEventListener('click', pressed, true)
      document.removeEventListener('pointermove', moved)
    }
  }, [])
}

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

/** For how long a key does nothing once what it acts on became something else: it was pressed for what was there before. */
const SETTLE_MS = 600
/** The keys that open, answer, snooze or go to the chat. Those that only move on are never kept. */
const ACTS = /^(?:[1-9rc ]|Enter|ArrowRight)$/i

const DIGIT = /^[1-9]$/

/** How near to a press the next one is the same hand pressing again, while that may still be meant for the first. */
const AGAIN_PX = 24

/**
 * Keeps a second press from what came under the pointer as the first one folded or opened a card: a double one, and one
 * more because nothing seemed to happen. Near an answer that folded its card nothing takes one for `undoMs`, while it
 * can be taken back, nor later until the pointer has left that place; only its own Undo does once the pointer moved
 * there. The press refused is marked. A finger leaves as it is lifted.
 *
 * The function it returns says, during a press, that the card changes by it; `folded` is the row an answer folded.
 */
export function useOnePress(undoMs: number): (folded?: string) => void {
  type Place = { x: number; y: number }
  const pressing = useRef<(Place & { finger: boolean }) | null>(null)
  const done = useRef<(Place & { at: number; folded: string | undefined; moved: boolean; left: boolean }) | null>(null)
  const refused = useRef<(Place & { on: Element }) | null>(null)
  useEffect(() => {
    const between = (one: Place, { clientX, clientY }: MouseEvent) => Math.hypot(clientX - one.x, clientY - one.y)
    const isAgain = (event: MouseEvent) => {
      const one = done.current
      if (!one || !event.detail) return false
      const [far, since] = [between(one, event), Date.now() - one.at]
      if (since < SETTLE_MS) return far <= AGAIN_PX
      const isUndo = (event.target as Element).closest('.row-undo')?.closest('li')?.getAttribute('id') === one.folded
      if (one.folded === undefined || isUndo) return !one.moved && far <= TREMBLE_PX
      return (!one.left || since < undoMs) && far <= AGAIN_PX
    }
    const unmark = () => {
      refused.current?.on.removeAttribute(REFUSED)
      refused.current = null
    }
    // it takes the keyboard nowhere either
    const down = (event: MouseEvent) => {
      if (isAgain(event)) event.preventDefault()
    }
    const clicked = (event: MouseEvent) => {
      if (isAgain(event)) {
        event.preventDefault()
        event.stopPropagation()
        const on = (event.target as Element).closest('button')
        // sooner it is the same press still, which did what it was for
        if (!on || Date.now() - done.current!.at < SETTLE_MS) return
        unmark()
        on.setAttribute(REFUSED, 'again')
        refused.current = { on, x: event.clientX, y: event.clientY }
        return
      }
      if (!event.detail) return
      done.current = null
      pressing.current = { x: event.clientX, y: event.clientY, finger: (event as PointerEvent).pointerType === 'touch' }
      setTimeout(() => (pressing.current = null))
    }
    const moved = (event: PointerEvent) => {
      if (refused.current && between(refused.current, event) > TREMBLE_PX) unmark()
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
