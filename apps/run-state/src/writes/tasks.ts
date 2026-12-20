import type { EndedTaskReport, RunPlan, TaskReport, TaskReports } from '@hyperfrontend/forge/runs'
import type { StoredAttempt, StoredLeg, StoredTask, StoredTasks, Tally } from '../state/documents'
import type { WriteCall, WriteOutcome } from './support'
import { canonicalJson } from '@hyperfrontend/forge/runs'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { max } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { isStoreError } from '@hyperfrontend/server/store'
import { own } from '../state/derive'
import { taskReportOf } from '../wire/contract-members'
import { failEveryProject, failProjects, writeCoverage } from './status'
import { attemptId, checkBody, contradicted, judge, refused, taken } from './support'

/** What one write of task reports made of a leg's tasks. */
interface Applied {
  /** The leg's tasks after the write. */
  readonly tasks: readonly StoredTask[]
  /** Whether a report was stored. */
  readonly applied: boolean
  /** The tasks an end contradicted, each as `task:<id>`. */
  readonly conflicts: readonly string[]
  /** The first report that would have changed, or that contradicted, a leg or an attempt that had ended; null where none did. */
  readonly late: TaskReport | null
  /** The ids of the tasks whose end, other than a success, this write stored. */
  readonly failed: readonly string[]
  /** The ends this write stored that succeeded, ran here and carry coverage. */
  readonly covered: readonly EndedTaskReport[]
}

/**
 * Counts what the ended tasks of a leg come to.
 *
 * @param tasks - The leg's tasks as stored.
 * @returns How many ended, and whether any failed or was skipped, was cancelled, or was contradicted.
 *
 * @example A leg with one failure among its ended tasks
 * ```typescript
 * declare const tasks: readonly StoredTask[]
 *
 * tallyOf(tasks) // => { ended: 3, failure: true, cancelled: false, conflict: false }
 * ```
 */
export function tallyOf(tasks: readonly StoredTask[]): Tally {
  const ended = tasks.flatMap(({ report }) => (report.state === 'ended' ? [report.outcome] : []))
  return {
    ended: ended.length,
    failure: ended.includes('failure') || ended.includes('skipped'),
    cancelled: ended.includes('cancelled'),
    conflict: tasks.some(({ conflict }) => conflict),
  }
}

// note: The members an end may bring that a service of an older contract stored it without.
const MEASURES = ['coverage', 'nearLimit'] as const

/**
 * Tells whether a report only adds what a task measured to an end that lacks it: its coverage, the tests that passed close to their limit, or
 * both, each where the stored end has none, and every other member equal. Such a report fills the end in rather than contradicting it, before
 * the leg ends or after: a writer reports an end at once and again when the run closes, and a service that was replaced between the two may
 * have stored the first without the members its writer sent.
 *
 * @param held - The task's report as stored.
 * @param report - The report that arrived.
 * @returns `true` for an end that differs from the stored end only by carrying measures it lacks.
 *
 * @example
 * ```typescript
 * fillsMeasures(ended, { ...ended, coverage }) // => true, where `ended` has no coverage
 * fillsMeasures(ended, { ...ended, coverage, nearLimit }) // => true, where `ended` has neither
 * fillsMeasures(ended, { ...ended, outcome: 'failure', coverage }) // => false
 * ```
 */
export function fillsMeasures(held: TaskReport, report: TaskReport): boolean {
  if (held.state !== 'ended' || report.state !== 'ended') {
    return false
  }
  const filled = MEASURES.filter((member) => !(member in held) && report[member] !== undefined && report[member] !== null)
  // how: a member that is undefined is left out of the canonical text, as an absent one is
  return (
    filled.length > 0 && canonicalJson(held) === canonicalJson({ ...report, ...fromEntries(filled.map((member) => [member, undefined])) })
  )
}

/**
 * Applies each report of a write to a leg's tasks, by itself, under the rule that a task holds one end.
 *
 * @param held - The leg's tasks as stored.
 * @param reports - The reports, with the members the contract names alone.
 * @param closed - Whether the leg or its attempt has ended, so that a report that would change anything is kept out and named as late.
 * @param keep - Whether the first report that contradicts a task is stored beside its mark.
 * @returns The tasks after the write and what it did.
 */
function apply(held: readonly StoredTask[], reports: readonly TaskReport[], closed: boolean, keep: boolean): Applied {
  const tasks = [...held]
  const at = createMap(tasks.map(({ report }, index) => [report.id, index]))
  const conflicts: string[] = []
  const failed: string[] = []
  const covered: EndedTaskReport[] = []
  let late: TaskReport | null = null
  let applied = false
  for (const report of reports) {
    const index = at.get(report.id)
    const stored = index === undefined ? undefined : tasks[index]
    if (stored !== undefined && fillsMeasures(stored.report, report)) {
      tasks[index as number] = { ...stored, report }
      applied = true
      const end = report as EndedTaskReport
      // why: coverage the end already held was counted when it was stored, so only coverage this fill brings is
      if (end.outcome === 'success' && end.inherited === null && end.coverage && !('coverage' in stored.report)) {
        covered.push(end)
      }
      continue
    }
    const verdict = judge(stored, report)
    if (verdict === 'conflict') {
      const task = stored as StoredTask
      tasks[index as number] = { ...task, ...contradicted(task, 'tasks', keep ? report : null) }
      conflicts.push(`task:${report.id}`)
    }
    if (verdict !== 'same' && closed) {
      late ??= report
    }
    if (verdict === 'store' && !closed) {
      at.set(report.id, index ?? tasks.length)
      tasks[index ?? tasks.length] = { report, conflict: false, contradiction: null }
      applied = true
      if (report.state === 'ended' && report.outcome !== 'success') {
        failed.push(report.id)
      }
      if (report.state === 'ended' && report.outcome === 'success' && report.inherited === null && report.coverage) {
        covered.push(report)
      }
    }
  }
  return { tasks, applied, conflicts, late, failed, covered }
}

