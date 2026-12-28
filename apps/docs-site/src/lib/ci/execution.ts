import type { Environment, Outcome, PlanReason, RunOutcome, Weight } from './model'
import { max, min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'

/** The environments, in the order the page lists them. */
export const ENVIRONMENTS: readonly Environment[] = ['linux', 'windows', 'macos']

/**
 * Where a task stands: one of the four outcomes once it ended, `queued` before its runner started,
 * `blocked` while a prerequisite has not succeeded, `ready` while it runs or waits for a slot,
 * `unended` when it started and its runner was over before it reported an end, and `unknown` when
 * its runner was over before it started.
 */
export type TaskState = Outcome | 'queued' | 'blocked' | 'ready' | 'unended' | 'unknown'

/** One task of an execution. */
export interface ExecutionTask {
  /** `<project>:<target>` */
  id: string
  /** The chain's project */
  project: string
  /** The target */
  target: string
  /** Where the task runs */
  environment: Environment
  /** The slot it occupies */
  weight: Weight
  /** The tasks of the same environment that must succeed first */
  needs: readonly string[]
  /** Where the task stands */
  state: TaskState
  /** The exit code, or null */
  exitCode: number | null
  /** Why it was skipped or cancelled, or null */
  detail: string | null
  /** When it started, epoch milliseconds, or null */
  startedAt: number | null
  /** When it ended, epoch milliseconds, or null */
  endedAt: number | null
  /** How long it ran, or null when it has not both started and ended */
  durationMs: number | null
  /** Why the task is in the plan: the first few the plan gave */
  reasons: readonly PlanReason[]
  /** How many more reasons the plan gave than are kept */
  reasonsOmitted: number
  /** The tests that passed close to their time limit, the highest share first; absent where the run wrote none */
  nearLimit?: readonly NearLimit[]
}

/** A test that passed close to its time limit. */
export interface NearLimit {
  /** The spec file, or null where the runner named none */
  file: string | null
  /** The test's name, or null for the file as a whole */
  test: string | null
  /** How long it took, in milliseconds */
  durationMs: number
  /** The limit it ran under, in milliseconds */
  limitMs: number
}

/** Where a chain stands: `queued` before its first task starts, `running` until every task ended, then its conclusion; `incomplete` when its runner was over before every task ended. */
export type ChainStatus = 'queued' | 'running' | 'success' | 'failure' | 'cancelled' | 'incomplete'

/** One project on one environment. */
export interface ExecutionChain {
  /** The project */
  project: string
  /** Where the chain runs */
  environment: Environment
  /** The rank the scheduler serves it in */
  order: number
  /** Its tasks, prerequisites first */
  tasks: readonly ExecutionTask[]
  /** Where the chain stands */
  status: ChainStatus
  /** When its first task started, or null */
  startedAt: number | null
  /** When its last task ended, or null */
  endedAt: number | null
  /** The chain's own page on the CI host, or null when none is known */
  url: string | null
}

/** Where a job of the run stands. */
export type JobStatus = 'queued' | 'running' | 'completed'

/** One environment's job. */
export interface ExecutionLane {
  /** The environment */
  environment: Environment
  /** Where the job stands */
  status: JobStatus
  /** Its conclusion once completed, or null */
  conclusion: string | null
  /** When it started, or null */
  startedAt: number | null
  /** When it ended, or null */
  endedAt: number | null
  /** The job's page, or null */
  url: string | null
  /** Whether its results reached the end; false for a runner that was stopped before it finished */
  complete: boolean
  /** Whether the attempt shown carried the job over from an earlier attempt instead of executing it; its times are then that attempt's */
  carried: boolean
  /** The attempt that executed a carried job, or null when it is this one or cannot be told */
  ranIn: number | null
}

/** A job of the run other than the environments: the plan, the status and the release jobs. */
export interface ExecutionStage {
  /** The job's name */
  name: string
  /** Where it stands */
  status: JobStatus
  /** Its conclusion once completed, or null */
  conclusion: string | null
  /** When it started, or null */
  startedAt: number | null
  /** When it ended, or null */
  endedAt: number | null
  /** Its page, or null */
  url: string | null
  /** Whether the attempt shown carried the job over from an earlier attempt */
  carried: boolean
}

/** Where the run stands. */
export type ExecutionStatus = 'queued' | 'in_progress' | 'completed'

/** Which workflow a run is of: the one of the main branch, or the one of a pull request. */
export type Workflow = 'ci' | 'pr'

/** The plan without its tasks. */
export interface ExecutionPlan {
  /** Whether the plan was selected or runs everything */
  mode: 'affected' | 'all'
  /** Whether the plan publishes */
  main: boolean
  /** The base revision, or `all` */
  base: string
  /** The head revision, or null */
  head: string | null
  /** The environments with chains */
  environments: readonly Environment[]
  /** How many tasks the selection skipped with a reason */
  skipped: number
}

/** Which run an execution is of. */
export interface ExecutionRun {
  /** The run id */
  id: number
  /** The run number */
  number: number
  /** The attempt the execution is of */
  attempt: number
  /** The commit */
  sha: string
  /** The branch, or null for a detached commit */
  branch: string | null
  /** The event that started it */
  event: string
  /** The run's page */
  url: string
  /** Which workflow */
  workflow: Workflow
}

/** The clock of the attempt shown: when it started and when the last job it executed ended, or now while it runs. A job carried over from an earlier attempt is not on it. */
export interface ExecutionClock {
  /** Epoch milliseconds, or null when nothing has started */
  start: number | null
  /** Epoch milliseconds, or null when nothing has started */
  end: number | null
}

/** One execution of the pipeline: one attempt of a run as the run-state service holds it. */
export interface Execution {
  /** Which run */
  run: ExecutionRun
  /** Where the run stands */
  status: ExecutionStatus
  /** What the run ended as, or null while it runs */
  outcome: RunOutcome | null
  /** The conclusion in the run's own word, or null */
  conclusion: string | null
  /** Whether the attempt went silent without an end, and the service gave up waiting for one */
  abandoned: boolean
  /** The plan, or null while the attempt has written none or it could not be read */
  plan: ExecutionPlan | null
  /** The chains, in scheduling order */
  chains: readonly ExecutionChain[]
  /** The environments' jobs, in the order the page lists them */
  lanes: readonly ExecutionLane[]
  /** The other jobs, in start order */
  stages: readonly ExecutionStage[]
  /** The run's clock */
  clock: ExecutionClock
  /** When the page read the execution from the service */
  readAt: number
  /** When the run last reported anything to the service, on the service's clock */
  updatedAt: number
}

/** A job the run waits to hear from: planned, and silent while the run goes on. */
export interface AwaitedLane {
  /** The environment */
  environment: Environment
  /** Since when its report could have come: when the first job of the attempt reported, or when the run last reported where none has */
  since: number
}

/**
 * The jobs a run under way has not heard from.
 *
 * A job reports from the step that runs its tasks. Before that it waits for a runner, checks out
 * and installs, and the run state holds none of it, so all that can be said of such a job is that
 * it is awaited, and since when.
 *
 * @param execution - One attempt of a run, as the page holds it
 * @returns Each job that was planned and has not reported, with the moment it has been awaited since; none once the run is over
 *
 * @example
 * ```ts
 * awaitedLanes(execution) // => [{ environment: 'linux', since: 1798483321316 }]
 * ```
 */
export function awaitedLanes(execution: Execution): AwaitedLane[] {
  if (execution.status !== 'in_progress' || execution.abandoned) return []
  const starts = execution.lanes.flatMap((lane) => (lane.carried || lane.startedAt === null ? [] : [lane.startedAt]))
  // why: the jobs are released together, so the first to report dates the others; before any has, the run's last report is its plan
  const since = starts.length === 0 ? execution.updatedAt : min(...starts)
  return execution.lanes
    .filter((lane) => lane.status === 'queued' && !lane.carried)
    .map((lane) => ({ environment: lane.environment, since }))
}

/**
 * The branch of a ref.
 *
 * @param ref - `refs/heads/<branch>` or anything else
 * @returns The branch, or null
 */
export function branchOf(ref: string): string | null {
  return ref.startsWith('refs/heads/') ? ref.slice('refs/heads/'.length) : null
}

/**
 * The conclusion of a set of ended tasks: failure when any failed or was skipped behind a failure,
 * cancelled when any was cancelled, else success.
 *
 * @param states - The states of the tasks
 * @returns The conclusion the tasks add up to
 */
export function conclusionOf(states: readonly TaskState[]): 'success' | 'failure' | 'cancelled' {
  if (states.some((state) => state === 'failure' || state === 'skipped')) return 'failure'
  if (states.some((state) => state === 'cancelled')) return 'cancelled'
  return 'success'
}

/**
 * The earliest and latest of some times.
 *
 * @param starts - Start times, null ones ignored
 * @param ends - End times, null ones ignored
 * @returns The earliest start and the latest end, each null when none is known
 */
export function spanOf(starts: readonly (number | null)[], ends: readonly (number | null)[]): ExecutionClock {
  const known = (times: readonly (number | null)[]): number[] => times.filter((time): time is number => time !== null)
  const startTimes = known(starts)
  const endTimes = known(ends)
  return {
    start: startTimes.length === 0 ? null : min(...startTimes),
    end: endTimes.length === 0 ? null : max(...endTimes),
  }
}

/** How many tasks stand each way. */
export type StateCounts = Record<TaskState, number>

/**
 * How many tasks stand each way.
 *
 * @param tasks - Any tasks
 * @returns A count per state, zero for the states none is in
 */
export function countStates(tasks: readonly ExecutionTask[]): StateCounts {
  const counts: StateCounts = { success: 0, failure: 0, skipped: 0, cancelled: 0, queued: 0, blocked: 0, ready: 0, unended: 0, unknown: 0 }
  for (const task of tasks) counts[task.state] += 1
  return counts
}

/**
 * Every task of an execution, in chain order.
 *
 * @param execution - The execution whose tasks are listed
 * @returns The tasks of every chain, flattened
 */
export function allTasks(execution: Execution): ExecutionTask[] {
  return execution.chains.flatMap((chain) => [...chain.tasks])
}
