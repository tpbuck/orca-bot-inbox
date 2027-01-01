// The line to the script that stands before a sealed page (sealed-page.ts): it says what stands at a place, and how far
// the page is scrolled. The page can answer in its stead, so an answer is only ever a claim about a place the person
// pressed: nothing that comes over the line begins, changes or sends a note, and no other message of a page is heard.
import { claimFrom, type Claim, type Place } from '../notes'

/** How far a page is scrolled, and the room it has in its frame less its own scroll bars; 0 while it says none. */
export type PageView = { x: number; y: number; w: number; h: number }
export const TOP: PageView = { x: 0, y: 0, w: 0, h: 0 }

/** After this long a page has nothing to say of a place: nobody waits for it, a slow one may take a while. */
const SAYS_WITHIN_MS = 3_000
/** What a page says of its scroll counts once in this time, however often it says it. */
const MOVES_EVERY_MS = 10
/** No page is longer: a number past it is none. */
const MAX_PX = 10_000_000

const pxOf = (value: unknown): number =>
  typeof value === 'number' && value >= 0 && value <= MAX_PX ? Math.round(value) : 0
const pairOf = (value: unknown): [number, number] | null =>
  Array.isArray(value) ? [pxOf(value[0]), pxOf(value[1])] : null

export class PageLine {
  #port: MessagePort | null = null
  #waiting = new Map<number, (claim: Claim | null) => void>()
  #asked = 0
  #view = TOP
  #moving: ReturnType<typeof setTimeout> | undefined
  /** `moved` hears how far the page is scrolled, from its top on. */
  constructor(private readonly moved: (view: PageView) => void) {}

  /** Begins anew with the page the frame holds now. */
  connect(frame: { contentWindow?: Pick<Window, 'postMessage'> | null }): void {
    this.close()
    const { port1, port2 } = new MessageChannel()
    this.#port = port1
    port1.onmessage = ({ data }) => this.#hear(data)
    // a sealed page has no origin to name
    frame.contentWindow?.postMessage('marks', '*', [port2])
  }
  close(): void {
    this.#port?.close()
    this.#port = null
    clearTimeout(this.#moving)
    this.#moving = undefined
    this.#waiting.forEach((say) => say(null))
    this.#waiting.clear()
    this.#view = TOP
    this.moved(TOP)
  }
  #hear(data: { id?: unknown; scroll?: unknown; room?: unknown } | null): void {
    const scroll = pairOf(data?.scroll)
    if (scroll) {
      const [w, h] = pairOf(data?.room) ?? [0, 0]
      const next = { x: scroll[0], y: scroll[1], w, h }
      const now = this.#view
      if (next.x === now.x && next.y === now.y && next.w === now.w && next.h === now.h) return
      this.#view = next
      this.#moving ??= setTimeout(() => {
        this.#moving = undefined
        this.moved(this.#view)
      }, MOVES_EVERY_MS)
      return
    }
    // each place is answered once
    const say = this.#waiting.get(data?.id as number)
    this.#waiting.delete(data?.id as number)
    say?.(claimFrom(data))
  }
  /** What the page says stands there, in px of what is seen of it; null when it says nothing of use in time. */
  ask({ x, y, w = 0, h = 0 }: Place): Promise<Claim | null> {
    const id = ++this.#asked
    if (!this.#port) return Promise.resolve(null)
    return new Promise((resolve) => {
      const late = setTimeout(() => {
        this.#waiting.delete(id)
        resolve(null)
      }, SAYS_WITHIN_MS)
      this.#waiting.set(id, (claim) => {
        clearTimeout(late)
        resolve(claim)
      })
      this.#port!.postMessage({ id, at: [x, y, w, h] })
    })
  }
  /** The wheel turned over that place: what scrolls there does, else the page. */
  turn(x: number, y: number, dx: number, dy: number): void {
    this.#port?.postMessage({ turn: [x, y, dx, dy] })
  }
  scrollBy(dx: number, dy: number): void {
    this.#port?.postMessage({ by: [dx, dy] })
  }
  scrollTo(x: number, y: number): void {
    this.#port?.postMessage({ to: [Math.max(0, x), Math.max(0, y)] })
  }
}
