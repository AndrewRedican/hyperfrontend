import type { ChildProcess } from 'node:child_process'
import type { ChildExit } from '@hyperfrontend/testing/process'
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { entries, fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { waitUntil } from '@hyperfrontend/testing'

/** A built service running as a process of its own under plain Node.js. */
export interface ServiceProcess {
  /** The process. */
  readonly child: ChildProcess
  /** Everything it wrote to standard output so far. */
  readonly stdout: () => string
  /** Everything it wrote to standard error so far. */
  readonly stderr: () => string
  /** How it ended, once it has and both its streams have closed. */
  readonly exit: () => ChildExit | undefined
}

/** What a run of the operator's command did. */
export interface Operated {
  /** Its exit code, or null when a signal ended it. */
  readonly code: ChildExit['code']
  /** The lines it wrote to standard output. */
  readonly lines: readonly string[]
}

/** What the started line of a built service says. */
export interface Started {
  /** The address it answers on. */
  readonly origin: string
  /** The digest of the release it checked at boot, or undefined where the line names none. */
  readonly release: string | undefined
}

// note: 30s bounds every wait on a line or an end: slack for a slow CI host, and inside the suite's timeout, so a wait that fails says what the process wrote.
const WAIT_MS = 30000

/** What the started line begins with, ahead of the port. */
const STARTED = 'started port='

/** What follows the port in the started line, ahead of the release the service checked. */
const RELEASE = ' release='

/**
 * Tells whether the machine's variable must stay out of the service's environment: one the service reads, or one of the test runner's own.
 *
 * @param name - The variable's name.
 * @returns True for a variable the suite sets itself or the service must not see.
 */
function isWithheld(name: string): boolean {
  const upper = name.toUpperCase()
  return (
    upper.startsWith('FEEDBACK_') ||
    upper.startsWith('SHIELD_') ||
    upper.startsWith('LOGS_') ||
    upper.startsWith('HF_TEST_') ||
    ['PORT', 'HOST', 'NODE_OPTIONS', 'NODE_TEST_CONTEXT'].includes(upper)
  )
}

/**
 * Splits what a process wrote into its finished lines.
 *
 * @param text - What it wrote.
 * @returns Each line that ended, without its end.
 */
export function lines(text: string): string[] {
  return text.split(/\r?\n/).slice(0, -1)
}

/**
 * Starts the main of a build under plain Node.js and collects what it writes.
 *
 * @param directory - The build's directory.
 * @param env - The variables of the process, laid over the machine's without those the service reads.
 * @param argv - The arguments of the main.
 * @returns The process and readers of what it writes.
 */
function launch(directory: string, env: Readonly<Record<string, string>>, argv: readonly string[]): ServiceProcess {
  const inherited = fromEntries(entries(process.env).filter(([name]) => !isWithheld(name)))
  const child = spawn(process.execPath, [join(directory, 'main.cjs'), ...argv], {
    cwd: directory,
    env: { ...inherited, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let stdout = ''
  let stderr = ''
  let exit: ChildExit | undefined
  let open = 2
  const closed = (): void => {
    open -= 1
  }
  child.stdout.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk))
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk))
  child.stdout.once('close', closed)
  child.stderr.once('close', closed)
  child.once('exit', (code, signal) => {
    exit = { code, signal }
  })
  return { child, stdout: () => stdout, stderr: () => stderr, exit: () => (open === 0 ? exit : undefined) }
}

/**
 * Starts a built service as the platform does, `node main.cjs` with nothing between, listening on a free port of the loopback interface.
 *
 * @param directory - The build's directory.
 * @param env - The service's variables.
 * @returns The process and readers of what it writes.
 */
export function startService(directory: string, env: Readonly<Record<string, string>>): ServiceProcess {
  // why: port 0 lets the operating system pick a free port, and the loopback interface keeps the listener off the network unless a spec is about the interface
  return launch(directory, { PORT: '0', HOST: '127.0.0.1', ...env }, [])
}

/**
 * Waits for something a process shows: a line, or its end.
 *
 * @param service - The process.
 * @param what - What is waited for, for the failure.
 * @param read - Reads it; undefined says it is not there yet.
 * @returns What was read.
 * @throws {Error} When the process ends first or the wait runs out, with everything it wrote.
 */
async function observed<Value>(service: ServiceProcess, what: string, read: () => Value | undefined): Promise<Value> {
  let ended = false
  try {
    return await waitUntil(
      () => {
        const value = read()
        ended = value === undefined && service.exit() !== undefined
        if (ended) throw createError(what)
        return value
      },
      { timeout: WAIT_MS, interval: 10 }
    )
  } catch {
    const reason = ended ? 'the process ended first' : `${WAIT_MS} ms passed`
    throw createError(`${what} did not show: ${reason}.\nstandard output:\n${service.stdout()}\nstandard error:\n${service.stderr()}`)
  }
}

/**
 * Waits for the started line of a service.
 *
 * @param service - The process.
 * @returns The address it answers on and the release it checked.
 */
export async function started(service: ServiceProcess): Promise<Started> {
  const line = await observed(service, 'the started line', () => lines(service.stdout()).find((written) => written.startsWith(STARTED)))
  const [port, release] = line.slice(STARTED.length).split(RELEASE)
  return { origin: `http://127.0.0.1:${port}`, release }
}

/**
 * Waits for the end of a process.
 *
 * @param service - The process.
 * @returns Its exit code or the signal that ended it.
 */
export function ended(service: ServiceProcess): Promise<ChildExit> {
  return observed(service, 'the end of the process', service.exit)
}

/**
 * Ends a process a suite left running and waits until it is gone, so that its directories can be removed.
 *
 * @param service - The process, when the suite got as far as starting one.
 */
export async function discard(service: ServiceProcess | undefined): Promise<void> {
  if (service === undefined || service.exit() !== undefined) return
  service.child.kill('SIGKILL')
  await ended(service)
}

/**
 * Runs the operator's command of a build as the platform's shell does, `node main.cjs operator <command>`, against the service beside it.
 *
 * @param directory - The build's directory.
 * @param env - The variables of the service's environment the command reads: the port and the operator's key.
 * @param argv - The arguments after `operator`.
 * @returns How it ended, and the lines it wrote to standard output.
 */
export async function operate(directory: string, env: Readonly<Record<string, string>>, argv: readonly string[]): Promise<Operated> {
  const command = launch(directory, env, ['operator', ...argv])
  const { code } = await ended(command)
  return { code, lines: lines(command.stdout()) }
}
