// The pictures of the question a card asks: small above its replies, read once the card is open, one of them large
// among its evidence, and the large view a press opens over the panel. A picture that can't be read is one line saying why. Names come
// from bots and are only ever drawn as text; a picture is only ever an <img>, which runs no script.
import { html, useEffect, useState } from '../vendor/preact.mjs'
import { itemKey, type ItemKey } from '../items'
import type { BotItem, ItemAt } from '../protocol'
import type { Picture, PicturePart } from '../pictures'
import { t } from '../i18n'
import { Icon } from './icon'
import { LargeDialog } from './large-dialog'

/** Why a file does not show: as the worker says it, or a request that failed. */
export type Why = 'waiting' | 'unreachable' | Extract<PicturePart, { state: 'unshown' }>['reason'] | 'failed'
/** A picture read, as a data URL, or why it is not; `broken` when the browser can't draw its file. */
export type PictureState = { src: string } | Why | 'broken'
type States = Record<string, PictureState | undefined>

/** What a later try may change; the others stay as they are. */
const RETRIED: readonly unknown[] = ['waiting', 'unreachable', 'failed']
export const mayRetry = (state: unknown) => RETRIED.includes(state)
const srcOf = (state: PictureState | undefined) => (typeof state === 'object' ? state.src : null)

export type ReadPart = (input: ItemAt & { id: string; part: number }) => Promise<PicturePart>

/** Reads a picture or another file part after part, as base64, for as long as it is wanted; else why it is not read. */
export async function readParts(
  request: ReadPart,
  item: Pick<BotItem, 'number' | 'bot' | 'server'>,
  id: string,
  isWanted: () => boolean = () => true
): Promise<{ type: string; data: string } | Why> {
  try {
    let data = ''
    for (let part = 0; isWanted(); part++) {
      const answer = await request({ number: item.number, bot: item.bot, server: item.server, id, part })
      if (answer.state === 'unshown') return answer.reason
      if (answer.state !== 'read') return answer.state
      data += answer.data
      if (part + 1 >= answer.parts) return { type: answer.type, data }
    }
  } catch {
    // told below
  }
  return 'failed'
}

/** Reads one picture; whatever goes wrong is a state of it, never an error of the card. */
export async function loadPicture(
  request: ReadPart,
  item: Pick<BotItem, 'number' | 'bot' | 'server'>,
  id: string
): Promise<PictureState> {
  const read = await readParts(request, item, id)
  return typeof read === 'string' ? read : { src: `data:${read.type};base64,${read.data}` }
}

/**
 * Loads pictures one after the other while the card is open. A NAS that can't be reached is not asked again
 * for the rest: each try would wait out its connection.
 */
export async function loadPictures(
  ids: readonly string[],
  load: (id: string) => Promise<PictureState>,
  onState: (id: string, state: PictureState) => void,
  isOpen: () => boolean
): Promise<void> {
  let unreachable = false
  for (const id of ids) {
    if (!isOpen()) return
    const state: PictureState = unreachable ? 'unreachable' : await load(id)
    if (!isOpen()) return
    unreachable = state === 'unreachable'
    onState(id, state)
  }
}

/** The picture `by` steps from this one among those that can be seen, going around at either end. */
export function stepPicture(pictures: readonly Picture[], states: States, id: string, by: number): string {
  const seen = pictures.filter((picture) => srcOf(states[picture.id]))
  const at = seen.findIndex((picture) => picture.id === id)
  return seen[(at + by + seen.length) % seen.length]?.id ?? id
}

