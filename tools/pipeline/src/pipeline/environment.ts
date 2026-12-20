/**
 * The run of one environment's chains in a workflow: every task that keeps an earlier outcome
 * gets its result before anything starts, the scheduler runs the rest, each task's log is
 * replayed as it ends, the results are rewritten as every task starts and ends, the tasks that
 * run long are named every few minutes, and the chains' check runs follow along.
 *
 * @module pipeline/environment
 */

import type { CiLog } from '@hyperfrontend/forge'
import type { ChainChecks } from './checks'
import type { RunOutcome } from './execute'
import type { LocalTask } from './local'
import type { Chain, Environment, Plan, PlanTask, RunIdentity, RunResults, RunningTask, TaskResult } from './model'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { round } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { promiseAll } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { clearInterval, setInterval } from '@hyperfrontend/immutable-api-utils/built-in-copy/timers'
import { formatDuration } from '@hyperfrontend/workspace/progress'
import { replayLines } from './execute'
import { scheduledNeeds } from './inherit'
import { inheritedResults, taskResult } from './report'
import { runSchedule } from './schedule'

/** How often a run names the tasks that have run long, and how long a task runs before it is one, in milliseconds. */
export const LONG_TASK_MS = 5 * 60 * 1000

/** What a run says of itself as it goes, for a service that keeps the run's state. */
export interface RunReport {
  /** The leg started: the results before any task ran, which carry its start. */
  legStarted(results: RunResults): void
  /** A task started. */
  taskStarted(id: string, startedAt: number): void
  /** A task ended, was inherited, skipped or cancelled: its entry of the results file. */
  taskEnded(result: TaskResult): void
}

/** What the run of an environment needs. */
export interface EnvironmentRunOptions {
  /** The plan, marked or not. */
  readonly plan: Plan
  /** Which environment's chains run. */
  readonly environment: Environment
  /** How many tasks run at once, light and heavy together. */
  readonly parallel: number
  /** How many of the tasks running at once may be heavy. */
  readonly heavy: number
  /** Runs one task. */
  readonly run: (task: LocalTask) => Promise<RunOutcome>
  /** Reads a log file by its workspace-relative path. */
  readonly readLog: (path: string) => string
  /** The check-run hooks, or null when the run keeps none. */
  readonly checks: ChainChecks | null
  /** Writes a line of the job's log. */
  readonly say: (line: string) => void
  /** Writes the results file: before anything runs when tasks inherit, and as every task starts and ends. */
  readonly write: (results: RunResults) => void
  /** How the CI host marks a log, which folds each task's output and lists a failure apart; null off a host. */
  readonly log: CiLog | null
  /** The workflow run the results are written by, or null. */
  readonly identity: RunIdentity | null
  /** The address of the page of the job the results are written by, or null where the CI host handed none; null when left out. */
  readonly jobUrl?: string | null
  /** The Node.js release the tasks run on, as `process.version` names it. */
  readonly node: string
  /** The clock. */
  readonly now: () => number
  /** Cancels what has not started. */
  readonly signal?: AbortSignal
  /** Where the run says what it does as it goes; nothing is said when left out. */
  readonly report?: RunReport
  /** How often the tasks that have run long are named, and how long a task runs before it is one, in milliseconds; `LONG_TASK_MS` unless named. */
  readonly longTaskMs?: number
}

/**
 * Runs the chains a plan holds for one environment.
 *
 * @param options - The plan, the environment, the budgets, the runner, the check runs and where the log and the results go
 * @returns The results of the run: every task of the environment in chain order, the inherited ones as successes that did not run
 */
