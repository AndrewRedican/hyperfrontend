/**
 * How the job that always runs ends an attempt: from the host's own list of the run's jobs, the
 * phases to report and the attempt's end. Only the jobs the layout names count: the legs, the jobs
 * it maps to a phase and the jobs it watches; the closing job and the pipeline's own check runs,
 * which the list also holds, never do. The comparison of what the legs built for every platform is a
 * phase of its own, made from the verdict the closing job's earlier step left.
 *
 * @module run-state/close
 */

import type { HostJob } from '@hyperfrontend/forge'
import type { AttemptEnd, EndedPhaseReport } from '@hyperfrontend/forge/runs'
import type { PortableVerdict } from '../pipeline/portable'

/** The jobs of the run the closing job reads, by their names on the host. */
export interface ClosingJobs {
  /** The phase each job that is no leg is reported as. */
  readonly phases: Readonly<Record<string, string>>
  /** Jobs that are neither a leg nor a phase, whose failure still fails the run. */
  readonly watched: readonly string[]
}

/** What the closing job sends. */
export interface Closing {
  /** An ended phase for each phase job that ran. */
  readonly phases: readonly EndedPhaseReport[]
  /** The attempt's end. */
  readonly end: AttemptEnd
}

/** An outcome a job or a leg can end the attempt with. */
type EndOutcome = AttemptEnd['outcome']

/**
 * What the host's word for a planned leg's job is, for the attempt's end: a job the host skipped or never listed broke the plan's promise.
 *
 * @param job - The leg's job, or undefined where the list holds none
 * @returns Success, failure or cancellation
 */
function legOutcomeOf(job: HostJob | undefined): EndOutcome {
  const outcome = job?.outcome ?? null
  return outcome === 'success' || outcome === 'cancelled' ? outcome : 'failure'
}

/**
 * The phases and the end the closing job sends.
 *
 * @param jobs - The run's jobs as the host lists them, or null where the host cannot be asked
 * @param layout - Which jobs count, and the phase each maps to
 * @param planned - The legs the plan planned; none for a plan that failed or planned nothing
 * @param readAt - When the list was read: the end of a phase whose job the host gives no end
 * @returns The phases, each with its job's start, end and page where the host gives them, and the end
 */
export function closingOf(jobs: readonly HostJob[] | null, layout: ClosingJobs, planned: readonly string[], readAt: number): Closing {
  if (jobs === null) return { phases: [], end: { schema: 1, outcome: 'failure', legs: null } }
  const counted = jobs.filter((job) => job.leg !== null || job.name in layout.phases || layout.watched.includes(job.name))
  const ended = counted.filter((job) => job.state === 'ended' && job.outcome !== 'skipped')
  const phases: EndedPhaseReport[] = ended.flatMap((job) => {
    const phase = job.leg === null ? layout.phases[job.name] : undefined
    const outcome = job.outcome as EndOutcome
    return phase === undefined
      ? []
      : [
          {
            schema: 1,
            phase,
            state: 'ended',
            outcome,
            startedAt: job.startedAt ?? null,
            endedAt: job.endedAt ?? readAt,
            url: job.url ?? null,
          } as const,
        ]
  })
  const legs: Record<string, EndOutcome> = {}
  for (const leg of planned) legs[leg] = legOutcomeOf(counted.find((job) => job.leg === leg))
  const outcomes = [...ended.map((job) => job.outcome), ...planned.map((leg) => legs[leg])]
  const outcome: EndOutcome = outcomes.includes('failure') ? 'failure' : outcomes.includes('cancelled') ? 'cancelled' : 'success'
  return { phases, end: { schema: 1, outcome, legs } }
}

/**
 * The phase the comparison of what the legs built is reported as: none where the comparison did not run or no output was built by
 * more than one leg, since then nothing was compared.
 *
 * @param verdict - What the comparison left, or null where it left nothing
 * @param phase - The phase's name
 * @returns The ended phase, a failure where two legs built an output to other bytes; or null
 */
export function portablePhaseOf(verdict: PortableVerdict | null, phase: string): EndedPhaseReport | null {
  if (verdict === null || verdict.compared === 0) return null
  const { passed, startedAt, endedAt } = verdict
  return { schema: 1, phase, state: 'ended', outcome: passed ? 'success' : 'failure', startedAt, endedAt, url: null }
}