/** One picture large, with the others in a strip under it, a press on which makes it the large one. */
export function PictureThumbs({
  pictures,
  states,
  current = null,
  onPick = () => undefined,
  onOpen,
  onRetry,
  onBroken
}: {
  pictures: readonly Picture[]
  states: States
  /** The large one; the first that can be seen until another is picked. */
  current?: string | null
  onPick?: (id: string) => void
  onOpen: (id: string) => void
  onRetry: () => void
  onBroken: (id: string) => void
}) {
  if (!pictures.length) return null
  const strings = t().picture
  const drawn = pictures.filter(({ id }) => typeof (states[id] ?? {}) === 'object')
  const large = drawn.find(({ id }) => id === current) ?? drawn[0]
  const reading = (name: string) =>
    html`<div class="picture-reading" role="img" aria-busy="true" aria-label=${strings.loading(name)}></div>`
  const image = (id: string) => html`<img src=${srcOf(states[id])} alt="" onError=${() => onBroken(id)} />`
  const picture = ({ id, name }: Picture, note: string | null = null) =>
    states[id] === undefined
      ? html`<div key=${id} class="picture">${reading(name)}<span class="picture-name">${name}</span></div>`
      : html`<button
          key=${id}
          class="picture"
          title=${name}
          aria-label=${strings.open(name)}
          aria-haspopup="dialog"
          onClick=${() => onOpen(id)}
        >
          ${image(id)}
          <span class="picture-line"
            ><span class="picture-name">${name}</span>${note ? html`<span class="muted">${note}</span>` : null}</span
          >
        </button>`
  const refused = pictures.flatMap(({ id, name }) => {
    const state = states[id]
    return typeof state === 'string'
      ? [
          html`<p key=${id} class="picture-why muted">
            ${strings.line(name, strings.why[state])}${mayRetry(state) ? html` <button class="link" onClick=${onRetry}>${strings.retry}</button>` : null}
          </p>`
        ]
      : []
  })
  return html`<div class="pictures" role="group" aria-label=${strings.section}>
    ${
      large &&
      html`${picture(large, drawn.length > 1 ? strings.count(drawn.indexOf(large) + 1, drawn.length) : null)}
      ${
        drawn.length > 1
          ? html`<div class="picture-strip">
              ${drawn.map(({ id, name }) =>
                states[id] === undefined
                  ? html`<div key=${id}>${reading(name)}</div>`
                  : html`<button
                      key=${id}
                      title=${name}
                      aria-label=${name}
                      aria-pressed=${id === large.id}
                      onClick=${() => onPick(id)}
                    >
                      ${image(id)}
                    </button>`
              )}
            </div>`
          : null
      }`
    }
    ${refused}
  </div>`
}

/** What the large view holds: its name and buttons, then the picture, fitted to the panel or at its own size. */
export function LargePicture({
  pictures,
  index,
  src,
  actual,
  onStep,
  onActual,
  onClose
}: {
  /** The pictures that can be seen. */
  pictures: readonly Picture[]
  index: number
  src: string
  /** Drawn at its own size, scrolled, instead of fitted. */
  actual: boolean
  onStep: (by: number) => void
  onActual: () => void
  onClose: () => void
}) {
  const strings = t().picture
  const { name } = pictures[index]!
  const several = pictures.length > 1
  return html`<div class="large-head">
      <span class="large-name">${name}</span>
      ${several ? html` <span class="muted tabular" aria-live="polite">${strings.count(index + 1, pictures.length)}</span>` : null}
      <button class="large-button" onClick=${onActual}>${actual ? strings.fit : strings.actual}</button>
      <button class="large-button" onClick=${onClose}>${strings.close}</button>
    </div>
    <div class=${`large-stage${actual ? ' actual' : ''}`}><img src=${src} alt=${name} /></div>
    ${
      several
        ? html`<div class="large-step">
            <button class="large-button" aria-label=${strings.previous} onClick=${() => onStep(-1)}>←</button>
            <button class="large-button" aria-label=${strings.next} onClick=${() => onStep(1)}>→</button>
          </div>`
        : null
    }`
}

type Shelf = {
  states: States
  /** Those asked for: read, or on their way. */
  asked: Set<string>
  /** The large one among the evidence, which a small one picks. */
  current: string | null
  /** What redraws each part of the panel that shows them. */
  shown: Set<() => void>
}
/** The pictures of each open card, read once for the small ones and the evidence, and let go with the card. */
const shelves = new Map<ItemKey, Shelf>()

type PicturesOf = Pick<BotItem, 'number' | 'bot' | 'server'>

