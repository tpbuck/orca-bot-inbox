// The Markdown bots write (headings, lists, checklists, tables, bold, code, rules), parsed into blocks and drawn
// as Preact elements: no HTML string ever reaches the page, so a bot's text cannot inject markup.
import { LINK, plainText } from '../detail'
import { markdownLines } from '../markdown-lines'
import { taskLine, type StepState } from '../request-lines'

export type Inline =
  { kind: 'text' | 'strong' | 'em' | 'code'; text: string } | { kind: 'link'; text: string; href: string }
export type Block =
  | { kind: 'heading'; level: number; inline: Inline[] }
  | { kind: 'paragraph'; inline: Inline[] }
  | { kind: 'list'; ordered: boolean; items: Inline[][] }
  | { kind: 'tasks'; items: { state: StepState; inline: Inline[] }[] }
  | { kind: 'table'; head: Inline[][]; rows: Inline[][][] }
  | { kind: 'code'; text: string }
  | { kind: 'quote'; inline: Inline[] }
  | { kind: 'rule' }

const INLINE = new RegExp(`${/(`[^`]+`)|(\*\*[^*]+\*\*)|(__[^_]+__)|(\*[^*\s][^*]*\*)/.source}|(${LINK.source})`, 'g')

/** French puts a space before ? ! : ; and », which must not let the mark wrap alone onto the next line. */
function keepMarksAttached(text: string): string {
  return text.replace(/ (?=[?!:;»])/g, '\u00a0').replace(/« /g, '«\u00a0')
}

const WEB = /^https?:\/\//i

/**
 * A bot's text without the characters that set the direction of what follows them, which could make a link, or a
 * file's name, read as another one. Letters of a language written from the right need none of them to read so.
 */
export const inWrittenOrder = (text: string) => text.replace(/\p{Bidi_Control}/gu, '')

/** Characters that are not drawn, or that turn the ones after them around. */
const UNSEEN = /[\p{Cc}\p{Cf}]/gu
/** The same in a link's words, which may hold a tab, a line's end and what joins two emoji into one. */
const UNSEEN_IN_WORDS = /(?![\t\r\n]|\u200d\p{Extended_Pictographic})[\p{Cc}\p{Cf}]/gu

/**
 * The site an http or https address opens, or null for one the panel must not open: of another scheme, or whose site
 * does not read as the one it opens. A user name in front passes for the site (`https://github.com@other.site`), as
 * do a letter of another alphabet and a number for an IP address: each differs from what the browser makes of it.
 */
