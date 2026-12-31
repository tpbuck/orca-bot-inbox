// The comment of an item that asks several questions, read question by question. Orca keeps one comment and
// a list of questions with no link between them, so the bot numbers its headings: "Question 1: …" explains
// the first question asked, with "The situation", "Risk" and "Evidence" of its own under it. What stands
// before the first of them is about all, and so is what follows the last question under a heading as high as
// those of the questions. Nothing is guessed: when the numbers do not fit the questions, the comment is shown
// as written.
import {
  headingLevel,
  IN_A_QUESTION,
  parseBrief,
  riskOf,
  sectionAt,
  sectionsOf,
  text,
  withoutScope,
  type Brief
} from './brief.ts'
import type { QuestionFile } from './files'
import { markdownLines } from './markdown-lines.ts'
import type { Picture } from './pictures'
import { labelled } from './request-lines.ts'

/** What the comment says of one question alone. A part it lacks is empty, never taken from another question. */
export type QuestionPart = {
  /** What stands under its heading before any of the sections. Markdown. */
  intro: string
  /** Markdown. */
  situation: string
  risk: Brief['risk'] | null
  /** Markdown, less the lines that name its pictures and files. */
  evidence: string
  /** The ids of the pictures its "Pictures:" line names. */
  pictures: string[]
  /** The ids of the files its "Files:" line names. */
  files: string[]
}
export type QuestionParts = {
  scope: string | null
  /** What is said of all of them, before the first or after the last; empty when `brief` holds it. Markdown. */
  shared: string
  /** The same as a brief, when it has every section of one. */
  brief: Brief | null
  /** One for each question, in the order they are asked; null for one the comment does not explain. */
  parts: (QuestionPart | null)[]
}

const QUESTION = /^question\s+(\d{1,3})(?![\p{L}\p{N}])/iu
const PICTURES = labelled('Pictures?', '(.+)')
const FILES = labelled('Files?', '(.+)')

