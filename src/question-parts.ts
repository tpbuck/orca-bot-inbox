// The comment of an item that asks several questions, read question by question. Orca keeps one comment and
// a list of questions with no link between them, so the bot numbers its headings: "Question 1: …" explains
// the first question asked, with "The situation", "Risk" and "Evidence" of its own under it. What stands
// before the first of them is about all. Nothing is guessed: when the numbers do not fit the questions,
// the comment is shown as written.
import { headingLevel, IN_A_QUESTION, riskOf, sectionsOf, text, withoutScope, type Brief } from './brief.ts'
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
  /** What is said before the first question, about all of them. Markdown. */
  shared: string
  /** One for each question asked, in the order they are asked. */
  parts: QuestionPart[]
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

/** The lines before the first question's heading, and those under each heading with its number; null when there is none. */
function split(markdown: string): { before: string[]; under: { number: number; lines: string[] }[] } | null {
  const before: string[] = []
  const under: { number: number; lines: string[] }[] = []
  for (const { line, kind } of markdownLines(markdown)) {
    const number = kind === 'text' ? questionOn(line) : null
    if (number === null) (under.at(-1)?.lines ?? before).push(line)
    else under.push({ number, lines: [] })
  }
  return under.length ? { before, under } : null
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

/** What is said to all before the first question, less the heading "Your decision" and the scope line. */
function sharedIn(before: string[]): Pick<QuestionParts, 'scope' | 'shared'> {
  const { scope, rest } = withoutScope(before)
  return { scope, shared: text(rest.filter((line) => !/^[\s#*_]*your\s+decision[\s:*_]*$/i.test(line))) }
}

/** The scope line of a comment that explains each of its questions by itself; null for any other comment. */
export function questionsScope(markdown: string, asked: number): string | null {
  const found = asked > 1 ? split(markdown) : null
  return found && sharedIn(found.before).scope
}

type Split = NonNullable<ReturnType<typeof split>>
/** The lines under the heading of each question asked, in the order asked; null when the headings are not one for each. */
function inOrder({ under }: Split, asked: number): string[][] | null {
  const byNumber = new Map(under.map(({ number, lines }) => [number, lines]))
  const found = Array.from({ length: asked }, (_, at) => byNumber.get(at + 1))
  return under.length === asked && found.every((lines) => lines !== undefined) ? (found as string[][]) : null
}

/** What stands before the first question's heading, then under that of each, as written; null when that can't be told. */
export function questionTexts(markdown: string, asked: number): { before: string; under: string[] } | null {
  const found = asked > 1 ? split(markdown) : null
  const under = found && inOrder(found, asked)
  return under && { before: found.before.join('\n'), under: under.map((lines) => lines.join('\n')) }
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
  return { ...sharedIn(found.before), parts: under.map((lines) => partOf(lines, pictures, files)) }
}
