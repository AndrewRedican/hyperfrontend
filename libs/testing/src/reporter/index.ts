/**
 * The reporter a run names with `--test-reporter`: Node's spec reporter without its coverage
 * summary, naming how a spec file's process ended and what passed close to its time limit.
 *
 * @module @hyperfrontend/testing/reporter
 */
import type { NearLimitSettings } from '../runner/near-limit'
import type { TimedDetails, TimedEventData } from './near-limit'
import { spec } from 'node:test/reporters'
// why: Node loads a reporter before it runs the preloads, so nothing yet resolves a relative import without its extension
import { NEAR_LIMIT_VAR, READER_VAR } from '../lib/near-limit.ts'
import { readNearLimits, reportNearLimits } from './near-limit.ts'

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
interface FailureDetails extends TimedDetails {
  /** The error the test runner attached to the failure. */
  error?: ReportedError
}

/**
 * What an event carries.
 */
interface EventData extends TimedEventData {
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
 * Renders a run, then what came close to a limit when the run has limits.
 *
 * @param source - The test runner's event stream.
 * @param settings - What the run is measured against, when the runner hands it over.
 * @yields {string} Each chunk of rendered output.
 */
async function* renderRun(source: AsyncIterable<RunnerEvent>, settings: NearLimitSettings | undefined): AsyncGenerator<string> {
  const rendered = new spec()
  const reader = settings && readNearLimits(settings)

  const forward = (async () => {
    for await (const event of source) {
      if (event.type === 'test:fail') nameProcessEnd(event)
      const printed = reader?.read(event) ?? true
      if (printed && event.type !== 'test:coverage') rendered.write(event)
    }
    rendered.end()
  })()

  for await (const chunk of rendered) yield chunk as string
  await forward
  if (reader && settings) yield reportNearLimits(reader, settings)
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
 * Where the runner hands it the limits of the run, it also ends the output with the tests and the
 * spec files that passed above the project's share of their limit, and writes them to the report
 * the runner names. A run with none of them prints nothing more.
 *
 * @param source - The test runner's event stream.
 * @returns Each chunk of rendered output.
 * @example Naming the reporter on a hand-run `node --test`
 * ```bash
 * node --import @hyperfrontend/testing/hooks --test --test-reporter=@hyperfrontend/testing/reporter --test-reporter-destination=stdout src/double.spec.ts
 * ```
 */
// why: the test runner constructs a reporter that has a prototype, as every function but an arrow function and a generator does, instead of calling it
const hfReporter = (source: AsyncIterable<RunnerEvent>): AsyncGenerator<string> => {
  const declared = process.env[NEAR_LIMIT_VAR]
  if (!declared) return renderRun(source, undefined)
  // why: the test runner calls a reporter before it starts any spec file, and a generator's body would run only once its output is read
  process.env[READER_VAR] = String(process.pid)
  return renderRun(source, JSON.parse(declared) as NearLimitSettings)
}

export default hfReporter
