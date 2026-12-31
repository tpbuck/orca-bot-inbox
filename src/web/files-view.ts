// The files of the question a card asks that are no pictures: a button for each, which reads the file and shows it over
// the panel. Markdown and text are drawn as text, never as HTML; a web page is drawn sealed in a frame.
import { html, useEffect, useState } from '../vendor/preact.mjs'
import type { BotItem } from '../protocol'
import { maxFileBytes, type QuestionFile } from '../files'
import { t } from '../i18n'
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
  onOpen
}: {
  files: readonly QuestionFile[]
  onOpen: (file: QuestionFile) => void
}) =>
  files.map(
    (file) =>
      html`<p key=${file.id} class="small file-open">
        <button class="link" aria-haspopup="dialog" onClick=${() => onOpen(file)}>${t().file.open(file.name)}</button>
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

/** One file over the panel, read when it opens and forgotten when it closes. */
function OpenFile({
  item,
  file,
  onClosed
}: {
  item: Pick<BotItem, 'number' | 'bot' | 'server'>
  file: QuestionFile
  onClosed: () => void
}) {
  const [state, setState] = useState<FileState | undefined>(undefined)
  const [tries, setTries] = useState(0)
  useEffect(() => {
    let open = true
    setState(undefined)
    void loadFile(
      (input) => orca.plugin.request('item.file', input),
      item,
      file.id,
      () => open
    ).then((read) => open && setState(read))
    return () => {
      open = false
    }
  }, [tries])
  return html`<${LargeDialog}
    label=${file.name}
    keeps=".large-text, .large-page, .large-button, .file-why"
    onClosed=${onClosed}
  >
    ${(close: () => void) =>
      html`<div class="large-head">
          <span class="large-name">${file.name}</span>
          ${file.type === 'text/html' ? html`<span class="muted large-note">${t().file.sealed}</span>` : null}
          <button class="large-button" onClick=${close}>${t().picture.close}</button>
        </div>
        <${FileContent}
          file=${file}
          state=${state}
          onRetry=${(event: MouseEvent) => {
            // the button pressed goes, and would take the keyboard out of the dialog
            ;(event.target as HTMLElement).closest('dialog')?.focus()
            setTries(tries + 1)
          }}
        />`}
  <//>`
}

/** The question's files on an open card: named there, and shown over the panel one at a time. */
export function QuestionFiles({
  item,
  files
}: {
  item: Pick<BotItem, 'number' | 'bot' | 'server'>
  files: readonly QuestionFile[]
}) {
  const [open, setOpen] = useState<QuestionFile | null>(null)
  return html`<${FileButtons} files=${files} onOpen=${setOpen} />
    ${open ? html`<${OpenFile} key=${open.id} item=${item} file=${open} onClosed=${() => setOpen(null)} />` : null}`
}
