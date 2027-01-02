// The files of the question a card asks that are no pictures: a button for each, which reads the file and shows it in
// the place of the item at the right, or over the panel where there is none. Markdown and text are drawn as text, never as HTML; a web page is drawn sealed in a frame,
// and marked from a layer over that, as a picture is (marks-view.ts).
import { html, useEffect, useLayoutEffect, useMemo, useRef, useState } from '../vendor/preact.mjs'
import type { BotItem } from '../protocol'
import { maxFileBytes, type QuestionFile } from '../files'
import type { Note } from '../notes'
import { t } from '../i18n'
import { Icon } from './icon'
import { LargeDialog } from './large-dialog'
import { inWrittenOrder } from './markdown'
import { Markdown } from './markdown-view'
import { MarkLayer, useMarking } from './marks-view'
import type { NotesHere } from './notes-view'
import { PageLine, TOP } from './page-line'
import { mayRetry, readParts, type ReadPart, type Why } from './pictures-view'
import { PAGE_SANDBOX, sealedPage } from './sealed-page'

/** A file read, as its text, or why it is not. */
export type FileState = { text: string } | Why

/** Reads one file for as long as it is open; whatever goes wrong is a state of it, never an error of the card. */
export async function loadFile(
  request: ReadPart,
  item: Pick<BotItem, 'number' | 'bot' | 'server'>,
  id: string,
  isOpen: () => boolean
): Promise<FileState> {
  const read = await readParts(request, item, id, isOpen)
  if (typeof read === 'string') return read
  return { text: new TextDecoder().decode(Uint8Array.from(atob(read.data), (sign) => sign.charCodeAt(0))) }
}

export const FileButtons = ({
  files,
  onOpen,
  over
}: {
  files: readonly QuestionFile[]
  onOpen: (file: QuestionFile) => void
  /** It opens over the panel. */
  over: boolean
}) =>
  files.map(
    (file) =>
      html`<p key=${file.id} class="file-open">
        <button class="link" aria-haspopup=${over ? 'dialog' : undefined} onClick=${() => onOpen(file)}>
          <${Icon} name="file" size=${14} />${t().file.open(file.name)}
        </button>
      </p>`
  )

/** The frame of a page: while it is marked, it takes no press and no key, and Tab goes past it. */
type PageFrame = { ref: { current: HTMLIFrameElement | null }; onLoad: () => void; isMarked: boolean }

/** The NAS may take this long until it is said that it does. */
const LATE_MS = 3_000
/** Longer than the worker may take to read the item and then a file of the NAS (`FILE_TIMEOUT_MS`). */
const FILE_ANSWER_MS = 80_000

/** What an open file shows under its name: its content, that it is being read, or why it can't be shown. */
export function FileContent({
  file,
  state,
  isLate = false,
  onRetry,
  frame
}: {
  file: QuestionFile
  state: FileState | undefined
  /** It is on its way from the NAS for some time already. */
  isLate?: boolean
  onRetry: (event: MouseEvent) => void
  /** Where the frame of a page is, and who hears that the page in it is there. */
  frame?: PageFrame
}) {
  const strings = t().picture
  if (state === undefined)
    return html`<p class="muted file-why" aria-busy="true">
      ${strings.loading(file.name)}${isLate ? ` ${t().file.late}` : null}
    </p>`
  if (typeof state === 'string') {
    const tooLarge = state === 'size' && file.type === 'text/html' ? ` ${t().file.smaller}` : ''
    const why = `${t().file.why[state](`${maxFileBytes(file.type) / 1024 / 1024} MB`)}${tooLarge}`
    return html`<p class="muted file-why" role="status">
      ${strings.line(file.name, why)}${mayRetry(state) ? html` <button class="link" onClick=${onRetry}>${strings.retry}</button>` : null}
    </p>`
  }
  if (!state.text) return html`<p class="muted file-why" role="status">${strings.line(file.name, t().file.empty)}</p>`
  switch (file.type) {
    case 'text/html':
      return html`<iframe
        class="large-page"
        title=${file.name}
        sandbox=${PAGE_SANDBOX}
        referrerpolicy="no-referrer"
        srcdoc=${sealedPage(state.text)}
        tabindex=${frame?.isMarked ? '-1' : undefined}
        ref=${frame?.ref}
        onLoad=${frame?.onLoad}
      ></iframe>`
    case 'text/markdown':
      return html`<div class="large-stage">
        <div class="large-text"><${Markdown} source=${state.text} /></div>
      </div>`
    case 'text/plain':
      return html`<div class="large-stage"><pre class="large-text">${inWrittenOrder(state.text)}</pre></div>`
  }
}

