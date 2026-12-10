import { writeSync } from 'node:fs'
import { afterEach, beforeEach } from 'node:test'
import { isMainThread, Worker } from 'node:worker_threads'

/**
 * Environment variable holding the longest a spec file's process may live, in milliseconds,
 * as the runner serialised the project's `fileTimeout`.
 */
export const FILE_TIMEOUT_VAR = 'HF_TEST_FILE_TIMEOUT_MS'

/**
 * Environment variable Node's test runner sets in each process it starts for a spec file,
 * and in no other.
 */
const TEST_CONTEXT_VAR = 'NODE_TEST_CONTEXT'

/**
 * How long past the limit a thread that has not reported is given before it is taken to be
 * blocked in a synchronous call.
 */
const BLOCKED_GRACE_MS = 5_000

/**
 * The longest delay a Node timer holds. A longer one fires after a millisecond instead.
 */
const MAX_TIMER_MS = 2_147_483_647

/**
 * How many of the tests that ended with something held are listed in a report.
 */
const MAX_LISTED = 20

/**
 * What starts every line of a report, so the lines are found in a run's output.
 */
const TAG = '[file timeout]'

/**
 * The thread that ends the process when its main thread cannot. It keeps the name of the
 * last test it was told about, since the blocked thread can no longer say.
 */
const BLOCKED_THREAD_SOURCE = `
const { writeSync } = require('node:fs')
const { parentPort, workerData } = require('node:worker_threads')
let lastTest = 'none'
parentPort.on('message', (name) => { lastTest = name })
setTimeout(() => {
  try {
    writeSync(2, workerData.headline + ' Its thread did not answer for a further ' + workerData.grace + ' ms, so it is blocked in a synchronous call.\\n' + workerData.tag + ' last test started: ' + lastTest + '\\n')
  } finally {
    process.kill(workerData.pid, 'SIGKILL')
  }
}, workerData.wait)
`

/**
 * What a spec file's process knows about itself when its limit passes.
 */
export type FileTimeoutReport = {
  /** The spec file the process runs. */
  file: string
  /** The limit the process outlived, in milliseconds. */
  limit: number
  /** Full name of the last test that started, or undefined when none had. */
  lastTest: string | undefined
  /** Whether that test was still running. */
  running: boolean
  /** What the process holds now, as Node names each resource. */
  held: readonly string[]
  /** One entry per test that ended while the process held something, in the order the tests ended. */
  left: readonly string[]
}

/**
 * Renders the first line of a report, which names the file and the limit it outlived.
 *
 * @param file - The spec file the process runs.
 * @param limit - The limit the process outlived, in milliseconds.
 * @returns The line, without a line ending.
 */
function headline(file: string, limit: number): string {
  return `${TAG} ${file} was still alive after ${limit} ms and has been ended.`
}

/**
 * Renders what a spec file's process writes to standard error when it outlives its limit.
 *
 * The tests that ended with something held are listed in the order they ended, so the first
 * one names the test that began what the process could not end.
 *
 * @param report - The file, its limit, the last test and what the process holds.
 * @returns The lines, each tagged and ended with a line feed.
 * @example Naming the test that left a server listening
 * ```ts
 * renderFileTimeoutReport({
 *   file: '/repo/libs/example/src/server.spec.ts',
 *   limit: 180_000,
 *   lastTest: 'server > answers a request',
 *   running: false,
 *   held: ['TCPServerWrap'],
 *   left: ['server > answers a request: TCPServerWrap'],
 * })
 * // => '[file timeout] /repo/libs/example/src/server.spec.ts was still alive after 180000 ms and has been ended.\n' +
 * //    '[file timeout] last test started: server > answers a request (ended)\n' +
 * //    '[file timeout] held now: TCPServerWrap\n' +
 * //    '[file timeout] held as each test ended, first the test that began it:\n' +
 * //    '[file timeout]   server > answers a request: TCPServerWrap\n'
 * ```
 */
