// Marking a picture opened large, or a web page: a layer over it takes a press or a drag as a place, and the keyboard a cross that
// moves, and each place gets a note. The picture stays open, with its note and the keyboard in it, whatever its bot
// asks meanwhile: it holds the question it was opened for (app.ts). The layer is the panel's own: a page never gets the
// press, and is only asked what stands at the place (page-line.ts).
import { html, useEffect, useLayoutEffect, useRef, useState } from '../vendor/preact.mjs'
import { plainText } from '../detail'
import { t } from '../i18n'
import { claimText, isSameClaim, isSameThing, MAX_NOTE, type Claim, type Note, type Place } from '../notes'
import type { Picture } from '../pictures'
import { isAgain, keepsKeyboard } from './at-hand'
import { hasRoom, type DraftNote } from './draft-notes'
import { LargeDialog } from './large-dialog'
import { onlyOnce, removes } from './notes-keyboard'
import { groupsOf, isSameQuestion, nextNumber, standOf, type NoteGroup } from './notes-state'
import { GroupActs, isPast, noteField, notesOf, placeText, RestoreAll, standText, type NotesHere } from './notes-view'
import type { PageLine, PageView } from './page-line'
import { keyboardOnPicture, LargePicture, srcOf, stepPicture, usePictures } from './pictures-view'
import { cut } from './told-view'

type Point = { x: number; y: number }
type Size = { w: number; h: number }
/**
 * Where the picture is drawn in its stage, how many px it has itself, and the room there is around it: `seen` is the part
 * of that which is in sight, as far as it is scrolled.
 */
type Drawn = {
  left: number
  top: number
  width: number
  height: number
  own: Size
  stage: Size & { seen: Point & Size }
}
/** What the keys of the whole picture do on the layer; `escape` says whether there was anything to end. */
type LayerKeys = { escape: () => boolean; arrow: (event: KeyboardEvent) => void }

/** A drag shorter than this, in px on screen, is a press on a place. */
const DRAG_PX = 6
const px = Math.round
/** How far an arrow key moves the cross, in px on screen. */
const STEP_PX = 10
/** A wheel that turns by lines turns by this many px for each. */
const LINE_PX = 16
/** Within this long a second press on the same spot is one with the first. */
const TWICE_MS = 500
const ARROWS: Record<string, Point> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 }
}
/** The keys that scroll a page that is marked, by how many times what is seen of it. */
const PAGES: Record<string, number> = { PageUp: -1, PageDown: 1, ' ': 1, Home: -1_000_000, End: 1_000_000 }
const within = (value: number, most: number) => Math.min(Math.max(value, 0), most)
const boxOf = (a: Point, b: Point): Place => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  w: Math.abs(a.x - b.x),
  h: Math.abs(a.y - b.y)
})
/** What was drawn from one point to another: a box, or the first point when they are as good as one. */
const placeFrom = (a: Point, b: Point, scale: Point): Place =>
  Math.hypot((a.x - b.x) * scale.x, (a.y - b.y) * scale.y) < DRAG_PX ? a : boxOf(a, b)

/** The page is as wide as it was for the note no more: what it was put on may stand elsewhere. */
const isElsewhere = ({ file, size }: DraftNote, { w }: Size) => !!file.page && Math.abs(size.w - w) > 1
/** Places nearer to each other than this have their numbers side by side once they have changed. */
const BESIDE_PX = 22
/** A number, and how far apart two of them stand; so many of them make a row. */
const NUMBER_PX = 22
const NEXT_PX = 24
const IN_ROW = 5
/** The number of a mark that has changed stands this far out of its place. */
const OUT_PX = 11
/** Where it starts in one direction: before the place, or after it where there is no room, and never out of the page. */
function outOf(from: number, long: number, nth: number, room: number): number {
  const [before, after] = [-OUT_PX - NUMBER_PX - nth * NEXT_PX, long + OUT_PX + nth * NEXT_PX]
  const fits = (by: number) => from + by >= 0 && from + by + NUMBER_PX <= room
  if (fits(before)) return before
  if (fits(after)) return after
  const isSeen = from + long >= 0 && from <= room
  return isSeen ? within(from + before, room - NUMBER_PX) - from : before
}
/** What a number is drawn in beside its digits, its edge and that of its area with it, and the width of a digit. */
const AROUND_PX = 12
const DIGIT_PX = 8
/** Where a number starts beside its place: around its corner, moved inside where that would be over the edge of the stage. */
function numberAt({ x, y }: Point, number: number | null, { left, top, stage }: Drawn): Point {
  const wide = Math.max(NUMBER_PX, AROUND_PX + DIGIT_PX * String(number ?? '+').length) + 2
  const inside = (at: number, before: number, room: number, long: number) =>
    Math.min(Math.max(-OUT_PX, -before - at), room - before - long - at)
  return { x: inside(x, left, stage.w, wide), y: inside(y, top, stage.h, NUMBER_PX + 2) }
}
/** So much of a mark stays in sight on a page that is narrower now. */
const IN_SIGHT_PX = 12
/** Where its mark is drawn: at the edge of the page, where its place would be out of sight on one narrower now. */
const drawnAt = (note: DraftNote, own: Size): Place => {
  const { place } = note
  if (!isElsewhere(note, own)) return place
  const x = Math.min(place.x, own.w - IN_SIGHT_PX)
  return place.w === undefined ? { ...place, x } : { ...place, x, w: Math.min(place.w, own.w - x) }
}

