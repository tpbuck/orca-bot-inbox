// The line a bot writes in the comment that asks its question, for each pull request the person can merge now:
// "Ready to merge: <its full GitHub address>". It is the bot's word, one part of the rule in src/merge.ts. The
// panel shows where the pull request stands in its place, so the line itself is taken out of what is read.
import type { PrRef } from './quality'
import { labelled } from './request-lines.ts'

const LINE = labelled('Ready to merge', String.raw`(\S.*)`)
/** `[text](address)` or `<address>`, whole. */
const LINKED = /^(?:\[[^\]]*\]\(([^()\s]+)\)|<([^<>\s]+)>)$/
const FENCE = /^\s*(?:```|~~~)/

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

/** The text's lines, each with the pull request it says can be merged; a line inside a code block says none. */
function linesOf(text: string): { line: string; pr: PrRef | null }[] {
  let inCode = false
  return text.split(/\r\n?|\n/).map((line) => {
    if (FENCE.test(line)) inCode = !inCode
    return { line, pr: inCode ? null : prOn(line) }
  })
}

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
