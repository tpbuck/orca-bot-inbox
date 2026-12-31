// The line a bot writes in the comment that asks its question, for each pull request the person can merge now:
// "Ready to merge: <its full GitHub address>". It is the bot's word, one part of the rule in src/merge.ts. The
// panel shows where the pull request stands in its place, so the line itself is taken out of what is read.
import type { ItemDetail } from './protocol'
import type { PrRef } from './quality'
import { markdownLines, type LineKind } from './markdown-lines.ts'
import { labelled } from './request-lines.ts'

const LINE = labelled('Ready to merge', String.raw`(\S.*)`)
/** `[text](address)` or `<address>`, whole. */
const LINKED = /^(?:\[[^\]]*\]\(([^()\s]+)\)|<([^<>\s]+)>)$/
/** The line however it is marked up, and what follows its words: a person takes it for one. */
const MEANT = /^[\s>|*_`~#+\-\d.)]*ready to merge[\s*_]*:?(.*)$/i
/** A pull request's number, as an address or a mention ends. */
const NUMBER = /(?:\/pull\/|#)(\d+)/

/** A pull request's address on GitHub, with anything after its number: `https://github.com/acme/app/pull/12/files`. */
const PR_URL = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)(?:[/?#].*)?$/

/** The pull request an address on GitHub opens; null for any other address. */
export function prAt(url: string): PrRef | null {
  const [, repo, number] = PR_URL.exec(url) ?? []
  return repo ? { repo, number: Number(number) } : null
}

/** The pull request the line says can be merged, when it holds that and nothing more. */
function prOn(line: string): PrRef | null {
  // the end of the line may close its emphasis, or be a full stop
  const said = LINE.exec(line)?.[1]!
    .trimEnd()
    .replace(/[*_.]{1,3}$/, '')
  if (!said) return null
  const linked = LINKED.exec(said)
  const address = linked ? (linked[1] ?? linked[2]!) : said
  return /\s/.test(address) ? null : prAt(address)
}

/** The text's lines, each with the pull request it says can be merged: only one that is plain text says any. */
const linesOf = (text: string): { line: string; kind: LineKind; pr: PrRef | null }[] =>
  markdownLines(text).map(({ line, kind }) => ({ line, kind, pr: kind === 'text' ? prOn(line) : null }))

/** The pull requests the text says can be merged now, each once, in its order. */
export function readyLines(text: string | null): PrRef[] {
  const found = new Map<string, PrRef>()
  for (const { pr } of text === null ? [] : linesOf(text)) {
    const key = pr && `${pr.repo.toLowerCase()}#${pr.number}`
    if (key && !found.has(key)) found.set(key, pr)
  }
  return [...found.values()]
}

/** The text without those lines and the gap they leave; one that says nothing else is the ask itself, and stays whole. */
export function withoutReadyLines(text: string): string {
  const lines = linesOf(text)
  if (!lines.some(({ pr }) => pr)) return text
  const kept: string[] = []
  let gap = false
  for (const { line, pr } of lines) {
    if (pr) gap = true
    else if (!gap || line.trim() || kept.at(-1)?.trim()) {
      kept.push(line)
      gap = false
    }
  }
  return kept.some((line) => line.trim()) ? kept.join('\n') : text
}

/**
 * The pull requests, by number, of the lines that look like one that counts and do not, each once: for its `place`,
 * in code, a quote or a comment, or its `form`, anything but one full address. One that another line counts is left out.
 */
export function uncountedLines(text: string | null): ItemDetail['uncounted'] {
  const lines = text === null ? [] : linesOf(text)
  const counted = new Set(lines.flatMap(({ pr }) => (pr ? [pr.number] : [])))
  const found = new Map<number, 'place' | 'form'>()
  lines.forEach(({ line, kind }, at) => {
    const after = MEANT.exec(line)?.[1]
    if (after === undefined) return
    // its address may stand on the line under it
    const named = NUMBER.exec(after.trim() ? after : (lines[at + 1]?.line ?? ''))
    const number = Number(named?.[1])
    if (named && !counted.has(number) && !found.has(number)) found.set(number, kind === 'text' ? 'form' : 'place')
  })
  return [...found].map(([number, why]) => ({ number, why }))
}
