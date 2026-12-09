/**
 * What a change run's plan inherits from: nothing on a rerun, for a fork or under the label that
 * asks for every task; else, for each leg, the newest of the change request's earlier runs whose
 * results stand on a tree, as the run-state service holds them, and as the CI host kept them
 * where the service holds nothing of the leg.
 *
 * @module run-state/earlier
 */

import type { CiRun } from '@hyperfrontend/forge'
import type { AttemptRef, LegResults, Origin as WireOrigin, RunPage, RunQuery } from '@hyperfrontend/forge/runs'
import type { Environment, Origin, RunResults, TaskResult } from '../pipeline/model'
import type { PreviousSource } from '../pipeline/previous'
import { sourceOf } from '../pipeline/previous'

/** How many earlier runs are looked at, newest first. */
const EARLIER_RUNS = 5

/** What the run-state service is asked. */
export interface EarlierReads {
  /** The runs of a change request, newest first. */
  runs(query: RunQuery): Promise<RunPage>
  /** One ended leg's results, or null. */
  results(ref: AttemptRef, leg: string): Promise<LegResults | null>
}

/** A results file the CI host kept of an earlier run. */
export interface HostResults {
  /** The run's id. */
  readonly run: string
  /** The file, parsed, its shape not yet checked. */
  readonly results: unknown
}

/** What finding the earlier results needs. */
export interface EarlierOptions {
  /** This run. */
  readonly run: CiRun
  /** The legs that may inherit. */
  readonly legs: readonly Environment[]
  /** The run-state service's reads, or null where it cannot be asked. */
  readonly service: EarlierReads | null
  /** The CI host's newest earlier results of a leg, or null where the host keeps none. */
  readonly host: ((leg: string) => Promise<HostResults | null>) | null
  /** The time the proofs' age is counted to. */
  readonly now: number
  /** Where each line goes. */
  readonly say: (line: string) => void
}

/**
 * Why a run inherits nothing, or null where it may.
 *
 * @param run - The run as its host describes it: its attempt and the pull request it checks
 * @param runAll - The label that asks a change request's runs for every task
 * @returns The line that says why, or null
 */
export function inheritanceRefusal(run: CiRun, runAll: string): string | null {
  if (run.attempt !== 1) return `nothing is inherited: attempt ${run.attempt} proves again everything the pull request reaches`
  if (run.change === null) return 'nothing is inherited: the run checks no pull request'
  if (run.change.fork) return 'nothing is inherited: the pull request comes from a fork'
  if (run.change.labels?.includes(runAll) === true) return `nothing is inherited: the pull request carries the label ${runAll}`
  return null
}

/**
 * Where an inherited task really ran, in the pipeline's words.
 *
 * @param origin - The origin as the service answers it
 * @returns The same
 */
function originOf(origin: WireOrigin): Origin {
  const { ref } = origin
  return {
    run: ref === null ? null : Number(ref.run),
    attempt: ref === null ? null : ref.attempt,
    sha: origin.commit,
    url: origin.url,
    tree: origin.tree,
    node: origin.node,
    endedAt: origin.endedAt,
  }
}

/**
 * A leg's results as the service holds them, in the shape of a results file.
 *
 * @param results - What the service answers for an ended leg
 * @param leg - The leg, as the plan names it
 * @param url - The run's page, or null
 * @returns The results file
 */
export function resultsOfLeg(results: LegResults, leg: Environment, url: string | null): RunResults {
  const tasks: TaskResult[] = results.tasks.map((task) => {
    const at = task.id.lastIndexOf(':')
    return {
      id: task.id,
      project: task.id.slice(0, at),
      target: task.id.slice(at + 1),
      environment: leg,
      reasons: [],
      outcome: task.conflict ? 'failure' : task.outcome,
      exitCode: task.exitCode,
      detail: task.detail,
      startedAt: task.startedAt,
      endedAt: task.endedAt,
      durationMs: task.startedAt === null || task.endedAt === null ? 0 : task.endedAt - task.startedAt,
      log: null,
      ...(task.inherited === null || task.conflict ? {} : { inherited: originOf(task.inherited) }),
    }
  })
  return {
    environment: leg,
    base: '',
    head: null,
    mode: 'affected',
    startedAt: results.leg.startedAt,
    endedAt: results.leg.endedAt,
    durationMs: results.leg.endedAt - results.leg.startedAt,
    complete: results.leg.complete,
    tasks,
    ...(results.leg.tested === null ? {} : { tested: results.leg.tested }),
    run: { id: Number(results.ref.run), attempt: results.ref.attempt, sha: results.commit, url },
    node: results.leg.node,
  }
}

/**
 * A text of whatever a call rejected with.
 *
 * @param error - The rejection
 * @returns Its message
 */
function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * A results file the CI host kept, as a source of proofs.
 *
 * @param kept - The file and the run it came from
 * @param leg - The leg it is of
 * @param now - The time the proofs' age is counted to
 * @returns The source, or null for a file that names no tree or is of another shape
 */
function hostSource(kept: HostResults, leg: Environment, now: number): PreviousSource | null {
  try {
    return sourceOf({ ...(kept.results as RunResults), environment: leg }, now)
  } catch {
    // why: a file of another shape proves nothing
    return null
  }
}

/**
 * The earlier results each leg of a change run may inherit from, at most one source per leg.
 *
 * @param options - The run, its legs, the service, the host's fallback, the clock and where lines go
 * @returns One source for each leg that has one, in the order of the legs
 */
export async function earlierSources(options: EarlierOptions): Promise<PreviousSource[]> {
  const { run, service, host, now, say } = options
  const change = run.change?.id ?? null
  let runs: RunPage['runs'] = []
  if (service !== null && change !== null) {
    try {
      runs = (await service.runs({ change, limit: EARLIER_RUNS + 1 })).runs
        .filter((listed) => listed.ref.run !== run.id)
        .slice(0, EARLIER_RUNS)
    } catch (error) {
      say(`the run state could not list the earlier runs of the pull request (${messageOf(error)}): the CI host is asked instead`)
    }
  }
  const sources: PreviousSource[] = []
  for (const leg of options.legs) {
    let found: PreviousSource | null = null
    for (const listed of runs) {
      const held = await (service as EarlierReads).results(listed.ref, leg).catch(() => null)
      found = held === null ? null : sourceOf(resultsOfLeg(held, leg, listed.header.url), now)
      if (found !== null) {
        say(`${leg} may inherit from run ${listed.ref.run}`)
        break
      }
    }
    const kept = found === null && host !== null ? await host(leg).catch(() => null) : null
    if (kept !== null) {
      found = hostSource(kept, leg, now)
      if (found !== null) say(`${leg} may inherit from run ${kept.run}, as the CI host kept it`)
    }
    if (found !== null) sources.push(found)
  }
  return sources
}
