// How long an answer may take. The worker gives up before the panel does: once the panel says that an answer was not
// sent, it must not leave any more.

/** The most one command may take, unless it is given another limit. */
export const COMMAND_MS = 20_000
/** An answer leaves within this long of its press, after what leaves before it and the reads it needs, or not at all. */
export const ANSWER_LEAVES_MS = 50_000
/** How long the panel waits for it: until its mail has had its time too, with some to spare for what is stored. */
export const ANSWER_WAIT_MS = ANSWER_LEAVES_MS + COMMAND_MS + 5_000