/** Whether the item takes one more note, however long it gets. */
const roomFor = ({ all }: NotesHere) => hasRoom({ notes: [...all] })

/** The page under the layer: how far it is scrolled, the line to it, and how often something on it may have changed. */
type OnPage = { view: PageView; line: PageLine; stirs: number }
/** Nothing of a picture is scrolled under its layer: the two scroll as one. */
const STILL: Point = { x: 0, y: 0 }
const NONE: ReadonlySet<string> = new Set()

/** What the page says now counts once it has said so for this long: a thing that moves by itself never rests. */
const LASTS_MS = 700
/** Until then it is asked again this often. */
const ASK_AGAIN_MS = 250

/**
 * The notes at whose places the page says something else now than it did then: another picture was put there, or a box
 * inside it scrolled. A place that is out of sight, or of which the page says nothing, is as it was last.
 */
function useChanged(notes: readonly DraftNote[], page: OnPage | null, own: Size): ReadonlySet<string> {
  const [changed, setChanged] = useState(NONE)
  const asked = useRef(0)
  /** What the page says of a place since not long ago, and what makes that count. */
  const turning = useRef(new Map<string, { now: Claim; counts: ReturnType<typeof setTimeout> }>()).current
  const [again, setAgain] = useState(0)
  const told = notes.filter((note) => page && note.claim && !isElsewhere(note, own))
  const view = page?.view ?? { x: 0, y: 0 }
  const stay = (id: string) => {
    clearTimeout(turning.get(id)?.counts)
    turning.delete(id)
  }
  /** As `changed`, for the answers and timers that come between two drawings. */
  const isNow = useRef(NONE)
  const set = (id: string, is: boolean) => {
    if (isNow.current.has(id) === is) return
    const now = new Set(isNow.current)
    now[is ? 'add' : 'delete'](id)
    setChanged((isNow.current = now))
  }
  useEffect(() => () => [...turning.keys()].forEach(stay), [])
  useEffect(() => {
    const seen = told.flatMap(({ id, claim, place }) => {
      const [x, y, w = 0, h = 0] = [place.x - view.x, place.y - view.y, place.w, place.h]
      const isSeen = x + w / 2 >= 0 && y + h / 2 >= 0 && x + w / 2 < own.w && y + h / 2 < own.h
      return isSeen ? [{ id, claim: claim!, at: { x, y, w, h } }] : []
    })
    const ask = ++asked.current
    for (const id of turning.keys()) if (!seen.some((one) => one.id === id)) stay(id)
    if (!seen.length) return
    let next: ReturnType<typeof setTimeout> | undefined
    void page!.line.askAll(seen.map(({ at }) => at)).then((answers) => {
      if (ask !== asked.current) return
      seen.forEach(({ id, claim }, at) => {
        const now = answers[at]
        if (!now) return
        if (isSameClaim(claim, now)) {
          stay(id)
          return set(id, false)
        }
        if (isNow.current.has(id)) return
        const before = turning.get(id)?.now
        // the same thing elsewhere is on its way for as long as it goes on; another thing may be any
        if (before && (isSameThing(claim, now) ? isSameClaim(before, now) : !isSameThing(claim, before))) return
        stay(id)
        turning.set(id, { now, counts: setTimeout(() => (stay(id), set(id, true)), LASTS_MS) })
      })
      if (turning.size) next = setTimeout(() => setAgain((times) => times + 1), ASK_AGAIN_MS)
    })
    return () => clearTimeout(next)
  }, [page?.stirs, again, view.x, view.y, own.w, own.h, told.map(({ id, claim }) => `${id} ${claim!.spot}`).join()])
  return changed
}

/**
 * The layer over the picture or the page. Places are in px of the picture itself, or of the page from its top; `scale`
 * is how many on screen one of them takes.
 */
