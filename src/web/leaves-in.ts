// What a person did and can still take back leaves by itself after a while, and can be kept for longer.

/**
 * Calls `go` once after `afterMs`. `keep` has it stay for at least that long from now, but never past `mostMs` in all.
 * It counts by timers alone: a clock set to another time changes nothing.
 */
export function leavesIn(
  go: () => void,
  afterMs: number,
  mostMs: number
): { keep: (ms: number) => void; stop: () => void } {
  let isDue = false
  let isOver = false
  let kept: ReturnType<typeof setTimeout> | undefined
  const stop = () => {
    isOver = true
    for (const timer of [due, last, kept]) clearTimeout(timer)
  }
  const leave = () => {
    stop()
    go()
  }
  const due = setTimeout(() => {
    isDue = true
    if (!kept) leave()
  }, afterMs)
  const last = setTimeout(leave, mostMs)
  const keep = (ms: number) => {
    if (isOver) return
    clearTimeout(kept)
    kept = setTimeout(() => {
      kept = undefined
      if (isDue) leave()
    }, ms)
  }
  return { keep, stop }
}
