/**
 * A list of a run's jobs that answers one status per poll, for the specs of the waits on a sibling leg.
 *
 * @module pipeline/__test-utils__/polling
 */

import type { HostJob } from '@hyperfrontend/forge'

/** A job as the CI host lists it. */
export type JobStatus = HostJob

/** What one poll answers: the jobs, or what the lister rejects with. */
export type Poll = readonly JobStatus[] | Error | string

/** A list of a run's jobs that counts how often it is asked. */
export interface PolledJobs {
  /** Lists the jobs as the poll in turn answers. */
  fetchJobs(): Promise<readonly JobStatus[]>
  /** How many polls were made so far. */
  count(): number
}

/**
 * A job list answering one status per poll.
 *
 * @param polls - The jobs or the rejection each poll sees; the last repeats
 * @returns The lister and the polls made so far
 */
export function polling(polls: readonly Poll[]): PolledJobs {
  let count = 0
  return {
    fetchJobs: async () => {
      const answer = polls[count] ?? (polls[polls.length - 1] as Poll)
      count += 1
      if (typeof answer === 'string' || answer instanceof Error) throw answer
      return answer
    },
    count: () => count,
  }
}

/** The Windows job of the run, still running. */
export const RUNNING: JobStatus = { name: 'windows', leg: 'windows', state: 'running', outcome: null }