type FileOf = Pick<BotItem, 'number' | 'bot' | 'server'>

/** A file that is open, and the marks on it while it is a page some question has. */
export type OpenFile = {
  file: QuestionFile
  question: Note['question'] | null
  marking: boolean
  onMarking: (on: boolean) => void
  /** Shows the one its bot attached since under the same name; null without one, or where that is shown by itself. */
  onNewer: (() => void) | null
}
type OpenFileProps = { item: FileOf; here: NotesHere; open: OpenFile; onClosed: () => void }

/** A file the NAS has not copied yet comes a little over a minute after its question: it is asked for again this often. */
const COPIED_MS = 15_000

/** The file as it is read, for as long as it is open, and what reads it again. */
function useFile(item: FileOf, file: QuestionFile) {
  const [read, setRead] = useState<{ id: string; state: FileState } | undefined>(undefined)
  const [tries, setTries] = useState(0)
  useEffect(() => setRead(undefined), [tries])
  const [isLate, setLate] = useState(false)
  // attached anew under its name, the one read before stays until the new one is
  useEffect(() => {
    let open = true
    let again: ReturnType<typeof setTimeout> | undefined
    const load = async () => {
      const state = await loadFile(
        (input) => orca.plugin.request('item.file', input, { timeoutMs: FILE_ANSWER_MS }),
        item,
        file.id,
        () => open
      )
      if (!open) return
      setRead({ id: file.id, state })
      if (state === 'waiting') again = setTimeout(() => void load(), COPIED_MS)
    }
    void load()
    setLate(false)
    const late = item.server === null ? undefined : setTimeout(() => setLate(true), LATE_MS)
    return () => {
      open = false
      clearTimeout(late)
      clearTimeout(again)
    }
  }, [tries, file.id])
  return {
    state: read?.state,
    isLate,
    /** What is shown is that very file, not the one before it. */
    isIt: read?.id === file.id,
    retry: () => setTries(tries + 1)
  }
}

/**
 * The page `text` in its frame, and over it the layer that takes the presses while it is marked, with the notes on it. `on`
 * says whether the page is there to mark: until then nothing lies over it.
 */