function usePictures(item: PicturesOf, pictures: readonly Picture[]) {
  const key = itemKey(item)
  const [, count] = useState(0)
  const shelf: Shelf = shelves.get(key) ?? { states: {}, asked: new Set(), current: null, shown: new Set() }
  shelves.set(key, shelf)
  const draw = () => shelf.shown.forEach((redraw) => redraw())
  const setState = (id: string, state: PictureState) => {
    shelf.states = { ...shelf.states, [id]: state }
    draw()
  }
  /** Reads those not asked for yet, and again those a later try may bring. */
  const read = () => {
    const wanted = pictures
      .map(({ id }) => id)
      .filter((id) => !shelf.asked.has(id) || (shelf.states[id] && mayRetry(shelf.states[id])))
    if (!wanted.length) return
    wanted.forEach((id) => shelf.asked.add(id))
    shelf.states = Object.fromEntries(Object.entries(shelf.states).filter(([id]) => !wanted.includes(id)))
    draw()
    void loadPictures(
      wanted,
      (id) => loadPicture((input) => orca.plugin.request('item.picture', input), item, id),
      setState,
      () => shelf.shown.size > 0
    )
  }
  useEffect(() => {
    const redraw = () => count((now) => now + 1)
    shelf.shown.add(redraw)
    // a card drawn anew takes the shelf over from the one it replaces
    shelves.set(key, shelf)
    return () => {
      shelf.shown.delete(redraw)
      if (!shelf.shown.size) shelves.delete(key)
    }
  }, [shelf])
  // the card's detail is read again every few minutes: the same pictures are not
  useEffect(read, [shelf, pictures.map((picture) => picture.id).join(' ')])
  const pick = (id: string) => {
    shelf.current = id
    draw()
  }
  return { states: shelf.states, current: shelf.current, pick, read, setState }
}

/**
 * The question's pictures above its replies, small, all of one size that is kept from the start: the card does not
 * grow as they are read, nor when one can't be. A press shows it large among the evidence.
 */
export function SmallPictures({
  item,
  pictures,
  shown,
  onShow
}: {
  item: PicturesOf
  pictures: readonly Picture[]
  /** The evidence is open, with one of them large. */
  shown: boolean
  onShow: () => void
}) {
  const { states, current, pick } = usePictures(item, pictures)
  const large = pictures.find(({ id }) => id === current) ?? pictures[0]
  return html`<div class="small-pictures" role="group" aria-label=${t().picture.section}>
    ${pictures.map(({ id, name }) => {
      const src = srcOf(states[id])
      return html`<button
        key=${id}
        title=${name}
        aria-label=${t().picture.show(name)}
        aria-pressed=${shown && id === large?.id}
        aria-busy=${states[id] === undefined}
        onClick=${() => {
          pick(id)
          onShow()
        }}
      >
        ${src ? html`<img src=${src} alt="" />` : html`<${Icon} name="picture" size=${16} />`}
      </button>`
    })}
  </div>`
}

/** The question's pictures among its evidence, and the one opened large over the panel. */
export function QuestionPictures({ item, pictures }: { item: PicturesOf; pictures: readonly Picture[] }) {
  const { states, current, pick, read, setState } = usePictures(item, pictures)
  const [openId, setOpenId] = useState<string | null>(null)
  const [actual, setActual] = useState(false)
  const seen = pictures.filter((picture) => srcOf(states[picture.id]))
  const index = seen.findIndex((picture) => picture.id === openId)
  const src = index < 0 ? null : srcOf(states[seen[index]!.id])
  const step = (by: number) => {
    if (openId) setOpenId(stepPicture(pictures, states, openId, by))
    setActual(false)
  }
  return html`<${PictureThumbs}
      pictures=${pictures}
      states=${states}
      current=${current}
      onPick=${pick}
      onOpen=${(id: string) => {
        setActual(false)
        setOpenId(id)
      }}
      onRetry=${read}
      onBroken=${(id: string) => setState(id, 'broken')}
    />
    ${
      src
        ? html`<${LargeDialog}
            label=${seen[index]!.name}
            keeps="img, .large-button"
            onClosed=${() => setOpenId(null)}
            onKey=${(event: KeyboardEvent) => {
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
              />`}
          <//>`
        : null
    }`
}
