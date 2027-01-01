import { execFile } from 'node:child_process'
import { statSync } from 'node:fs'
import { homedir } from 'node:os'
import { posix, win32 } from 'node:path'
import { COMMAND_MS } from '../time-limits.ts'

export type ResolveOptions = {
  platform?: NodeJS.Platform
  env?: NodeJS.ProcessEnv
  execPath?: string
  homeDir?: string
  isFile?: (filePath: string) => boolean
}

const isRegularFile = (filePath: string): boolean => {
  try {
    return statSync(filePath).isFile()
  } catch {
    return false
  }
}

export function readEnv(env: NodeJS.ProcessEnv, name: string, platform: NodeJS.Platform): string {
  if (platform !== 'win32') return env[name] ?? ''
  const target = name.toLowerCase()
  const key = Object.keys(env).find((entry) => entry.toLowerCase() === target)
  return (key ? env[key] : undefined) ?? ''
}

/** A GUI app does not inherit the login shell's PATH, so the Orca CLI's own folders are added. */
export function extraPaths(options: ResolveOptions = {}): string[] {
  const platform = options.platform ?? process.platform
  const env = options.env ?? process.env
  const execPath = options.execPath ?? process.execPath
  const home = options.homeDir ?? homedir()
  if (platform === 'win32') {
    const localAppData = readEnv(env, 'LOCALAPPDATA', platform)
    const programFiles = readEnv(env, 'ProgramFiles', platform)
    return [
      execPath ? win32.join(win32.dirname(execPath), 'resources', 'bin') : '',
      localAppData ? win32.join(localAppData, 'Programs', 'orca', 'resources', 'bin') : '',
      programFiles ? win32.join(programFiles, 'orca', 'resources', 'bin') : '',
      home ? win32.join(home, '.local', 'bin') : ''
    ].filter(Boolean)
  }
  return [
    '/Applications/Orca.app/Contents/Resources/bin',
    platform === 'darwin' && execPath ? posix.resolve(posix.dirname(execPath), '..', 'Resources', 'bin') : '',
    platform !== 'darwin' && execPath ? posix.join(posix.dirname(execPath), 'resources', 'bin') : '',
    '/opt/homebrew/bin',
    '/usr/local/bin',
    home ? posix.join(home, '.local', 'bin') : ''
  ].filter(Boolean)
}

function pathEntries(options: ResolveOptions = {}): string[] {
  const platform = options.platform ?? process.platform
  const env = options.env ?? process.env
  const sep = platform === 'win32' ? ';' : ':'
  const seen = new Set<string>()
  const dirs: string[] = []
  for (const raw of [...readEnv(env, 'PATH', platform).split(sep), ...extraPaths(options)]) {
    const dir = platform === 'win32' ? raw.trim().replace(/^"+|"+$/g, '') : raw.trim()
    if (!dir) continue
    const key = platform === 'win32' ? dir.toLowerCase() : dir
    if (seen.has(key)) continue
    seen.add(key)
    dirs.push(dir)
  }
  return dirs
}

export function buildPath(options: ResolveOptions = {}): string {
  const platform = options.platform ?? process.platform
  return pathEntries(options).join(platform === 'win32' ? ';' : ':')
}

export function withPath(
  env: NodeJS.ProcessEnv,
  pathValue: string,
  platform: NodeJS.Platform = process.platform
): NodeJS.ProcessEnv {
  if (platform !== 'win32') return { ...env, PATH: pathValue }
  const next: NodeJS.ProcessEnv = {}
  let pathKey = 'PATH'
  for (const [key, value] of Object.entries(env)) {
    if (key.toLowerCase() === 'path') pathKey = key
    else next[key] = value
  }
  next[pathKey] = pathValue
  return next
}

/**
 * Resolves a command on PATH (and Orca's own bin folders). On Windows, checks native executable
 * extensions (`.exe`, `.com`) so `execFile` launches `resources\bin\orca.exe` directly rather than
 * falling back to bare `orca` (which hits Electron's `Orca.exe` in the worker's cwd) or `orca.cmd`
 * (which `execFile` cannot run without a shell and which rejects `orchestration send`).
 */
