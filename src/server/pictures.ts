// Reads one picture or other file of a question, in parts small enough for one answer to the panel: from its file
// for an item of this computer, and for one of the NAS from the folder a job there copies attachments to, over the
// person's own `nas` ssh alias. Both only read.
import { constants } from 'node:fs'
import { lstat, open, readFile, stat } from 'node:fs/promises'
import { dirname, join, sep } from 'node:path'
import { fileType, maxFileBytes, type AttachedFile } from '../files.ts'
import { MAX_PICTURE_BYTES, attachmentOf, pictureType, type AttachedPicture, type PicturePart } from '../pictures.ts'
import { CommandError } from './exec.ts'
import { orcaUserData } from './groups.ts'
import { NAS_SSH } from './watchdogs.ts'

/** Where the NAS copies the pictures and files of its items: `<attachment id>/<file name>`, both as Orca named them. */
export const NAS_PICTURES = '/volume1/appdata/orca-devbox/question-pictures'
/** The paired server whose attachments are read there, as Orca names it. */
const NAS_SERVER = 'nas'

/** An answer holds 1 MiB of JSON: this is 680 KiB of base64, and a multiple of 3 so the parts' base64 joins. */
export const PART_BYTES = 510 * 1024
/** Files read whole and not yet sent to the last part, kept at most. */
const MAX_HELD = 3
/** They are let go once no part of any was asked for this long: what one was for was closed before all of it came. */
const KEPT_MS = 60_000

/** One word for the remote shell, whatever it holds: ssh hands its arguments to a shell as text. */
const quoted = (word: string) => `'${word.replaceAll("'", `'\\''`)}'`

/** The exit code of the remote command when there is no such copy: a message would be in the NAS's language. */
const NO_COPY = 44

/** The remote command that reads at most `limit` bytes of a copied file. */
export function nasReadCommand({ id, file }: { id: string; file: string }, limit: number, folder = NAS_PICTURES) {
  // a link would be followed, but none is there: the job that copies takes plain files only and makes no link
  const path = quoted(`${folder}/${id}/${file}`)
  return `[ -e ${path} ] || exit ${NO_COPY}; head -c ${limit} ${path}`
}

type Refusal = Exclude<PicturePart, { state: 'read' }>
const missing: Refusal = { state: 'unshown', reason: 'missing' }

/** What a failed ssh read means: ssh exits with 255 when it cannot connect, and gives no code when stopped at its time limit. */
function nasRefusal(error: unknown): Refusal {
  if (error instanceof CommandError && error.timedOut) return { state: 'slow' }
  const code = error instanceof CommandError ? error.exitCode : null
  if (code === null || code === 255) return { state: 'unreachable' }
  return code === NO_COPY ? { state: 'waiting' } : missing
}

async function readLocal(path: string, bytes: number): Promise<Buffer | null> {
  const file = await stat(path)
  return file.isFile() && file.size === bytes ? readFile(path) : null
}

type Ssh = (args: string[]) => Promise<Buffer>

/**
 * Reads attachments part by part with `whole`. A file is read whole with its first part and kept until its last
 * one left, so a large one costs one read.
 */
function inParts<A extends { path: string }>(
  whole: (attachment: A, server: string | null) => Promise<{ type: string; data: Buffer } | Refusal>,
  keptMs = KEPT_MS
) {
  const held = new Map<string, { type: string; data: Buffer }>()
  let letGo: ReturnType<typeof setTimeout> | undefined
  return async (attachment: A, server: string | null, part: number): Promise<PicturePart> => {
    const key = `${server ?? ''} ${attachment.path}`
    const read = (part > 0 && held.get(key)) || (await whole(attachment, server))
    if (!('data' in read)) return read
    // an empty file is one empty part
    const parts = Math.max(1, Math.ceil(read.data.length / PART_BYTES))
    if (!Number.isInteger(part) || part < 0 || part >= parts) return missing
    held.delete(key)
    if (part < parts - 1) held.set(key, read)
    if (held.size > MAX_HELD) held.delete(held.keys().next().value!)
    clearTimeout(letGo)
    if (held.size) letGo = setTimeout(() => held.clear(), keptMs).unref()
    const slice = read.data.subarray(part * PART_BYTES, (part + 1) * PART_BYTES)
    return { state: 'read', type: read.type, data: slice.toString('base64'), parts }
  }
}

/** Whether files of the server can be read: this computer's, and the NAS's copies. */
const isRead = (server: string | null) => server === null || server.toLowerCase() === NAS_SERVER

/** Reads the pictures of a question, each only at the size its item records. */
export function pictureReader({
  ssh,
  local = readLocal
}: {
  ssh: Ssh
  local?: (path: string, bytes: number) => Promise<Buffer | null>
}) {
  return inParts(async ({ path, bytes }: AttachedPicture, server) => {
    const type = pictureType(path)
    if (!type) return { state: 'unshown', reason: 'type' }
    if ((bytes ?? 0) > MAX_PICTURE_BYTES) return { state: 'unshown', reason: 'size' }
    if (!isRead(server)) return { state: 'unshown', reason: 'server' }
    const attachment = attachmentOf(path, server === null ? sep : '/')
    if (!attachment || bytes === null) return missing
    if (server === null) {
      const data = await local(path, bytes).catch(() => null)
      return data ? { type, data } : missing
    }
    try {
      // one byte past the recorded size is enough to tell a file that is not the one recorded
      const data = await ssh([...NAS_SSH, nasReadCommand(attachment, bytes + 1)])
      return data.length === bytes ? { type, data } : { state: 'waiting' }
    } catch (error) {
      return nasRefusal(error)
    }
  })
}

/**
 * Reads the file up to `limit` bytes; null when it is no plain file in a plain folder: a link to another file or
 * folder is none. A pipe is opened without waiting for someone to write to it, which nobody may ever do.
 */
async function readUpTo(path: string, limit: number): Promise<Buffer | null> {
  if (!(await lstat(dirname(path))).isDirectory()) return null
  const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
  try {
    if (!(await file.stat()).isFile()) return null
    const chunks: Buffer[] = []
    for await (const chunk of file.createReadStream({ end: limit - 1, autoClose: false })) chunks.push(chunk as Buffer)
    return Buffer.concat(chunks)
  } finally {
    await file.close()
  }
}

/**
 * Reads the other files of a question. Their path comes from the bot's text, so on this computer only its last two
 * names count, in the folder Orca keeps attachments in. Orca records no size for them: one byte past the limit is
 * read, which tells a file that is over it.
 */
export function fileReader({
  ssh,
  folder = join(orcaUserData(), 'agent-session-attachments'),
  keptMs
}: {
  ssh: Ssh
  folder?: string
  keptMs?: number
}) {
  return inParts(async ({ path }: Pick<AttachedFile, 'path'>, server) => {
    const type = fileType(path)
    if (!type) return { state: 'unshown', reason: 'type' }
    if (!isRead(server)) return { state: 'unshown', reason: 'server' }
    const attachment = attachmentOf(path, server === null ? sep : '/')
    if (!attachment) return missing
    const limit = maxFileBytes(type)
    try {
      const data =
        server === null
          ? await readUpTo(join(folder, attachment.id, attachment.file), limit + 1).catch(() => null)
          : await ssh([...NAS_SSH, nasReadCommand(attachment, limit + 1)])
      if (!data) return missing
      return data.length > limit ? { state: 'unshown', reason: 'size' } : { type, data }
    } catch (error) {
      return nasRefusal(error)
    }
  }, keptMs)
}
