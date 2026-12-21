'use client'

import type { HistoryState, RunEstimate } from '@/lib/ci/estimate'
import type { Execution, ExecutionChain, ExecutionTask } from '@/lib/ci/execution'
import { formatClock, formatDuration } from '@/lib/ci/pipeline-view'
import { CATEGORY_LABEL, ENVIRONMENT_LABEL, categoryOf, taskLabel } from '@/lib/ci/vocabulary'
import { ExternalLink, OsIcon, StateMark, TargetIcon } from './marks'
import { nearLimitLine } from './near-limit'
import { TaskEstimateRows } from './task-estimate'

/** A task named by its id and environment, which together are unique in a run. */
export interface TaskRef {
  /** The task id */
  id: string
  /** The environment */
  environment: ExecutionTask['environment']
}

/** A task with its chain. */
export interface FoundTask {
  /** The task */
  task: ExecutionTask
  /** Its chain */
  chain: ExecutionChain
}

/**
 * What is known of a task that started and reported no end: when its runner last reported, and how long it had run by then.
 * @param task - The task, which has a start and no end
 * @param execution - The execution, whose lanes say when each runner ended
 * @returns `, and reported no end: its runner's last report came at 11:11:56, 1h 25m after it started`
 */
function unendedSince(task: ExecutionTask, execution: Execution): string {
  const last = execution.lanes.find((lane) => lane.environment === task.environment)?.endedAt ?? null
  if (task.startedAt === null || last === null || last < task.startedAt) return ', and reported no end before its runner was over'
  return `, and reported no end: the last report of its runner came at ${formatClock(last)}, ${formatDuration(last - task.startedAt)} after it started`
}

/**
 * The task and chain a reference names.
 * @param execution - The execution
 * @param ref - The reference, or null
 * @returns The task and its chain, or null
 */
export function findTask(execution: Execution, ref: TaskRef | null): FoundTask | null {
  if (ref === null) return null
  for (const chain of execution.chains) {
    if (chain.environment !== ref.environment) continue
    const task = chain.tasks.find((candidate) => candidate.id === ref.id)
    if (task !== undefined) return { task, chain }
  }
  return null
}

/** Props for {@link TaskDetail}. */
export interface TaskDetailProps {
  /** The execution */
  execution: Execution
  /** The selected task, or null */
  selected: TaskRef | null
  /** Selects a task, or none */
  onSelect: (ref: TaskRef | null) => void
  /** The run's estimate */
  estimate: RunEstimate
  /** Where the history behind the estimate stands */
  history: HistoryState
  /** The current time */
  now: number
}

/**
 * Everything known about the selected task: what it is, where it stands, when it ran, how long
 * it usually takes and, while it has not ended, when it is expected to, what it needed first,
 * why it was in the plan, the tests of a test task that passed close to their time limit, and its
 * chain's own page where one is known.
 * @param props - See {@link TaskDetailProps}.
 * @param props.execution
 * @param props.selected
 * @param props.onSelect
 * @param props.estimate
 * @param props.history
 * @param props.now
 * @returns The panel, or a hint when nothing is selected
 */
