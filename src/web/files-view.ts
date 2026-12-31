// The files of the question a card asks that are no pictures: a button for each, which reads the file and shows it in
// the column of the details, or over the panel where there is none. Markdown and text are drawn as text, never as HTML; a web page is drawn sealed in a frame.
import { html, useEffect, useRef, useState } from '../vendor/preact.mjs'
import type { BotItem } from '../protocol'
import { maxFileBytes, type QuestionFile } from '../files'
import { t } from '../i18n'
import { Icon } from './icon'
import { keepKeysQuiet } from './keyboard'
import { LargeDialog } from './large-dialog'
import { inWrittenOrder } from './markdown'
import { Markdown } from './markdown-view'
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

/** What an open file shows under its name: its content, that it is being read, or why it can't be shown. */
export function FileContent({
  file,
  state,
  onRetry
}: {
  file: QuestionFile
  state: FileState | undefined
  onRetry: (event: MouseEvent) => void
}) {
  const strings = t().picture
  if (state === undefined) return html`<p class="muted file-why" aria-busy="true">${strings.loading(file.name)}</p>`
  if (typeof state === 'string') {
    const why = t().file.why[state](`${maxFileBytes(file.type) / 1024 / 1024} MB`)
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
type OpenFileProps = { item: FileOf; file: QuestionFile; onClosed: () => void }

/** The file as it is read, for as long as it is open, and what reads it again. */
function useFile(item: FileOf, file: QuestionFile) {
  const [state, setState] = useState<FileState | undefined>(undefined)
  const [tries, setTries] = useState(0)
  useEffect(() => setState(undefined), [tries])
  // attached anew under its name, the one read before stays until the new one is
  useEffect(() => {
    let open = true
    void loadFile(
      (input) => orca.plugin.request('item.file', input),
      item,
      file.id,
      () => open
    ).then((read) => open && setState(read))
    return () => {
      open = false
    }
  }, [tries, file.id])
  return { state, retry: () => setTries(tries + 1) }
}

const FileHead = ({ file, onClose }: { file: QuestionFile; onClose: () => void }) =>
  html`<div class="large-head">
    <span class="large-name">${file.name}</span>
    ${file.type === 'text/html' ? html`<span class="muted large-note">${t().file.sealed}</span>` : null}
    <button class="large-button" onClick=${onClose}>${t().picture.close}</button>
  </div>`

/** One file in the place of the details: what is typed on it is not for the card, and Escape closes it. */
export function FileBeside({ item, file, onClosed }: OpenFileProps) {
  const { state, retry } = useFile(item, file)
  const section = useRef<HTMLElement | null>(null)
  // what is typed on for a file that closed is not for the panel, whatever closed it
  useEffect(() => {
    const shown = section.current!
    return () => {
      if (shown.contains(document.activeElement)) keepKeysQuiet()
    }
  }, [])
  return html`<section
    class="open-file"
    ref=${section}
    tabindex="-1"
    aria-label=${file.name}
    onKeyDown=${(event: KeyboardEvent) => {
      event.stopPropagation()
      if (event.key === 'Escape') onClosed()
    }}
  >
    <${FileHead} file=${file} onClose=${onClosed} />
    <${FileContent}
      file=${file}
      state=${state}
      onRetry=${() => {
        // the button pressed goes, and would take the keyboard with it
        section.current?.focus({ preventScroll: true })
        retry()
      }}
    />
  </section>`
}

/** One file over the panel, read when it opens and forgotten when it closes. */
function FileOver({ item, file, onClosed }: OpenFileProps) {
  const { state, retry } = useFile(item, file)
  return html`<${LargeDialog}
    label=${file.name}
    keeps=".large-text, .large-page, .large-button, .file-why"
    onClosed=${onClosed}
  >
    ${(close: () => void) =>
      html`<${FileHead} file=${file} onClose=${close} />
        <${FileContent}
          file=${file}
          state=${state}
          onRetry=${(event: MouseEvent) => {
            // the button pressed goes, and would take the keyboard out of the dialog
            ;(event.target as HTMLElement).closest('dialog')?.focus()
            retry()
          }}
        />`}
  <//>`
}

/** The open file among those the item has now, also one attached anew under its name; null once it has it no more. */
export const stillIn = (files: readonly QuestionFile[], open: QuestionFile): QuestionFile | null =>
  files.find((file) => file.id === open.id) ?? files.find((file) => file.name === open.name) ?? null

/** What opens a file beside its card; null where it opens over the panel. */
export type OpenBeside = ((file: QuestionFile) => void) | null

/** The question's files on an open card: named there, and shown one at a time. */
export function QuestionFiles({
  item,
  files,
  onOpen
}: {
  item: FileOf
  files: readonly QuestionFile[]
  onOpen: OpenBeside
}) {
  const [opened, setOpen] = useState<QuestionFile | null>(null)
  const beside = onOpen !== null
  // none comes back by itself once there is room for it over the panel again
  useEffect(() => setOpen(null), [beside])
  const open = opened && stillIn(files, opened)
  return html`<${FileButtons} files=${files} onOpen=${onOpen ?? setOpen} over=${!beside} />
    ${open && !beside ? html`<${FileOver} key=${open.name} item=${item} file=${open} onClosed=${() => setOpen(null)} />` : null}`
}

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
export function TextWithFiles({
  source,
  item,
  files,
  onOpen
}: {
  source: string
  item: FileOf
  files: Files
  onOpen: OpenBeside
}) {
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
      ? html`<${QuestionFiles} item=${item} files=${[part]} onOpen=${onOpen} />`
      : part.some((line) => line.trim())
        ? html`<${Markdown} source=${part.join('\n')} />`
        : null
  )
}