export function which(command: string, options: ResolveOptions = {}): string | null {
  const platform = options.platform ?? process.platform
  const env = options.env ?? process.env
  const execPath = options.execPath ?? process.execPath
  const isFile = options.isFile ?? isRegularFile
  if (command.includes('/') || (platform === 'win32' && command.includes('\\'))) return command
  const pathApi = platform === 'win32' ? win32 : posix
  const names = platform === 'win32' && !win32.extname(command) ? [`${command}.exe`, `${command}.com`] : [command]
  const normalizedExec =
    Boolean(readEnv(env, 'ELECTRON_RUN_AS_NODE', platform)) && execPath
      ? platform === 'win32'
        ? win32.resolve(execPath).toLowerCase()
        : posix.resolve(execPath)
      : null
  for (const dir of pathEntries(options)) {
    for (const name of names) {
      const candidate = pathApi.join(dir, name)
      if (normalizedExec) {
        const normalized = platform === 'win32' ? win32.resolve(candidate).toLowerCase() : posix.resolve(candidate)
        if (normalized === normalizedExec) continue
      }
      if (isFile(candidate)) return candidate
    }
  }
  return null
}

export function firstStderrLine(stderr: string, fallback: string): string {
  return (
    stderr
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(Boolean) ?? fallback
  )
}

const MAX_REASON = 160

/** A reason short enough for one line of the panel: its first line, cut with an ellipsis past `MAX_REASON`. */
export function shortLine(text: string): string {
  const line = firstStderrLine(text, '')
  return line.length > MAX_REASON ? `${line.slice(0, MAX_REASON - 1)}…` : line
}

/** The message of the `{ ok: false, error: { message } }` envelope a CLI run with `--json` prints on stdout. */
export function envelopeError(stdout: string): string | null {
  try {
    const message = (JSON.parse(stdout) as { error?: { message?: unknown } } | null)?.error?.message
    return typeof message === 'string' && message.trim() ? message : null
  } catch {
    return null
  }
}

export class CommandError extends Error {
  /** The code the command exited with; null when it never ran or was stopped at its time limit. */
  readonly exitCode: number | null
  /** It was stopped at its time limit. */
  readonly timedOut: boolean
  constructor(message: string, exitCode: number | null = null, timedOut = false) {
    super(message)
    this.exitCode = exitCode
    this.timedOut = timedOut
  }
}

/**
 * Runs a CLI and rejects with why it failed, in one short line, so the panel can say it: its first
 * stderr line, else the error its `--json` envelope gives on stdout, else its exit code.
 */
export async function run(command: string, args: string[], input?: string, timeoutMs = COMMAND_MS): Promise<string> {
  return (await runForBytes(command, args, input, timeoutMs)).toString('utf8')
}

/** The most a command may print: more than the largest file read over ssh (`MAX_PAGE_BYTES`). */
const MAX_OUTPUT_BYTES = 32 * 1024 * 1024

/** `run` for a command whose output is a file's bytes, kept as they are. */
export function runForBytes(command: string, args: string[], input?: string, timeoutMs = COMMAND_MS): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const executable = which(command)
    if (!executable) return reject(new CommandError(`${command} is not installed or not on the PATH`))
    const child = execFile(
      executable,
      args,
      {
        timeout: timeoutMs,
        maxBuffer: MAX_OUTPUT_BYTES,
        env: withPath(process.env, buildPath()),
        encoding: 'buffer'
      },
      (error, stdout, stderr) => {
        if (!error) return resolve(stdout)
        const code = (error as NodeJS.ErrnoException).code
        const cause =
          code === 'ENOENT'
            ? `${command} is not installed or not on the PATH`
            : error.killed
              ? `timed out after ${Math.round(timeoutMs / 1000)} s`
              : firstStderrLine(
                  stderr.toString('utf8'),
                  envelopeError(stdout.toString('utf8')) ?? `exited with code ${code}`
                )
        reject(
          new CommandError(shortLine(cause), typeof code === 'number' && !error.killed ? code : null, error.killed)
        )
      }
    )
    if (input !== undefined) child.stdin?.end(input)
  })
}