function siteOf(address: string): string | null {
  const written = /^https?:\/\/([^/?#]*)/i.exec(address)?.[1]
  if (!written || address.search(UNSEEN) >= 0 || !URL.canParse(address)) return null
  const { hostname } = new URL(address)
  return written.replace(/:\d*$/, '').toLowerCase() === hostname ? hostname : null
}

/** Text that is an address without its scheme. Few endings, as a file's name can end as a site's does (`README.md`). */
const BARE_SITE = /^(?:www\.[^\s/?#]+|[a-z\d.-]+\.(?:com|org|net|io|dev|gov|edu))(?=[/?#:]|$)/i

/**
 * Whether a link's text holds a character that is not drawn, or names a site other than the one it opens; a part of
 * the site it names is the same site.
 */
function misleads(label: string, site: string): boolean {
  if (label.search(UNSEEN_IN_WORDS) >= 0) return true
  const bare = BARE_SITE.exec(label.trim())?.[0]
  const named = [...(label.match(BARE_URL) ?? []).map(siteOf), ...(bare && !/\s/.test(label.trim()) ? [bare] : [])]
  return named.some((name) => {
    const shown = name?.toLowerCase().replace(/^www\./, '')
    return !shown || (site !== shown && !site.endsWith(`.${shown}`))
  })
}

/** A web link the panel does not open: its words, then its address to read or copy, with nothing hidden in either. */
function refused(label: string, address: string): string {
  const words = label.replace(UNSEEN_IN_WORDS, '')
  const target = address.replace(UNSEEN, encodeURIComponent)
  return words === target ? target : `${keepMarksAttached(words)} (${target})`
}

/** A bare URL ends before a space or a quote; `endOf` leaves out what belongs to the sentence around it. */
const BARE_URL = /https?:\/\/[^\s<>"'`]+/gi
const CLOSING = '.,;:!?'

/** A footnote's mark, as `[1]`. */
const FOOTNOTE = /\[\d{1,3}\]$/

/**
 * Where a bare URL ends: before a bracket it does not both open and close, then before the marks closing its sentence
 * and the footnotes after it. In a query, `[1]` is the address's own.
 */
function endOf(url: string): number {
  const open: number[] = []
  let end = 0
  for (; end < url.length; end++) {
    if ('(['.includes(url[end]!)) open.push(end)
    else if (')]'.includes(url[end]!)) {
      if (url[open.at(-1) ?? -1] !== (url[end] === ')' ? '(' : '[')) break
      open.pop()
    }
  }
  end = open[0] ?? end
  const query = url.indexOf('?')
  for (;;) {
    while (CLOSING.includes(url[end - 1]!)) end--
    const note = query >= 0 && query < end ? null : FOOTNOTE.exec(url.slice(Math.max(0, end - 5), end))
    if (!note) return end
    end -= note[0].length
  }
}

/** Plain text, its bare http and https URLs made links and nothing else read as Markdown. */
export function linkUrls(text: string): Inline[] {
  const parts: Inline[] = []
  let at = 0
  for (const match of text.matchAll(BARE_URL)) {
    const url = match[0].slice(0, endOf(match[0]))
    if (!siteOf(url)) continue
    if (match.index! > at) parts.push({ kind: 'text', text: keepMarksAttached(text.slice(at, match.index)) })
    parts.push({ kind: 'link', text: url, href: url })
    at = match.index! + url.length
  }
  if (at < text.length) parts.push({ kind: 'text', text: keepMarksAttached(text.slice(at)) })
  return parts
}

/** Bold, italics, code and links; only a web link opens, any other keeps its text. A link in bold is a link. */
export function parseInline(text: string): Inline[] {
  const parts: Inline[] = []
  const marked = (kind: 'strong' | 'em', inner: string) =>
    parts.push(...parseInline(inner).map((part) => (part.kind === 'text' ? { ...part, kind } : part)))
  let at = 0
  for (const match of text.matchAll(INLINE)) {
    if (match.index! > at) parts.push(...linkUrls(text.slice(at, match.index)))
    const token = match[0]
    if (match[1]) parts.push({ kind: 'code', text: token.slice(1, -1) })
    else if (match[2] || match[3]) marked('strong', token.slice(2, -2))
    else if (match[4]) marked('em', token.slice(1, -1))
    else {
      const label = plainText(match[6]!)
      const href = match[7]!.trim()
      const site = siteOf(href)
      if (site && !misleads(label, site)) parts.push({ kind: 'link', text: keepMarksAttached(label), href })
      else parts.push({ kind: 'text', text: WEB.test(href) ? refused(label, href) : keepMarksAttached(label) })
    }
    at = match.index! + token.length
  }
  if (at < text.length) parts.push(...linkUrls(text.slice(at)))
  return parts
}

const BULLET = /^\s*[-*+]\s+(.*)$/
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/

const PIPE = /(?<!\\)\|/
/** A line that opens another block, which ends a table even when it holds a pipe. */
const BLOCK_START = /^\s*(?:[-*+]\s|\d+[.)]\s|#{1,6}\s|>)/

/** A table line's cells: its outer pipes are optional, and `\|` is a pipe inside a cell. */
function cellsOf(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/(?<!\\)\|$/, '')
    .split(PIPE)
    .map((cell) => cell.trim().replace(/\\\|/g, '|'))
}

/** Whether a table starts here: a line with a pipe over a separator line, `|---|:--:|`, of as many columns. */
function startsTable(line: string, next: string | undefined): boolean {
  if (!next || !PIPE.test(line) || !PIPE.test(next)) return false
  const marks = cellsOf(next)
  return marks.every((mark) => /^:?-+:?$/.test(mark)) && marks.length === cellsOf(line).length
}

/** A row's cells at the table's width: missing ones empty, extra ones kept as text in the last. */
function rowOf(line: string, width: number): Inline[][] {
  const cells = cellsOf(line)
  const fitted = [...cells.slice(0, width - 1), cells.slice(width - 1).join(' | ')]
  return Array.from({ length: width }, (_, at) => parseInline(fitted[at] ?? ''))
}

export function parseMarkdown(source: string): Block[] {
  const blocks: Block[] = []
  const read = markdownLines(source)
  const lines = read.map(({ line }) => line)
  let paragraph: string[] = []
  const flush = () => {
    if (paragraph.length) blocks.push({ kind: 'paragraph', inline: parseInline(paragraph.join(' ')) })
    paragraph = []
  }
  for (let at = 0; at < lines.length; at++) {
    const line = lines[at]
    if (read[at].kind === 'fence') {
      flush()
      const code: string[] = []
      while (read[++at]?.kind === 'code') code.push(lines[at])
      blocks.push({ kind: 'code', text: code.join('\n') })
      continue
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line)
    if (heading) {
      flush()
      blocks.push({ kind: 'heading', level: heading[1].length, inline: parseInline(heading[2].trim()) })
      continue
    }
    if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      flush()
      blocks.push({ kind: 'rule' })
      continue
    }
    if (/^\s*>/.test(line)) {
      flush()
      blocks.push({ kind: 'quote', inline: parseInline(line.replace(/^\s*>\s?/, '')) })
      continue
    }
    const task = taskLine(line)
    if (task) {
      flush()
      const step = { state: task.state, inline: parseInline(task.text) }
      const last = blocks[blocks.length - 1]
      if (last?.kind === 'tasks') last.items.push(step)
      else blocks.push({ kind: 'tasks', items: [step] })
      continue
    }
    const item = BULLET.exec(line) ?? NUMBERED.exec(line)
    if (item) {
      flush()
      const ordered = NUMBERED.test(line)
      const last = blocks[blocks.length - 1]
      if (last?.kind === 'list' && last.ordered === ordered) last.items.push(parseInline(item[1]))
      else blocks.push({ kind: 'list', ordered, items: [parseInline(item[1])] })
      continue
    }
    if (startsTable(line, lines[at + 1])) {
      flush()
      const head = cellsOf(line).map(parseInline)
      const rows: Inline[][][] = []
      at++
      while (PIPE.test(lines[at + 1] ?? '') && read[at + 1].kind !== 'fence' && !BLOCK_START.test(lines[at + 1]))
        rows.push(rowOf(lines[++at], head.length))
      blocks.push({ kind: 'table', head, rows })
      continue
    }
    if (!line.trim()) {
      flush()
      continue
    }
    // a line indented under a list item or a step continues it
    const last = blocks[blocks.length - 1]
    if (!paragraph.length && /^\s{2,}\S/.test(line) && (last?.kind === 'list' || last?.kind === 'tasks')) {
      const parts = last.kind === 'list' ? last.items[last.items.length - 1] : last.items[last.items.length - 1].inline
      parts.push(...parseInline(` ${line.trim()}`))
      continue
    }
    paragraph.push(line.trim())
  }
  flush()
  return blocks
}
