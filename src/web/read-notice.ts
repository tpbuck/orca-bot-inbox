// What the panel says of bots it could not read: one line per computer none of whose bots
// answered, then one line per other bot, under a heading only when single bots are listed.
import { t } from '../i18n'
import type { Board } from '../protocol'

export type ReadNotice = { heading: string | null; lines: string[] }

// the sentence goes on after the reason: a reason's own closing full stop would double it
const clause = (reason: string) => reason.replace(/\.\s*$/, '')

export function readNotice(board: Pick<Board, 'failures' | 'unreached'>): ReadNotice | null {
  const strings = t().panel
  const said = new Set(board.unreached.flatMap((computer) => computer.bots))
  const single = board.failures.filter((failure) => !said.has(failure.bot))
  const lines = [
    ...board.unreached.map((computer) =>
      strings.unreached(computer.server ?? strings.thisComputer, clause(computer.reason))
    ),
    ...single.map((failure) => strings.failure(failure.bot, failure.reason))
  ]
  return lines.length ? { heading: single.length ? strings.partial : null, lines } : null
}
