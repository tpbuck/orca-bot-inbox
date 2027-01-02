// Where the keyboard goes as what it was on among the notes of a card or a picture is gone: a note that is removed, a
// Send that made room for its Undo, an Undo that is over. It stays among the notes, or goes to the head of their card;
// never on to a reply, which the next key would send. After a press of the mouse it is beside the buttons, on the head of
// their notes: the next Space is for the scroll, and must not send, or take back, what the mouse just did.
import { useEffect, useLayoutEffect, useRef } from '../vendor/preact.mjs'
import { openCard, openRow } from './keys'

/** What a button there does, and around them the question of their notes. */
const DOES = 'data-notes-do'
const OF = 'data-notes-of'
export const removes = (id: string) => `remove ${id}`
export const restores = (id: string) => `restore ${id}`
export const changes = (id: string) => `change ${id}`

const canTake = (one: Element) => one.isConnected && one.getAttribute('disabled') === null
const nameOf = (one: Element | null | undefined) => one?.getAttribute(DOES) ?? null

/** What is open over the panel or in the place of the details: its notes are on a card too. */
const OVER = 'dialog, .open-file'

/** What may come in the place of each, the first that is there. */
const NEXT: Record<string, string[]> = {
  send: ['undo', 'send'],
  again: ['undo', 'again'],
  undo: ['send', 'again'],
  arrived: [],
  'remove all': ['restore all'],
  'restore all': ['remove all'],
  // a field that closed by itself is no reason to send: on to the head of its part
  part: ['undo']
}

/** Called as the panel is drawn: what the keyboard is on is looked up before, and where it goes after. */
export function useNotesKeyboard(): void {
  /** The last press was one of the mouse, not of a key. */
  const byMouse = useRef(false)
  useEffect(() => {
    const pressed = ({ detail, target }: MouseEvent) => {
      byMouse.current = detail > 0
      const button = byMouse.current ? (target as Element).closest(`button[${DOES}]`) : null
      // Change opens a field, and is there again once that is done
      if (!button || nameOf(button)!.startsWith(changes(''))) return
      button.closest<HTMLElement>(`[${OF}]`)?.focus({ preventScroll: true })
    }
    const typed = () => void (byMouse.current = false)
    document.addEventListener('click', pressed, true)
    document.addEventListener('keydown', typed, true)
    return () => {
      document.removeEventListener('click', pressed, true)
      document.removeEventListener('keydown', typed, true)
    }
  }, [])
  const on = document.activeElement?.closest<HTMLElement>(`[${DOES}]`) ?? null
  const around = on?.closest<HTMLElement>(`[${OF}]`) ?? null
  const had = on &&
    around && {
      on,
      around,
      does: nameOf(on)!,
      of: around.getAttribute(OF),
      over: on.closest(OVER),
      closed: on.closest('.closed-notes') !== null,
      // the notes after it, then those before, the nearest first
      notes: (() => {
        const all = [...around.querySelectorAll(`[${DOES}]`)].map((one) => nameOf(one)!)
        const at = all.indexOf(nameOf(on)!)
        return [...all.slice(at + 1), ...all.slice(0, Math.max(at, 0)).reverse()].filter((name) =>
          name.startsWith(removes(''))
        )
      })()
    }
  useLayoutEffect(() => {
    if (!had) return
    const now = document.activeElement
    if (now === had.on ? canTake(had.on) : now && now !== document.body && now.isConnected) return
    const parts = [...document.querySelectorAll<HTMLElement>(`[${OF}]`)].filter(
      (one) => one.getAttribute(OF) === had.of && one.closest(OVER) === had.over
    )
    // its own part first: another one of the question has an Undo too
    const own = had.around.isConnected ? [had.around, ...parts.filter((one) => one !== had.around)] : parts
    const find = (name: string) =>
      own
        .flatMap((part) => [...part.querySelectorAll<HTMLElement>(`[${DOES}]`)])
        .find((one) => nameOf(one) === name && canTake(one))
    const [what, id] = had.does.split(' ') as [string, string | undefined]
    const wanted =
      NEXT[had.does] ??
      // drawn anew as its field comes and goes
      (what === 'change'
        ? [had.does, 'undo']
        : what === 'restore'
          ? [removes(id!), ...had.notes, 'send']
          : [...had.notes, 'send'])
    const isBeside = byMouse.current && what !== 'change'
    const next =
      (isBeside ? null : wanted.map(find).find(Boolean)) ??
      own[0] ??
      (isBeside ? had.over : null) ??
      (had.over || had.closed
        ? document.querySelector<HTMLElement>(
            had.over ? 'dialog .mark-toggle, .open-file .mark-toggle' : '.closed-notes-head'
          )
        : (openCard()?.querySelector<HTMLElement>('.ev-body') ?? openRow()))
    next?.focus({ preventScroll: true })
  })
}

/** A key held down acts once there: what comes in the place of a button must not take it on. */
export const onlyOnce = (event: KeyboardEvent): void => {
  if (event.repeat && (event.key === 'Enter' || event.key === ' ') && (event.target as Element).closest(`[${DOES}]`))
    event.preventDefault()
}
