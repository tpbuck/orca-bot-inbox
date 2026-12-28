// The "decision brief" bots write when they need the owner: four sections, Your decision, Risk,
// The situation, Evidence and links, as Markdown headings or bold lines. Read leniently, since
// headings, case and punctuation vary from bot to bot; text without all four is not a brief.

export type RiskRating = 'low' | 'medium' | 'high'

export type Brief = {
  /** How far the ask reaches, from its "Scope:" line, such as "Garden platform" or "Garden app: Planner". */
  scope: string | null
  /** "Your decision" without its scope line, and without the question and replies the ask already shows. Markdown. */
  decision: string
  risk: {
    rating: RiskRating | null
    /** What the bot says beside the rating, such as which path the rating comes from. Markdown. */
    note: string
    /** "If you say yes", "If you say no", "How we'd notice", "Undo", labelled as the bot wrote them. */
    lines: { label: string; text: string }[]
  }
  /** Markdown. */
  situation: string
  /** Markdown. */
  evidence: string
}

type Section = 'decision' | 'risk' | 'situation' | 'evidence'

const SECTIONS: [Section, RegExp][] = [
  ['decision', /^[\s*_]*your\s+decision(?![\p{L}\p{N}])[\s:.\-–—*_]*(.*)$/iu],
  ['risk', /^[\s*_]*risks?(?![\p{L}\p{N}])[\s:.\-–—*_]*(.*)$/iu],
  ['situation', /^[\s*_]*the\s+situation(?![\p{L}\p{N}])[\s:.\-–—*_]*(.*)$/iu],
  ['evidence', /^[\s*_]*evidence\s*(?:and|&)\s*links?(?![\p{L}\p{N}])[\s:.\-–—*_]*(.*)$/iu]
]

const MARKS = ' \t*_'

/** The text without the given characters at its ends: a loop, so no pattern can backtrack on a long line. */
function strip(text: string, chars: string, ends: 'both' | 'start' = 'both'): string {
  let start = 0
  let end = text.length
  while (start < end && chars.includes(text[start]!)) start++
  while (ends === 'both' && end > start && chars.includes(text[end - 1]!)) end--
  return text.slice(start, end)
}

/** The section a label names, and what follows the name; with `exact`, nothing may follow it. */
function named(label: string, exact: boolean): { section: Section; rest: string } | null {
  for (const [section, pattern] of SECTIONS) {
    const match = pattern.exec(label)
    if (match && !(exact && match[1]!.trim())) return { section, rest: match[1]!.trim() }
  }
  return null
}

/** A line that opens a section: a heading, a bold line ("**Risk**", "**Risk:** Low"), or the bare name. */
function sectionStart(line: string): { section: Section; rest: string } | null {
  const heading = /^\s{0,3}#{1,6}\s+(.*)$/.exec(line)
  if (heading) return named(strip(heading[1]!, ' \t#'), false)
  const bold = /^\s*(\*\*|__)(.+?)\1(.*)$/.exec(line)
  if (bold) {
    const after = bold[3]!.replace(/^[\s:.\-–—]+/, '').trim()
    const inside = named(bold[2]!, after !== '')
    return inside && { section: inside.section, rest: [inside.rest, after].filter(Boolean).join(' ') }
  }
  return named(line, true)
}

/** A "Scope: …" line's value, emphasis dropped, or null. */
function scopeOf(line: string): string | null {
  const bare = strip(line, MARKS)
  const label = /^scope[*_]*\s*:/i.exec(bare)
  return label ? strip(bare.slice(label[0].length), MARKS).replace(/\*\*|__/g, '') || null : null
}

