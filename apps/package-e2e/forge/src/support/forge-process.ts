/**
 * A Forge of the service suite as a process of its own under plain Node: how it is started on a port chosen beforehand,
 * what it wrote, and the waits on its started line and on its end, each bounded and each failing with everything the
 * process wrote.
 *
 * @module forge-process
 */

import type { ChildProcess } from 'node:child_process'
import type { AddressInfo } from 'node:net'
import type { ChildExit } from '@hyperfrontend/testing/process'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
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

/** A Forge that answered its started line. */
export interface StartedForge {
  /** The process. */
  readonly service: Service
  /** The origin it was told it has and answers on: loopback, at the port chosen for it. */
  readonly origin: string
}

/** 60s bounds the wait on a started line or an exit: a first start prepares a data directory and asks Git its version, and a slow runner does both slowly. */
export const START_WAIT_MS = 60000

// note: How often a start is tried on a new port after the process said the port was taken.
const PORT_ATTEMPTS = 3

// note: What a process prints when the port it was given cannot be bound: another process took it between the question and the start.
const PORT_TAKEN = /EADDRINUSE|EACCES/

/** The processes started and not yet seen to end, so that a suite that fails early can end them all. */
const running = new Set<Service>()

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
 * Builds the environment a Forge inherits: this process's, without Forge's own variables, the kernel's and the test runner's.
 *
 * @returns Variables for a child that reads only what the suite sets.
 */
function inheritedEnvironment(): NodeJS.ProcessEnv {
  const kept = Object.entries(process.env).filter(([name]) => {
    const upper = name.toUpperCase()
    return !/^(FORGE_|SHIELD_|E2E_|HF_TEST_)/.test(upper) && !['PORT', 'HOST', 'NODE_TEST_CONTEXT'].includes(upper)
  })
  return Object.fromEntries(kept)
}

/**
 * Starts a main as a process of its own under plain Node.
 *
 * @param main - The absolute path of the main.
 * @param directory - The directory the process runs from.
 * @param variables - The variables set for it.
 * @param args - The main's arguments.
 * @returns The process and readers of what it writes.
 */
function startMain(main: string, directory: string, variables: NodeJS.ProcessEnv, args: readonly string[]): Service {
  const child = spawn(process.execPath, [main, ...args], {
    cwd: directory,
    env: { ...inheritedEnvironment(), ...variables },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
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
  child.stdout?.once('close', closed)
  child.stderr?.once('close', closed)
  child.once('exit', (code, signal) => {
    exit = { code, signal }
  })
  const service: Service = { child, stdout: () => stdout, stderr: () => stderr, exit: () => (openStreams === 0 ? exit : undefined) }
  running.add(service)
  return service
}

/**
 * Writes what a process printed, for a failure.
 *
 * @param service - The process.
 * @returns Both of its streams, labelled.
 */
export function written(service: Service): string {
  return `standard output:\n${service.stdout()}\nstandard error:\n${service.stderr()}`
}

/**
 * Waits for the end of a process.
 *
 * @param service - The process.
 * @returns Its exit code or the signal that ended it.
 */
export async function ended(service: Service): Promise<ChildExit> {
  try {
    const exit = await waitUntil(service.exit, { timeout: START_WAIT_MS, interval: 20 })
    running.delete(service)
    return exit
  } catch {
    throw new Error(`the process did not end in ${START_WAIT_MS} ms.\n${written(service)}`)
  }
}

/**
 * Asks the operating system for a port nothing listens on, with a listener that is closed again at once.
 *
 * @returns The port. Another process may take it before it is used, which is why a start is tried again.
 */
export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as AddressInfo
      probe.close(() => resolve(port))
    })
  })
}

/**
 * Starts a Forge and waits for its started line. Its origin must be known before its listener binds, so the port is asked
 * for first, and a start that finds the port taken is tried again on a new one, three times at most.
 *
 * @param main - The absolute path of the consumer's main.
 * @param directory - The directory the process runs from.
 * @param variables - The variables beside the port and the origin, which this adds.
 * @param args - The main's arguments; none when omitted.
 * @returns The process and its origin.
 */
export async function startForge(
  main: string,
  directory: string,
  variables: NodeJS.ProcessEnv,
  args: readonly string[] = []
): Promise<StartedForge> {
  let last: Service | undefined
  for (let attempt = 0; attempt < PORT_ATTEMPTS; attempt++) {
    const port = await freePort()
    const origin = `http://127.0.0.1:${port}`
    const service = startMain(main, directory, { ...variables, PORT: String(port), HOST: '127.0.0.1', FORGE_ORIGIN: origin }, args)
    last = service
    const outcome = await waitUntil(
      () => {
        if (lines(service.stdout()).some((line) => line.split(' ')[0] === 'started')) return 'started'
        return service.exit() === undefined ? undefined : 'ended'
      },
      { timeout: START_WAIT_MS, interval: 20 }
    ).catch(() => 'silent')
    if (outcome === 'started') return { service, origin }
    if (outcome === 'silent') break
    running.delete(service)
    if (!PORT_TAKEN.test(`${service.stdout()}${service.stderr()}`)) break
  }
  throw new Error(`the Forge did not start.\n${written(last as Service)}`)
}

/**
 * Ends every process a suite left running and waits until each is gone, so that the directories they hold can be deleted.
 */
export async function discardAll(): Promise<void> {
  for (const service of [...running]) {
    if (service.exit() === undefined) service.child.kill('SIGKILL')
    await ended(service)
  }
}
