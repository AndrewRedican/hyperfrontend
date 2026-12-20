/**
 * The token Git's own credential helper holds for a host's web origin, asked without a prompt:
 * no terminal, no askpass window, and no answer after ten seconds or once the caller gives up.
 * Nothing is handed back to the helper, and the token is never printed or written.
 *
 * @module change-requests/credential
 */

import { spawn } from 'node:child_process'
import { createPromise, promiseResolve } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { clearTimeout, setTimeout } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { linesOf } from './git'

/** How long the helper has to answer, in milliseconds, before it is ended and there is no token. */
export const CREDENTIAL_PATIENCE_MS = 10_000

/** How the process tree of a helper that is given up on is ended. */
export interface TreeEnding {
  /** The platform Git runs on: off Windows Git leads a process group of its own, which is signalled; on Windows its tree is killed. */
  readonly platform: NodeJS.Platform
  /** Sends a signal to a process id, a negative one naming the group a process leads. */
  readonly kill: (target: number, signal: NodeJS.Signals) => void
  /** Starts a program with an argument array, its output ignored and its failure to start ignored. */
  readonly start: (file: string, args: readonly string[]) => void
  /** The system's own directory on Windows, where `taskkill.exe` is taken from. */
  readonly systemRoot: string | undefined
}

/** How the helper is asked. */
export interface CredentialAsk {
  /** How long the helper has to answer, in milliseconds. */
  readonly patienceMs?: number
  /** Gives up on the helper, as Ctrl-C does: the helper is ended and there is no token. */
  readonly signal?: AbortSignal
  /** How a helper given up on is ended; the system's own way when left out. */
  readonly ending?: TreeEnding
}

/** What starts an answer's token. */
const PASSWORD = 'password='

/**
 * The token an answer of `git credential fill` holds.
 *
 * @param answer - What Git printed
 * @returns The token, or null where the answer holds none
 */
function tokenIn(answer: string): string | null {
  return (
    linesOf(answer)
      .find((line) => line.startsWith(PASSWORD))
      ?.slice(PASSWORD.length) || null
  )
}

/**
 * The system's own way to end a process tree: signals to the process's group, and `taskkill.exe`
 * from the system's own directory, so no program of the repository's directory is started.
 *
 * @returns The ending of the platform this process runs on
 *
 * @example Ending a helper's tree the system's own way
 * ```typescript
 * endTree(child.pid, systemEnding())
 * ```
 */
export function systemEnding(): TreeEnding {
  return {
    platform: process.platform,
    kill: (target, signal) => void process.kill(target, signal),
    start: (file, args) => void spawn(file, args, { stdio: 'ignore', windowsHide: true }).once('error', () => undefined),
    systemRoot: process.env['SystemRoot'],
  }
}

/**
 * Ends a process and every process it started: off Windows the group it leads is sent `SIGTERM`,
 * and on Windows `taskkill /T /F` ends its tree. A group that has gone already is no error.
 *
 * @param pid - The id of the process, which leads a group of its own off Windows
 * @param ending - The platform and how a signal is sent or a program started
 *
 * @example Ending Git and the helper it started
 * ```typescript
 * endTree(child.pid, { ...systemEnding(), platform: 'win32' })
 * // => starts C:\Windows\System32\taskkill.exe /PID <pid> /T /F
 * ```
 */
export function endTree(pid: number, ending: TreeEnding): void {
  if (ending.platform === 'win32') {
    ending.start(`${ending.systemRoot}\\System32\\taskkill.exe`, ['/PID', `${pid}`, '/T', '/F'])
    return
  }
  try {
    ending.kill(-pid, 'SIGTERM')
  } catch {
    // why: the group has gone between the last answer and this signal, so nothing of it is left to end
  }
}

/**
 * Asks Git's credential helper for the token of a web origin.
 *
 * @param cwd - The repository, absolute, whose configuration names the helper
 * @param origin - The host's web origin, never a remote's own address
 * @param ask - How long the helper has, what gives up on it, and how it is ended
 * @returns The token, or null for no answer, a failed helper, one that took too long, or one given up on
 *
 * @example The token of the host a branch is pushed to
 * ```typescript
 * await credentialOf(process.cwd(), 'https://github.com') // => the token the helper keeps, or null
 * ```
 */
export function credentialOf(cwd: string, origin: string, ask: CredentialAsk = {}): Promise<string | null> {
  const { patienceMs = CREDENTIAL_PATIENCE_MS, signal, ending = systemEnding() } = ask
  const { protocol, host } = createURL(origin)
  if (signal?.aborted === true) return promiseResolve(null)
  return createPromise((resolve) => {
    const child = spawn('git', ['-c', 'credential.interactive=false', 'credential', 'fill'], {
      cwd,
      // why: an askpass program, such as the one an editor sets, would open a window; set and empty, Git starts none
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_ASKPASS: '', SSH_ASKPASS: '' },
      stdio: ['pipe', 'pipe', 'ignore'],
      windowsHide: true,
      // why: off Windows Git then leads a group of its own, which reaches the helper it starts and whatever that starts
      detached: ending.platform !== 'win32',
    })
    let answer = ''
    const settle = (token: string | null): void => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', giveUp)
      resolve(token)
    }
    // how: a child that never started has no process to end, and its own error settles it
    const giveUp = (): void => {
      if (child.pid !== undefined) endTree(child.pid, ending)
      settle(null)
    }
    const timer = setTimeout(giveUp, patienceMs)
    signal?.addEventListener('abort', giveUp, { once: true })
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => (answer += chunk))
    child.on('error', () => settle(null))
    child.on('close', (code) => settle(code === 0 ? tokenIn(answer) : null))
    // why: a child that could not start closes its input, and a write to it then fails on its own
    child.stdin.on('error', () => undefined).end(`protocol=${protocol.slice(0, -1)}\nhost=${host}\n\n`)
  })
}
