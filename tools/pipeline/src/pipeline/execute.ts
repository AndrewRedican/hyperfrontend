/**
 * Runs one task as a child process from the workspace root, captures everything it prints into
 * its own log file, and replays that log in one block when the task ends so concurrent tasks
 * never interleave.
 *
 * @module pipeline/execute
 */

import type { ChildProcess, SpawnOptions } from 'node:child_process'
import type { CiLog } from '@hyperfrontend/forge'
import type { CoverageTotals } from '@hyperfrontend/forge/runs'
import type { Outcome as OutcomeKind, PlanTask } from './model'
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { clearTimeout, setTimeout } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { shimCommand } from '@hyperfrontend/project-scope/core/process'
import { taskLogPath } from '@hyperfrontend/workspace/progress'
import { childEnvironment } from '../run-state/credentials'
import { Outcome } from './model'

/** What a child process ended as. */
export interface CommandResult {
  /** The exit code, or null when a signal ended the process or it never started. */
  readonly exitCode: number | null
  /** The signal that ended the process, or null. */
  readonly signal: string | null
  /** Everything the process wrote, standard output and error in arrival order. */
  readonly output: string
  /** Standard output alone. */
  readonly stdout: string
  /** Standard error alone. */
  readonly stderr: string
  /** Whether the time limit ended the process. */
  readonly timedOut: boolean
  /** Why the process could not be started, or null. */
  readonly error: string | null
}

/** Starts a child process; `spawn` unless a test supplies another. */
export type Spawn = (command: string, args: readonly string[], options: SpawnOptions) => ChildProcess

/** Sends a signal to a process, or to a process group when the id is negative; `process.kill` unless a test supplies another. */
export type Kill = (pid: number, signal: NodeJS.Signals) => void

/** How a command runs. */
export interface CommandOptions {
  /** The working directory. */
  readonly cwd: string
  /** Environment entries set on top of the process environment. */
  readonly env?: Readonly<Record<string, string>>
  /** Names left out of the environment, the process's own entries and those set on top alike. */
  readonly withhold?: readonly string[]
  /** Ends the process when aborted. */
  readonly signal?: AbortSignal
  /** Ends the process after this long, in milliseconds. */
  readonly timeoutMs?: number
  /** The process boundary. */
  readonly spawn?: Spawn
  /** How a process group is signalled. */
  readonly kill?: Kill
  /** The platform the command runs on; the process's own unless a test names another. */
  readonly platform?: string
}

/** What running a task ends as. */
export interface RunOutcome {
  /** Success, failure or cancellation, or a skip decided at run time such as a gate that did not open. */
  readonly outcome: OutcomeKind
  /** The exit code, or null. */
  readonly exitCode: number | null
  /** The log file, workspace-relative, or null when nothing was written. */
  readonly log: string | null
  /** What kept the task from running to an exit, or null. */
  readonly detail: string | null
  /** What a test task that succeeded measured of its project, read as its process exited; absent for any other task. */
  readonly coverage?: CoverageTotals
}

/** How a task executes. */
export interface ExecuteOptions {
  /** The workspace root, absolute. */
  readonly root: string
  /** The directory the logs are written under, workspace-relative and POSIX. */
  readonly logDirectory: string
  /** Environment entries every task gets. */
  readonly env?: Readonly<Record<string, string>>
  /** Names the task's environment leaves out. */
  readonly withhold?: readonly string[]
  /** Ends the running task when aborted. */
  readonly signal?: AbortSignal
  /** The process boundary. */
  readonly spawn?: Spawn
  /** The platform the task runs on. */
  readonly platform?: string
}

/** The commands that are `.cmd` shims on Windows, which only a shell can launch. */
const WINDOWS_SHIMS: readonly string[] = ['npm', 'npx']

/**
 * Whether a command needs a shell to start: only a Windows shim does. Every other command starts
 * directly, so its arguments reach it as given, with no shell quoting to get wrong.
 *
 * @param command - The argument vector
 * @param platform - `win32` or another platform name
 * @returns True for `npm` and `npx` on Windows
 */
export function needsShell(command: readonly string[], platform: string): boolean {
  return platform === 'win32' && WINDOWS_SHIMS.includes(command[0] as string)
}

/**
 * Ends a child process together with every process it started: its process group on POSIX, its
 * process tree through `taskkill` on Windows, where the child may be the shell that started a shim.
 *
 * @param child - The child process
 * @param platform - `win32` or another platform name
 * @param start - Starts `taskkill` on Windows
 * @param kill - Signals the process group elsewhere
 */
function endTree(child: ChildProcess, platform: string, start: Spawn, kill: Kill): void {
  const { pid } = child
  if (pid === undefined) return
  if (platform === 'win32') {
    start('taskkill', ['/pid', `${pid}`, '/T', '/F'], { stdio: 'ignore', windowsHide: true }).on('error', () => undefined)
    return
  }
  try {
    kill(-pid, 'SIGTERM')
  } catch {
    // why: a group whose last process has exited is already what stopping asks for
  }
}

