// The one rule for the keyboard: it stays where the person put it. What the panel does by itself (a read that ends, an
// answer that left, a bot's change) moves it only from nothing, or from where it was when that began, and only while
// nothing else was pressed since. Every move that is not the press itself asks here first.
import { useEffect, useLayoutEffect, useRef } from '../vendor/preact.mjs'
import { isTypedIn } from './keys'

const CARD = 'li.expanded'
/** The keys that end a field themselves, as a press does: one that goes right after was not taken away. */
const ENDS = ['Enter', 'Escape']
const BY_HAND_MS = 100

/** How long nothing was typed until the panel has its keys back. */
const QUIET_MS = 1_000

/**
 * Keeps the keys from the panel until none was pressed for a moment: what is typed on, or a key held down, was for what
 * went. A field takes its own at once: only the person puts the keyboard there. With `whenever`, what is typed on may
 * also begin later, until the person presses something or the keyboard is on something again.
 */
export function keepKeysQuiet(whenever = false) {
  let last = whenever ? null : Date.now()
  const end = () => {
    globalThis.removeEventListener('keydown', hush, true)
    globalThis.removeEventListener('pointerdown', end, true)
  }
  const hush = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement
    if (isTypedIn(target) || (last !== null && Date.now() - last >= QUIET_MS) || (whenever && !onNothing()))
      return end()
    // a file opened meanwhile beside its card takes its own, and lets none through to the panel
    if (target.closest('.open-file')) return
    last = Date.now()
    event.stopPropagation()
  }
  globalThis.addEventListener('keydown', hush, true)
  if (whenever) globalThis.addEventListener('pointerdown', end, true)
}

const holder = () => document.activeElement as HTMLElement | null
/** The keyboard is on nothing: what had it is gone, or nothing was given it. */
const onNothing = () => {
  const on = holder()
  return !on || on === document.body || !on.isConnected
}

type MayMove = () => boolean

/**
 * Asked as something begins, each gives whether its end may still move the keyboard: `afterPress` for what a press asks
 * for, `byItself` for all else, which never goes on from a text field, not even one that went.
 */
export function useKeyboard(): { afterPress: () => MayMove; byItself: () => MayMove } {
  const presses = useRef(0)
  const endedAt = useRef(-BY_HAND_MS)
  useEffect(() => {
    const pressed = () => {
      presses.current++
      endedAt.current = Date.now()
    }
    const typed = (event: KeyboardEvent) => {
      if (ENDS.includes(event.key)) endedAt.current = Date.now()
    }
    globalThis.addEventListener('pointerdown', pressed, true)
    globalThis.addEventListener('keydown', typed, true)
    return () => {
      globalThis.removeEventListener('pointerdown', pressed, true)
      globalThis.removeEventListener('keydown', typed, true)
    }
  }, [])

  // read while the panel is still drawn as it was: a card that moves is taken out of the page or drawn anew
  const on = onNothing() ? null : (holder() as HTMLElement & Partial<HTMLTextAreaElement>)
  const card = on?.closest(CARD) ?? null
  const had = on && {
    on,
    card,
    id: card?.getAttribute('id'),
    typing: isTypedIn(on),
    caret: { selectionStart: on.selectionStart, selectionEnd: on.selectionEnd }
  }
  useLayoutEffect(() => {
    if (!had || !onNothing()) return
    const now = document.querySelector<HTMLElement>(CARD)
    const own = had.on.getAttribute('data-own')
    const again = had.on.isConnected
      ? had.on
      : !had.card || now?.getAttribute('id') !== had.id
        ? null
        : own !== null
          ? // also in the same card, whose question was replaced while nothing was typed yet
            now!.querySelector<HTMLElement>(`textarea[data-own="${own}"]`)
          : had.card.isConnected
            ? null
            : now!.querySelector<HTMLElement>('button.item')
    if (again) {
      again.focus({ preventScroll: true })
      if (had.typing) Object.assign(again, had.caret)
    }
    // the rest of a sentence is not for the panel's keys
    else if (had.typing && Date.now() - endedAt.current >= BY_HAND_MS) keepKeysQuiet(true)
  })

  const since = (typingToo: boolean): MayMove => {
    const [from, count] = [holder(), presses.current]
    if (!typingToo && !onNothing() && isTypedIn(from!)) return () => false
    return () => count === presses.current && (onNothing() || holder() === from)
  }
  return { afterPress: () => since(true), byItself: () => since(false) }
}
