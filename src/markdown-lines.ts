// The lines of a text in Markdown, each with what it is part of. The one reading of code blocks: the panel draws
// them by it (src/web/markdown.ts), and a line that means something to the panel only does so outside of them.

/**
 * `fence` opens or closes a code block and `code` is inside one. `aside` is drawn as text, but may not be read as
 * the writer's own: it is a quote, indented as code is, or inside an HTML comment, an HTML block or `code`.
 */
export type LineKind = 'text' | 'fence' | 'code' | 'aside'

/** The list marks a line may start with, then three or more marks that open a code block, and what follows them. */
const OPENS = /^([ \t]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+)*)(`{3,}|~{3,})(.*)$/
const CLOSES = /^([ \t]*)(`{3,}|~{3,})[ \t]*$/
/** Four spaces or a tab before the text, or before that of a list item, make it code. */
const INDENTED = /^(?: {4}| {0,3}\t| {0,3}[-*+](?: {5}| {0,4}\t))/
const HTML_BLOCK = /^\s*<(pre|script|style|textarea)(?=[\s>]|$)/i

type Fence = { mark: string; indent: number }

/** The code block a line opens; its marks followed by one more of them are code within a line. */
function fenceOf(line: string): Fence | null {
  const [, before, mark, after] = OPENS.exec(line) ?? []
  if (mark === undefined || (mark[0] === '`' && after!.includes('`'))) return null
  return { mark, indent: before!.length }
}

/** Whether a line closes the block: by the same marks, as many or more, alone and not indented as code in it. */
function closes(line: string, { mark, indent }: Fence): boolean {
  const [, before, end] = CLOSES.exec(line) ?? []
  return end !== undefined && end.startsWith(mark) && before!.length < indent + 4
}

/** The run of backticks still open after the line, given the one open before it; null when none is. */
function tickAfter(line: string, open: string | null): string | null {
  for (const [run] of line.matchAll(/`+/g)) {
    if (open === null) open = run
    else if (open === run) open = null
  }
  return open
}

/** What ends the HTML still open after the line, given what ends the one open before it; null when none is. */
function htmlAfter(line: string, open: string | null): string | null {
  const text = line.replace(/`[^`]*`/g, '').toLowerCase()
  let at = 0
  if (open === null) {
    const [, tag] = HTML_BLOCK.exec(text) ?? []
    if (tag) open = `</${tag}>`
  }
  for (;;) {
    const next = text.indexOf(open ?? '<!--', at)
    if (next < 0) return open
    at = next + (open ?? '<!--').length
    open = open === null ? '-->' : null
  }
}

/** The text's lines, each with what it is. A block, a comment or a quote with no end goes on to the end of the text. */
export function markdownLines(text: string): { line: string; kind: LineKind }[] {
  let fence: Fence | null = null
  let html: string | null = null
  // these end with their paragraph
  let quoted = false
  let tick: string | null = null
  return text.split(/\r\n?|\n/).map((line) => {
    if (fence) {
      const ends = closes(line, fence)
      if (ends) fence = null
      return { line, kind: ends ? 'fence' : 'code' }
    }
    fence = fenceOf(line)
    if (fence || !line.trim()) {
      quoted = false
      tick = null
      return { line, kind: fence ? 'fence' : 'text' }
    }
    // a quote goes on over the lines under it that do not start with its mark
    quoted ||= /^\s*>/.test(line)
    const inside = quoted || html !== null || tick !== null || INDENTED.test(line)
    html = htmlAfter(line, html)
    tick = tickAfter(line, tick)
    return { line, kind: inside || html !== null ? 'aside' : 'text' }
  })
}
