// The Markdown bots write (headings, lists, checklists, tables, bold, code, rules), parsed into blocks and drawn
// as Preact elements: no HTML string ever reaches the page, so a bot's text cannot inject markup.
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

const INLINE = /(`[^`]+`)|(\*\*[^*]+\*\*)|(__[^_]+__)|(\*[^*\s][^*]*\*)|(\[[^\]]+\]\([^)]+\))/g

/** French puts a space before ? ! : ; and », which must not let the mark wrap alone onto the next line. */
function keepMarksAttached(text: string): string {
  return text.replace(/ (?=[?!:;»])/g, '\u00a0').replace(/« /g, '«\u00a0')
}

const WEB = /^https?:\/\//i
/** A bare URL ends before a space, a bracket or a quote; the punctuation closing its sentence is trimmed after. */
const BARE_URL = /https?:\/\/[^\s<>()[\]"'`]+/gi
const CLOSING = '.,;:!?'

/** Plain text, its bare http and https URLs made links and nothing else read as Markdown. */
export function linkUrls(text: string): Inline[] {
  const parts: Inline[] = []
  let at = 0
  for (const match of text.matchAll(BARE_URL)) {
    let end = match[0].length
    while (CLOSING.includes(match[0][end - 1]!)) end--
    const url = match[0].slice(0, end)
    if (match.index! > at) parts.push({ kind: 'text', text: keepMarksAttached(text.slice(at, match.index)) })
    parts.push({ kind: 'link', text: url, href: url })
    at = match.index! + end
  }
  if (at < text.length) parts.push({ kind: 'text', text: keepMarksAttached(text.slice(at)) })
  return parts
}

/** Bold, italics, code and links; only a web link opens, any other keeps its text. */
export function parseInline(text: string): Inline[] {
  const parts: Inline[] = []
  let at = 0
  for (const match of text.matchAll(INLINE)) {
    if (match.index! > at) parts.push(...linkUrls(text.slice(at, match.index)))
    const token = match[0]
    if (match[1]) parts.push({ kind: 'code', text: token.slice(1, -1) })
    else if (match[2] || match[3]) parts.push({ kind: 'strong', text: keepMarksAttached(token.slice(2, -2)) })
    else if (match[4]) parts.push({ kind: 'em', text: keepMarksAttached(token.slice(1, -1)) })
    else {
      const [, label, href] = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token)!
      parts.push(
        WEB.test(href!.trim())
          ? { kind: 'link', text: keepMarksAttached(label!), href: href!.trim() }
          : { kind: 'text', text: keepMarksAttached(label!) }
      )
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
const BLOCK_START = /^\s*(?:[-*+]\s|\d+[.)]\s|#{1,6}\s|>|```)/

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
  const lines = source.replace(/\r\n?/g, '\n').split('\n')
  let paragraph: string[] = []
  const flush = () => {
    if (paragraph.length) blocks.push({ kind: 'paragraph', inline: parseInline(paragraph.join(' ')) })
    paragraph = []
  }
  for (let at = 0; at < lines.length; at++) {
    const line = lines[at]
    if (/^\s*```/.test(line)) {
      flush()
      const code: string[] = []
      while (++at < lines.length && !/^\s*```/.test(lines[at])) code.push(lines[at])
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
      while (PIPE.test(lines[at + 1] ?? '') && !BLOCK_START.test(lines[at + 1]))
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
      parts.push({ kind: 'text', text: ` ${line.trim()}` })
      continue
    }
    paragraph.push(line.trim())
  }
  flush()
  return blocks
}
