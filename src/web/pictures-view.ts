// The pictures of the question a card asks: thumbnails beside it, read once the card is open, and the
// large view a press opens over the panel. A picture that can't be read is one line saying why. Names come
// from bots and are only ever drawn as text; a picture is only ever an <img>, which runs no script.
import { html, useEffect, useState } from '../vendor/preact.mjs'
import type { BotItem, ItemAt } from '../protocol'
import type { Picture, PicturePart } from '../pictures'
import { t } from '../i18n'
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

/**
 * The pictures beside their question: `all` at once, large, where there is room; else `one` large with the
 * others in a strip under it, a press on which makes it the large one.
 */
export type PictureLayout = 'all' | 'one'

export function PictureThumbs({
  pictures,
  states,
  layout = 'one',
  current = null,
  onPick = () => undefined,
  onOpen,
  onRetry,
  onBroken
}: {
  pictures: readonly Picture[]
  states: States
  layout?: PictureLayout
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
  return html`<div
    class=${`pictures ${layout}${drawn.length > 2 ? ' many' : ''}`}
    role="group"
    aria-label=${strings.section}
  >
    ${
      layout === 'all'
        ? drawn.map((one) => picture(one))
        : large &&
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

/** The question's pictures on an open card: reads them, and opens one large over the panel. */
export function QuestionPictures({
  item,
  pictures,
  layout = 'one'
}: {
  item: Pick<BotItem, 'number' | 'bot' | 'server'>
  pictures: readonly Picture[]
  layout?: PictureLayout
}) {
  const [current, setCurrent] = useState<string | null>(null)
  const [states, setStates] = useState<States>({})
  const [tries, setTries] = useState(0)
  const [openId, setOpenId] = useState<string | null>(null)
  const [actual, setActual] = useState(false)
  const setState = (id: string, state: PictureState) => setStates((all) => ({ ...all, [id]: state }))
  // the card's detail is read again every few minutes: the same pictures are not
  useEffect(() => {
    let open = true
    const wanted = pictures.map((picture) => picture.id).filter((id) => !states[id] || mayRetry(states[id]!))
    setStates((all) => Object.fromEntries(Object.entries(all).filter(([id]) => !wanted.includes(id))))
    void loadPictures(
      wanted,
      (id) => loadPicture((input) => orca.plugin.request('item.picture', input), item, id),
      setState,
      () => open
    )
    return () => {
      open = false
    }
  }, [pictures.map((picture) => picture.id).join(' '), tries])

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
      layout=${layout}
      current=${current}
      onPick=${setCurrent}
      onOpen=${(id: string) => {
        setActual(false)
        setOpenId(id)
      }}
      onRetry=${() => setTries(tries + 1)}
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
