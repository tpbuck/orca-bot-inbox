// Marking a picture opened large: a layer over it takes a press or a drag as a place, and the keyboard a cross that
// moves, and each place gets a note. The picture stays open, with its note and the keyboard in it, whatever its bot
// asks meanwhile: it holds the question it was opened for (app.ts).
import { html, useEffect, useLayoutEffect, useRef, useState } from '../vendor/preact.mjs'
import { plainText } from '../detail'
import { t } from '../i18n'
import { MAX_NOTE, type Note, type Place } from '../notes'
import type { Picture } from '../pictures'
import { hasRoom, type DraftNote } from './draft-notes'
import { LargeDialog } from './large-dialog'
import { onlyOnce } from './notes-keyboard'
import { groupsOf, isSameQuestion, nextNumber, standOf, type NoteGroup } from './notes-state'
import { GroupActs, isPast, noteField, notesOf, placeText, RestoreAll, standText, type NotesHere } from './notes-view'
import { LargePicture, srcOf, stepPicture, usePictures } from './pictures-view'
import { cut } from './told-view'

type Point = { x: number; y: number }
type Size = { w: number; h: number }
/** Where the picture is drawn in its stage, how many px it has itself, and the room there is around it. */
type Drawn = { left: number; top: number; width: number; height: number; own: Size; stage: Size & { seen: number } }
/** What the keys of the whole picture do on the layer; `escape` says whether there was anything to end. */
type LayerKeys = { escape: () => boolean; arrow: (event: KeyboardEvent) => void }

/** A drag shorter than this, in px on screen, is a press on a place. */
const DRAG_PX = 6
/** How far an arrow key moves the cross, in px on screen. */
const STEP_PX = 10
/** Within this long a second press on the same spot is one with the first. */
const TWICE_MS = 500
const ARROWS: Record<string, Point> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 }
}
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

/** Whether the item takes one more note, however long it gets. */
const roomFor = ({ all }: NotesHere) => hasRoom({ notes: [...all] })