export async function runEnvironmentPlan(options: EnvironmentRunOptions): Promise<RunResults> {
  const { plan, environment, checks, say, readLog, now } = options
  const chains = plan.chains.filter((chain) => chain.environment === environment)
  const tasks: LocalTask[] = chains.flatMap((chain) => chain.tasks.map((task) => ({ ...task, order: chain.order })))
  const chainOf = createMap<string, Chain>(chains.flatMap((chain) => chain.tasks.map((task) => [task.id, chain] as const)))
  const inherited = inheritedResults(tasks)
  // why: an inherited task has its result before anything runs, so a chain counts it among its ended tasks from the start
  const settled = createMap<string, TaskResult>(inherited.map((result) => [result.id, result]))
  const running = createMap<string, RunningTask>()
  const startedChains = createSet<string>()
  const hooks: Promise<void>[] = []
  const open = (chain: Chain): void => {
    if (checks === null || startedChains.has(chain.project)) return
    startedChains.add(chain.project)
    hooks.push(checks.onStart(chain))
  }
  const endedOf = (members: readonly PlanTask[]): TaskResult[] =>
    members.filter((member) => settled.has(member.id)).map((member) => settled.get(member.id) as TaskResult)
  const startedAt = now()
  const snapshot = (complete: boolean): RunResults => {
    const endedAt = now()
    return {
      environment,
      base: plan.base,
      head: plan.head,
      mode: plan.mode,
      startedAt,
      endedAt,
      durationMs: endedAt - startedAt,
      complete,
      tasks: endedOf(tasks),
      running: [...running.values()],
      tested: plan.tested,
      run: options.identity,
      jobUrl: options.jobUrl ?? null,
      node: options.node,
    }
  }
  options.report?.legStarted(snapshot(false))
  for (const result of inherited) options.report?.taskEnded(result)
  if (inherited.length > 0) {
    // why: written before anything runs, so a run cancelled early still hands its inherited outcomes on to the next
    options.write(snapshot(false))
    for (const chain of checks === null ? [] : chains) {
      if (chain.tasks.every((task) => task.inherited !== undefined)) hooks.push(checks.onInherited(chain, endedOf(chain.tasks)))
    }
  }
  const longTaskMs = options.longTaskMs ?? LONG_TASK_MS
  // why: a task that hangs prints nothing, so the job's log names what has run long while it waits
  const beat = setInterval(() => {
    const at = now()
    const long = [...running.values()].filter((task) => at - task.startedAt >= longTaskMs)
    if (long.length > 0) say(`still running: ${long.map((task) => `${task.id} (${formatDuration(at - task.startedAt)})`).join(', ')}`)
  }, longTaskMs)
  await runSchedule({
    tasks: scheduledNeeds(tasks),
    parallel: options.parallel,
    heavy: options.heavy,
    run: options.run,
    signal: options.signal,
    now,
    onStart: (task) => {
      const { id, project, target, reasons } = task
      const at = now()
      running.set(id, { id, project, target, environment, reasons, startedAt: at })
      options.report?.taskStarted(id, at)
      say(`▶ ${id}`)
      // why: a job killed outright says nothing more, so the file names each task from its start for the step that settles the job
      options.write(snapshot(false))
      open(chainOf.get(id) as Chain)
    },
    onEnd: (task, result) => {
      const finished = taskResult(task, result, readLog)
      settled.set(task.id, finished)
      running.delete(task.id)
      options.report?.taskEnded(finished)
      const heading = `${task.id} (${result.outcome}${result.detail === null ? '' : `, ${result.detail}`}, ${round(result.durationMs / 1000)}s)`
      for (const line of replayLines(heading, result.log === null ? '' : readLog(result.log), options.log)) say(line)
      const annotate = options.log?.annotation ?? null
      // why: the replayed log is folded among hundreds of others, so a failure also raises an annotation the run page lists with its excerpt
      if (annotate !== null && finished.excerpt !== undefined) say(annotate('error', finished.excerpt, `${task.id} failed`))
      // why: the file is rewritten after every task, so a job killed by its time limit still leaves what had ended and what was running
      options.write(snapshot(false))
      if (checks === null) return
      const chain = chainOf.get(task.id) as Chain
      // why: a chain whose tasks all end unstarted (skipped or cancelled) never saw onStart, and every planned chain ends with a concluded check run
      open(chain)
      const members = endedOf(chain.tasks)
      hooks.push(members.length === chain.tasks.length ? checks.onEnd(chain, members) : checks.onTask(chain, members))
    },
  }).finally(() => clearInterval(beat))
  await promiseAll(hooks)
  return snapshot(true)
}
