import type { AttemptRef, EndedTaskReport, RunPlan } from '@hyperfrontend/forge/runs'
import type { StoredAttempt, StoredCoverage, StoredOrigin, StoredStatus, StoredTasks } from '../state/documents'
import type { WriteCall } from './support'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { legOutcome } from '../state/derive'
import { attemptId } from './support'

/**
 * Tells whether an attempt says anything of a project's status: a main attempt, and, on a host whose credentials do not say which try
 * a job is, the first attempt of its run alone.
 *
 * @param call - The write.
 * @param attempt - The attempt the write is of.
 * @returns `true` where the attempt's failures and its end are written to the status of its projects.
 */
function counts(call: WriteCall, attempt: StoredAttempt): boolean {
  return attempt.kind === 'main' && (call.writer.place.numbered || call.ref.attempt === 1)
}

/**
 * Tells whether the attempt a status is from is newer than the one that wants to write it.
 *
 * @param held - The attempt the held status is from.
 * @param origin - The attempt that wants to write.
 * @returns `true` where the writing attempt's run was heard of earlier, or it is the same run at a lower attempt.
 */
function isOlder(held: StoredOrigin, origin: StoredOrigin): boolean {
  const sameRun = held.host === origin.host && held.run === origin.run
  return origin.runReceivedAt < held.runReceivedAt || (sameRun && origin.attempt < held.attempt)
}

/**
 * Writes the status of some projects from one attempt, each only where the attempt's run is not older than the one the held status is from.
 * A status that is `failing` from this same attempt is never turned to `passing`.
 *
 * @param call - The request that stores what the statuses follow from.
 * @param attempt - The attempt the statuses are from.
 * @param projects - The projects, each with the status the attempt says of it.
 */
async function writeStatuses(call: WriteCall, attempt: StoredAttempt, projects: ReadonlyMap<string, 'passing' | 'failing'>): Promise<void> {
  const ref: AttemptRef = { host: call.ref.host, run: call.ref.run, attempt: call.ref.attempt }
  const origin: StoredOrigin = { ...ref, runReceivedAt: attempt.runReceivedAt }
  for (const [project, status] of projects) {
    await call.state.change<StoredStatus, null>('status', project, (held) => {
      const mine = held !== null && attemptId(held.origin) === attemptId(origin)
      if (held !== null && (isOlder(held.origin, origin) || (mine && held.status.status === 'failing'))) {
        return { result: null }
      }
      const next = { schema: 1 as const, project, status, ref, commit: attempt.header.commit, endedAt: attempt.endedAt }
      return { next: { status: next, origin }, result: null }
    })
  }
}

/**
 * Writes `failing`, at once, for the projects a main attempt just stored a task's end other than a success for.
 * It does not wait for the attempt's end, so a run that failed shows as failing whether or not its closing write ever arrives.
 *
 * @param call - The write that stored the ends.
 * @param attempt - The attempt as it stands after that write.
 * @param projects - The projects of the tasks that ended other than as a success.
 * @returns A promise that resolves once every status is written.
 *
 * @example A failed task turns its project's status before the run ends
 * ```typescript
 * declare const call: WriteCall
 * declare const attempt: StoredAttempt
 *
 * await failProjects(call, attempt, ['@acme/forge'])
 * // GET /v1/acme-app/status?project=%40acme%2Fforge now answers "failing", from an attempt that still runs
 * ```
 */
export async function failProjects(call: WriteCall, attempt: StoredAttempt, projects: readonly string[]): Promise<void> {
  if (counts(call, attempt)) {
    await writeStatuses(call, attempt, createMap(projects.map((project) => [project, 'failing'])))
  }
}

/**
 * Writes the coverage a main attempt's test tasks measured, for each task's project on the leg it ran on: only where the task succeeded
 * here rather than being inherited, and only where the attempt's run is not older than the one the held coverage is from.
 *
 * @param call - The write that stored the ends.
 * @param attempt - The attempt as it stands after that write.
 * @param ended - The ends this write stored that succeeded, ran here and carry coverage.
 * @param projectOf - The project of each task of the leg.
 * @returns A promise that resolves once every coverage is written.
 *
 * @example A test task's coverage, read back with its project's status
 * ```typescript
 * declare const call: WriteCall
 * declare const attempt: StoredAttempt
 * declare const ended: readonly EndedTaskReport[]
 *
 * await writeCoverage(call, attempt, ended, new Map([['lib-forge:test', 'lib-forge']]))
 * // GET /v1/acme-app/status?project=lib-forge now carries that coverage, where the leg is the tenant's coverage leg
 * ```
 */
