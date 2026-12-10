/**
 * What a change run's plan inherits from: nothing on a rerun, for a fork or under the label that
 * asks for every task; else, for each leg, the newest of the change request's earlier runs whose
 * results stand on a tree, as the run-state service holds them. Where the service cannot be read,
 * nothing is inherited and one line says so.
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

/** What finding the earlier results needs. */
export interface EarlierOptions {
  /** This run. */
  readonly run: CiRun
  /** The legs that may inherit. */
  readonly legs: readonly Environment[]
  /** The run-state service's reads. */
  readonly service: EarlierReads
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
 * The earlier results each leg of a change run may inherit from, at most one source per leg.
 *
 * @param options - The run, its legs, the service, the clock and where lines go
 * @returns One source for each leg that has one, in the order of the legs, or null where the service could not be read
 */
export async function earlierSources(options: EarlierOptions): Promise<PreviousSource[] | null> {
  const { run, service, now, say } = options
  const change = run.change?.id ?? null
  if (change === null) return []
  const sources: PreviousSource[] = []
  const lines: string[] = []
  try {
    const { runs } = await service.runs({ change, limit: EARLIER_RUNS + 1 })
    const earlier = runs.filter((listed) => listed.ref.run !== run.id).slice(0, EARLIER_RUNS)
    for (const leg of options.legs) {
      for (const listed of earlier) {
        const held = await service.results(listed.ref, leg)
        const found = held === null ? null : sourceOf(resultsOfLeg(held, leg, listed.header.url), now)
        if (found === null) continue
        sources.push(found)
        lines.push(`${leg} may inherit from run ${listed.ref.run}`)
        break
      }
    }
  } catch (error) {
    // why: one failed read ends the search, so the plan says one thing; inheriting nothing is slower, never wrong
    say(`nothing is inherited: the run state could not be read (${messageOf(error)})`)
    return null
  }
  for (const line of lines) say(line)
  return sources
}