/**
 * Runs a command to its end.
 *
 * @param command - The argument vector
 * @param options - Where and how it runs
 * @returns What it ended as, never a rejection
 */
export function runCommand(command: readonly string[], options: CommandOptions): Promise<CommandResult> {
  const platform = options.platform ?? process.platform
  const [program, ...rest] = command as [string, ...string[]]
  const { file, args, shell } = needsShell(command, platform)
    ? shimCommand(program, rest, 'win32')
    : { file: program, args: rest, shell: false }
  const start = options.spawn ?? (spawn as Spawn)
  const kill: Kill = options.kill ?? process.kill
  // why: stopping a command just started races it on Windows, where taskkill is a process of its own, so an aborted signal never starts one
  if (options.signal?.aborted === true)
    return createPromise((resolve) =>
      resolve({ exitCode: null, signal: null, output: '', stdout: '', stderr: '', timedOut: false, error: null })
    )
  return createPromise((resolve) => {
    const chunks: string[] = []
    const stdout: string[] = []
    const stderr: string[] = []
    let timedOut = false
    let settled = false
    const child = start(file, args, {
      cwd: options.cwd,
      env: childEnvironment(process.env, options.env ?? {}, options.withhold ?? []),
      stdio: ['ignore', 'pipe', 'pipe'],
      shell,
      // why: on POSIX the command leads its own process group so stopping it reaches every process it started; Windows keeps the shared console, whose Ctrl-C reaches them all
      detached: platform !== 'win32',
      windowsHide: true,
    })
    const stop = (): void => endTree(child, platform, start, kill)
    const timer =
      options.timeoutMs === undefined
        ? undefined
        : setTimeout(() => {
            timedOut = true
            stop()
          }, options.timeoutMs)
    const finish = (result: CommandResult): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      options.signal?.removeEventListener('abort', stop)
      resolve(result)
    }
    const collect = (text: string, own: string[]): void => {
      chunks.push(text)
      own.push(text)
    }
    child.stdout?.setEncoding('utf8')
    child.stderr?.setEncoding('utf8')
    child.stdout?.on('data', (text: string) => collect(text, stdout))
    child.stderr?.on('data', (text: string) => collect(text, stderr))
    child.on('error', (error) =>
      finish({
        exitCode: null,
        signal: null,
        output: chunks.join(''),
        stdout: stdout.join(''),
        stderr: stderr.join(''),
        timedOut,
        error: error.message,
      })
    )
    child.on('close', (code, signal) =>
      finish({ exitCode: code, signal, output: chunks.join(''), stdout: stdout.join(''), stderr: stderr.join(''), timedOut, error: null })
    )
    options.signal?.addEventListener('abort', stop, { once: true })
  })
}

/**
 * The log file of a task, under the log directory.
 *
 * @param task - The task the log belongs to
 * @param logDirectory - The directory, workspace-relative and POSIX
 * @returns The path, workspace-relative and POSIX
 */
export function logPathOf(task: PlanTask, logDirectory: string): string {
  return taskLogPath(task.id, logDirectory)
}

/**
 * Runs a task and writes its log.
 *
 * @param task - The task to run
 * @param options - The root, the log directory, the environment and the signal
 * @returns What the task ended as; the log holds everything it printed
 */
export async function executeTask(task: PlanTask, options: ExecuteOptions): Promise<RunOutcome> {
  const result = await runCommand(task.command, {
    cwd: options.root,
    env: { ...options.env, ...task.env },
    withhold: options.withhold,
    signal: options.signal,
    spawn: options.spawn,
    platform: options.platform,
  })
  const log = logPathOf(task, options.logDirectory)
  mkdirSync(join(options.root, options.logDirectory), { recursive: true })
  writeFileSync(join(options.root, log), result.output)
  if (result.error !== null) return { outcome: Outcome.Failure, exitCode: null, log, detail: result.error }
  if (options.signal?.aborted === true)
    return { outcome: Outcome.Cancelled, exitCode: result.exitCode, log, detail: 'the run was interrupted' }
  return { outcome: result.exitCode === 0 ? Outcome.Success : Outcome.Failure, exitCode: result.exitCode, log, detail: null }
}

/**
 * The lines replaying a task's log as one block: a heading and the log, as a block the CI host's
 * log folds when there is a host.
 *
 * @param heading - The block's heading
 * @param log - The log text
 * @param host - How the CI host marks a log, or null off a host
 * @returns The lines of the block
 */
export function replayLines(heading: string, log: string, host: CiLog | null): string[] {
  const body = log === '' ? [] : log.replace(/\n$/, '').split(/\r?\n/)
  return host?.group(heading, body) ?? [`── ${heading}`, ...body]
}
