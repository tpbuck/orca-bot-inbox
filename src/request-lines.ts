// The two lines bots write into item descriptions for requests: a request has "Request stage: <stage>",
// and each item for it has "Part of request: <title> (<uid>)". Read by the worker from the CLI's rows.
import type { PartOf } from './protocol'

/** A request's stages in order; it closes once released to the people it is for. */
export const REQUEST_STAGES = ['agreed', 'designed', 'built', 'merged', 'released'] as const

/** `Label: value` on a line of its own, the label maybe bold and the line maybe a list item. */
const labelled = (label: string, value: string) =>
  new RegExp(String.raw`^[ \t]*(?:[-*+][ \t]+)?[*_]{0,2}${label}[ \t]*(?::[*_]{0,2}|[*_]{0,2}:)[ \t]*${value}$`, 'im')
const STAGE_LINE = labelled('Request stage', '(.*)')
const PART_OF_LINE = labelled('Part of request', String.raw`(.+?)[ \t]*\(([^()\s]+)\)[ \t]*\.?[ \t\r]*`)

/** A value without the Markdown marks or the full stop a bot may put around it. */
const bare = (value: string) =>
  value
    .trim()
    .replace(/\.$/, '')
    .replace(/^[*_`]+|[*_`]+$/g, '')
    .trim()

/** The word of the description's "Request stage:" line, as written; null when it has none. */
export function requestStageOf(description: string | null): string | null {
  const found = description === null ? null : STAGE_LINE.exec(description)
  return (found && bare(found[1]!)) || null
}

/** The request the description's "Part of request:" line names; null when it has none or no uid. */
export function partOfRequest(description: string | null): PartOf | null {
  const found = description === null ? null : PART_OF_LINE.exec(description)
  if (!found) return null
  const title = bare(found[1]!)
  return title ? { uid: found[2]!, title } : null
}

/** Where a stage sits among the five, 0 to 4; null for a word that is not one of them. */
export function stageStep(stage: string): number | null {
  const at = (REQUEST_STAGES as readonly string[]).indexOf(stage.toLowerCase())
  return at < 0 ? null : at
}