export function MarkLayer({
  here,
  file,
  question,
  on,
  drawn,
  page = null,
  onFull,
  keys
}: {
  here: NotesHere
  file: Note['file']
  /** The question new notes are for. */
  question: Note['question']
  on: boolean
  drawn: Drawn
  page?: OnPage | null
  /** A note more was asked for than the item takes. */
  onFull: () => void
  /** Filled with what the keys of the picture do here. */
  keys: { current: LayerKeys | null }
}) {
  const strings = t().marks
  const layer = useRef<HTMLDivElement | null>(null)
  const { own } = drawn
  const scale = { x: drawn.width / own.w || 1, y: drawn.height / own.h || 1 }
  const from = useRef<Point | null>(null)
  const [drag, setDrag] = useState<Place | null>(null)
  const scroll: Point = page?.view ?? STILL
  const { seen } = drawn.stage
  /** What is in sight at this moment: the panel hears of a scroll a moment after it. */
  const sight = (): Point & Size => {
    if (page) return seen
    const { scrollLeft: x, scrollTop: y, clientWidth: w, clientHeight: h } = layer.current!.parentElement!
    return { x, y, w, h }
  }
  /** The middle of what is seen of the picture, or of the page. */
  const middle = (): Point => {
    const seen = sight()
    return {
      x: drawn.width <= seen.w ? own.w / 2 : within((seen.x + seen.w / 2 - drawn.left) / scale.x, own.w),
      y: drawn.height <= seen.h ? own.h / 2 : within((seen.y + seen.h / 2 - drawn.top) / scale.y, own.h)
    }
  }
  /** Whether that point is where it can be seen, to a px. */
  const isSeen = (at: Point) => {
    const seen = sight()
    const [x, y] = [drawn.left + at.x * scale.x - seen.x, drawn.top + at.y * scale.y - seen.y]
    return x >= -1 && y >= -1 && x <= seen.w + 1 && y <= seen.h + 1
  }
  /** Where the cross of the keyboard is in what is seen, and the place where the box it draws began. */
  const [cross, setCross] = useState<(Point & { from: Point | null }) | null>(null)
  const notes = here.notes.filter((note) => note.file.id === file.id)
  /** The note that is open, and as it was begun: it is none yet until something is written in it. */
  const [open, setOpen] = useState<DraftNote | null>(null)
  const opened = useRef<string | null>(null)
  opened.current = open?.id ?? null
  const shown = open && (notes.find(({ id }) => id === open.id) ?? open)
  const isNew = open !== null && !notes.some(({ id }) => id === open.id)
  const shut = () => {
    if (shown && !isNew && !shown.text.trim()) here.onRemove([shown.id])
    setOpen(null)
  }
  const marks = [...notes, ...(isNew ? [open!] : [])]
  const changed = useChanged(marks, page, own)
  /** So many marks before it stand where its number would: each has changed, and gives way to a press on its place. */
  const beside = (note: DraftNote) =>
    marks
      .slice(0, marks.indexOf(note))
      .filter(
        (one) => changed.has(one.id) && Math.hypot(one.place.x - note.place.x, one.place.y - note.place.y) < BESIDE_PX
      ).length
  const close = () => {
    shut()
    // the next keys are for the layer, or for nothing
    layer.current?.focus({ preventScroll: true })
  }
  const begin = (place: Place) => {
    close()
    setCross(null)
    // what it says can't be sent any more, which is said over the page
    if (here.closed) return
    if (!roomFor(here)) return onFull()
    const id = crypto.randomUUID()
    setOpen({ id, number: nextNumber(here.all), question, file, place, size: own, text: '' })
    if (!page) return
    const seen = { ...place, x: place.x - scroll.x, y: place.y - scroll.y }
    void page.line.ask(seen).then((claim) => {
      // words nobody was shown are left out: the note may be closed by now
      if (!claim || opened.current !== id) return
      setOpen((now) => (now?.id === id ? { ...now, claim } : now))
      // something was written in it meanwhile
      const begun = latest.current.notes.find((note) => note.id === id)
      if (begun) latest.current.onPut({ ...begun, claim })
    })
  }
  const latest = useRef(here)
  latest.current = here
  useEffect(() => {
    if (on) layer.current?.focus({ preventScroll: true })
    else {
      setCross(null)
      shut()
    }
  }, [on])
  /** Where the last press began, and whether it came so soon after another that it is one with that. */
  const last = useRef<(Point & { target: Node; at: number; twice: boolean }) | null>(null)
  const began = ({ clientX: x, clientY: y, target }: PointerEvent) => {
    const before = last.current
    const twice = !!before && Date.now() - before.at < TWICE_MS && Math.hypot(before.x - x, before.y - y) <= DRAG_PX
    last.current = { x, y, target: target as Node, at: Date.now(), twice }
  }
  const at = (event: PointerEvent): Point => {
    const { left, top } = layer.current!.getBoundingClientRect()
    return {
      x: scroll.x + within((event.clientX - left) / scale.x, own.w),
      y: scroll.y + within((event.clientY - top) / scale.y, own.h)
    }
  }
  const style = ({ x, y, w, h }: Place) =>
    `left:${(x - scroll.x) * scale.x}px;top:${(y - scroll.y) * scale.y}px${w === undefined ? '' : `;width:${w * scale.x}px;height:${h! * scale.y}px`}`
  /** The place on the picture or page of a point of what is seen. */
  const placeOf = ({ x, y }: Point): Point => ({ x: x + scroll.x, y: y + scroll.y })
  keys.current = {
    escape: () => {
      if (from.current) {
        // the press goes on, and marks nothing any more
        from.current = null
        setDrag(null)
      } else if (shown) close()
      else if (cross?.from) setCross({ ...cross, from: null })
      else return false
      return true
    },
    arrow: (event) => {
      const arrow = ARROWS[event.key]!
      const isShown = cross !== null && isSeen(cross)
      const now = isShown ? cross : { ...middle(), from: cross?.from ?? null }
      // the first key only shows where it is, and so does the first after it was scrolled away
      const by = isShown ? { x: (arrow.x * STEP_PX) / scale.x, y: (arrow.y * STEP_PX) / scale.y } : STILL
      const moved = { x: within(now.x + by.x, own.w), y: within(now.y + by.y, own.h) }
      // at the edge of what is seen a page goes on under it
      if (page && by.x + by.y && moved.x === now.x && moved.y === now.y)
        page.line.scrollBy(arrow.x * STEP_PX, arrow.y * STEP_PX)
      setCross({ x: moved.x, y: moved.y, from: event.shiftKey ? (now.from ?? placeOf(now)) : null })
      layer.current?.focus({ preventScroll: true })
    }
  }
  useEffect(
    () => () => {
      keys.current = null
      opened.current = null
    },
    []
  )
  const byKey = (event: KeyboardEvent) => {
    if (!on || event.target !== layer.current) return
    const pages = page && PAGES[event.key === ' ' && event.shiftKey ? 'PageUp' : event.key]
    if (pages) {
      event.preventDefault()
      event.stopPropagation()
      return page.line.scrollBy(0, pages * own.h * 0.9)
    }
    if (!cross || event.key !== 'Enter' || event.repeat) return
    event.preventDefault()
    event.stopPropagation()
    // it was scrolled away: a note is for a place that is seen, so this press only shows where the cross is now
    if (!isSeen(cross)) return setCross({ ...middle(), from: null })
    begin(cross.from ? placeFrom(cross.from, placeOf(cross), scale) : placeOf(cross))
  }
  // the picture is drawn at its other size, or less of it is seen: the place of the note that is open stays in sight.
  // Nothing moves under a press
  useLayoutEffect(() => {
    if (page || !shown || from.current || isSeen(shown.place)) return
    const { x, y } = shown.place
    layer.current!.parentElement!.scrollTo(drawn.left + x * scale.x - seen.w / 2, drawn.top + y * scale.y - seen.h / 3)
  }, [scale.x, seen.w, seen.h])
  const crossed = useRef<HTMLSpanElement | null>(null)
  // at once: a moment later it would take back a scroll that came meanwhile
  useLayoutEffect(() => crossed.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' }), [cross])
  return html`<div
    class=${`mark-layer${on ? ' on' : ''}`}
    ref=${layer}
    role="group"
    aria-label=${strings.layer(file.name)}
    tabindex=${on ? '0' : '-1'}
    style=${`left:${drawn.left}px;top:${drawn.top}px;width:${drawn.width}px;height:${drawn.height}px`}
    onPointerDownCapture=${began}
    onPointerDown=${(event: PointerEvent) => {
      // with Control it opens the menu of the page
      if (!on || event.button !== 0 || event.ctrlKey || event.target !== layer.current) return
      event.preventDefault()
      if (last.current?.twice) return
      layer.current!.setPointerCapture(event.pointerId)
      from.current = at(event)
    }}
    onPointerMove=${(event: PointerEvent) => {
      if (from.current) setDrag(placeFrom(from.current, at(event), scale))
    }}
    onPointerUp=${(event: PointerEvent) => {
      if (!from.current) return
      const place = placeFrom(from.current, at(event), scale)
      from.current = null
      setDrag(null)
      begin(place)
    }}
    onPointerCancel=${() => {
      from.current = null
      setDrag(null)
    }}
    onKeyDown=${byKey}
    onWheel=${
      page &&
      ((event: WheelEvent) => {
        // the words of a note scroll by themselves
        if ((event.target as Element).closest('.note-box')) return
        event.preventDefault()
        const { left, top } = layer.current!.getBoundingClientRect()
        const px = event.deltaMode ? LINE_PX : 1
        page.line.turn(event.clientX - left, event.clientY - top, event.deltaX * px, event.deltaY * px)
      })
    }
  >
    ${drag?.w === undefined ? null : html`<span class="note-pin box" style=${style(drag)}></span>`}
    ${
      cross
        ? html`${
              cross.from
                ? html`<span class="note-pin box" style=${style(boxOf(cross.from, placeOf(cross)))}></span>`
                : null
            }<span class="mark-cross" ref=${crossed} style=${style(placeOf(cross))}></span
            ><span class="visually-hidden" role="status"
              >${strings.cross(placeText(cross.from ? boxOf(cross.from, placeOf(cross)) : placeOf(cross)))}</span
            >`
        : null
    }
    ${marks.map((note) => {
      const isOpen = note.id === open?.id
      const number = isNew && isOpen ? null : note.number
      const isGone = standOf(note, here.sendings).is !== 'unsent'
      const isOther = changed.has(note.id) && !isElsewhere(note, own)
      const at = drawnAt(note, own)
      const nth = isOther ? beside(note) : 0
      const around = { x: at.x * scale.x, y: at.y * scale.y }
      const inside = page ? null : numberAt(around, number, drawn)
      const out = `--left:${px(outOf(at.x - scroll.x, at.w ?? 0, nth % IN_ROW, own.w))}px;--top:${px(outOf(at.y - scroll.y, at.h ?? 0, Math.floor(nth / IN_ROW), own.h))}px`
      return html`<button
        key=${note.id}
        class=${`note-pin${note.place.w === undefined ? '' : ' box'}${isOpen ? ' open' : ''}${isGone ? ' gone' : ''}${isElsewhere(note, own) ? ' elsewhere' : ''}${isOther ? ' changed' : ''}`}
        style=${`${style(at)}${isOther ? `;${out}` : inside ? `;--left:${inside.x}px;--top:${inside.y}px` : ''}`}
        aria-label=${number === null ? strings.empty : `${strings.note(number)}: ${note.text}`}
        aria-expanded=${isOpen}
        data-aimed=${page ? `open ${note.id}` : undefined}
        title=${isOther ? `${note.text}\n${strings.changed}` : note.text}
        onFocus=${() => {
          // one that is scrolled away is reached by the keyboard all the same
          const [x, y] = [note.place.x - scroll.x, note.place.y - scroll.y]
          if (page && (x < 0 || y < 0 || x > own.w || y > own.h))
            page.line.scrollTo(note.place.x - own.w / 2, note.place.y - own.h / 3)
        }}
        onPointerDown=${(event: PointerEvent) => {
          // the keyboard stays in the note the first press opened
          if (last.current?.twice) event.preventDefault()
        }}
        onClick=${(event: MouseEvent) => {
          // a press that began on the picture, or the second of two, opened the note: it does not close it
          const isOwn = (event.currentTarget as Node).contains(last.current?.target ?? null)
          if (event.detail && (event.detail > 1 || !isOwn)) return
          close()
          if (!isOpen) setOpen(note)
        }}
      >
        <b>${number ?? '+'}</b>
      </button>`
    })}
    ${
      shown
        ? html`<${NoteBox}
            key=${shown.id}
            here=${here}
            note=${shown}
            number=${isNew ? null : shown.number}
            isChanged=${changed.has(shown.id)}
            fixed=${standOf(shown, here.sendings).is !== 'unsent'}
            drawn=${drawn}
            scale=${scale}
            scroll=${scroll}
            onClose=${close}
          />`
        : null
    }
  </div>`
}

/** A note on the picture was removed: the keyboard goes on with the next one, or after a key with what can be done with the others. */
function focusAfter(layer: HTMLElement, at: number, byKey: boolean): void {
  const pins = [...layer.querySelectorAll<HTMLElement>('button.note-pin')]
  const dialog = layer.closest('dialog, .open-file')
  const next =
    (at < 0 ? null : (pins[at] ?? pins.at(-1))) ??
    (byKey ? dialog?.querySelector<HTMLElement>('[data-notes-do="send"]') : null) ??
    (layer.matches('.on') ? layer : dialog?.querySelector<HTMLElement>('.mark-toggle'))
  // a key goes on with it where it is, a press leaves the picture as it stands
  next?.focus({ preventScroll: !byKey || !next.matches('.note-pin') })
}

/** The note of a place, at that place: its words, and what ends or removes it. One that was sent is only read. */
function NoteBox({
  here,
  note,
  number,
  isChanged,
  fixed,
  drawn,
  scale,
  scroll,
  onClose
}: {
  here: NotesHere
  note: DraftNote
  /** Null until something is written in it. */
  number: number | null
  /** The page shows something else at its place now. */
  isChanged: boolean
  fixed: boolean
  drawn: Drawn
  scale: Point
  scroll: Point
  onClose: () => void
}) {
  const strings = t().marks
  const box = useRef<HTMLDivElement | null>(null)
  const field = useRef<HTMLTextAreaElement | null>(null)
  const [tall, setTall] = useState(130)
  useLayoutEffect(() => setTall(box.current!.offsetHeight))
  useEffect(() => {
    ;(field.current ?? box.current!.querySelector('button'))?.focus({ preventScroll: true })
  }, [])
  const own = here.notes.filter(
    (one) => isSameQuestion(one.question, note.question) && standOf(one, here.sendings).is === 'unsent'
  )
  const { claim } = note
  const what = claim && claimText(claim)
  const isMoved = isElsewhere(note, drawn.own)
  const [x, y, h] = [note.place.x - scroll.x, note.place.y - scroll.y, note.place.h ?? 0]
  // in what is seen of the stage: a picture may be narrower than any words, and its place may be scrolled away
  const { seen } = drawn.stage
  const width = Math.min(280, seen.w - 12)
  const [west, north] = [seen.x - drawn.left, seen.y - drawn.top]
  const left = Math.max(west + 6, Math.min(x * scale.x - 14, west + seen.w - width - 6))
  const under = (y + h) * scale.y + 18
  const free = under + tall < north + seen.h ? under : y * scale.y - tall - 18
  const top = Math.max(north + 6, Math.min(free, north + seen.h - tall - 6))
  // of the notes on this picture, which stand here in the order of their places on the layer
  const at = here.notes.filter(({ file }) => file.id === note.file.id).findIndex(({ id }) => id === note.id)
  const name = number === null ? strings.yours : strings.note(number)
  return html`<div
    class="note-box"
    ref=${box}
    role="group"
    aria-label=${name}
    style=${`left:${left}px;top:${top}px;width:${width}px`}
    onPointerDown=${(event: PointerEvent) => event.stopPropagation()}
    onKeyDown=${(event: KeyboardEvent) => {
      const isSend = event.key === 'Enter' && (event.metaKey || event.ctrlKey)
      const isEnd = event.target === field.current && event.key === 'Enter' && !event.shiftKey
      // none of its keys is for the layer or the picture, but Tab goes on
      event.stopPropagation()
      if (event.isComposing || !(event.key === 'Escape' || isSend || isEnd)) return
      event.preventDefault()
      onClose()
      const ready = own.filter(({ text }) => text.trim())
      if (isSend && ready.length) here.onSend(ready)
    }}
  >
    <p class="note-at">
      <b class=${`mark-n${fixed ? ' gone' : ''}`}>${number ?? '+'}</b><span>${placeText(note.place)}</span>
    </p>
    ${
      what || claim?.under || claim?.count
        ? html`<p class="note-claim" title=${claim!.path}>
            ${what ? html`<span>${strings.calls(what)}</span>` : null}${claim!.path ? html`<span class="muted">${claim!.path}</span>` : null}${claim!.under ? html`<span>${strings.under(claim!.under)}</span>` : null}${claim!.count ? html`<span>${strings.numbered(claim!.count)}</span>` : null}
          </p>`
        : null
    }
    ${isMoved || isChanged ? html`<p class="note-other">${isMoved ? strings.elsewhere(px(note.size.w)) : strings.changed}</p>` : null}
    ${
      fixed
        ? html`<p class="note-said">${note.text}</p>`
        : html`<textarea
            ref=${field}
            rows="2"
            maxlength=${MAX_NOTE}
            aria-label=${number === null ? strings.placeholder : strings.words(number)}
            data-field=${noteField(note.id)}
            placeholder=${strings.placeholder}
            value=${note.text}
            onInput=${(event: Event) => here.onPut({ ...note, text: (event.target as HTMLTextAreaElement).value })}
          ></textarea>`
    }
    <p class="note-acts">
      <button class="small-button" data-aimed=${`done ${note.id}`} onClick=${onClose}>${strings.done}</button>${
        fixed
          ? null
          : html`<button
              class="act"
              data-aimed=${removes(note.id)}
              onClick=${(event: MouseEvent) => {
                const layer = box.current!.parentElement!
                here.onRemove([note.id])
                onClose()
                setTimeout(() => focusAfter(layer, at, !event.detail))
              }}
            >
              ${strings.remove}
            </button>`
      }
    </p>
  </div>`
}

/** The picture with the layer over it, which follows it as it is fitted or scrolled, or the panel changes its size. */
function MarkedPicture({ src, name, ...layer }: { src: string; name: string } & Record<string, unknown>) {
  const image = useRef<HTMLImageElement | null>(null)
  const [drawn, setDrawn] = useState<Drawn | null>(null)
  const measure = () => {
    const one = image.current
    if (!one?.naturalWidth) return
    const stage = one.parentElement!
    const [at, around] = [one.getBoundingClientRect(), stage.getBoundingClientRect()]
    // to the part of a px: of a long picture drawn small, a whole one is many
    const left = at.left - around.left + stage.scrollLeft
    const top = at.top - around.top + stage.scrollTop
    const room = {
      seen: { x: stage.scrollLeft, y: stage.scrollTop, w: stage.clientWidth, h: stage.clientHeight },
      w: Math.max(stage.clientWidth, left + at.width),
      h: Math.max(stage.clientHeight, top + at.height)
    }
    const own = { w: one.naturalWidth, h: one.naturalHeight }
    setDrawn({ left, top, width: at.width, height: at.height, own, stage: room })
  }
  useEffect(() => {
    const seen = new ResizeObserver(measure)
    const stage = image.current!.parentElement!
    seen.observe(image.current!)
    seen.observe(stage)
    stage.addEventListener('scroll', measure)
    return () => {
      seen.disconnect()
      stage.removeEventListener('scroll', measure)
    }
  }, [])
  return html`<img ref=${image} src=${src} alt=${name} onLoad=${measure} />
    ${drawn ? html`<${MarkLayer} drawn=${drawn} ...${layer} />` : null}`
}

/** A picture open over the panel, with the others it can be changed for and the question it is marked for. */
export type Large = {
  item: NotesHere['item']
  pictures: readonly Picture[]
  id: string
  /** Null for one that no question has: it is only looked at. */
  question: Note['question'] | null
}

/** How far a key scrolls a picture larger than the panel: in px, or in times what is seen of it. */
const SCROLLS: Record<string, Point & { pages?: true }> = {
  ArrowLeft: { x: -60, y: 0 },
  ArrowRight: { x: 60, y: 0 },
  ArrowUp: { x: 0, y: -60 },
  ArrowDown: { x: 0, y: 60 },
  ...Object.fromEntries(Object.entries(PAGES).map(([key, y]) => [key, { x: 0, y, pages: true }]))
}
/** Whether the key was for the scroll: where there is nothing to scroll that way it is for what else it does. */
function scrollByKey(event: KeyboardEvent): boolean {
  const target = event.target as HTMLElement
  const stage = (event.currentTarget as HTMLElement).querySelector('.large-stage')
  const by = SCROLLS[event.key === ' ' && event.shiftKey ? 'PageUp' : event.key]
  // Space presses the button it is on
  if (!stage || !by || (event.key === ' ' && target.closest('button'))) return false
  if (by.x ? stage.scrollWidth <= stage.clientWidth : stage.scrollHeight <= stage.clientHeight) return false
  // with another key it is a shortcut, of the browser or of nobody
  if (event.metaKey || event.ctrlKey || event.altKey) return true
  event.preventDefault()
  stage.scrollBy(by.x, by.pages ? by.y * stage.clientHeight * 0.9 : by.y)
  return true
}

/** All that was sent as one group, however many sendings it took: a line for each would cover the picture. */
function inOneLine(groups: readonly NoteGroup[]): NoteGroup[] {
  const sent = groups.filter(({ stand }) => stand.is === 'sent')
  const [latest] = sent
  if (!latest) return [...groups]
  const isSameWay = new Set(sent.map(({ stand }) => stand.is === 'sent' && !!stand.sending?.answer)).size === 1
  const all: NoteGroup = {
    key: 'sent',
    stand: isSameWay ? latest.stand : { is: 'sent', sending: null },
    notes: sent.flatMap(({ notes }) => notes)
  }
  return [...groups.filter((group) => !sent.includes(group)), all]
}

/** Under the picture: what becomes of the notes on its question, without going back to the card. */
function NotesBar({ here, question, full }: { here: NotesHere; question: Note['question']; full: boolean }) {
  const strings = t().marks
  const notes = here.notes.filter((note) => isSameQuestion(note.question, question) && note.text.trim())
  const removed = here.all.filter((note) => isSameQuestion(note.question, question) && !here.notes.includes(note))
  const isAsked = here.asks === question.id
  const line = here.state === 'unsaved' ? strings.unsaved : full && !roomFor(here) ? strings.full : null
  // it keeps one height, and grows over the edge of the picture: nothing moves under a press
  return html`<div class="notes-bar">
    <div class="notes-bar-in" onKeyDown=${onlyOnce}>
      ${[line, here.said].map((words) => (words ? html`<p class="error" role="alert">${words}</p>` : null))}
      ${
        removed.length
          ? html`<div
              class="notes-bar-part"
              tabindex="-1"
              data-notes-of=${notesOf(here, question)}
              data-notes-do="part"
            >
              <${RestoreAll} here=${here} notes=${removed} />
            </div>`
          : null
      }
      ${inOneLine(groupsOf(notes, here.sendings)).map((group) => {
        const { stand } = group
        return html`<div
          key=${group.key}
          class="notes-bar-part"
          tabindex="-1"
          data-notes-of=${notesOf(here, question)}
          data-notes-do="part"
        >
          ${
            stand.is === 'unsent'
              ? null
              : html`<span class="muted" role="status"
                  >${strings.count(group.notes.length)} ${standText(here, group)}.</span
                >`
          }
          <${GroupActs}
            here=${here}
            group=${group}
            withAnswer=${isAsked ? true : isPast(here, question) ? null : false}
            brief
          />
        </div>`
      })}
    </div>
  </div>`
}

/**
 * What a picture or page that is open offers for its marks, wherever it stands: the button that begins and ends the
 * marking, what is said over and under it, what its layer needs and what a key does. `onNewer` shows the one its bot
 * attached since under the same name: that is offered, never put in its place.
 */
export function useMarking({
  here,
  question,
  file,
  marking,
  onMarking,
  onNewer
}: {
  here: NotesHere
  /** Null for one that no question has: it is only looked at. */
  question: Note['question'] | null
  file: Note['file']
  marking: boolean
  onMarking: (on: boolean) => void
  onNewer: ((event: MouseEvent) => void) | null
}) {
  const strings = t().marks
  const { bot } = here.item
  const [full, setFull] = useState(false)
  useEffect(() => setFull(false), [file.id])
  const keys = useRef<LayerKeys | null>(null)
  const isReady = here.state === 'saved' || here.state === 'unsaved'
  const isMarked = marking && isReady && question !== null
  const unsent = here.notes.filter((note) => note.file.id === file.id && standOf(note, here.sendings).is === 'unsent')
  // why nothing can be marked is said where it was going to be
  const why = question === null || isReady ? null : here.state === 'reading' ? strings.reading : strings.unreadable
  const hint = why
    ? html`<p class="mark-hint error" role="status" title=${why}><span>${why}</span></p>`
    : here.closed
      ? html`<p class="mark-hint" role="status" title=${strings.closed}><span>${strings.closed}</span></p>`
      : onNewer
        ? html`<p class="mark-hint" role="status" title=${strings.newer(bot)}>
            <span>${strings.newer(bot)}</span
            ><button class="large-button" data-aimed="newer" onClick=${onNewer}>${strings.showNewer}</button>
          </p>`
        : question && isPast(here, question)
          ? html`<p class="mark-hint" role="status" title=${plainText(question.text)}>
              <span>${strings.askedSince(bot)} ${strings.about(cut(plainText(question.text)))}</span>
            </p>`
          : isMarked
            ? html`<p class="mark-hint muted" title=${`${strings.hint} ${strings.keysHint}`}>
                <span>${strings.hint} <span class="mark-keys">${strings.keysHint}</span></span>
              </p>`
            : null
  return {
    isMarked,
    hint,
    tool:
      question &&
      html`<button
        class=${`large-button mark-toggle${isMarked ? ' on' : ''}`}
        aria-pressed=${isMarked}
        title=${strings.keysHint}
        disabled=${!isReady || (here.closed && !isMarked)}
        onMouseDown=${keepsKeyboard}
        onClick=${(event: MouseEvent) => isAgain(event) || onMarking(!marking)}
      >
        ${isMarked ? strings.doneMarking : strings.markUp(unsent.length)}
      </button>`,
    bar: question && html`<${NotesBar} here=${here} question=${question} full=${full} />`,
    layer: { here, file, question, on: isMarked, onFull: () => setFull(true), keys },
    /** Whether the key was for the marks: Escape ends one thing of theirs at a time. */
    onKey(event: KeyboardEvent): boolean {
      if (event.key === 'Escape') {
        if (event.isComposing) return true
        if (!keys.current?.escape()) {
          if (!isMarked) return false
          onMarking(false)
        }
      } else {
        if (!isMarked || !ARROWS[event.key] || event.metaKey || event.ctrlKey || event.altKey) return false
        keys.current?.arrow(event)
      }
      event.preventDefault()
      return true
    }
  }
}

/** The picture opened large over the whole panel, and the marks on it. */
export function LargePictures({
  large,
  here,
  newer,
  onChange,
  onClosed
}: {
  large: Large
  here: NotesHere
  newer: Large | null
  onChange: (large: Large) => void
  onClosed: () => void
}) {
  const { item, pictures, id, question } = large
  const { states } = usePictures(item, pictures)
  const [actual, setActual] = useState(true)
  const [marking, setMarking] = useState(false)
  const state = states[id]
  const src = srcOf(state)
  const seen = pictures.filter((picture) => picture.id === id || srcOf(states[picture.id]))
  const index = seen.findIndex((picture) => picture.id === id)
  const { name, at } = seen[index]!
  const change = (next: Large) => {
    setActual(true)
    onChange(next)
  }
  const step = (by: number) => change({ ...large, id: stepPicture(pictures, states, id, by) })
  const marks = useMarking({
    here,
    question,
    file: { id, name, ...(at === undefined ? {} : { at }) },
    marking,
    onMarking: setMarking,
    onNewer:
      newer &&
      ((event) => {
        change(newer)
        // the button pressed goes
        keyboardOnPicture(event)
      })
  })
  return html`<${LargeDialog}
    label=${name}
    keeps=${marks.isMarked ? '.large' : 'img, .large-button, .mark-layer, .large-says, .notes-bar'}
    onClosed=${onClosed}
    onKey=${(event: KeyboardEvent) => {
      if (marks.onKey(event) || (actual && scrollByKey(event))) return
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
      event.preventDefault()
      step(event.key === 'ArrowLeft' ? -1 : 1)
    }}
  >
    ${(close: () => void) =>
      html`<${LargePicture}
        pictures=${seen}
        index=${index}
        src=${src}
        actual=${actual}
        onStep=${step}
        onActual=${() => setActual(!actual)}
        onClose=${close}
        tool=${src && marks.tool}
        hint=${marks.hint && html`<div class="large-says">${marks.hint}</div>`}
        drawn=${
          src === null
            ? html`<p class="large-why muted" role="status">
                ${typeof state === 'string' ? t().picture.line(name, t().picture.why[state]) : t().picture.loading(name)}
              </p>`
            : question
              ? html`<${MarkedPicture} key=${id} src=${src} name=${name} ...${marks.layer} />`
              : undefined
        }
        foot=${marks.bar}
      />`}
  <//>`
}
