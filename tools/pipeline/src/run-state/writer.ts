/**
 * What each job of a main run writes to the run-state service: the plan job opens the attempt and
 * writes the plan, each leg its reports as its tasks start and end, and the job that always runs
 * sends every leg's reports again from their results files, the phases the host's list shows, the
 * phase the commit's other checks come to, and the end. Every report is built by the functions of
 * `wire`, so a report sent twice is one text.
 *
 * @module run-state/writer
 */

import type { HostJob } from '@hyperfrontend/forge'
import type { AttemptRef, EndedPhaseReport, RunHeader, RunPlan } from '@hyperfrontend/forge/runs'
import type { RunStateWriter, UndeliveredWrite } from '@hyperfrontend/forge/runs/client'
import type { RunReport } from '../pipeline/environment'
import type { RunResults } from '../pipeline/model'
import type { ClosingJobs } from './close'
import { closingOf } from './close'
import { legEndedOf, legStartedOf, taskEndedOf, taskStartedOf } from './wire'

/** Who writes, for which attempt. */
export interface AttemptWriter {
  /** The writer of the run-state client. */
  readonly writer: RunStateWriter
  /** The attempt. */
  readonly ref: AttemptRef
}

/**
 * Opens the attempt, and writes its plan where there is one: both create-or-same, so every job that writes may send them first.
 *
 * @param target - The writer and the attempt
 * @param header - What the run is
 * @param plan - The plan's document, or null where the job holds none
 */
export function openAttempt(target: AttemptWriter, header: RunHeader, plan: RunPlan | null): void {
  void target.writer.open(target.ref, header)
  if (plan !== null) void target.writer.plan(target.ref, plan)
}

/**
 * What a leg says as it runs: each report queued at once, so no task waits on the service.
 *
 * @param target - The writer and the attempt
 * @param leg - The leg's name
 * @param node - The Node.js release the leg runs on
 * @returns The hooks of the leg's run
 */
export function legReport(target: AttemptWriter, leg: string, node: string): RunReport {
  const { writer, ref } = target
  return {
    legStarted: (results) => void writer.leg(ref, legStartedOf(results, node)),
    taskStarted: (id, startedAt) => void writer.tasks(ref, leg, [taskStartedOf(id, startedAt)]),
    taskEnded: (result) => void writer.tasks(ref, leg, [taskEndedOf(result, ref.host)]),
  }
}

/**
 * Says how a leg ended, from its results as the file holds them.
 *
 * @param target - The writer and the attempt
 * @param results - What the leg's file holds
 * @param node - The Node.js release, where the results name none
 */
export function endLeg(target: AttemptWriter, results: RunResults, node: string): void {
  void target.writer.leg(target.ref, legEndedOf(results, node))
}

/**
 * Sends a leg's reports from its results file: that it started, how each task ended, and how the leg ended.
 *
 * @param target - The writer and the attempt
 * @param results - The leg's results file
 * @param node - The Node.js release, where the file names none
 */
export function sendLeg(target: AttemptWriter, results: RunResults, node: string): void {
  const { writer, ref } = target
  void writer.leg(ref, legStartedOf(results, node))
  if (results.tasks.length > 0)
    void writer.tasks(
      ref,
      results.environment,
      results.tasks.map((result) => taskEndedOf(result, ref.host))
    )
  endLeg(target, results, node)
}

/**
 * Whether a results file was written by this attempt: a rerun of some legs is handed the files an earlier attempt wrote for the others.
 *
 * @param results - A leg's results file
 * @param ref - This attempt
 * @returns True where the file names this run and try
 */
export function isOwnResults(results: RunResults, ref: AttemptRef): boolean {
  return results.run !== undefined && results.run !== null && `${results.run.id}` === ref.run && results.run.attempt === ref.attempt
}

/** What the closing job has to end the attempt with. */
export interface CloseOptions {
  /** What the run is. */
  readonly header: RunHeader
  /** The plan's document, or null where the plan job left none. */
  readonly plan: RunPlan | null
  /** The legs' results files it was handed. */
  readonly results: readonly RunResults[]
  /** The run's jobs as the host lists them, or null where it cannot be asked. */
  readonly jobs: readonly HostJob[] | null
  /** Which jobs count, and the phase each maps to. */
  readonly layout: ClosingJobs
  /** The phase the commit's other checks come to, or null where there is none to state. It says nothing of how the run's own jobs ended. */
  readonly otherChecks: EndedPhaseReport | null
  /** The phase the comparison of what the legs built for every platform comes to, or null where nothing was compared. A failure fails the attempt's end. */
  readonly portable: EndedPhaseReport | null
  /** The Node.js release, where a file names none. */
  readonly node: string
  /** When the jobs were listed. */
  readonly readAt: number
}

/**
 * Ends the attempt: opens it and writes the plan again (both create-or-same), sends each of this attempt's legs again from its file,
 * then the phases of the jobs that ran, the phase of what the legs built for every platform and the phase of the commit's other
 * checks, then the end. Every phase goes before the end: the service reads a write that arrives after it as a contradiction.
 *
 * @param target - The writer and the attempt
 * @param options - The header, the plan, the results files, the jobs, the layout and the two phases that are no job's
 * @returns The end sent, which the run's own jobs decide, and a failure where two legs built an output to other bytes
 */
export function closeAttempt(target: AttemptWriter, options: CloseOptions): ReturnType<typeof closingOf>['end'] {
  openAttempt(target, options.header, options.plan)
  for (const results of options.results) if (isOwnResults(results, target.ref)) sendLeg(target, results, options.node)
  const closing = closingOf(options.jobs, options.layout, options.plan?.legs ?? [], options.readAt)
  const others = [options.portable, options.otherChecks].flatMap((phase) => (phase === null ? [] : [phase]))
  for (const phase of [...closing.phases, ...others]) void target.writer.phase(target.ref, phase)
  const end: typeof closing.end = options.portable?.outcome === 'failure' ? { ...closing.end, outcome: 'failure' } : closing.end
  void target.writer.close(target.ref, end)
  return end
}

/**
 * The lines a job prints for the writes it could not deliver.
 *
 * @param undelivered - What `settle` answered
 * @returns One line for each, none when every write arrived
 */
export function undeliveredLines(undelivered: readonly UndeliveredWrite[]): string[] {
  return undelivered.map(
    (write) =>
      `run state: the ${write.write} write${write.name === null ? '' : ` of ${write.name}`} was not delivered (${write.why}, ${write.detail})`
  )
}