/** The number of the question the line is the heading of, a line all in bold being one too; null for any other line. */
function questionOn(line: string): number | null {
  if (headingLevel(line) > 7) return null
  const found = QUESTION.exec(line.replace(/^[\s#*_]+/, ''))
  return found ? Number(found[1]) : null
}

type Split = { before: string[]; under: { number: number; lines: string[] }[]; after: string[] }

/** What a heading at least as high as `level` names: a section, or its own words; null for any other line. */
function headedBy(line: string, level: number): string | null {
  const section = sectionAt(line, IN_A_QUESTION)
  if (section) return section.level <= level ? section.section : null
  const own = headingLevel(line)
  return own <= Math.min(level, 6)
    ? line
        .replace(/[\s#*_:]+/g, ' ')
        .trim()
        .toLowerCase()
    : null
}

/**
 * The lines before the first question's heading, those under each heading with its number, and those after the last
 * question that are about all; null when no question has a heading. A heading as high as that of the last question ends
 * it, unless the questions before have the same one under them, and it has not had it yet.
 */
function split(markdown: string): Split | null {
  const before: string[] = []
  const under: { number: number; level: number; lines: ReturnType<typeof markdownLines> }[] = []
  for (const each of markdownLines(markdown)) {
    const number = each.kind === 'text' ? questionOn(each.line) : null
    if (number !== null) under.push({ number, level: headingLevel(each.line), lines: [] })
    else if (under.length) under.at(-1)!.lines.push(each)
    else before.push(each.line)
  }
  const last = under.at(-1)
  if (!last) return null
  const headings = ({ level, lines }: typeof last) =>
    lines.map(({ line, kind }) => (kind === 'text' ? headedBy(line, level) : null))
  const usual = new Set(under.slice(0, -1).flatMap(headings))
  const ofLast = headings(last)
  const end = ofLast.findIndex((name, at) => name !== null && (!usual.has(name) || ofLast.indexOf(name) < at))
  const textOf = (lines: typeof last.lines) => lines.map(({ line }) => line)
  const after = end < 0 ? [] : textOf(last.lines.splice(end))
  return { before, under: under.map(({ number, lines }) => ({ number, lines: textOf(lines) })), after }
}

/** The lines without those of the label, and the ids of what they name; a name that is not exactly one of them stays. */
function taken(
  lines: string[],
  label: RegExp,
  among: readonly { id: string; name: string }[]
): { lines: string[]; ids: string[] } {
  const ids: string[] = []
  const left = lines.flatMap((line) => {
    const said = label.exec(line)?.[1]
    if (!said) return [line]
    const names = said.split(',').map((name) => name.replace(/^[\s`*_@]+|[\s`*]+$/g, ''))
    const unknown = names.filter((name) => {
      const found = among.filter((one) => one.name === name)
      if (found.length === 1) ids.push(found[0]!.id)
      return name && found.length !== 1
    })
    return unknown.length ? [`${line.slice(0, line.indexOf(':') + 1)} ${unknown.join(', ')}`] : []
  })
  return { lines: left, ids: [...new Set(ids)] }
}

function partOf(lines: string[], pictures: readonly Picture[], files: readonly QuestionFile[]): QuestionPart {
  const shown = taken(lines, PICTURES, pictures)
  const attached = taken(shown.lines, FILES, files)
  const { parts, seen } = sectionsOf(attached.lines, IN_A_QUESTION)
  return {
    intro: text(parts.decision),
    situation: text(parts.situation),
    risk: seen.has('risk') ? riskOf(parts.risk) : null,
    evidence: text(parts.evidence),
    pictures: shown.ids,
    files: attached.ids
  }
}

/** What is said of all the questions, less the heading "Your decision" and the scope line. */
function sharedIn({ before, after }: Split): Pick<QuestionParts, 'scope' | 'shared' | 'brief'> {
  const { scope, rest } = withoutScope(before)
  const brief = parseBrief([...rest, '', ...after].join('\n'))
  const said = rest.filter((line) => !/^[\s#*_]*your\s+decision[\s:*_]*$/i.test(line))
  return { scope, shared: brief ? '' : text([...said, '', ...after]), brief }
}

/** The scope line of a comment that explains each of its questions by itself; null for any other comment. */
export function questionsScope(markdown: string, asked: number): string | null {
  const found = asked > 1 ? split(markdown) : null
  return found && sharedIn(found).scope
}

/** The lines under the heading of each question asked, in the order asked; null when the headings are not one for each. */
function inOrder({ under }: Split, asked: number): string[][] | null {
  const byNumber = new Map(under.map(({ number, lines }) => [number, lines]))
  const found = Array.from({ length: asked }, (_, at) => byNumber.get(at + 1))
  return under.length === asked && found.every((lines) => lines !== undefined) ? (found as string[][]) : null
}

/**
 * What surely stands under the heading of each question, as written, and all the rest; null when that can't be told.
 * What follows the last section of the question written last may as well be about the whole comment.
 */
export function questionTexts(markdown: string, asked: number): { rest: string; under: string[] } | null {
  const found = asked > 1 ? split(markdown) : null
  const last = found?.under.at(-1)
  if (!found || !last) return null
  const end = last.lines.reduce((end, line, at) => (sectionAt(line, IN_A_QUESTION) ? at : end), 0)
  const rest = [...found.before, ...last.lines.splice(end), ...found.after].join('\n')
  const under = inOrder(found, asked)
  return under && { rest, under: under.map((lines) => lines.join('\n')) }
}

/**
 * The comment read question by question; null when none has a heading of its own, or only one is asked, and
 * `misnumbered` when the headings are not one for each question asked: which is meant can't be told then.
 */
export function questionParts(
  markdown: string,
  asked: number,
  pictures: readonly Picture[],
  files: readonly QuestionFile[]
): QuestionParts | 'misnumbered' | null {
  const found = asked > 1 ? split(markdown) : null
  if (!found) return null
  const under = inOrder(found, asked)
  if (!under) return 'misnumbered'
  return { ...sharedIn(found), parts: under.map((lines) => partOf(lines, pictures, files)) }
}
