// The one rule for the keyboard: it stays where the person put it. What the panel does by itself (a read that ends, an
// answer that left, a bot's change) moves it only from nothing, or from where it was when that began, and only while
// nothing else was pressed since. Every move that is not the press itself asks here first. A text field is stricter: it
// gives the keyboard only to itself, drawn anew, and when it is gone the letters typed on do nothing.
import { useEffect, useLayoutEffect, useRef } from '../vendor/preact.mjs'
import { isTypedIn } from './keys'

const CARD = 'li.expanded'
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
/**
 * `data-field` names a field, one of a kind in the panel, however often it is drawn anew. `data-question` names the
 * question it answers: asked again among others or alone, it has another field, and what is typed goes on there.
 */
const isSame = (one: HTMLElement | null, other: HTMLElement | null) =>
  one === other ||
  ['data-field', 'data-question'].some((name) => {
    const named = one?.getAttribute(name)
    return !!named && named === other?.getAttribute(name)
  })
/** The field where it is drawn now. */
const drawnNow = (field: HTMLElement) =>
  [...document.querySelectorAll<HTMLElement>('[data-field]')].find((one) => isSame(one, field))

type MayMove = () => boolean

/**
 * Asked as something begins, each gives whether its end may still move the keyboard: `afterPress` for what a press asks
 * for, `byItself` for all else, which never goes on from a text field, not even one that went. `asked` counts the
 * changes a press asked for that are not drawn yet: what they take away does not go on by itself.
 */
export function useKeyboard(asked: { current: number }): { afterPress: () => MayMove; byItself: () => MayMove } {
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
    }
    const typed = (event: KeyboardEvent) => {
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
    if (had.typing) {
      const again = had.on.isConnected ? had.on : drawnNow(had.on)
      again?.focus({ preventScroll: true })
      if (again?.matches('input, textarea')) Object.assign(again, had.caret)
      return
    }
    if (had.on.isConnected) return had.on.focus({ preventScroll: true })
    const now = document.querySelector<HTMLElement>(CARD)
    if (asked.current || !had.card || had.card.isConnected || now?.getAttribute('id') !== had.id) return
    now!.querySelector<HTMLElement>('button.item')?.focus({ preventScroll: true })
  })

  const since = (typingToo: boolean): MayMove => {
    look()
    const [from, count, typedIn] = [holder(), presses.current, field.current]
    if (!typingToo && typedIn) return () => false
    return () => count === presses.current && (onNothing() ? isSame(field.current, typedIn) : isSame(holder(), from))
  }
  return { afterPress: () => since(true), byItself: () => since(false) }
}