const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s+/
/** "- **If you say yes:** …", "*Undo:* …", "How we'd notice — …": the label, up to its separator. */
const RISK_LABEL =
  /^(?:\d+[.)])?[\s*_+-]*(if you say yes|if you say no[^:*_—–]{0,40}|how we['’]?d notice|undo)[*_]*\s*[:\-–—][\s*_]*/i
const RATING = /\b(low|medium|high)\b/i

const words = (text: string): string[] =>
  text
    .toLowerCase()
    .replace(/\(recommended\)/g, ' ')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
const sameWords = (a: string, b: string) => words(a).join(' ') === words(b).join(' ')

/** Drops what the decision box already shows: the replies listed again, and the question restated. */
function withoutAsk(decision: string[], ask: { question: string; replies: string[] }): string[] {
  const asked = new Set(words(ask.question))
  let restated = false
  return decision.filter((line, at) => {
    if (LIST_ITEM.test(line)) return !ask.replies.some((reply) => sameWords(line.replace(LIST_ITEM, ''), reply))
    // a one-line paragraph ending in "?" that holds most of the question's words is the question again
    const alone = !decision[at - 1]?.trim() && !decision[at + 1]?.trim()
    if (restated || !alone || !line.trim().endsWith('?') || !asked.size) return true
    const shared = words(line).filter((word) => asked.has(word))
    restated = new Set(shared).size >= asked.size * 0.8
    return !restated
  })
}

/** A line joined onto a text with a space, or on its own line beside a table row, so a table stays one. */
function joined(text: string, line: string): string {
  if (!text) return line
  const beside = text.slice(text.lastIndexOf('\n') + 1)
  return `${text}${beside.includes('|') || line.includes('|') ? '\n' : ' '}${line}`
}

function riskOf(lines: string[]): Brief['risk'] {
  let rating: RiskRating | null = null
  let note = ''
  const labelled: Brief['risk']['lines'] = []
  for (const line of lines) {
    if (!line.trim()) continue
    const entry = RISK_LABEL.exec(line.trimStart())
    const found = !rating && !note && !labelled.length ? RATING.exec(line) : null
    if (entry) labelled.push({ label: entry[1]!.trim(), text: line.trimStart().slice(entry[0].length).trim() })
    else if (labelled.length) {
      const last = labelled[labelled.length - 1]!
      last.text = joined(last.text, line.replace(LIST_ITEM, '').trim())
    } else if (found) {
      // the rating word leaves the line with its emphasis and full stop; the rest is the note
      rating = found[1]!.toLowerCase() as RiskRating
      const before = strip(line.slice(0, found.index), MARKS)
      const after = strip(line.slice(found.index + found[0].length), MARKS + '.:', 'start').trim()
      note = [before, after].filter(Boolean).join(' ')
    } else note = joined(note, line.trim())
  }
  return { rating, note, lines: labelled }
}

/** The lines as one text, each run of blank lines kept as one. */
const text = (lines: string[]) =>
  lines
    .filter((line, at) => line.trim() || lines[at - 1]?.trim())
    .join('\n')
    .trim()

/**
 * The brief's sections, or null when the text lacks one of the four. With the ask Orca already
 * shows, the decision keeps only what the ask does not say: why it is asked, and why now.
 */
export function parseBrief(markdown: string, ask?: { question: string; replies: string[] }): Brief | null {
  const parts: Record<Section, string[]> = { decision: [], risk: [], situation: [], evidence: [] }
  const seen = new Set<Section>()
  // text before the first section belongs with the decision, which comes first
  let current: Section = 'decision'
  for (const line of markdown.replace(/\r\n?/g, '\n').split('\n')) {
    const start = sectionStart(line)
    if (!start) {
      parts[current].push(line)
      continue
    }
    current = start.section
    seen.add(current)
    if (start.rest) parts[current].push(start.rest)
  }
  if (seen.size < SECTIONS.length) return null

  let decision = parts.decision
  const scopeAt = decision.findIndex((line) => scopeOf(line) !== null)
  const scope = scopeAt >= 0 ? scopeOf(decision[scopeAt]!) : null
  if (scopeAt >= 0) decision = decision.filter((_, at) => at !== scopeAt)
  if (ask) decision = withoutAsk(decision, ask)
  return {
    scope,
    decision: text(decision),
    risk: riskOf(parts.risk),
    situation: text(parts.situation),
    evidence: text(parts.evidence)
  }
}
