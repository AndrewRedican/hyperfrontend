/**
 * The reporter a run names with `--test-reporter`: Node's spec reporter without its coverage
 * summary, and with how a spec file's process ended added to that file's failure.
 *
 * @module @hyperfrontend/testing/reporter
 */
import { spec } from 'node:test/reporters'

/**
 * The error of a failed test, restricted to what tells a spec file whose process ended badly
 * from a test that failed.
 */
type ReportedError = {
  /** Why the test failed: `testCodeFailure` for its own code, `subtestsFailed` for a test inside it. */
  failureType?: string
  /** What the reporter prints for the failure. */
  cause?: unknown
  /** The exit code of a spec file's process, when the failure is that process ending. */
  exitCode?: number | null
  /** The signal that ended a spec file's process, when one did. */
  signal?: string | null
}

/**
 * What a failure carries beside its name and its place.
 */
type FailureDetails = {
  /** The error the test runner attached to the failure. */
  error?: ReportedError
}

/**
 * What an event carries.
 */
type EventData = {
  /** For a test that ended, how it ended. */
  details?: FailureDetails
}

/**
 * One event from the test runner's stream.
 */
type RunnerEvent = {
  /** What the event reports, such as `test:pass` or `test:coverage`. */
  type: string
  /** What the event carries; for a failure, the error under `details`. */
  data?: EventData
}

/**
 * The exit codes an operating system reserves for a process it ended itself are larger than
 * any code a program exits with, and are read in hexadecimal.
 */
const LARGEST_PROGRAM_EXIT_CODE = 255

/**
 * Says how a spec file's process ended.
 *
 * @param exitCode - The code the process exited with, or null when a signal ended it.
 * @param signal - The signal that ended the process, or null when it exited.
 * @returns A clause naming the signal or the code, with a code the operating system assigned also in hexadecimal.
 * @example A process Windows ended for an access violation
 * ```ts
 * describeProcessEnd(3221225477, null) // => 'its process exited with code 3221225477 (0xC0000005)'
 * ```
 */
export function describeProcessEnd(exitCode: number | null, signal: string | null): string {
  if (signal !== null) return `its process was ended by ${signal}`
  const code = Number(exitCode)
  return `its process exited with code ${code}${code > LARGEST_PROGRAM_EXIT_CODE ? ` (0x${code.toString(16).toUpperCase()})` : ''}`
}

/**
 * Adds how the process ended to the failure of a spec file whose tests all passed.
 *
 * Node fails such a file with the words "test failed" alone, which reads like a failed test
 * and hides the one fact that tells a crash at exit from everything else: the exit code.
 *
 * @param event - An event from the test runner's stream.
 */
function nameProcessEnd(event: RunnerEvent): void {
  const error = event.data?.details?.error
  if (error === undefined || error.failureType !== 'testCodeFailure') return
  const exitCode = error.exitCode ?? null
  const signal = error.signal ?? null
  if (exitCode !== null || signal !== null) error.cause = `${String(error.cause)}: ${describeProcessEnd(exitCode, signal)}`
}

/**
 * The spec reporter with Node's coverage summary held back, and with the exit code or signal
 * added to the failure of a spec file whose process ended badly after its tests had passed.
 *
 * Node reports each evaluation of a module as a file of its own, so a suite that calls
 * `jest.resetModules` gets one entry per generation and a summary that counts every line
 * of the module once per evaluation. The runner prints the merged table instead, from the
 * lcov report, and printing both would show two different answers for the same run.
 *
 * @param source - The test runner's event stream.
 * @yields {string} Each chunk of rendered output.
 * @example Naming the reporter on a hand-run `node --test`
 * ```bash
 * node --import @hyperfrontend/testing/hooks --test --test-reporter=@hyperfrontend/testing/reporter --test-reporter-destination=stdout src/double.spec.ts
 * ```
 */
export default async function* hfReporter(source: AsyncIterable<RunnerEvent>): AsyncGenerator<string> {
  const rendered = new spec()

  const forward = (async () => {
    for await (const event of source) {
      if (event.type === 'test:fail') nameProcessEnd(event)
      if (event.type !== 'test:coverage') rendered.write(event)
    }
    rendered.end()
  })()

  for await (const chunk of rendered) yield chunk as string
  await forward
}
