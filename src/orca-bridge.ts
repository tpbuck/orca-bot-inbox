// The way between the panel and the worker as Orca guards it, for tests. `mockHost` holds Orca's own
// checks of what a call carries, and only its panel side runs them; what a message may weigh is added here.
import type { MockHost } from 'orca/testing'

/** What a message from a panel, an answer to it, a post to the panels and a stored value may weigh. */
const MESSAGE_BYTES = 64 * 1024
const ANSWER_BYTES = 1024 * 1024
const POST_BYTES = 256 * 1024
const STORED_BYTES = 256 * 1024
/** How many objects and lists one message, answer or post may hold. */
const OBJECTS = 10_000

/** The weight of plain data as Orca reckons it: text in UTF-8, a few bytes for each value and key. */
function weigh(value: unknown): { bytes: number; objects: number } {
  if (typeof value === 'function' || typeof value === 'symbol') throw new Error(`Orca can't carry a ${typeof value}`)
  if (typeof value === 'string') return { bytes: Buffer.byteLength(value), objects: 0 }
  if (typeof value === 'number') return { bytes: 8, objects: 0 }
  if (typeof value !== 'object' || value === null) return { bytes: 1, objects: 0 }
  const total = { bytes: Array.isArray(value) ? 8 : 0, objects: 1 }
  for (const [key, entry] of Object.entries(value)) {
    const { bytes, objects } = weigh(entry)
    total.bytes += 4 + (Array.isArray(value) ? 0 : Buffer.byteLength(key)) + bytes
    total.objects += objects
  }
  return total
}

function carry(what: string, value: unknown, limit: number): void {
  const { bytes, objects } = weigh(value)
  if (bytes > limit) throw new Error(`${what} weighs ${bytes} bytes, over the ${limit} Orca carries`)
  if (objects > OBJECTS) throw new Error(`${what} holds ${objects} objects, over the ${OBJECTS} Orca carries`)
}

/** Fails on a post Orca would drop. */
export const carryPost = (event: string, payload: unknown): void => carry(`the ${event} post`, payload, POST_BYTES)

/** Fails on a value Orca would refuse to store. */
export function carryStored({ key, value }: { key: string; value: unknown }): void {
  const bytes = Buffer.byteLength(JSON.stringify(value))
  if (bytes > STORED_BYTES) throw new Error(`${key} takes ${bytes} bytes, over the ${STORED_BYTES} Orca stores`)
}

/** What a panel calls Orca with, over the host: refused as Orca would, in both directions. */
export function panelSide(host: MockHost) {
  // there at run time, and left out of the types Orca ships
  const { bridge } = host as MockHost & { bridge: { call(method: string, params: unknown): Promise<unknown> } }
  const call = async (method: string, params: unknown): Promise<unknown> => {
    carry(method, params, MESSAGE_BYTES)
    return bridge.call(method, params)
  }
  return {
    call,
    async request(name: string, input?: unknown, { timeoutMs }: { timeoutMs?: number } = {}): Promise<unknown> {
      const answer = await call('plugin.request', {
        name,
        ...(input === undefined ? {} : { input }),
        ...(timeoutMs === undefined ? {} : { timeoutMs })
      })
      const { output } = answer as { output: unknown }
      carry(`the ${name} answer`, output, ANSWER_BYTES)
      return output
    }
  }
}
