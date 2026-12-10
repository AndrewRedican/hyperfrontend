import type { TimelineBar } from '@/lib/ci/timeline'
import { formatClock, formatDuration } from '@/lib/ci/pipeline-view'
import { ENVIRONMENT_LABEL, STATE_LABEL, taskLabel } from '@/lib/ci/vocabulary'
import { StateMark } from './marks'

/**
 * One line about a bar: how the task ended and in how long, or for a bar without an end how long it has run or had run when its runner was last heard of.
 * @param bar - The bar
 * @param start - When the run started, or null
 * @returns The text
 */
export function describeBar(bar: TimelineBar, start: number | null): string {
  const { task } = bar
  const took = formatDuration(bar.end - bar.start)
  const ran = !bar.open
    ? `${STATE_LABEL[task.state]} in ${took}`
    : task.state === 'unended'
      ? `ran for at least ${took} and did not end`
      : `running for ${took}`
  return `${task.id} on ${ENVIRONMENT_LABEL[task.environment]}: ${ran}${start === null ? '' : `, from +${formatDuration(bar.start - start)}`}${task.detail === null ? '' : ` (${task.detail})`}`
}

/** Props for {@link BarTooltip}. */
export interface BarTooltipProps {
  /** The bar */
  bar: TimelineBar
  /** When the run started, or null */
  start: number | null
}

/**
 * What the pointer is over, as a few lines.
 * @param props - See {@link BarTooltipProps}.
 * @param props.bar
 * @param props.start
 * @returns The lines
 */
export function BarTooltip({ bar, start }: BarTooltipProps) {
  const { task } = bar
  return (
    <>
      <p className="flex items-center gap-1.5 font-mono">
        <StateMark state={task.state} size={11} />
        {task.id}
      </p>
      <p className="opacity-80">
        {ENVIRONMENT_LABEL[task.environment]} · {task.weight} slot · {taskLabel(task)}
      </p>
      <p className="opacity-80">
        {!bar.open
          ? `${formatClock(bar.start)} → ${formatClock(bar.end)} · ${formatDuration(bar.end - bar.start)}`
          : task.state === 'unended'
            ? `started ${formatClock(bar.start)} · no end reported by ${formatClock(bar.end)}, the last its runner was heard of · at least ${formatDuration(bar.end - bar.start)}`
            : `started ${formatClock(bar.start)} · running for ${formatDuration(bar.end - bar.start)}`}
        {start === null ? '' : ` · from +${formatDuration(bar.start - start)}`}
      </p>
      {task.needs.length === 0 ? null : (
        <p className="opacity-80">after {task.needs.length === 1 ? task.needs[0] : `${task.needs.length} tasks`}</p>
      )}
      {task.detail === null ? null : <p className="opacity-80">{task.detail}</p>}
    </>
  )
}