export function TaskDetail({ execution, selected, onSelect, estimate, history, now }: TaskDetailProps) {
  const found = findTask(execution, selected)
  if (found === null) {
    return (
      <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">Select a task on the timeline or in a project to read its details.</p>
    )
  }
  const { task, chain } = found
  const category = categoryOf(task.target)
  return (
    <section
      aria-label={`Task ${task.id}`}
      className="mt-3 rounded-lg border border-slate-200 bg-white p-3 text-sm dark:border-slate-700 dark:bg-slate-900"
    >
      {/* why: the name and the words after it are set in different fonts and sizes, so they share a baseline, and each mark stands a fixed step under it, centred on the capitals whatever the fonts */}
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <StateMark state={task.state} of={task.id} size={16} className="relative top-[3px]" />
        <span className="font-mono font-semibold text-slate-900 dark:text-white">{task.id}</span>
        <span className="inline-flex items-baseline gap-1 text-xs text-slate-600 dark:text-slate-400">
          <TargetIcon category={category} className="relative top-[3px] h-3.5 w-3.5" />
          {CATEGORY_LABEL[category]}
        </span>
        <span className="inline-flex items-baseline text-xs text-slate-600 dark:text-slate-400">
          <OsIcon environment={task.environment} className="h-3 w-3" named />
        </span>
        <button
          type="button"
          onClick={() => onSelect(null)}
          className="ml-auto text-xs text-slate-500 hover:text-slate-900 dark:hover:text-white"
          aria-label="Close the task details"
        >
          ✕
        </button>
      </div>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs text-slate-700 dark:text-slate-300">
        <dt className="text-slate-500 dark:text-slate-400">State</dt>
        <dd>
          {taskLabel(task)}
          {task.exitCode !== null && task.exitCode !== 0 ? ` (exit code ${task.exitCode})` : ''}
          {task.detail === null ? '' : ` · ${task.detail}`}
        </dd>
        {task.startedAt !== null ? (
          <>
            <dt className="text-slate-500 dark:text-slate-400">{task.endedAt === null ? 'Started' : 'Ran'}</dt>
            <dd>
              {formatClock(task.startedAt)}
              {task.endedAt === null ? '' : ` → ${formatClock(task.endedAt)}`}
              {task.durationMs === null ? '' : `, ${formatDuration(task.durationMs)}`}
              {task.state === 'unended' ? unendedSince(task, execution) : ''}
              {execution.clock.start === null
                ? ''
                : task.startedAt < execution.clock.start
                  ? ' · ran in an earlier attempt, and was carried over'
                  : ` · started ${formatDuration(task.startedAt - execution.clock.start)} into the ${execution.run.attempt > 1 ? 'attempt' : 'run'}`}
              {task.target === 'publish' ? ' · a publish waits here for the Windows and macOS jobs before it runs' : ''}
            </dd>
          </>
        ) : null}
        <TaskEstimateRows task={task} estimate={estimate} history={history} now={now} />
        <dt className="text-slate-500 dark:text-slate-400">Slot</dt>
        <dd>{task.weight === 'heavy' ? 'heavy: one of the two build slots' : 'light: one of the CPU-count slots'}</dd>
        <dt className="text-slate-500 dark:text-slate-400">After</dt>
        <dd>
          {task.needs.length === 0 ? (
            'nothing: it may start at once'
          ) : (
            <ul className="flex flex-wrap gap-1">
              {task.needs.map((need) => {
                const needed = findTask(execution, { id: need, environment: task.environment })
                return (
                  <li key={need}>
                    <button
                      type="button"
                      onClick={() => onSelect({ id: need, environment: task.environment })}
                      className="inline-flex items-center gap-1 rounded border border-slate-200 px-1.5 py-0.5 font-mono hover:border-slate-400 dark:border-slate-700 dark:hover:border-slate-500"
                    >
                      {needed === null ? null : <StateMark state={needed.task.state} size={11} />}
                      {need}
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </dd>
        {task.reasons.length > 0 ? (
          <>
            <dt className="text-slate-500 dark:text-slate-400">Why</dt>
            <dd>
              <ul className="space-y-0.5">
                {task.reasons.map((reason, index) => (
                  <li key={index}>
                    <span className="font-mono text-slate-500 dark:text-slate-400">{reason.rule}</span> {reason.message}
                    {reason.file === null ? '' : <span className="font-mono"> ({reason.file})</span>}
                  </li>
                ))}
                {task.reasonsOmitted === 0 ? null : (
                  <li className="text-slate-500 dark:text-slate-400">+{task.reasonsOmitted} more in the run&apos;s plan artifact</li>
                )}
              </ul>
            </dd>
          </>
        ) : null}
        {task.nearLimit === undefined || task.nearLimit.length === 0 ? null : (
          <>
            <dt className="text-slate-500 dark:text-slate-400">Near limit</dt>
            <dd>
              <ul className="space-y-0.5" aria-label="Tests that passed close to their time limit">
                {task.nearLimit.map((entry, index) => (
                  <li key={index} className="font-mono break-all">
                    {nearLimitLine(entry)}
                  </li>
                ))}
              </ul>
            </dd>
          </>
        )}
        {chain.url === null ? null : (
          <>
            <dt className="text-slate-500 dark:text-slate-400">Check run</dt>
            <dd>
              <ExternalLink href={chain.url}>
                {chain.project} on {ENVIRONMENT_LABEL[chain.environment]}
              </ExternalLink>
            </dd>
          </>
        )}
      </dl>
    </section>
  )
}
