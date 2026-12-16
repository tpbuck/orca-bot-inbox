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
  const heading = /^\s{0,3}#{1,6}\s+(.*?)[\s#]*$/.exec(line)
  if (heading) return named(heading[1]!, false)
  const bold = /^\s*(\*\*|__)(.+?)\1(.*)$/.exec(line)
  if (bold) {
    const after = bold[3]!.replace(/^[\s:.\-–—]+/, '').trim()
    const inside = named(bold[2]!, after !== '')
    return inside && { section: inside.section, rest: [inside.rest, after].filter(Boolean).join(' ') }
  }
  return named(line, true)
}

const SCOPE = /^\s*[*_]*scope[*_]*\s*:\s*[*_]*\s*(.+?)\s*[*_]*\s*$/i
const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s+/
const RISK_LINE =
  /^\s*(?:[-*+]|\d+[.)])?\s*[*_]*\s*(if you say yes|if you say no[^:*_\n]*?|how we['’]?d notice|undo)\s*[*_]*\s*[:\-–—]\s*[*_]*\s*(.*)$/i
const RATING = /[*_]*\s*\b(low|medium|high)\b\s*[.:]?\s*[*_]*/i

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

function riskOf(lines: string[]): Brief['risk'] {
  let rating: RiskRating | null = null
  const note: string[] = []
  const labelled: Brief['risk']['lines'] = []
  for (const line of lines) {
    if (!line.trim()) continue
    const entry = RISK_LINE.exec(line)
    if (entry) labelled.push({ label: entry[1]!.trim(), text: entry[2]!.trim() })
    else if (labelled.length) labelled[labelled.length - 1]!.text += ` ${line.replace(LIST_ITEM, '').trim()}`
    else if (!rating && !note.length && RATING.test(line)) {
      rating = RATING.exec(line)![1]!.toLowerCase() as RiskRating
      const rest = line.replace(RATING, ' ').trim()
      if (rest) note.push(rest)
    } else note.push(line.trim())
  }
  return { rating, note: note.join(' '), lines: labelled }
}

const text = (lines: string[]) =>
  lines
    .join('\n')
    .replace(/\n\s*\n(\s*\n)+/g, '\n\n')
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
  const scopeAt = decision.findIndex((line) => SCOPE.test(line))
  const scope = scopeAt >= 0 ? SCOPE.exec(decision[scopeAt]!)![1]! : null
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
