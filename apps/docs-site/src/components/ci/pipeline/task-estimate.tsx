'use client'

import type { HistoryState, RunEstimate, TaskEstimate } from '@/lib/ci/estimate'
import type { ExecutionTask } from '@/lib/ci/execution'
import { taskKey } from '@/lib/ci/estimate'
import { formatClock, formatDuration, formatRough, formatRoughRange } from '@/lib/ci/pipeline-view'
import { ENVIRONMENT_LABEL } from '@/lib/ci/vocabulary'
import { max } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'

/** Props for {@link TaskEstimateRows}. */
export interface TaskEstimateRowsProps {
  /** The task */
  task: ExecutionTask
  /** The run's estimate */
  estimate: RunEstimate
  /** Where the history behind it stands */
  history: HistoryState
  /** The current time */
  now: number
}

/** The classes of a row's term. */
const TERM = 'text-slate-500 dark:text-slate-400'

/**
 * How long a task usually takes, in words.
 * @param task - The task
 * @param estimate - Its estimate, or null
 * @param history - Where the history stands
 * @returns The sentence
 */
function usually(task: ExecutionTask, estimate: TaskEstimate | null, history: HistoryState): string {
  const expected = estimate?.expected ?? null
  const where = ENVIRONMENT_LABEL[task.environment]
  if (expected === null) {
    if (history === 'loading') return 'reading the earlier runs…'
    if (history === 'error') return 'unknown: no earlier run could be read'
    return `unknown: no earlier run ran it on ${where}, nor enough ${task.target} tasks to go by`
  }
  if (expected.basis === 'target')
    return `about ${formatDuration(expected.mid)}, going by ${expected.samples} earlier runs of other projects' ${task.target} tasks on ${where}: none ran this one`
  if (expected.samples === 1) return `${formatDuration(expected.mid)} in the one earlier run of it on ${where}`
  return `${formatDuration(expected.mid)}, from ${formatDuration(expected.low)} to ${formatDuration(expected.high)} over its last ${expected.samples} earlier runs on ${where}`
}

/**
 * When a task that has not ended is expected to, in words.
 * @param estimate - The run's estimate
 * @param task - The task's estimate, or null
 * @param history - Where the history stands
 * @param now - The current time
 * @returns The sentence
 */
function eta(estimate: RunEstimate, task: TaskEstimate | null, history: HistoryState, now: number): string {
  if (estimate.basis === 'no-history') return history === 'error' ? 'none: no earlier run could be read to estimate from' : 'estimating…'
  if (task === null || task.phase === 'unknown' || task.start === null || task.end === null)
    return task?.phase === 'skipped' ? 'will not run: a task it needs did not succeed' : 'none: nothing places it in the schedule'
  if (task.expected === null) return 'none: with no earlier duration to go by, only its place in the schedule is known'
  const left = formatRough(max(0, task.end.mid - now))
  const range =
    formatRough(max(0, task.end.low - now)) === formatRough(max(0, task.end.high - now))
      ? ''
      : `, between ${formatRoughRange(max(0, task.end.low - now), max(0, task.end.high - now)).replace(' to ', ' and ')}`
  if (task.phase === 'running')
    return now >= task.end.high
      ? `past its usual duration: under way for about ${formatRough(now - task.start.mid)}, since about ${formatClock(task.start.mid)}`
      : `about ${left} left${range}; under way since about ${formatClock(task.start.mid)}`
  return task.start.mid <= now
    ? `expected to have started since the last read, and to end in about ${left}${range}`
    : `expected to start in about ${formatRough(task.start.mid - now)} and to end in about ${left}${range}`
}

/**
 * The rows of a task's details that come from earlier runs: how long it usually takes and, for
 * a task that has not ended in a run under way, an ETA.
 * @param props - See {@link TaskEstimateRowsProps}.
 * @param props.task
 * @param props.estimate
 * @param props.history
 * @param props.now
 * @returns The rows, for a definition list
 */
export function TaskEstimateRows({ task, estimate, history, now }: TaskEstimateRowsProps) {
  const estimated = estimate.tasks.get(taskKey(task.environment, task.id)) ?? null
  const pending = estimate.basis !== 'final' && estimate.basis !== 'no-plan' && estimated?.phase !== 'ended'
  return (
    <>
      {history === 'idle' && (estimated?.expected ?? null) === null ? null : (
        <>
          <dt className={TERM}>Usually</dt>
          <dd>{usually(task, estimated, history)}</dd>
        </>
      )}
      {pending ? (
        <>
          <dt className={TERM}>
            <abbr title="Estimated time to completion" className="no-underline">
              ETA
            </abbr>
          </dt>
          <dd>{eta(estimate, estimated, history, now)}</dd>
        </>
      ) : null}
    </>
  )
}