/** The layer over the picture. Places are in px of the picture itself; `scale` is how many on screen one of them takes. */
function MarkLayer({
  here,
  file,
  question,
  on,
  drawn,
  onFull,
  keys
}: {
  here: NotesHere
  file: Note['file']
  /** The question new notes are for. */
  question: Note['question']
  on: boolean
  drawn: Drawn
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
  /** Where the cross of the keyboard is, and where the box it draws began. */
  const [cross, setCross] = useState<(Point & { from: Point | null }) | null>(null)
  const notes = here.notes.filter((note) => note.file.id === file.id)
  /** The note that is open, and as it was begun: it is none yet until something is written in it. */
  const [open, setOpen] = useState<DraftNote | null>(null)
  const shown = open && (notes.find(({ id }) => id === open.id) ?? open)
  const isNew = open !== null && !notes.some(({ id }) => id === open.id)
  const shut = () => {
    if (shown && !isNew && !shown.text.trim()) here.onRemove([shown.id])
    setOpen(null)
  }
  const close = () => {
    shut()
    // the next keys are for the layer, or for nothing
    layer.current?.focus({ preventScroll: true })
  }
  const begin = (place: Place) => {
    close()
    setCross(null)
    if (!roomFor(here)) return onFull()
    setOpen({ id: crypto.randomUUID(), number: nextNumber(here.all), question, file, place, size: own, text: '' })
  }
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
    return { x: within((event.clientX - left) / scale.x, own.w), y: within((event.clientY - top) / scale.y, own.h) }
  }
  const style = ({ x, y, w, h }: Place) =>
    `left:${x * scale.x}px;top:${y * scale.y}px${w === undefined ? '' : `;width:${w * scale.x}px;height:${h! * scale.y}px`}`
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
      const now = cross ?? { x: own.w / 2, y: own.h / 2, from: null }
      // the first key only shows where it is
      const moved = cross
        ? {
            x: within(now.x + (arrow.x * STEP_PX) / scale.x, own.w),
            y: within(now.y + (arrow.y * STEP_PX) / scale.y, own.h)
          }
        : now
      setCross({ x: moved.x, y: moved.y, from: event.shiftKey ? (now.from ?? { x: now.x, y: now.y }) : null })
      layer.current?.focus({ preventScroll: true })
    }
  }
  useEffect(() => () => void (keys.current = null), [])
  const byKey = (event: KeyboardEvent) => {
    if (!on || !cross || event.key !== 'Enter' || event.repeat || event.target !== layer.current) return
    event.preventDefault()
    event.stopPropagation()
    begin(cross.from ? placeFrom(cross.from, cross, scale) : { x: cross.x, y: cross.y })
  }
  const crossed = useRef<HTMLSpanElement | null>(null)
  useEffect(() => crossed.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' }), [cross])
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
  >
    ${drag?.w === undefined ? null : html`<span class="note-pin box" style=${style(drag)}></span>`}
    ${
      cross
        ? html`${
              cross.from ? html`<span class="note-pin box" style=${style(boxOf(cross.from, cross))}></span>` : null
            }<span class="mark-cross" ref=${crossed} style=${style({ x: cross.x, y: cross.y })}></span
            ><span class="visually-hidden" role="status"
              >${strings.cross(placeText(cross.from ? boxOf(cross.from, cross) : cross))}</span
            >`
        : null
    }
    ${[...notes, ...(isNew ? [open!] : [])].map((note) => {
      const isOpen = note.id === open?.id
      const number = isNew && isOpen ? null : note.number
      const isGone = standOf(note, here.sendings).is !== 'unsent'
      return html`<button
        key=${note.id}
        class=${`note-pin${note.place.w === undefined ? '' : ' box'}${isOpen ? ' open' : ''}${isGone ? ' gone' : ''}`}
        style=${style(note.place)}
        aria-label=${number === null ? strings.empty : `${strings.note(number)}: ${note.text}`}
        aria-expanded=${isOpen}
        title=${note.text}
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
            fixed=${standOf(shown, here.sendings).is !== 'unsent'}
            drawn=${drawn}
            scale=${scale}
            onClose=${close}
          />`
        : null
    }
  </div>`
}

/** A note on the picture was removed: the keyboard goes on with the next one, or with what can be done with the others. */
function focusAfter(layer: HTMLElement, at: number): void {
  const pins = [...layer.querySelectorAll<HTMLElement>('button.note-pin')]
  const dialog = layer.closest('dialog')
  const next =
    (at < 0 ? null : (pins[at] ?? pins.at(-1))) ??
    dialog?.querySelector<HTMLElement>('[data-notes-do="send"]') ??
    (layer.matches('.on') ? layer : dialog?.querySelector<HTMLElement>('.mark-toggle'))
  next?.focus({ preventScroll: true })
}

/** The note of a place, at that place: its words, and what ends or removes it. One that was sent is only read. */
function NoteBox({
  here,
  note,
  number,
  fixed,
  drawn,
  scale,
  onClose
}: {
  here: NotesHere
  note: DraftNote
  /** Null until something is written in it. */
  number: number | null
  fixed: boolean
  drawn: Drawn
  scale: Point
  onClose: () => void
}) {
  const strings = t().marks
  const box = useRef<HTMLDivElement | null>(null)
  const field = useRef<HTMLTextAreaElement | null>(null)
  const [tall, setTall] = useState(130)
  useLayoutEffect(() => setTall(box.current!.offsetHeight))
  useEffect(() => {
    ;(field.current ?? box.current!.querySelector('button'))?.focus({ preventScroll: true })
    box.current!.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [])
  const own = here.notes.filter(
    (one) => isSameQuestion(one.question, note.question) && standOf(one, here.sendings).is === 'unsent'
  )
  const { x, y, h = 0 } = note.place
  // in the room of the stage: a picture may be narrower than any words
  const { stage } = drawn
  const width = Math.min(280, stage.seen - 12)
  const left = Math.max(6 - drawn.left, Math.min(x * scale.x - 14, stage.w - drawn.left - width - 6))
  const under = (y + h) * scale.y + 18
  const top = drawn.top + under + tall < stage.h ? under : Math.max(6 - drawn.top, y * scale.y - tall - 18)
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
      <button class="small-button" onClick=${onClose}>${strings.done}</button>${
        fixed
          ? null
          : html`<button
              class="act"
              onClick=${() => {
                const layer = box.current!.parentElement!
                here.onRemove([note.id])
                onClose()
                setTimeout(() => focusAfter(layer, at))
              }}
            >
              ${strings.remove}
            </button>`
      }
    </p>
  </div>`
}

/** The picture with the layer over it, which follows it as it is fitted or the panel changes its size. */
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
      seen: stage.clientWidth,
      w: Math.max(stage.clientWidth, left + at.width),
      h: Math.max(stage.clientHeight, top + at.height)
    }
    const own = { w: one.naturalWidth, h: one.naturalHeight }
    setDrawn({ left, top, width: at.width, height: at.height, own, stage: room })
  }
  useEffect(() => {
    const seen = new ResizeObserver(measure)
    seen.observe(image.current!)
    seen.observe(image.current!.parentElement!)
    return () => seen.disconnect()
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
          ? html`<div class="notes-bar-part" data-notes-of=${notesOf(here, question)}>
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
 * The picture opened large over the whole panel, and the marks on it. `newer` is one its bot attached since under the
 * same name: it is offered, never put in its place.
 */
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
  const strings = t().marks
  const { item, pictures, id, question } = large
  const { states } = usePictures(item, pictures)
  const [actual, setActual] = useState(false)
  const [marking, setMarking] = useState(false)
  const [full, setFull] = useState(false)
  const keys = useRef<LayerKeys | null>(null)
  const state = states[id]
  const src = srcOf(state)
  const seen = pictures.filter((picture) => picture.id === id || srcOf(states[picture.id]))
  const index = seen.findIndex((picture) => picture.id === id)
  const { name, at } = seen[index]!
  const file = { id, name, ...(at === undefined ? {} : { at }) }
  const isReady = here.state === 'saved' || here.state === 'unsaved'
  const unsent = here.notes.filter((note) => note.file.id === id && standOf(note, here.sendings).is === 'unsent')
  const isOver = question !== null && isPast(here, question)
  const change = (next: Large) => {
    setActual(false)
    setFull(false)
    onChange(next)
  }
  const step = (by: number) => change({ ...large, id: stepPicture(pictures, states, id, by) })
  const isMarked = marking && isReady
  // why nothing can be marked is said where it was going to be
  const why = question === null || isReady ? null : here.state === 'reading' ? strings.reading : strings.unreadable
  const hint = why
    ? html`<p class="mark-hint error" role="status">${why}</p>`
    : here.closed
      ? html`<p class="mark-hint" role="status">${strings.closed}</p>`
      : newer
        ? html`<p class="mark-hint" role="status" title=${strings.newer(item.bot)}>
            <span>${strings.newer(item.bot)}</span
            ><button class="large-button" data-aimed="newer" onClick=${() => change(newer)}>
              ${strings.showNewer}
            </button>
          </p>`
        : isOver
          ? html`<p class="mark-hint" role="status" title=${plainText(question.text)}>
              <span>${strings.askedSince(item.bot)} ${strings.about(cut(plainText(question.text)))}</span>
            </p>`
          : isMarked
            ? html`<p class="mark-hint muted">
                <span>${strings.hint} <span class="mark-keys">${strings.keysHint}</span></span>
              </p>`
            : null
  return html`<${LargeDialog}
    label=${name}
    keeps=${isMarked ? '.large' : 'img, .large-button, .mark-layer, .large-says, .notes-bar'}
    onClosed=${onClosed}
    onKey=${(event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (event.isComposing) return
        if (!keys.current?.escape()) {
          if (!isMarked) return
          setMarking(false)
        }
        return event.preventDefault()
      }
      if (isMarked && ARROWS[event.key] && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault()
        return keys.current?.arrow(event)
      }
      if (actual || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return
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
        tool=${
          question && src
            ? html`<button
                class=${`large-button mark-toggle${isMarked ? ' on' : ''}`}
                aria-pressed=${isMarked}
                title=${strings.keysHint}
                disabled=${!isReady}
                onClick=${() => setMarking(!marking)}
              >
                ${isMarked ? strings.doneMarking : strings.markUp(unsent.length)}
              </button>`
            : null
        }
        hint=${question ? html`<div class="large-says">${hint}</div>` : null}
        drawn=${
          src === null
            ? html`<p class="large-why muted" role="status">
                ${typeof state === 'string' ? t().picture.line(name, t().picture.why[state]) : t().picture.loading(name)}
              </p>`
            : question
              ? html`<${MarkedPicture}
                  key=${id}
                  src=${src}
                  name=${name}
                  here=${here}
                  file=${file}
                  question=${question}
                  on=${isMarked}
                  onFull=${() => setFull(true)}
                  keys=${keys}
                />`
              : undefined
        }
        foot=${question ? html`<${NotesBar} here=${here} question=${question} full=${full} />` : null}
      />`}
  <//>`
}
