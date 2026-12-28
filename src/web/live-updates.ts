// Keeps an open panel on what the worker last read. Orca drops a post past 256 KiB and carries an
// answer of up to 1 MiB, so the worker's post only says that the board changed, and the panel asks for it.
import type { Board } from '../protocol'

/** Shows the board each time the worker says it changed; a failed ask leaves it to the panel's own regular read. */
export function followBoard<Subscription>(
  onChanged: (handler: () => void) => Subscription,
  latest: () => Promise<Board>,
  show: (board: Board) => void
): Subscription {
  return onChanged(() => void latest().then(show, () => undefined))
}