function MarkedPage({
  text,
  on,
  layer,
  children
}: {
  text: string | null
  on: boolean
  layer: ReturnType<typeof useMarking>['layer']
  /** Draws the page, given its frame. */
  children: (frame: PageFrame) => unknown
}) {
  const around = useRef<HTMLDivElement | null>(null)
  const frame = useRef<HTMLIFrameElement | null>(null)
  const [view, setView] = useState(TOP)
  const line = useRef<PageLine | null>(null)
  const [stirs, setStirs] = useState(0)
  line.current ??= new PageLine(setView, () => setStirs((times) => times + 1))
  const [size, setSize] = useState({ w: 0, h: 0 })
  useEffect(() => {
    const seen = new ResizeObserver(() => {
      const { clientWidth: w, clientHeight: h } = around.current!
      setSize((now) => (now.w === w && now.h === h ? now : { w, h }))
    })
    seen.observe(around.current!)
    return () => {
      seen.disconnect()
      line.current!.close()
    }
  }, [])
  // until a page is loaded the one before it is in the frame, or nothing: no place on that is for this one
  const [loaded, setLoaded] = useState<string | null>(null)
  const isLoaded = on && loaded === text
  // a page can take the keyboard by a script, or put it on nothing: while it is marked it goes back to what had it
  const isMarked = on && layer.on
  const marked = useRef(isMarked)
  marked.current = isMarked
  useLayoutEffect(() => {
    let had = document.activeElement as HTMLElement | null
    const kept = (event: FocusEvent) => {
      if (event.target !== frame.current) had = event.target as HTMLElement
    }
    const lost = () =>
      setTimeout(() => {
        const page = frame.current
        const now = document.activeElement
        if (!page || (now && now !== page && now !== document.body)) return
        const own = around.current!
        if (!marked.current && !own.querySelector('.note-box')) return
        const next = had?.isConnected && had !== document.body ? had : own.querySelector<HTMLElement>('.mark-layer')
        next?.focus({ preventScroll: true })
      })
    globalThis.addEventListener('focusin', kept)
    globalThis.addEventListener('blur', lost)
    return () => {
      globalThis.removeEventListener('focusin', kept)
      globalThis.removeEventListener('blur', lost)
    }
  }, [])
  // a scroll bar of the page stays free: no page says more of itself than that one is there
  const less = (all: number, said: number) => (said > all - MAX_BAR_PX && said < all ? said : all)
  const own = { w: less(size.w, view.w), h: less(size.h, view.h) }
  return html`<div class="mark-frame" ref=${around}>
    ${children({
      ref: frame,
      onLoad: () => {
        line.current!.connect(frame.current!)
        setLoaded(text)
      },
      isMarked
    })}
    ${
      isLoaded && size.w
        ? html`<${MarkLayer}
            key=${layer.file.id}
            ...${layer}
            page=${{ view, line: line.current, stirs }}
            drawn=${{ left: 0, top: 0, width: own.w, height: own.h, own, stage: { ...own, seen: { x: 0, y: 0, ...own } } }}
          />`
        : null
    }
  </div>`
}
/** No scroll bar is wider. */
const MAX_BAR_PX = 24

/** The page in its frame as it is only read: the line to it scrolls it by the keys pressed around it. */
function ReadPage({ children }: { children: (frame: PageFrame) => unknown }) {
  const frame = useRef<HTMLIFrameElement | null>(null)
  const line = useMemo(() => new PageLine(() => undefined), [])
  useEffect(() => () => line.close(), [])
  return children({ ref: frame, onLoad: () => line.connect(frame.current!), isMarked: false })
}

