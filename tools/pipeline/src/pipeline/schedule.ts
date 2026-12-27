/**
 * The scheduler: runs a task the moment every task it needs has succeeded and a slot is free,
 * serves the ready tasks by their chain's rank, the heavy ones first, skips the dependents of a
 * failure naming what started it, keeps everything independent running, and records when each
 * task started and ended. The slots are one budget: so many tasks at once, whatever their
 * weight, and so many heavy ones among them. A heavy task takes a slot a light one would
 * otherwise use, so the tasks running at once never outnumber the processors the budget stands
 * for, and a task that measures time is not run beside more work than the machine can carry.
 *
 * @module pipeline/schedule
 */

import type { CoverageTotals } from '@hyperfrontend/forge/runs'
import type { NearLimit } from '@hyperfrontend/testing/runner'
import type { RunOutcome } from './execute'
import type { Outcome as OutcomeKind, PortableOutputs, Weight } from './model'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { createError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { promiseRace } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { compareText } from '@hyperfrontend/workspace/graph'
import { Outcome, PipelineRule, Weight as Weights } from './model'

/** What the scheduler reads off a task. */
export interface ScheduleTask {
  /** The id. */
  readonly id: string
  /** The ids that must succeed first. */
  readonly needs: readonly string[]
  /** The slot the task occupies. */
  readonly weight: Weight
  /** The rank the task is served in among the ready; lower first. */
  readonly order: number
}

/** What one task ended as, with its timing. */
export interface ScheduleResult {
  /** The id. */
  readonly id: string
  /** What happened. */
  readonly outcome: OutcomeKind
  /** The exit code, or null. */
  readonly exitCode: number | null
  /** Why the task was skipped or cancelled, or what kept it from an exit, or null. */
  readonly detail: string | null
  /** When the task started, or null when it did not. */
  readonly startedAt: number | null
  /** When the task ended, or null when it did not start. */
  readonly endedAt: number | null
  /** How long the task ran. */
  readonly durationMs: number
  /** The log file, or null. */
  readonly log: string | null
  /** What a test task that succeeded measured of its project; absent for any other task. */
  readonly coverage?: CoverageTotals
  /** The tests and spec files a test task that succeeded passed close to their time limit; absent when there are none. */
  readonly nearLimit?: readonly NearLimit[]
  /** What a task that succeeded built that must be the same bytes on every platform; absent when it recorded nothing. */
  readonly portable?: PortableOutputs
}

/** What a schedule needs. */
export interface ScheduleOptions<Task extends ScheduleTask> {
  /** The tasks of one environment. */
  readonly tasks: readonly Task[]
  /** How many tasks run at once, light and heavy together. */
  readonly parallel: number
  /** How many of the tasks running at once may be heavy. */
  readonly heavy: number
  /** Runs one task; a throw or a rejection ends the task as a failure naming the error. */
  readonly run: (task: Task) => Promise<RunOutcome>
  /** Cancels what has not started. */
  readonly signal?: AbortSignal
  /** The clock. */
  readonly now?: () => number
  /** Called as a task starts. */
  readonly onStart?: (task: Task) => void
  /** Called as a task ends, is skipped or is cancelled. */
  readonly onEnd?: (task: Task, result: ScheduleResult) => void
}

/**
 * Checks that every need names a task of the schedule, that no task needs itself through others,
 * and that each budget admits at least one task.
 *
 * @param options - The tasks and the budgets
 * @throws {Error} Naming the first unknown need, the cycle, or the empty budget
 */
export function validateSchedule<Task extends ScheduleTask>(options: ScheduleOptions<Task>): void {
  if (options.parallel < 1 || options.heavy < 1) throw createError('the schedule needs room for at least one task, and for one heavy task')
  const ids = createSet(options.tasks.map((task) => task.id))
  for (const task of options.tasks) {
    for (const need of task.needs) if (!ids.has(need)) throw createError(`${task.id} needs ${need}, which is not in the schedule`)
  }
  const byId = createMap(options.tasks.map((task) => [task.id, task] as const))
  const done = createSet<string>()
  const visit = (id: string, trail: readonly string[]): void => {
    if (done.has(id)) return
    if (trail.includes(id)) throw createError(`the schedule has a cycle: ${[...trail.slice(trail.indexOf(id)), id].join(' → ')}`)
    for (const need of (byId.get(id) as Task).needs) visit(need, [...trail, id])
    done.add(id)
  }
  for (const task of options.tasks) visit(task.id, [])
}

/** What first kept a task from succeeding: the task itself when it ran or was held at run time, else the task at the root of the prerequisites that held it. */
interface Cause {
  /** The task at the root. */
  readonly id: string
  /** What its result says of it: its detail, or its outcome when it carries none. */
  readonly why: string
}

/**
 * Why a task is skipped behind a prerequisite, naming the prerequisite and, when that is not where the trouble started or says more
 * than that it failed, the task at the root with what its result says.
 *
 * @param failed - The prerequisite that did not succeed
 * @param root - What first kept that prerequisite from succeeding
 * @returns The detail
 */
function behind(failed: string, root: Cause): string {
  const head = `${PipelineRule.PrerequisiteFailed}: ${failed}`
  if (root.id !== failed) return `${head}, behind ${root.id} (${root.why})`
  return root.why === Outcome.Failure ? head : `${head} (${root.why})`
}

/**
 * A result for a task that never ran.
 *
 * @param id - The task id
 * @param outcome - Skipped or cancelled
 * @param detail - Why
 * @returns The result
 */
function unrun(id: string, outcome: OutcomeKind, detail: string): ScheduleResult {
  return { id, outcome, exitCode: null, detail, startedAt: null, endedAt: null, durationMs: 0, log: null }
}

/**
 * Runs one task, turning a runner that throws or rejects into a failed task.
 *
 * @param run - The runner the schedule was given
 * @param task - The task to run
 * @returns What the task ended as
 */
async function attempt<Task>(run: (task: Task) => Promise<RunOutcome>, task: Task): Promise<RunOutcome> {
  try {
    return await run(task)
  } catch (error) {
    return { outcome: Outcome.Failure, exitCode: null, log: null, detail: String(error) }
  }
}

/**
 * Orders two ready tasks by weight alone.
 *
 * @param left - One task
 * @param right - Another
 * @returns Negative when only the first is heavy, positive when only the second is, zero when they weigh the same
 */
function heavyFirst(left: ScheduleTask, right: ScheduleTask): number {
  return Number(right.weight === Weights.Heavy) - Number(left.weight === Weights.Heavy)
}

/**
 * Runs a schedule to completion, giving every task a result whatever order the tasks are listed
 * in; a runner that throws or rejects fails its task, not the schedule.
 *
 * @param options - The tasks, the budgets, the runner and the hooks
 * @returns Every task's result, by id
 */
export async function runSchedule<Task extends ScheduleTask>(options: ScheduleOptions<Task>): Promise<Map<string, ScheduleResult>> {
  validateSchedule(options)
  const now = options.now ?? dateNow
  const results = createMap<string, ScheduleResult>()
  const pending = createMap(options.tasks.map((task) => [task.id, task] as const))
  const running = createMap<string, Promise<void>>()
  const slots = { [Weights.Light]: 0, [Weights.Heavy]: 0 }
  const causes = createMap<string, Cause>()
  const finish = (task: Task, result: ScheduleResult, root?: Cause): void => {
    results.set(task.id, result)
    if (result.outcome !== Outcome.Success) causes.set(task.id, root ?? { id: task.id, why: result.detail ?? result.outcome })
    options.onEnd?.(task, result)
  }
  const start = (task: Task): void => {
    pending.delete(task.id)
    slots[task.weight] += 1
    const startedAt = now()
    options.onStart?.(task)
    running.set(
      task.id,
      attempt(options.run, task).then((outcome) => {
        slots[task.weight] -= 1
        running.delete(task.id)
        const endedAt = now()
        const result: ScheduleResult = {
          id: task.id,
          outcome: outcome.outcome,
          exitCode: outcome.exitCode,
          detail: outcome.detail,
          startedAt,
          endedAt,
          durationMs: endedAt - startedAt,
          log: outcome.log,
        }
        finish(task, {
          ...result,
          ...(outcome.coverage === undefined ? {} : { coverage: outcome.coverage }),
          ...(outcome.nearLimit === undefined ? {} : { nearLimit: outcome.nearLimit }),
          ...(outcome.portable === undefined ? {} : { portable: outcome.portable }),
        })
      })
    )
  }
  while (pending.size > 0 || running.size > 0) {
    // why: a dependent can be listed before the prerequisite it waits on, so the pass repeats until it skips nothing
    for (let settled = false; !settled; ) {
      settled = true
      for (const task of [...pending.values()]) {
        if (options.signal?.aborted === true) {
          pending.delete(task.id)
          finish(task, unrun(task.id, Outcome.Cancelled, `${PipelineRule.Cancelled}: the run was interrupted before the task started`))
          continue
        }
        const failed = task.needs.find((need) => results.has(need) && results.get(need)?.outcome !== Outcome.Success)
        if (failed !== undefined) {
          pending.delete(task.id)
          // why: a skip names what started it, so a reader of one task's result need not walk the chain of skips back to the failure
          const root = causes.get(failed) as Cause
          finish(task, unrun(task.id, Outcome.Skipped, behind(failed, root)), root)
          settled = false
        }
      }
    }
    const ready = [...pending.values()]
      .filter((task) => task.needs.every((need) => results.get(need)?.outcome === Outcome.Success))
      .sort((left, right) => heavyFirst(left, right) || left.order - right.order || compareText(left.id, right.id))
    for (const task of ready) {
      // why: the heavy tasks are the longest, and what follows them waits for them, so they get a free slot before any light task does
      const room = slots[Weights.Light] + slots[Weights.Heavy] < options.parallel
      if (room && (task.weight === Weights.Light || slots[Weights.Heavy] < options.heavy)) start(task)
    }
    if (running.size === 0) break
    await promiseRace([...running.values()])
  }
  return results
}
