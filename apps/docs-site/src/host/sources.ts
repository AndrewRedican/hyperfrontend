import type { Execution } from '@/lib/ci/execution'
import type { RunSummary } from '@/lib/ci/run-browser'
import type { AttemptRef, AttemptState, RunPlan } from '@hyperfrontend/forge/runs'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { stateRefOf } from './run-state/client'
import { fromState } from './run-state/convert'

/** What the run-state service holds of one attempt. */
export interface StateRead {
  /** The attempt, or null where the service holds none */
  attempt: AttemptState | null
  /** Its plan, or null before one was written */
  plan: RunPlan | null
}

/** Where an attempt is read from: the run-state service, and the CI host or the records branch where the service holds nothing of it. */
export interface ExecutionSources {
  /** Reads the attempt from the run-state service */
  state: (ref: AttemptRef) => Promise<StateRead>
  /** Reads the attempt from the CI host's own word or the record the records branch keeps of it */
  host: () => Promise<Execution>
  /** The clock */
  now: () => number
}

/**
 * One attempt of a run, from the run-state service when it holds the run, else from the CI host. A run the service holds is read
 * from the host only where the service holds no such attempt or cannot be reached, and a failure of the host then leaves the
 * service's failure standing, so a run the service holds reads whether or not the host's interface answers.
 *
 * @param summary - The run
 * @param attempt - Which of its attempts
 * @param sources - The service, the host and the clock
 * @returns The execution, from the service where it holds the attempt
 */
export async function readExecution(summary: RunSummary, attempt: number, sources: ExecutionSources): Promise<Execution> {
  if (summary.stateHost === null) return sources.host()
  let failure: unknown = null
  try {
    const read = await sources.state(stateRefOf(summary.stateHost, summary.id, attempt))
    if (read.attempt !== null) return fromState(read.attempt, read.plan, sources.now())
  } catch (error) {
    failure = error
  }
  try {
    return await sources.host()
  } catch (error) {
    throw failure ?? error
  }
}

/**
 * The runs of every source, each once, newest first: the run-state service's word on a run stands over the host's and the records'.
 *
 * @param state - The runs the service lists, or null before it answered or when it could not be read
 * @param fallback - The runs the records branch and the CI host list
 * @returns Every run once, newest first
 */
export function joinRuns(state: readonly RunSummary[] | null, fallback: readonly RunSummary[]): RunSummary[] {
  const held = createSet((state ?? []).map((run) => run.id))
  return [...(state ?? []), ...fallback.filter((run) => !held.has(run.id))].sort((left, right) => right.at - left.at || right.id - left.id)
}