export async function writeCoverage(
  call: WriteCall,
  attempt: StoredAttempt,
  ended: readonly EndedTaskReport[],
  projectOf: ReadonlyMap<string, string>
): Promise<void> {
  if (!counts(call, attempt)) {
    return
  }
  const ref: AttemptRef = { host: call.ref.host, run: call.ref.run, attempt: call.ref.attempt }
  const origin: StoredOrigin = { ...ref, runReceivedAt: attempt.runReceivedAt }
  for (const report of ended) {
    const project = projectOf.get(report.id) as string
    await call.state.change<StoredCoverage, null>('coverage', `${call.part}/${project}`, (held) => {
      if (held !== null && isOlder(held.origin, origin)) {
        return { result: null }
      }
      const coverage = {
        leg: call.part,
        totals: report.coverage as NonNullable<EndedTaskReport['coverage']>,
        ref,
        commit: attempt.header.commit,
        endedAt: report.endedAt as number,
      }
      return { next: { coverage, origin }, result: null }
    })
  }
}

/**
 * Writes `failing`, at once, for every project of a main attempt's plan: what a conflict stored anywhere in the attempt means for each of them.
 *
 * @param call - The write that stored the conflict.
 * @param attempt - The attempt as it stands after that write.
 * @returns A promise that resolves once every status is written.
 *
 * @example A contradicted report fails every project the run planned
 * ```typescript
 * declare const call: WriteCall
 * declare const attempt: StoredAttempt
 *
 * await failEveryProject(call, attempt)
 * ```
 */
export async function failEveryProject(call: WriteCall, attempt: StoredAttempt): Promise<void> {
  const plan = counts(call, attempt) ? await call.state.read<RunPlan>('plans', attemptId(call.ref)) : null
  if (plan !== null) {
    await writeStatuses(call, attempt, createMap(plan.value.chains.map(({ project }) => [project, 'failing'])))
  }
}

/**
 * Tells whether anything of an attempt holds a conflict: the attempt itself, a leg, a task of a leg, or a phase.
 *
 * @param attempt - The attempt as stored.
 * @returns `true` where any mark is set.
 */
function holdsConflict(attempt: StoredAttempt): boolean {
  const { legs, phases } = attempt
  return (
    attempt.conflict ||
    keys(legs).some(
      (name) => (legs[name] as StoredAttempt['legs'][string]).conflict || (legs[name] as StoredAttempt['legs'][string]).tally.conflict
    ) ||
    keys(phases).some((name) => (phases[name] as StoredAttempt['phases'][string]).conflict)
  )
}

/**
 * Writes, when a main attempt ends, the status of each project that had a task end in it other than as inherited: `passing` where every such
 * task succeeded, each leg such a task is on succeeded and the attempt holds no conflict, and `failing` otherwise.
 *
 * @param call - The write that ended the attempt.
 * @param attempt - The attempt, with its end.
 * @returns A promise that resolves once every status is written.
 *
 * @example A pass is said only by the end
 * ```typescript
 * declare const call: WriteCall
 * declare const attempt: StoredAttempt
 *
 * await settleProjects(call, attempt)
 * // every project whose tasks and legs all succeeded now reads "passing"
 * ```
 */
export async function settleProjects(call: WriteCall, attempt: StoredAttempt): Promise<void> {
  const plan = counts(call, attempt) ? await call.state.read<RunPlan>('plans', attemptId(call.ref)) : null
  if (plan === null) {
    return
  }
  const sound = !holdsConflict(attempt)
  const seen = createSet<string>()
  const failed = createSet<string>()
  for (const leg of keys(attempt.legs)) {
    const projectOf = createMap(
      plan.value.chains.flatMap((chain) => (chain.leg === leg ? chain.tasks.map(({ id }) => [id, chain.project] as const) : []))
    )
    const held = await call.state.read<StoredTasks>('tasks', `${attemptId(call.ref)}/${leg}`)
    const passed = sound && legOutcome(attempt, leg, true) === 'success'
    for (const { report } of held === null ? [] : held.value.tasks) {
      if (report.state === 'ended' && report.inherited === null) {
        const project = projectOf.get(report.id) as string
        seen.add(project)
        if (!passed || report.outcome !== 'success') {
          failed.add(project)
        }
      }
    }
  }
  await writeStatuses(call, attempt, createMap([...seen].map((project) => [project, failed.has(project) ? 'failing' : 'passing'])))
}
