/**
 * Whether a run passed, as the job that always runs says it last: every job the run needs ended
 * with success, or was skipped because the run gave it no work.
 *
 * @module pipeline/verdict
 */

import type { HostJob } from '@hyperfrontend/forge'

/** What the job that always runs says of the run. */
export interface Verdict {
  /** Whether the run passed. */
  readonly passed: boolean
  /** What it says. */
  readonly lines: readonly string[]
}

/**
 * The verdict on a run from how its jobs ended. A job that is not in the list, or has not ended, fails the run: the job that
 * always runs needs every job it names.
 *
 * @param jobs - The jobs the run needs, as the host says they ended
 * @param required - The jobs that must have passed, by their names on the host
 * @returns Whether the run passed, with a line for each job that did not
 */
export function verdictOf(jobs: readonly HostJob[], required: readonly string[]): Verdict {
  const failed = required.flatMap((name) => {
    const job = jobs.find((candidate) => candidate.name === name)
    if (job === undefined) return [`${name} is not among the jobs the run needs`]
    if (job.state !== 'ended') return [`${name} has not ended`]
    return job.outcome === 'success' || job.outcome === 'skipped' ? [] : [`${name} ended ${job.outcome ?? 'without an outcome'}`]
  })
  return failed.length === 0
    ? { passed: true, lines: [`Every job the run needs passed: ${required.join(', ')}`] }
    : { passed: false, lines: failed }
}
