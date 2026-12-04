/**
 * A service of the identity suite as a process of its own under plain Node: how it is started, what it wrote, and the
 * waits on its started line and on its end, each bounded and each failing with everything the process wrote.
 *
 * @module service-process
 */

import type { ChildProcess } from 'node:child_process'
import type { ChildExit } from '@hyperfrontend/testing/process'
import { spawn } from 'node:child_process'
import { waitUntil } from '@hyperfrontend/testing'

/** A process the suite started, with what it wrote. */
export interface Service {
  /** The process. */
  readonly child: ChildProcess
  /** Reads everything written to standard output so far. */
  readonly stdout: () => string
  /** Reads everything written to standard error so far. */
  readonly stderr: () => string
  /** Reads how the process ended, once it has and both streams have closed. */
  readonly exit: () => ChildExit | undefined
}

/** 30s bounds every wait on a line, an answer or an exit: slack for slow CI hosts, and inside the timeout of the format, so a wait that fails says what the process wrote. */
export const WAIT_MS = 30000

/** 10s bounds the wait for a token under a rotated key. It is well under the 30s a key set cools down for by default, so the wait can end in time only when the service honours the cooldown of one second it was started with. */
export const ROTATED_KEY_WAIT_MS = 10000

/**
 * Splits what a process wrote into the lines it has finished.
 *
 * @param text - Everything read from a stream so far.
 * @returns The lines that ended with a line feed, without it.
 */
export function lines(text: string): string[] {
  return text.split(/\r?\n/).slice(0, -1)
}

/**
 * Builds the environment a service inherits: this process's, without the variables the service declares and without the test runner's own.
 *
 * @param declared - The names the service declares, in upper case.
 * @returns Variables for a child that reads only what the suite sets.
 */
function inheritedEnvironment(declared: readonly string[]): NodeJS.ProcessEnv {
  const kept = Object.entries(process.env).filter(
    ([name]) => !declared.includes(name.toUpperCase()) && name !== 'NODE_TEST_CONTEXT' && !name.startsWith('HF_TEST_')
  )
  return Object.fromEntries(kept)
}

/**
 * Starts the main of a service as a process of its own under plain Node, with an IPC channel to this one.
 *
 * @param main - The absolute path of the main.
 * @param directory - The directory the process runs from.
 * @param variables - The variables set for it, every one the service declares among them or left out on purpose.
 * @param declared - The names the service declares, none of which is inherited from the machine running the suite.
 * @returns The process and readers of what it writes.
 */
export function startMain(main: string, directory: string, variables: NodeJS.ProcessEnv, declared: readonly string[]): Service {
  const child = spawn(process.execPath, [main], {
    cwd: directory,
    env: { ...inheritedEnvironment(declared), ...variables },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  })
  let stdout = ''
  let stderr = ''
  let exit: ChildExit | undefined
  let openStreams = 2
  const closed = (): void => {
    openStreams -= 1
  }
  child.stdout?.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk))
  child.stderr?.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk))
  // why: Node never emits 'close' for a child whose channel this process disconnected, so the end is the exit and the close of both streams.
  child.stdout?.once('close', closed)
  child.stderr?.once('close', closed)
  child.once('exit', (code, signal) => {
    exit = { code, signal }
  })
  return { child, stdout: () => stdout, stderr: () => stderr, exit: () => (openStreams === 0 ? exit : undefined) }
}

/**
 * Waits for something a process shows: a line, or its end.
 *
 * @param service - The process.
 * @param what - What is waited for, for the failure.
 * @param read - Reads it; a falsy value says it is not there yet.
 * @returns What was read.
 */
async function observed<Value>(service: Service, what: string, read: () => Value): Promise<NonNullable<Value>> {
  let ended = false
  try {
    return await waitUntil(
      () => {
        const value = read()
        ended = !value && service.exit() !== undefined
        if (ended) throw new Error(what)
        return value
      },
      { timeout: WAIT_MS, interval: 10 }
    )
  } catch {
    const reason = ended ? 'the process ended first' : `${WAIT_MS} ms passed`
    throw new Error(`${what} did not show: ${reason}.\nstandard output:\n${service.stdout()}\nstandard error:\n${service.stderr()}`)
  }
}

/**
 * Waits for the started line of a service.
 *
 * @param service - The process.
 * @returns The address the service answers on: loopback, at the port the line carries.
 */
export async function started(service: Service): Promise<string> {
  const line = await observed(service, 'the started line', () =>
    lines(service.stdout()).find((written) => written.split(' ')[0] === 'started')
  )
  return `http://127.0.0.1:${Number(/ port=([0-9]+)/.exec(line)?.[1])}`
}

/**
 * Closes the channel of a service, which asks it to stop, and waits for its end.
 *
 * @param service - The process.
 * @returns Its exit code or the signal that ended it.
 */
export function stopped(service: Service): Promise<ChildExit> {
  service.child.disconnect()
  return observed(service, 'the end of the process', service.exit)
}

/**
 * Ends a process a suite left running and waits until it is gone, so that the consumer's directory can be deleted.
 *
 * @param service - The process, when the suite got as far as starting one.
 */
export async function discard(service: Service | undefined): Promise<void> {
  if (service === undefined || service.exit() !== undefined) return
  service.child.kill('SIGKILL')
  await observed(service, 'the end of the process', service.exit)
}
