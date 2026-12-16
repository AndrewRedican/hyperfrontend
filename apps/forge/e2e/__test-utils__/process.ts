import type { ChildProcess } from 'node:child_process'
import type { AddressInfo } from 'node:net'
import type { ChildExit } from '@hyperfrontend/testing/process'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { entries, fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { waitUntil } from '@hyperfrontend/testing'

/** A process the suite started, with what it wrote. */
export interface SuiteProcess {
  /** The process. */
  readonly child: ChildProcess
  /** Everything it wrote to standard output so far. */
  readonly stdout: () => string
  /** Everything it wrote to standard error so far. */
  readonly stderr: () => string
  /** How it ended, once it has and both its streams have closed. */
  readonly exit: () => ChildExit | undefined
}

/** A built instance that wrote its started line. */
export interface StartedInstance {
  /** The process. */
  readonly service: SuiteProcess
  /** The origin it was told it has and answers on. */
  readonly origin: string
  /** The digest of the release it checked at boot, or undefined where its started line names none. */
  readonly release: string | undefined
}

// note: 60s bounds every wait on a started line or an end: slack for a slow host, and inside the suite's timeout, so a wait that fails says what the process wrote.
const WAIT_MS = 60000

// note: How often a start is tried on a new port after the process said the port was taken.
const PORT_ATTEMPTS = 3

// note: What a process prints when another took its port between the question and the start.
const PORT_TAKEN = /EADDRINUSE|EACCES/

/** The processes started and not yet seen to end, so that a suite that fails early can end them all. */
const running = createSet<SuiteProcess>()

/**
 * Tells whether the machine's variable must stay out of a child's environment: one the service reads, or one of the test runner's own.
 *
 * @param name - The variable's name.
 * @returns True for a variable the suite sets itself or the child must not see.
 */
function isWithheld(name: string): boolean {
  const upper = name.toUpperCase()
  return /^(FORGE_|SHIELD_|LOGS_|HF_TEST_)/.test(upper) || ['PORT', 'HOST', 'NODE_OPTIONS', 'NODE_TEST_CONTEXT'].includes(upper)
}

/**
 * Starts Node.js on a file as a process of its own.
 *
 * @param args - The arguments of Node.js: its options, the file, and the file's own.
 * @param directory - The directory it runs from.
 * @param env - Its variables, laid over the machine's without those it must not see.
 * @returns The process and readers of what it writes.
 */
export function startNode(args: readonly string[], directory: string, env: Readonly<Record<string, string>> = {}): SuiteProcess {
  const inherited = fromEntries(entries(process.env).filter(([name]) => !isWithheld(name)))
  const child = spawn(process.execPath, [...args], { cwd: directory, env: { ...inherited, ...env }, stdio: ['ignore', 'pipe', 'pipe'] })
  let stdout = ''
  let stderr = ''
  let exit: ChildExit | undefined
  child.stdout.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk))
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk))
  // why: a process has closed once it has exited and both its streams have ended, so nothing it wrote is missed
  child.once('close', (code, signal) => {
    exit = { code, signal }
  })
  const started: SuiteProcess = { child, stdout: () => stdout, stderr: () => stderr, exit: () => exit }
  running.add(started)
  return started
}

/**
 * Writes what a process printed, for a failure.
 *
 * @param service - The process.
 * @returns Both of its streams, labelled.
 */
function printed(service: SuiteProcess): string {
  return `standard output:\n${service.stdout()}\nstandard error:\n${service.stderr()}`
}

/**
 * Waits for the end of a process.
 *
 * @param service - The process.
 * @returns Its exit code or the signal that ended it.
 */
export async function ended(service: SuiteProcess): Promise<ChildExit> {
  try {
    const exit = await waitUntil(service.exit, { timeout: WAIT_MS, interval: 10 })
    running.delete(service)
    return exit
  } catch {
    throw createError(`the process did not end in ${WAIT_MS} ms.\n${printed(service)}`)
  }
}

/**
 * Asks the operating system for a port nothing listens on, with a listener that is closed again at once.
 *
 * @returns The port. Another process may take it before it is used, which is why a start is tried again.
 */
function freePort(): Promise<number> {
  return createPromise((resolve, reject) => {
    const probe = createServer()
    probe.once('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as AddressInfo
      probe.close(() => resolve(port))
    })
  })
}

/**
 * Starts a built instance as the platform does, `node main.cjs` with nothing between, and waits for its started line. Its origin must be
 * known before its listener binds, so the port is asked for first, and a start that finds the port taken is tried again on another.
 *
 * @param directory - The build's directory.
 * @param env - Its variables, without the port, the interface and the origin, which this adds.
 * @returns The process, its origin and the release it checked.
 * @throws {Error} When the instance ends first or the wait runs out, with everything it wrote.
 */
export async function startInstance(directory: string, env: Readonly<Record<string, string>>): Promise<StartedInstance> {
  for (let attempt = 1; ; attempt += 1) {
    const port = await freePort()
    const origin = `http://127.0.0.1:${port}`
    const service = startNode([join(directory, 'main.cjs')], directory, {
      ...env,
      PORT: String(port),
      HOST: '127.0.0.1',
      FORGE_ORIGIN: origin,
    })
    const line = (): string | undefined => /^started port=.*$/m.exec(service.stdout())?.[0]
    await waitUntil(() => line() !== undefined || service.exit() !== undefined, { timeout: WAIT_MS, interval: 10 }).catch(() => undefined)
    const started = line()
    if (started !== undefined) return { service, origin, release: / release=([0-9a-f]{64})$/.exec(started)?.[1] }
    if (attempt === PORT_ATTEMPTS || !PORT_TAKEN.test(service.stderr()))
      throw createError(`the instance did not start.\n${printed(service)}`)
    running.delete(service)
  }
}

/**
 * Ends every process the suite left running and waits until each is gone, so that its directories can be removed.
 */
export async function discardAll(): Promise<void> {
  for (const service of [...running]) {
    if (service.exit() === undefined) service.child.kill('SIGKILL')
    await ended(service)
  }
}
