/* lint-disable workspace/lib-require-jsdoc-example */
import type { EndedPhaseReport, RunningLegReport, RunningTaskReport } from '../../model'
import type { Call } from './harness'
import { NOW } from '../../__test-utils__/documents'

/** A leg's running report. */
export const RUNNING_LEG: RunningLegReport = { schema: 1, leg: 'linux', state: 'running', startedAt: NOW, node: 'v24.11.0', tested: null }

/** A task's running report. */
export const RUNNING_TASK: RunningTaskReport = { id: 'lib-forge:lint', state: 'running', startedAt: NOW }

/** A phase's ended report. */
export const PHASE: EndedPhaseReport = { schema: 1, phase: 'plan', state: 'ended', outcome: 'success', startedAt: null, endedAt: NOW }

/**
 * Names each request a scripted service received by its method and its path.
 *
 * @param calls - The requests.
 * @returns `METHOD path`, in order.
 */
export function requested(calls: readonly Call[]): string[] {
  return calls.map((call) => `${call.method} ${call.path}`)
}
