// What the panel says of bots it could not read: that the board is the one saved before, then one quiet line
// per computer with bots that do not answer, with the time of the items shown, then one line per bot read in part.
import { t } from '../i18n'
import type { Board } from '../protocol'
import { clock } from '../stall'

/** `why` is what the CLI said, for a pointer held on the line. */
export type ReadNotice = { heading: string | null; lines: { text: string; why: string | null }[] }

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

export function readNotice(
  board: Pick<Board, 'failures' | 'unreached' | 'reading' | 'readAt'>,
  now = Date.now()
): ReadNotice | null {
  const strings = t().panel
  const said = new Set(board.unreached.flatMap((computer) => computer.bots))
  const single = board.failures.filter((failure) => !said.has(failure.bot))
  const away = board.unreached.map(({ server, bots, whole, at, reason }) => {
    const computer = server ?? strings.thisComputer
    const since = at === null ? null : clock(at, now)
    const text =
      whole || bots.length === 1
        ? strings.away(whole ? computer : bots[0]!, since)
        : strings.someAway(bots.length, computer, since)
    return { text: capital(text), why: reason }
  })
  // of the bots still to be read, the oldest items: a first read has none to date
  const saved = (board.reading ?? []).flatMap((bot) => board.readAt?.[bot] ?? [])
  const lines = [
    ...(board.reading?.length
      ? [{ text: saved.length ? strings.saved(clock(Math.min(...saved), now)) : strings.reading, why: null }]
      : []),
    ...away,
    ...single.map((failure) => ({ text: strings.failure(failure.bot, failure.reason), why: null }))
  ]
  return lines.length ? { heading: single.length ? strings.partial : null, lines } : null
}
