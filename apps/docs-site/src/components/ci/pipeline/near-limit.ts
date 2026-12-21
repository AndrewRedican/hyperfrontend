import type { Execution, NearLimit } from '@/lib/ci/execution'
import type { TaskRef } from './task-detail'
import { formatDuration } from '@/lib/ci/pipeline-view'
import { round } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'

/** The tests of a run that passed close to their time limit: how many, and the first task that holds one. */
export interface NearLimitSummary {
  /** How many tests passed close to their limit, over every task */
  count: number
  /** The first task, in the order of the chains, that holds one; null where none does */
  first: TaskRef | null
}

/**
 * What a test that passed close to its time limit is called: its file and its name, whichever the runner gave.
 *
 * @param entry - The test
 * @returns `spec.ts > a test`, the file alone for the file as a whole, or the name alone where the runner named no file
 */
function nameOf(entry: NearLimit): string {
  if (entry.file !== null && entry.test !== null) return `${entry.file} > ${entry.test}`
  return entry.file ?? entry.test ?? 'an unnamed test'
}

/**
 * A test that passed close to its time limit, in one line of the task panel.
 *
 * @param entry - The test
 * @returns `src/a.spec.ts > reads a file: 4m 30s of 5m 0s (90%)`
 * @example
 * ```ts
 * nearLimitLine({ file: 'a.spec.ts', test: 'reads', durationMs: 270_000, limitMs: 300_000 }) // => 'a.spec.ts > reads: 4m 30s of 5m 0s (90%)'
 * ```
 */
export function nearLimitLine(entry: NearLimit): string {
  const share = entry.limitMs === 0 ? 100 : round((entry.durationMs / entry.limitMs) * 100)
  return `${nameOf(entry)}: ${formatDuration(entry.durationMs)} of ${formatDuration(entry.limitMs)} (${share}%)`
}

/**
 * How many tests of an execution passed close to their time limit, and the first task that holds one.
 *
 * @param execution - The run's chains, with each task's report
 * @returns The count, and the first such task; a run written before tasks reported it holds none
 * @example
 * ```ts
 * nearLimitOfRun(execution) // => { count: 2, first: { id: 'lib-a:test', environment: 'linux' } }
 * ```
 */
export function nearLimitOfRun(execution: Execution): NearLimitSummary {
  const tasks = execution.chains.flatMap((chain) => chain.tasks).filter((task) => (task.nearLimit?.length ?? 0) > 0)
  const first = tasks[0]
  return {
    count: tasks.reduce((count, task) => count + (task.nearLimit?.length ?? 0), 0),
    first: first === undefined ? null : { id: first.id, environment: first.environment },
  }
}