/**
 * Writes the reports of some tasks of one leg, each by itself: a start records the start or changes nothing, an end ends the task, the same
 * end again changes nothing, and an end that differs from the one held marks the task as contradicted. A report that would change a leg that
 * has ended marks the leg, and one that would change an attempt that has ended marks the attempt. In a main attempt an end other than a
 * success writes `failing` for the task's project before the write is answered.
 *
 * @param call - The write, whose body should be the reports and whose path names the leg.
 * @returns The outcome: taken, or refused with `attempt-unknown`, `plan-unknown`, `leg-unknown` or a failed check; an id that is no task of
 * the leg in the plan refuses the whole write.
 *
 * @example A report of a task the plan does not have on the leg
 * ```typescript
 * declare const call: WriteCall
 *
 * await reportTasks(call) // => { status: 422, code: 'invalid', member: 'tasks[0].id' }
 * ```
 */
export async function reportTasks(call: WriteCall): Promise<WriteOutcome> {
  const { state, ref, part: leg } = call
  const id = attemptId(ref)
  const attempt = await state.read<StoredAttempt>('attempts', id)
  if (attempt === null) {
    return refused(409, 'attempt-unknown')
  }
  const plan = attempt.value.plan === null ? null : await state.read<RunPlan>('plans', id)
  if (plan === null) {
    return refused(409, 'plan-unknown')
  }
  const held = own(attempt.value.legs, leg)
  if (held === undefined) {
    return refused(409, 'leg-unknown')
  }
  const invalid = checkBody('tasks', call, attempt.value, call.writer.place.runPagePrefix)
  if (invalid !== null) {
    return invalid
  }
  const reports = (call.body as TaskReports).tasks.map(taskReportOf)
  const projectOf = createMap(
    plan.value.chains.flatMap((chain) => (chain.leg === leg ? chain.tasks.map((task) => [task.id, chain.project] as const) : []))
  )
  const unknown = reports.findIndex((report) => !projectOf.has(report.id))
  if (unknown !== -1) {
    return refused(422, 'invalid', `tasks[${unknown}].id`)
  }
  const legEnded = held.report.state === 'ended'
  const attemptEnded = attempt.value.end !== null
  const write = (keep: boolean): Promise<Applied> =>
    state.change<StoredTasks, Applied>('tasks', `${id}/${leg}`, (stored) => {
      const made = apply(stored === null ? [] : stored.tasks, reports, legEnded || attemptEnded, keep)
      return made.applied || made.conflicts.length > 0 ? { next: { tasks: made.tasks }, result: made } : { result: made }
    })
  const made = await write(true).catch((error: unknown) => {
    // why: a leg whose every task was contradicted at its largest does not fit one document with the reports that contradicted, and the marks are what a reader needs
    if (isStoreError(error) && error.code === 'store-value-too-large') {
      return write(false)
    }
    throw error
  })
  const { late } = made
  const after = await state.change<StoredAttempt, StoredAttempt>('attempts', id, (found) => {
    // why: an attempt is removed only with its whole run, long after its last write, so the one read above is still there with its leg
    const stored = found as StoredAttempt
    const mine = own(stored.legs, leg) as StoredLeg
    const counted = tallyOf(made.tasks)
    // why: a tally only ever grows, so of two writes of one leg that race the larger count stands whichever is written last
    const tally: Tally = {
      ended: max(mine.tally.ended, counted.ended),
      failure: mine.tally.failure || counted.failure,
      cancelled: mine.tally.cancelled || counted.cancelled,
      conflict: mine.tally.conflict || counted.conflict,
    }
    if (!made.applied && late === null && canonicalJson(tally) === canonicalJson(mine.tally)) {
      return { result: stored }
    }
    const next: StoredAttempt = {
      ...stored,
      ...(late !== null && attemptEnded ? contradicted(stored, 'tasks', late) : {}),
      legs: { ...stored.legs, [leg]: { ...mine, ...(late !== null && legEnded ? contradicted(mine, 'tasks', late) : {}), tally } },
      updatedAt: call.now,
    }
    return { next, result: next }
  })
  const conflicts = [
    ...made.conflicts,
    ...(late !== null && legEnded ? [`leg:${leg}`] : []),
    ...(late !== null && attemptEnded ? ['attempt'] : []),
  ]
  if (conflicts.length > 0) {
    await failEveryProject(call, after)
  } else {
    await failProjects(call, after, [...createSet(made.failed.map((task) => projectOf.get(task) as string))])
    await writeCoverage(call, after, made.covered, projectOf)
  }
  return taken(made.applied, conflicts)
}