export function renderFileTimeoutReport(report: FileTimeoutReport): string {
  const lastTest = report.lastTest === undefined ? 'none' : `${report.lastTest} (${report.running ? 'still running' : 'ended'})`
  const unlisted = report.left.length - MAX_LISTED
  const lines = [
    headline(report.file, report.limit),
    `${TAG} last test started: ${lastTest}`,
    `${TAG} held now: ${report.held.join(', ') || 'nothing Node names'}`,
    ...(report.left.length === 0
      ? [`${TAG} held as each test ended: nothing Node names`]
      : [
          `${TAG} held as each test ended, first the test that began it:`,
          ...report.left.slice(0, MAX_LISTED).map((entry) => `${TAG}   ${entry}`),
        ]),
    ...(unlisted > 0 ? [`${TAG}   and ${unlisted} more`] : []),
  ]
  return `${lines.join('\n')}\n`
}

/**
 * Names what keeps the process alive, leaving out its own standard streams.
 *
 * @returns One name per resource, as Node reports them.
 */
function heldResources(): string[] {
  // why: the runner starts every spec file with piped standard streams, so those pipes are held by a file that left nothing; the cost is that a pipe a spec left open is not named either.
  return process.getActiveResourcesInfo().filter((name) => name !== 'PipeWrap')
}

/**
 * Ends a spec file's process once it has lived longer than its limit, and says what held it.
 *
 * Node's test runner bounds a test, never a file: a file whose tests ended but whose process
 * still holds a child, a listener or a timer never exits, and the run waits for it without
 * limit. With a limit declared, the process writes the file, the last test started, what it
 * holds and what it held as each test ended to standard error, then exits with code 1. A
 * second thread ends a process whose main thread is blocked in a synchronous call and so
 * cannot report for itself; that process is killed rather than exited.
 *
 * Nothing starts without a declared limit, in a thread a spec starts, or in a process Node's
 * runner did not start for a spec file, so the runner's own process is never bounded.
 *
 * @param declared - The limit in milliseconds, as the runner serialised it.
 * @throws {Error} When the declared limit is not a positive whole number.
 * @example Bounding every file of a hand-run `node --test` to three minutes
 * ```bash
 * HF_TEST_FILE_TIMEOUT_MS=180000 node --import @hyperfrontend/testing/hooks --test 'src/**\/*.spec.ts'
 * ```
 */
export function registerFileTimeout(declared: string | undefined): void {
  if (!declared || !isMainThread || process.env[TEST_CONTEXT_VAR] === undefined) return

  const limit = Number(declared)
  if (!Number.isSafeInteger(limit) || limit <= 0) {
    throw new Error(`${FILE_TIMEOUT_VAR} must be a positive whole number of milliseconds, received ${declared}`)
  }

  const file = String(process.argv[1])
  // why: a spec may replace `process.exit` and never put it back, and the limit has to hold in that file too.
  const exit = process.exit.bind(process)
  const left: string[] = []
  // why: tests of one suite may run at once and a test may hold subtests, so the tests in flight are a list and not a flag.
  const inFlight: string[] = []
  let lastTest: string | undefined

  const blockedThread = new Worker(BLOCKED_THREAD_SOURCE, {
    eval: true,
    // why: a thread inherits the process's preloads unless told otherwise, and this one needs nothing but its own source.
    execArgv: [],
    workerData: {
      headline: headline(file, limit),
      tag: TAG,
      grace: BLOCKED_GRACE_MS,
      // why: the thread waits longer than the limit, so a main thread that still answers reports for itself first.
      wait: Math.min(limit + BLOCKED_GRACE_MS, MAX_TIMER_MS),
      pid: process.pid,
    },
  })
  blockedThread.unref()

  beforeEach((context) => {
    lastTest = context.fullName
    inFlight.push(lastTest)
    blockedThread.postMessage(lastTest)
  })

  afterEach((context) => {
    inFlight.splice(inFlight.indexOf(context.fullName), 1)
    const held = heldResources()
    if (held.length > 0) left.push(`${context.fullName}: ${held.join(', ')}`)
  })

  // why: the timer is created before any spec code runs, so fake timers a spec installs later cannot hold it back, and it is unreferenced so it never keeps a finished file alive.
  setTimeout(
    () => {
      try {
        const running = inFlight.includes(String(lastTest))
        // why: the descriptor is written directly because a stream write may not have left the process by the time it exits, and a spec may have replaced the stream.
        writeSync(2, renderFileTimeoutReport({ file, limit, lastTest, running, held: heldResources(), left }))
      } finally {
        exit(1)
      }
    },
    Math.min(limit, MAX_TIMER_MS)
  ).unref()
}