/** What is open, the same over the panel and beside a card: its head, the file, and around a page what its marks need. */
function useOpened({ item, here, open }: Omit<OpenFileProps, 'onClosed'>) {
  const { file, question, marking, onMarking, onNewer } = open
  const { state, isLate, isIt, retry } = useFile(item, file)
  const isPage = file.type === 'text/html'
  const { id, name, at } = file
  const marks = useMarking({
    here,
    question: isPage ? question : null,
    file: { id, name, ...(at === undefined ? {} : { at }), page: true },
    marking,
    onMarking,
    onNewer
  })
  /** There is a page to mark: one that is too large, empty or not there yet is none. */
  const isThere = isIt && typeof state === 'object' && state.text !== ''
  const sealed = isPage ? t().file.sealed : null
  return {
    marks,
    draw: (close: () => void, onRetry: (event: MouseEvent) => void) => {
      const content = (frame?: PageFrame) =>
        html`<${FileContent}
          file=${file}
          state=${state}
          isLate=${isLate}
          frame=${frame}
          onRetry=${(event: MouseEvent) => {
            onRetry(event)
            retry()
          }}
        />`
      return html`<div class="large-head">
          <span class="large-name">${name}</span>
          ${sealed && !marks.tool ? html`<span class="muted large-note">${sealed}</span>` : null}
          ${isThere ? marks.tool : null}
          <button class="large-button" onClick=${close}>${t().picture.close}</button>
        </div>
        ${
          marks.tool
            ? html`<div class="large-says">
                ${marks.hint ?? html`<p class="mark-hint muted"><span>${sealed}</span></p>`}
              </div>`
            : null
        }
        ${
          !isPage
            ? content()
            : marks.tool
              ? html`<${MarkedPage} text=${isThere ? state.text : null} on=${isThere} layer=${marks.layer}
                  >${content}<//
                >`
              : html`<${ReadPage}>${content}<//>`
        }
        ${marks.bar}`
    }
  }
}

/**
 * One file over the panel, or beside its card where there is room for that; read when it opens and forgotten when it
 * closes. A panel that gets wider or narrower takes it from one place to the other, with its page as it is.
 */
export function FileView({ beside, onClosed, ...props }: OpenFileProps & { beside: boolean }) {
  const { marks, draw } = useOpened(props)
  return html`<${LargeDialog}
    label=${props.open.file.name}
    beside=${beside}
    keeps=${
      marks.isMarked
        ? '.large'
        : '.large-text, .large-page, .large-button, .file-why, .mark-frame, .large-says, .notes-bar'
    }
    onKey=${marks.onKey}
    onClosed=${onClosed}
  >
    ${(close: () => void) =>
      draw(close, (event) =>
        // the button pressed goes, and would take the keyboard out of the dialog
        (event.target as HTMLElement).closest('dialog')?.focus({ preventScroll: true })
      )}
  <//>`
}

/** The open file among those the item has now, also one attached anew under its name; null once it has it no more. */
export const stillIn = (files: readonly QuestionFile[], open: QuestionFile): QuestionFile | null =>
  files.find((file) => file.id === open.id) ?? files.find((file) => file.name === open.name) ?? null

/** One its bot attached since under the same name; null without one. */
export const newerOf = (files: readonly QuestionFile[], open: QuestionFile): QuestionFile | null => {
  const isGone = !files.some(({ id }) => id === open.id)
  const isNewer = ({ name, at = 0 }: QuestionFile) => name === open.name && (isGone || at > (open.at ?? 0))
  return files.filter(isNewer).at(-1) ?? null
}

/** Opens a file: over the panel, or beside its card. */
export type FileOpener = { over: boolean; open: (file: QuestionFile) => void }

/** The question's files on an open card: named there, and shown one at a time. */
export const QuestionFiles = ({ files, onFile }: { files: readonly QuestionFile[]; onFile: FileOpener }) =>
  html`<${FileButtons} files=${files} onOpen=${onFile.open} over=${onFile.over} />`

type Files = readonly QuestionFile[]
/** The file a line of a bot's text is nothing but the name of, as Orca adds one at its end for each it attached. */
const fileOf = (line: string, files: Files) => files.find((file) => file.name === line.trim())

/** The text less the lines that only name a file which has its button close by. */
export const withoutFileLines = (source: string, files: Files): string =>
  source
    .split('\n')
    .filter((line) => !fileOf(line, files))
    .join('\n')
    .trim()

/** A bot's text in which a line that only names a file is the button that opens it. */
export function TextWithFiles({ source, files, onFile }: { source: string; files: Files; onFile: FileOpener }) {
  const parts: (string[] | QuestionFile)[] = [[]]
  for (const line of source.split('\n')) {
    const file = fileOf(line, files)
    const last = parts.at(-1)!
    if (file) parts.push(file)
    else if (Array.isArray(last)) last.push(line)
    else parts.push([line])
  }
  return parts.map((part) =>
    !Array.isArray(part)
      ? html`<${QuestionFiles} files=${[part]} onFile=${onFile} />`
      : part.some((line) => line.trim())
        ? html`<${Markdown} source=${part.join('\n')} />`
        : null
  )
}
