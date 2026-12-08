/**
 * Waits for the job of a sibling leg of the same run to end, by polling the CI host's list of the
 * run's jobs: the Linux environment waits for the Windows and macOS ones before it publishes.
 *
 * @module pipeline/siblings
 */

import type { HostJob } from '@hyperfrontend/forge'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createPromise } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { setTimeout } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { PipelineRule } from './model'

/** Lists the jobs of the run, as the CI host knows them. */
export type FetchJobs = () => Promise<readonly HostJob[]>

/** The outcomes of a wait beyond the job's own outcome. */
export const WaitOutcome = freeze({
  /** The job had not ended within the time limit. */
  Timeout: 'timeout',
  /** The run has no job of that leg. */
  Absent: 'absent',
} as const)

/** How a wait runs. */
export interface WaitOptions {
  /** Lists the jobs. */
  readonly fetchJobs: FetchJobs
  /** The leg whose job is waited for. */
  readonly name: string
  /** How long to wait at most, in milliseconds. */
  readonly timeoutMs: number
  /** How long between two polls, in milliseconds. */
  readonly intervalMs: number
  /** Pauses; a timer unless a test supplies another. */
  readonly sleep?: (ms: number) => Promise<void>
  /** The clock. */
  readonly now?: () => number
}

/**
 * Pauses for a while.
 *
 * @param ms - How long, in milliseconds
 * @returns Resolves after the pause
 */
export function pause(ms: number): Promise<void> {
  return createPromise((resolve) => {
    setTimeout(resolve, ms)
  })
}

/**
 * Waits until the job of a leg ends. A poll that fails counts as an unfinished job, so the wait
 * polls again until the deadline.
 *
 * @param options - The lister, the leg, the limits and the clock
 * @returns The job's outcome, `timeout` or `absent`
 * @throws {Error} The last poll's error, when that poll failed at or past the deadline
 */
export async function waitForJob(options: WaitOptions): Promise<string> {
  const now = options.now ?? dateNow
  const sleep = options.sleep ?? pause
  const deadline = now() + options.timeoutMs
  for (;;) {
    try {
      const job = (await options.fetchJobs()).find((item) => item.leg === options.name)
      if (job === undefined) return WaitOutcome.Absent
      if (job.state === 'ended') return job.outcome ?? 'failure'
      if (now() >= deadline) return WaitOutcome.Timeout
    } catch (error) {
      if (now() >= deadline) throw error
    }
    await sleep(options.intervalMs)
  }
}

/** How the publish gate waits for the sibling job. */
export interface GateOptions extends Omit<WaitOptions, 'fetchJobs' | 'name'> {
  /** The leg the publishes wait for. */
  readonly name: string
  /** Lists the jobs, or null when the CI host cannot be asked. */
  readonly fetchJobs: FetchJobs | null
}

/**
 * The gate the publishes wait at: the sibling leg's outcome, asked for once however many
 * publishes wait. It closes when the job did not succeed, did not end in time, or could not be
 * asked about.
 *
 * @param options - The leg, the lister, the limits and the clock
 * @returns A function answering why the publishes must not run, or null when they may; it never rejects
 */
export function siblingGate(options: GateOptions): () => Promise<string | null> {
  const { name, fetchJobs } = options
  let pending: Promise<string | null> | null = null
  return async () => {
    if (fetchJobs === null) return `${PipelineRule.SiblingEnvironment}: the CI host cannot be asked about ${name}`
    pending ??= waitForJob({ ...options, name, fetchJobs }).then(
      (outcome) => (outcome === 'success' ? null : `${PipelineRule.SiblingEnvironment}: ${name} concluded ${outcome}`),
      (error: unknown) =>
        `${PipelineRule.SiblingEnvironment}: asking about ${name} failed: ${error instanceof Error ? error.message : String(error)}`
    )
    return pending
  }
}
