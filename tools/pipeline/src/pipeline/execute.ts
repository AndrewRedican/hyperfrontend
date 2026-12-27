/**
 * Runs one task as a child process from the workspace root under a time limit, writes everything
 * it prints into its own log file as it arrives, and replays that log in one block when the task
 * ends so concurrent tasks never interleave.
 *
 * @module pipeline/execute
 */

import type { ChildProcess, SpawnOptions } from 'node:child_process'
import type { CiLog } from '@hyperfrontend/forge'
import type { CoverageTotals } from '@hyperfrontend/forge/runs'
import type { NearLimit } from '@hyperfrontend/testing/runner'
import type { Outcome as OutcomeKind, PlanTask, PortableOutputs } from './model'
import { spawn } from 'node:child_process'
import { closeSync, mkdirSync, openSync, writeSync } from 'node:fs'
import { join } from 'node:path'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { clearTimeout, setTimeout } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { shimCommand } from '@hyperfrontend/project-scope/core/process'
import { taskLogPath } from '@hyperfrontend/workspace/progress'
import { childEnvironment } from '../run-state/credentials'
import { Outcome, PipelineRule } from './model'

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
  /** How long a stopped process is given to close before the command settles without it, in milliseconds; `STOP_GRACE_MS` unless named. */
  readonly graceMs?: number
  /** Receives every chunk the process writes, standard output and error alike, as it arrives. */
  readonly onOutput?: (text: string) => void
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
  /** The tests and spec files a test task that succeeded passed close to their time limit; absent when there are none. */
  readonly nearLimit?: readonly NearLimit[]
  /** What a task that succeeded built that must be the same bytes on every platform, read as its process exited; absent when it recorded nothing. */
  readonly portable?: PortableOutputs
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
  /** Ends the task as a failure after this long, in milliseconds; no limit when left out. */
  readonly timeoutMs?: number
  /** How long a stopped task is given to close, in milliseconds; `STOP_GRACE_MS` unless named. */
  readonly graceMs?: number
  /** The process boundary. */
  readonly spawn?: Spawn
  /** The platform the task runs on. */
  readonly platform?: string
}

/** How long a stopped process is given to close before its command settles without it, in milliseconds: under the 7.5 s a CI host waits after its first signal. */
export const STOP_GRACE_MS = 5000

/** One minute, in milliseconds. */
const MINUTE_MS = 60 * 1000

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
 * @param signal - What the process group is sent; `taskkill` always forces
 */
function endTree(child: ChildProcess, platform: string, start: Spawn, kill: Kill, signal: NodeJS.Signals): void {
  const { pid } = child
  if (pid === undefined) return
  if (platform === 'win32') {
    start('taskkill', ['/pid', `${pid}`, '/T', '/F'], { stdio: 'ignore', windowsHide: true }).on('error', () => undefined)
    return
  }
  try {
    kill(-pid, signal)
  } catch {
    // why: a group whose last process has exited is already what stopping asks for
  }
}

/**
 * Runs a command to its end. A command stopped by its time limit or by the signal settles when its
 * process closes, or after the grace when it does not: a process outside the stopped tree can hold
 * the output pipes open, and then the close never comes. Settled that way, the command's own ends
 * of the pipes are closed, its process group is killed off Windows, and its process is let go.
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
    let grace: ReturnType<typeof setTimeout> | undefined
    const child = start(file, args, {
      cwd: options.cwd,
      env: childEnvironment(process.env, options.env ?? {}, options.withhold ?? []),
      stdio: ['ignore', 'pipe', 'pipe'],
      shell,
      // why: on POSIX the command leads its own process group so stopping it reaches every process it started; on Windows taskkill walks the tree from the command
      detached: platform !== 'win32',
      windowsHide: true,
    })
    const finish = (exitCode: number | null, signal: string | null, error: string | null): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      clearTimeout(grace)
      options.signal?.removeEventListener('abort', stop)
      resolve({ exitCode, signal, output: chunks.join(''), stdout: stdout.join(''), stderr: stderr.join(''), timedOut, error })
    }
    const abandon = (): void => {
      child.stdout?.destroy()
      child.stderr?.destroy()
      // why: taskkill already forces, and a second one could meet the process id on another process
      if (platform !== 'win32') endTree(child, platform, start, kill, 'SIGKILL')
      // why: a process nothing could end must not hold the run open once every task has its result
      child.unref()
      finish(child.exitCode, child.signalCode, null)
    }
    const stop = (): void => {
      endTree(child, platform, start, kill, 'SIGTERM')
      grace ??= setTimeout(abandon, options.graceMs ?? STOP_GRACE_MS)
    }
    const timer =
      options.timeoutMs === undefined
        ? undefined
        : setTimeout(() => {
            timedOut = true
            stop()
          }, options.timeoutMs)
    const collect = (text: string, own: string[]): void => {
      chunks.push(text)
      own.push(text)
      options.onOutput?.(text)
    }
    child.stdout?.setEncoding('utf8')
    child.stderr?.setEncoding('utf8')
    child.stdout?.on('data', (text: string) => collect(text, stdout))
    child.stderr?.on('data', (text: string) => collect(text, stderr))
    child.on('error', (error) => finish(null, null, error.message))
    child.on('close', (code, signal) => finish(code, signal, null))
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
 * Runs a task and writes its log as the output arrives, so a task that never ends still leaves
 * what it printed. A task its time limit ended is a failure whatever its process exited with.
 *
 * @param task - The task to run
 * @param options - The root, the log directory, the environment, the time limit and the signal
 * @returns What the task ended as; the log holds everything it printed
 */
export async function executeTask(task: PlanTask, options: ExecuteOptions): Promise<RunOutcome> {
  const log = logPathOf(task, options.logDirectory)
  mkdirSync(join(options.root, options.logDirectory), { recursive: true })
  const file = openSync(join(options.root, log), 'w')
  const result = await runCommand(task.command, {
    cwd: options.root,
    env: { ...options.env, ...task.env },
    withhold: options.withhold,
    signal: options.signal,
    timeoutMs: options.timeoutMs,
    graceMs: options.graceMs,
    onOutput: (text) => writeSync(file, text),
    spawn: options.spawn,
    platform: options.platform,
  }).finally(() => closeSync(file))
  if (result.error !== null) return { outcome: Outcome.Failure, exitCode: null, log, detail: result.error }
  if (result.timedOut) {
    const detail = `${PipelineRule.TimeLimit}: did not end within ${(options.timeoutMs as number) / MINUTE_MS} min`
    return { outcome: Outcome.Failure, exitCode: null, log, detail }
  }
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
