/**
 * A Git client of the service suite's own: every call runs the Git on the `PATH` with no system or global configuration,
 * no prompt and no credential helper, and never blocks the process, since the stand-ins it may talk to live in it.
 *
 * @module git-client
 */

import type { ChildProcess } from 'node:child_process'
import { spawn, spawnSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** What a Git call printed and how it ended. */
export interface GitOutcome {
  /** Its exit code, or `null` when it was killed. */
  readonly code: number | null
  /** Its standard output. */
  readonly stdout: string
  /** Its standard error. */
  readonly stderr: string
}

/** How one call differs from a call in the client's home without a credential. */
export interface GitCall {
  /** The directory the call runs in; the client's home when omitted. */
  readonly cwd?: string
  /** A token sent as the password of `Authorization: Basic` on every request, through `http.extraHeader`; no header when omitted. */
  readonly token?: string
}

/** A Git call that is still running. */
export interface RunningGit {
  /** Ends the call and everything it started, at once. */
  kill(): void
  /** Settles when the call has ended. */
  readonly done: Promise<GitOutcome>
}

/** A Git client isolated from the machine's configuration. */
export interface GitClient {
  /** Runs Git and answers how it ended, whatever its exit code. */
  run(args: readonly string[], call?: GitCall): Promise<GitOutcome>
  /** Runs Git and answers its standard output without its last line feed; a call that fails throws with what Git printed. */
  ok(args: readonly string[], call?: GitCall): Promise<string>
  /** Starts Git and answers at once, for a call the suite ends itself. */
  start(args: readonly string[], call?: GitCall): RunningGit
}

/**
 * Ends a process with every process it started: its process group where there are signals, its tree on Windows, where a
 * killed `git.exe` would leave its HTTP helper running.
 *
 * @param child - A child started as the leader of a group of its own.
 */
function killTree(child: ChildProcess): void {
  if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 20000 })
    return
  }
  try {
    process.kill(-child.pid, 'SIGKILL')
  } catch {
    child.kill('SIGKILL')
  }
}

/** The calls still running, so that a suite that fails early can end them. */
const running = new Set<ChildProcess>()

/**
 * Ends every Git call a suite left running.
 */
export function killGitCalls(): void {
  for (const child of [...running]) killTree(child)
}

/**
 * Builds a Git client with an environment of its own: `GIT_CONFIG_NOSYSTEM`, an empty global configuration, no terminal
 * prompt, no credential manager and no credential helper, and a token sent as Basic credentials through `GIT_CONFIG_COUNT`.
 *
 * @param home - A directory for its empty global configuration, which exists.
 * @returns Runs, checks and starts Git calls in that environment.
 */
export function gitClient(home: string): GitClient {
  const global = join(home, 'gitconfig')
  writeFileSync(global, '')
  const header = (token: string): string => `Authorization: Basic ${Buffer.from(`x:${token}`).toString('base64')}`
  const environment = (token: string | undefined): NodeJS.ProcessEnv => ({
    PATH: process.env['PATH'],
    ...(process.platform === 'win32' ? { SystemRoot: process.env['SystemRoot'], TEMP: process.env['TEMP'], TMP: process.env['TMP'] } : {}),
    HOME: home,
    USERPROFILE: home,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: global,
    GIT_TERMINAL_PROMPT: '0',
    GCM_INTERACTIVE: 'never',
    GIT_AUTHOR_NAME: 'Consumer',
    GIT_AUTHOR_EMAIL: 'consumer@example.com',
    GIT_COMMITTER_NAME: 'Consumer',
    GIT_COMMITTER_EMAIL: 'consumer@example.com',
    GIT_CONFIG_COUNT: token === undefined ? '1' : '2',
    GIT_CONFIG_KEY_0: 'credential.helper',
    GIT_CONFIG_VALUE_0: '',
    ...(token === undefined ? {} : { GIT_CONFIG_KEY_1: 'http.extraHeader', GIT_CONFIG_VALUE_1: header(token) }),
  })
  const start = (args: readonly string[], call: GitCall = {}): RunningGit => {
    const child = spawn('git', [...args], {
      cwd: call.cwd ?? home,
      env: environment(call.token),
      stdio: ['ignore', 'pipe', 'pipe'],
      // why: a group of its own off Windows, so that ending the call ends the helper Git talks HTTP through as well
      detached: process.platform !== 'win32',
      windowsHide: true,
    })
    running.add(child)
    let stdout = ''
    let stderr = ''
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk))
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk))
    const done = new Promise<GitOutcome>((resolve, reject) => {
      child.once('error', reject)
      child.once('close', (code) => {
        running.delete(child)
        resolve({ code, stdout, stderr })
      })
    })
    return { kill: () => killTree(child), done }
  }
  const run = (args: readonly string[], call?: GitCall): Promise<GitOutcome> => start(args, call).done
  return {
    start,
    run,
    ok: async (args, call) => {
      const outcome = await run(args, call)
      if (outcome.code !== 0) throw new Error(`git ${args.join(' ')} exited with ${outcome.code}:\n${outcome.stderr}`)
      return outcome.stdout.replace(/\r?\n$/, '')
    },
  }
}
