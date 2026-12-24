// Reads one picture of a question, in parts small enough for one answer to the panel: from its file for
// an item of this computer, and for one of the NAS from the folder a job there copies pictures to, over
// the person's own `nas` ssh alias. Both only read.
import { readFile, stat } from 'node:fs/promises'
import { sep } from 'node:path'
import { MAX_PICTURE_BYTES, attachmentOf, pictureType, type AttachedPicture, type PicturePart } from '../pictures.ts'
import { CommandError } from './exec.ts'
import { NAS_SSH } from './watchdogs.ts'

/** Where the NAS copies the pictures of its items: `<attachment id>/<file name>`, both as Orca named them. */
export const NAS_PICTURES = '/volume1/appdata/orca-devbox/question-pictures'
/** The paired server whose pictures are read there, as Orca names it. */
const NAS_SERVER = 'nas'

/** An answer holds 1 MiB of JSON: this is 680 KiB of base64, and a multiple of 3 so the parts' base64 joins. */
export const PART_BYTES = 510 * 1024
/** Pictures read whole and not yet sent to the last part, kept at most. */
const MAX_HELD = 3

/** One word for the remote shell, whatever it holds: ssh hands its arguments to a shell as text. */
const quoted = (word: string) => `'${word.replaceAll("'", `'\\''`)}'`

/** The exit code of the remote command when there is no such copy: a message would be in the NAS's language. */
const NO_COPY = 44

/** The remote command that reads at most `limit` bytes of a copied picture. */
export function nasReadCommand({ id, file }: { id: string; file: string }, limit: number, folder = NAS_PICTURES) {
  const path = quoted(`${folder}/${id}/${file}`)
  return `[ -e ${path} ] || exit ${NO_COPY}; head -c ${limit} ${path}`
}

type Refusal = Exclude<PicturePart, { state: 'read' }>
const missing: Refusal = { state: 'unshown', reason: 'missing' }

/** What a failed ssh read means: ssh exits with 255 when it cannot connect, and gives no code when stopped at its time limit. */
function nasRefusal(error: unknown): Refusal {
  const code = error instanceof CommandError ? error.exitCode : null
  if (code === null || code === 255) return { state: 'unreachable' }
  return code === NO_COPY ? { state: 'waiting' } : missing
}

async function readLocal(path: string, bytes: number): Promise<Buffer | null> {
  const file = await stat(path)
  return file.isFile() && file.size === bytes ? readFile(path) : null
}

/**
 * Reads pictures part by part. The whole picture is read with its first part and kept until its last
 * one left, so a large picture costs one read.
 */
export function pictureReader({
  ssh,
  local = readLocal
}: {
  ssh: (args: string[]) => Promise<Buffer>
  local?: (path: string, bytes: number) => Promise<Buffer | null>
}) {
  const held = new Map<string, Buffer>()

  async function whole(picture: AttachedPicture, server: string | null): Promise<Buffer | Refusal> {
    const { path, bytes } = picture
    const attachment = attachmentOf(path, server === null ? sep : '/')
    if (!attachment || bytes === null) return missing
    if (server === null) return (await local(path, bytes).catch(() => null)) ?? missing
    try {
      // one byte past the recorded size is enough to tell a file that is not the one recorded
      const data = await ssh([...NAS_SSH, nasReadCommand(attachment, bytes + 1)])
      return data.length === bytes ? data : { state: 'waiting' }
    } catch (error) {
      return nasRefusal(error)
    }
  }

  return async (picture: AttachedPicture, server: string | null, part: number): Promise<PicturePart> => {
    const type = pictureType(picture.path)
    if (!type) return { state: 'unshown', reason: 'type' }
    if ((picture.bytes ?? 0) > MAX_PICTURE_BYTES) return { state: 'unshown', reason: 'size' }
    if (server !== null && server.toLowerCase() !== NAS_SERVER) return { state: 'unshown', reason: 'server' }
    const key = `${server ?? ''} ${picture.path}`
    const data = (part > 0 && held.get(key)) || (await whole(picture, server))
    if (!Buffer.isBuffer(data)) return data
    const parts = Math.ceil(data.length / PART_BYTES)
    if (!Number.isInteger(part) || part < 0 || part >= parts) return missing
    held.delete(key)
    if (part < parts - 1) held.set(key, data)
    if (held.size > MAX_HELD) held.delete(held.keys().next().value!)
    const slice = data.subarray(part * PART_BYTES, (part + 1) * PART_BYTES)
    return { state: 'read', type, data: slice.toString('base64'), parts }
  }
}
