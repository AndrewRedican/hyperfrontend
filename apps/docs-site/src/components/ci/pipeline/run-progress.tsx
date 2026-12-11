'use client'

import type { HistoryState, RunEstimate } from '@/lib/ci/estimate'
import type { Execution } from '@/lib/ci/execution'
import { progressAt } from '@/lib/ci/estimate'
import { allTasks, countStates } from '@/lib/ci/execution'
import { formatClockShort, formatDuration, formatRough, formatRoughRange } from '@/lib/ci/pipeline-view'
import { STATE_COLOUR } from '@/lib/ci/vocabulary'
import { useMemo } from 'react'
import { max, min, round } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { stateOfRun } from './marks'

/** Props for {@link RunProgress}. */
export interface RunProgressProps {
  /** The execution */
  execution: Execution
  /** Its estimate */
  estimate: RunEstimate
  /** Where the history behind the estimate stands */
  history: HistoryState
  /** The current time */
  now: number
}

/**
 * Why a run under way has no estimate.
 * @param estimate - The estimate
 * @param history - Where the history stands
 * @returns A few words, or null when there is an estimate or the reason needs none
 */
function missing(estimate: RunEstimate, history: HistoryState): string | null {
  if (estimate.basis !== 'no-history') return null
  if (history === 'loading' || history === 'idle') return 'estimating from the earlier runs…'
  return 'no ETA: no earlier run could be read to estimate from'
}

/**
 * The run's progress in one strip: how many tasks ended, how long it has run, and, while it runs,
 * an estimate of what is left with its range, drawn as the elapsed share of the expected whole
 * with the span the finish is expected in. A run that ended shows what it took instead.
 * @param props - See {@link RunProgressProps}.
 * @param props.execution
 * @param props.estimate
 * @param props.history
 * @param props.now
 * @returns The strip
 */
export function RunProgress({ execution, estimate, history, now }: RunProgressProps) {
  const counts = useMemo(() => countStates(allTasks(execution)), [execution])
  const total =
    counts.success + counts.failure + counts.skipped + counts.cancelled + counts.queued + counts.blocked + counts.ready + counts.unknown
  const ended = counts.success + counts.failure + counts.skipped + counts.cancelled
  const start = execution.clock.start
  const progress = progressAt(estimate, start, now)
  const final = estimate.basis === 'final'
  const estimated = estimate.basis === 'estimated' && progress !== null && estimate.finish !== null && start !== null
  const whole = estimated ? max(estimate.finish?.high ?? now, now) - (start ?? now) : 1
  const share = (time: number): number => min(100, max(0, ((time - (start ?? time)) / max(1, whole)) * 100))
  const fraction = final ? 1 : estimated ? share(now) / 100 : ended / max(1, total)
  const parts = [`${ended}/${total} tasks ended`]
  if (final && progress !== null)
    parts.push(
      execution.status === 'completed'
        ? `took ${formatDuration(progress.elapsedMs)}`
        : `in ${formatDuration(progress.elapsedMs)}; the closing jobs are still running`
    )
  else if (start !== null) parts.push(`${formatRough(max(0, now - start))} elapsed`)
  if (estimated && estimate.finish !== null) {
    parts.push(
      progress.remaining === null
        ? `past its ETA: the earlier runs put its end by ${formatClockShort(estimate.finish.high)}`
        : `ETA ${estimate.floor ? 'at least' : 'about'} ${formatRough(progress.remaining.mid)}${
            formatRough(progress.remaining.low) === formatRough(progress.remaining.high)
              ? ''
              : ` (${formatRoughRange(progress.remaining.low, progress.remaining.high)})`
          }, around ${formatClockShort(max(estimate.finish.mid, now))}`
    )
  }
  const reason = final ? null : missing(estimate, history)
  if (reason !== null) parts.push(reason)
  const text = parts.join(' · ')
  return (
    <div className="text-xs text-slate-600 dark:text-slate-400">
      <div
        role="progressbar"
        aria-label="Progress of the run"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={round(fraction * 100)}
        aria-valuetext={text}
        className="relative h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"
      >
        {estimated && estimate.finish !== null ? (
          <span
            className="ci-eta-band absolute inset-y-0"
            style={{ left: `${share(max(estimate.finish.low, now))}%`, right: 0 }}
            title="The span the run is expected to end in"
          />
        ) : null}
        <span
          className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-1000 ease-linear motion-reduce:transition-none"
          style={{
            width: `${fraction * 100}%`,
            background: final ? STATE_COLOUR[stateOfRun('completed', execution.outcome ?? execution.conclusion)] : 'var(--ci-series-1)',
          }}
        />
      </div>
      <p className="mt-1 tabular-nums">{text}</p>
    </div>
  )
}
