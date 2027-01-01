// The "decision brief" bots write when they need the owner: four sections, Your decision, Risk,
// The situation, Evidence and links, as Markdown headings or bold lines. Read leniently, since
// headings, case and punctuation vary from bot to bot; text without all four is not a brief.

export type RiskRating = 'low' | 'medium' | 'high'

export type Brief = {
  /** How far the ask reaches, from its "Scope:" line, such as "Garden platform" or "Garden app: Planner". */
  scope: string | null
  /** "Your decision" without its scope line, and without the question and replies the ask already shows. Markdown. */
  decision: string
  /** Nothing but its scope line stands under "Your decision", not even the question or a reply again. */
  saysNothing?: true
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

export type Section = 'decision' | 'risk' | 'situation' | 'evidence'
type Names = readonly (readonly [Section, RegExp])[]

const SECTIONS: Names = [
  ['decision', /^[\s*_]*your\s+decision(?![\p{L}\p{N}])[\s:.\-–—*_]*(.*)$/iu],
  ['risk', /^[\s*_]*risks?(?![\p{L}\p{N}])[\s:.\-–—*_]*(.*)$/iu],
  ['situation', /^[\s*_]*the\s+situation(?![\p{L}\p{N}])[\s:.\-–—*_]*(.*)$/iu],
  ['evidence', /^[\s*_]*evidence\s*(?:and|&)\s*links?(?![\p{L}\p{N}])[\s:.\-–—*_]*(.*)$/iu]
]

/** Under a heading of its own question, "Evidence" alone names the section too. */
export const IN_A_QUESTION: Names = SECTIONS.map(([section, pattern]) =>
  section === 'evidence'
    ? [section, /^[\s*_]*evidence(?:\s*(?:and|&)\s*links?)?(?![\p{L}\p{N}])[\s:.\-–—*_]*(.*)$/iu]
    : [section, pattern]
)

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
function named(label: string, exact: boolean, names: Names): { section: Section; rest: string } | null {
  for (const [section, pattern] of names) {
    const match = pattern.exec(label)
    if (match && !(exact && match[1]!.trim())) return { section, rest: match[1]!.trim() }
  }
  return null
}

/** A line that opens a section: a heading, a bold line ("**Risk**", "**Risk:** Low"), or the bare name. */
function sectionStart(line: string, names: Names): { section: Section; rest: string } | null {
  const heading = /^\s{0,3}#{1,6}\s+(.*)$/.exec(line)
  if (heading) return named(strip(heading[1]!, ' \t#'), false, names)
  const bold = /^\s*(\*\*|__)(.+?)\1(.*)$/.exec(line)
  if (bold) {
    const after = bold[3]!.replace(/^[\s:.\-–—]+/, '').trim()
    const inside = named(bold[2]!, after !== '', names)
    return inside && { section: inside.section, rest: [inside.rest, after].filter(Boolean).join(' ') }
  }
  return named(line, true, names)
}

/** The section a line opens and how high that stands: bare words, or bold with text after it, as a line in bold. */
export function sectionAt(line: string, names: Names): { section: Section; level: number } | null {
  const start = sectionStart(line, names)
  return start && { section: start.section, level: Math.min(headingLevel(line), 7) }
}

/** How high a heading stands, a line all in bold under every other; no heading stands lowest. */
export const headingLevel = (line: string) =>
  /^\s{0,3}(#{1,6})\s/.exec(line)?.[1]!.length ?? (/^\s*(\*\*|__)[^*_]+\1\s*:?\s*$/.test(line) ? 7 : 8)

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
/** "**If nobody decides:** …": a label of the bot's own, in bold at the start of a line. */
const OWN_LABEL = /^(?:[-*+]\s+)?(?:\*\*|__)([^*_]{1,60}?)\s*(?::(?:\*\*|__)|(?:\*\*|__)\s*:)\s*/
/** "If you wait: …": the same without the bold. */
const PLAIN_LABEL = /^(?:[-*+]\s+)?([^:|`*_]{1,60}?)\s*:\s+/
/** Lines that can wait until after the decision. */
const WAITS = /^(?:how we['’]?d notice|undo)$/i
const depth = (line: string) => line.length - line.trimStart().length
/** A rating where one is given: at the start of its line, or after no more than "The risk is". */
const RATING =
  /^(?:(?:the|overall|risk|rating|level|is)[^\p{L}\p{N}]{1,6}){0,4}(low|medium|high)(?![\p{L}\p{N}]|-\p{L})/iu
/** What may follow it: a sign or its emphasis closing, or a word that goes on from a rating, not from "High water". */
const AFTER_RATING =
  /^(?:\s*$|\s*[^\p{L}\p{N}\s]|\s+(?:from|because|since|as|for|risk|if|to|when|but|and|with|overall)(?!\p{L}))/iu

const words = (text: string): string[] =>
  text
    .toLowerCase()
    .replace(/\(recommended\)/g, ' ')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
const sameWords = (a: string, b: string) => words(a).join(' ') === words(b).join(' ')

/** Words that ask, and say nothing of what is asked. */
const ASKING = new Set(
  words(
    'a an and are can could do does for i in is it may me my now of ok okay on or please shall should so that the then this to us want we would you your ' +
      'au ce cette d de des dois doit du en est et faut il je l la le les me on ou peux pour que qu tu un une veux voulez vous'
  )
)

/** Drops what the decision box already shows: the replies listed again, and the question restated. */
function withoutAsk(decision: string[], ask: { question: string; replies: string[] }): string[] {
  const asked = new Set(words(ask.question))
  let restated = false
  return decision.filter((line, at) => {
    if (LIST_ITEM.test(line)) return !ask.replies.some((reply) => sameWords(line.replace(LIST_ITEM, ''), reply))
    // a one-line paragraph ending in "?" that holds most of the question's words is the question again
    const alone = !decision[at - 1]?.trim() && !decision[at + 1]?.trim()
    if (restated || !alone || !line.trim().endsWith('?') || !asked.size) return true
    const said = words(line)
    const shared = new Set(said.filter((word) => asked.has(word)))
    // whatever else it says is kept, with the question if need be
    restated = shared.size >= asked.size * 0.8 && said.every((word) => asked.has(word) || ASKING.has(word))
    return !restated
  })
}

/** A line joined onto a text with a space, or on its own line beside a table row, so a table stays one. */
function joined(text: string, line: string): string {
  if (!text) return line
  const beside = text.slice(text.lastIndexOf('\n') + 1)
  return `${text}${beside.includes('|') || line.includes('|') ? '\n' : ' '}${line}`
}

/** The rating a line gives, and what else it says: a line that is a sentence is kept whole. */
function ratingOf(line: string): { rating: RiskRating; note: string } | null {
  const start = strip(line, MARKS + '-', 'start')
  const found = RATING.exec(start)
  const after = found && start.slice(found[0].length)
  if (!found || !AFTER_RATING.test(after!)) return null
  const rest = strip(after!, MARKS + '.:', 'start').trim()
  const alone = found[0].toLowerCase() === found[1]!.toLowerCase() || !rest
  return { rating: found[1]!.toLowerCase() as RiskRating, note: alone ? rest : line.trim() }
}

export function riskOf(lines: string[]): Brief['risk'] {
  let rating: RiskRating | null = null
  let note = ''
  const labelled: Brief['risk']['lines'] = []
  // the line of the last label
  let from = ''
  /** After a line that can wait, a line that does not go on from it is one of the bot's own. */
  const isOwn = (line: string, at: number) =>
    WAITS.test(labelled.at(-1)?.label ?? '') &&
    (/^\s*#/.test(line) ||
      (depth(line) <= depth(from) &&
        (LIST_ITEM.test(line) ? LIST_ITEM.test(from) : !lines[at - 1]?.trim() && !!labelled.at(-1)!.text)))
  for (const [at, line] of lines.entries()) {
    if (!line.trim()) continue
    const bare = line.trimStart()
    const waiting = WAITS.test(labelled.at(-1)?.label ?? '') && depth(line) <= depth(from)
    const entry: RegExpExecArray | null =
      RISK_LABEL.exec(bare) ??
      (labelled.length ? OWN_LABEL.exec(bare) : null) ??
      (waiting ? PLAIN_LABEL.exec(bare) : null)
    const found: ReturnType<typeof ratingOf> = !rating && !note && !labelled.length ? ratingOf(line) : null
    if (entry) {
      labelled.push({ label: entry[1]!.trim(), text: bare.slice(entry[0].length).trim() })
      from = line
    } else if (isOwn(line, at)) labelled.push({ label: '', text: line.replace(LIST_ITEM, '').trim() })
    else if (labelled.length) {
      const last = labelled[labelled.length - 1]!
      last.text = joined(last.text, line.replace(LIST_ITEM, '').trim())
    } else if (found) {
      rating = found.rating
      note = found.note
    } else note = joined(note, line.trim())
  }
  return { rating, note, lines: labelled }
}

/** The lines as one text, each run of blank lines kept as one. */
export const text = (lines: string[]) =>
  lines
    .filter((line, at) => line.trim() || lines[at - 1]?.trim())
    .join('\n')
    .trim()

/** The lines of each section, and which of them the lines name; what stands before the first goes to the decision. */
export function sectionsOf(
  lines: readonly string[],
  names: Names
): { parts: Record<Section, string[]>; seen: Set<Section> } {
  const parts: Record<Section, string[]> = { decision: [], risk: [], situation: [], evidence: [] }
  const seen = new Set<Section>()
  // text before the first section belongs with the decision, which comes first
  let current: Section = 'decision'
  let evidenceLevel = 0
  for (const line of lines) {
    const start = sectionStart(line, names)
    // a section of the bot's own after the evidence is no part of it: it is read with the situation
    if (!start && current === 'evidence' && headingLevel(line) <= evidenceLevel) current = 'situation'
    if (!start) {
      parts[current].push(line)
      continue
    }
    current = start.section
    // bare words, or bold with text after it, stand as high as a line in bold: plain lines under them are theirs
    if (current === 'evidence') evidenceLevel = Math.min(headingLevel(line), 7)
    seen.add(current)
    if (start.rest) parts[current].push(start.rest)
  }
  return { parts, seen }
}

export const linesOf = (markdown: string) => markdown.replace(/\r\n?/g, '\n').split('\n')

/** The scope the lines give, and the lines without that one. */
export function withoutScope(lines: string[]): { scope: string | null; rest: string[] } {
  const at = lines.findIndex((line) => scopeOf(line) !== null)
  return at < 0
    ? { scope: null, rest: lines }
    : { scope: scopeOf(lines[at]!), rest: lines.filter((_, one) => one !== at) }
}

/**
 * The brief's sections, or null when the text lacks one of the four. With the ask Orca already
 * shows, the decision keeps only what the ask does not say: why it is asked, and why now.
 */
export function parseBrief(markdown: string, ask?: { question: string; replies: string[] }): Brief | null {
  const { parts, seen } = sectionsOf(linesOf(markdown), SECTIONS)
  if (seen.size < SECTIONS.length) return null

  const { scope, rest } = withoutScope(parts.decision)
  const decision = ask ? withoutAsk(rest, ask) : rest
  return {
    scope,
    decision: text(decision),
    ...(text(rest) ? {} : { saysNothing: true as const }),
    risk: riskOf(parts.risk),
    situation: text(parts.situation),
    evidence: text(parts.evidence)
  }
}

type RiskLines = Brief['risk']['lines']

/**
 * The brief in the two parts it is read in: what the person reads before they decide, open on every
 * card, and what can wait. A line the format does not know is read first. When the rating, "If you
 * say yes", "If you say no" or the situation is missing or worded otherwise, the whole brief is.
 */
export function briefParts({ risk, situation, evidence }: Brief): {
  first: { rating: RiskRating | null; note: string; lines: RiskLines; situation: string; evidence: string }
  later: { lines: RiskLines; evidence: string }
} {
  const has = (label: RegExp) => risk.lines.some((line) => label.test(line.label))
  const whole = !risk.rating || !situation || !has(/^if you say yes/i) || !has(/^if you say no/i)
  const waits = (line: RiskLines[number]) => !whole && WAITS.test(line.label)
  return {
    first: {
      rating: risk.rating,
      note: risk.note,
      lines: risk.lines.filter((line) => !waits(line)),
      situation,
      evidence: whole ? evidence : ''
    },
    later: { lines: risk.lines.filter(waits), evidence: whole ? '' : evidence }
  }
}
