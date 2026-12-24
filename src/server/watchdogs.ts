// Reads the factory watchdog's status file on each machine: on this laptop from the home folder, on the
// NAS over the person's own `nas` ssh alias. Both only read: nothing is ever written to either machine.
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { Machine, MachineWatchdog } from '../protocol.ts'
import { parseWatchdog } from '../watchdog.ts'

export const NAS_STATUS = '/volume1/appdata/orca-devbox/watchdog-status.json'

/**
 * ssh without a password prompt (BatchMode), giving up on an unreachable NAS after 5 seconds, and
 * quiet about anything but errors, so a warning on the connection is not taken for the reason it failed.
 */
export const NAS_SSH = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=5', '-o', 'LogLevel=ERROR', 'nas']

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

async function readStatus(
  machine: Machine,
  read: () => Promise<string>,
  isMissing: (error: unknown) => boolean
): Promise<MachineWatchdog> {
  try {
    return parseWatchdog(machine, await read())
  } catch (error) {
    return isMissing(error) ? { machine, state: 'missing' } : { machine, state: 'failed', reason: reasonOf(error) }
  }
}

export const nasWatchdog = (ssh: (args: string[]) => Promise<string>): Promise<MachineWatchdog> =>
  readStatus(
    'nas',
    () => ssh([...NAS_SSH, 'cat', NAS_STATUS]),
    (error) => reasonOf(error).includes('No such file or directory')
  )

export const laptopWatchdog = (
  read: () => Promise<string> = () => readFile(join(homedir(), '.factory', 'watchdog-status.json'), 'utf8')
): Promise<MachineWatchdog> =>
  readStatus('laptop', read, (error) => (error as NodeJS.ErrnoException | null)?.code === 'ENOENT')
