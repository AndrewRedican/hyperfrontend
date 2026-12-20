/**
 * The pipeline's plan and results in the words of the run-state contract: the one place each
 * report is built, so a report sent again from a results file is the text the leg sent.
 *
 * @module run-state/wire
 */

import type { ChangeRequest, CiRun } from '@hyperfrontend/forge'
import type {
  AttemptRef,
  ChangeLink,
  EndedLegReport,
  EndedTaskReport,
  GraphDocument,
  NearLimitEntry,
  Origin as WireOrigin,
  PlanReason as WireReason,
  RunChain,
  RunHeader,
  RunningLegReport,
  RunningTaskReport,
  RunPlan,
  Tested as WireTested,
} from '@hyperfrontend/forge/runs'
import type { NearLimit } from '@hyperfrontend/testing/runner'
import type { Origin, Plan, PlanReason, RunResults, TaskResult, Tested } from '../pipeline/model'
import { RUN_BOUNDS } from '@hyperfrontend/forge/runs'
import { createTextEncoder } from '@hyperfrontend/immutable-api-utils/built-in-copy/encoding'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { max as maxOf } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { fromCharCode } from '@hyperfrontend/immutable-api-utils/built-in-copy/string'

/** How many reasons a task carries on the wire. */
const REASONS = 5

/** How many names a reason's path carries on the wire. */
const REASON_PATH = 16

/** The longest text of each member the contract bounds, in characters. */
const TEXT = { rule: 64, file: 512, path: 200, message: 512, detail: 512, title: 256, branch: 255, test: 512 } as const

/**
 * A text the contract accepts: every control character a space, and at most `max` characters.
 *
 * @param value - Any text a report carries
 * @param max - The most characters it may hold
 * @returns The text, clipped
 */
export function clipText(value: string, max: number): string {
  let clean = ''
  for (let index = 0; index < value.length && clean.length < max; index += 1) {
    const code = value.charCodeAt(index)
    clean += code < 0x20 || (code >= 0x7f && code <= 0x9f) ? ' ' : fromCharCode(code)
  }
  return clean
}

/**
 * The attempt a process of the run belongs to.
 *
 * @param host - The service's name for the CI host
 * @param run - The run as the CI host describes it
 * @returns The attempt's reference
 */
export function attemptRefOf(host: string, run: CiRun): AttemptRef {
  return { host, run: run.id, attempt: run.attempt }
}

/**
 * The change request whose merge made a commit, as a run's header links it.
 *
 * @param request - The change request as the host answered it
 * @returns Its id and its title, clipped
 */
export function mergedLinkOf(request: ChangeRequest): ChangeLink {
  return { id: request.id, title: clipText(request.title, TEXT.title) }
}

/**
 * What the run is, as the first write of an attempt says it.
 *
 * @param run - The run as the CI host describes it
 * @param title - The first line of the commit's message, or null
 * @param changeTitle - The title of the change request the run checks, or null where the host handed none
 * @param startedAt - When this try started, on the writer's clock
 * @param merges - The change request whose merge made the commit, or null where it was not asked or not found
 * @returns The first write of an attempt
 */
export function runHeaderOf(
  run: CiRun,
  title: string | null,
  changeTitle: string | null,
  startedAt: number,
  merges: ChangeLink | null
): RunHeader {
  return {
    schema: 1,
    commit: run.commit,
    ref: run.ref,
    trigger: run.trigger,
    change:
      run.change === null
        ? null
        : {
            id: run.change.id,
            title: changeTitle === null ? null : clipText(changeTitle, TEXT.title),
            branch: clipText(run.change.headBranch, TEXT.branch),
          },
    merges,
    actor: run.actor,
    title: title === null ? null : clipText(title, TEXT.title),
    url: run.url,
    sequence: run.sequence,
    startedAt,
  }
}

/**
 * What a plan or a run stood on, as the contract writes it.
 *
 * @param tested - The pipeline's record, absent from older files
 * @returns The same, or null
 */
function testedOf(tested: Tested | undefined): WireTested | null {
  return tested === undefined ? null : { tree: tested.tree, head: tested.head, base: tested.base, merge: tested.merge }
}

/** A task's reasons as the wire carries them. */
interface WireReasons {
  /** The first five, clipped. */
  readonly reasons: WireReason[]
  /** How many more the plan gave. */
  readonly reasonsOmitted: number
}

/**
 * The first reasons of a task, clipped to the contract's bounds, and how many more there were.
 *
 * @param reasons - Every reason the plan gave
 * @returns The reasons the wire carries and the count left out
 */
function reasonsOf(reasons: readonly PlanReason[]): WireReasons {
  return {
    reasons: reasons.slice(0, REASONS).map((reason) => ({
      rule: clipText(reason.rule, TEXT.rule),
      file: reason.file === null ? null : clipText(reason.file, TEXT.file),
      path: reason.path.slice(0, REASON_PATH).map((step) => clipText(step, TEXT.path)),
      message: clipText(reason.message, TEXT.message),
    })),
    reasonsOmitted: maxOf(0, reasons.length - REASONS),
  }
}

/**
 * Where an inherited task really ran, as the contract writes it.
 *
 * @param host - The service's name for the CI host
 * @param origin - The pipeline's record of it, or absent
 * @returns The origin, or null for a task that runs
 */
function originOf(host: string, origin: Origin | undefined): WireOrigin | null {
  if (origin === undefined) return null
  const ref = origin.run === null || origin.attempt === null ? null : { host, run: `${origin.run}`, attempt: origin.attempt }
  return { ref, commit: origin.sha, url: origin.url, tree: origin.tree, node: origin.node, endedAt: origin.endedAt }
}

/**
 * The plan as the contract writes it: every task without its command and environment.
 *
 * @param plan - The pipeline's plan
 * @param host - The service's name for the CI host
 * @returns The plan's document
 */
export function runPlanOf(plan: Plan, host: string): RunPlan {
  const chains: RunChain[] = plan.chains.map((chain) => ({
    project: chain.project,
    leg: chain.environment,
    order: chain.order,
    tasks: chain.tasks.map((task) => ({
      id: task.id,
      target: task.target,
      needs: task.needs,
      weight: task.weight,
      ...reasonsOf(task.reasons),
      inherited: originOf(host, task.inherited),
    })),
  }))
  return {
    schema: 1,
    base: plan.base,
    head: plan.head,
    mode: plan.mode,
    main: plan.main,
    legs: plan.environments,
    chains,
    skipped: plan.skipped.map((skip) => ({ task: skip.task, ...reasonsOf(skip.reasons) })),
    tested: testedOf(plan.tested),
  }
}

/** The address of a leg's job page as a leg's report carries it. */
interface JobPage {
  /** The page, present only where the results file names one. */
  readonly url?: string
}

/**
 * The page of the job that ran a leg, from its results file: no member where the file names none, so a report sent again from an older
 * file, or from a job that was not handed the page, is the text the leg sent and never contradicts an end stored without one.
 *
 * @param results - The leg's results, as its file holds them
 * @returns The member, or none
 */
function jobPageOf(results: RunResults): JobPage {
  return typeof results.jobUrl === 'string' ? { url: results.jobUrl } : {}
}

/**
 * The report that a leg started, from its results.
 *
 * @param results - The leg's results, as its file holds them
 * @param node - The Node.js release the leg runs on, where the file names none
 * @returns The report
 */
export function legStartedOf(results: RunResults, node: string): RunningLegReport {
  return {
    schema: 1,
    leg: results.environment,
    state: 'running',
    startedAt: results.startedAt,
    node: results.node ?? node,
    tested: testedOf(results.tested),
    ...jobPageOf(results),
  }
}

/**
 * The report of how a leg ended, from its results: complete only when the run reached its end by itself.
 *
 * @param results - The leg's results, as its file holds them
 * @param node - The Node.js release the leg ran on, where the file names none
 * @returns The report
 */
export function legEndedOf(results: RunResults, node: string): EndedLegReport {
  return {
    schema: 1,
    leg: results.environment,
    state: 'ended',
    startedAt: results.startedAt,
    endedAt: results.endedAt,
    complete: results.complete,
    node: results.node ?? node,
    tested: testedOf(results.tested),
    ...jobPageOf(results),
  }
}

/**
 * The report that a task started.
 *
 * @param id - Which task of the leg
 * @param startedAt - When it started
 * @returns The report
 */
export function taskStartedOf(id: string, startedAt: number): RunningTaskReport {
  return { id, state: 'running', startedAt }
}

/**
 * The tests a task passed close to their time limit, as the contract bounds them: the highest share of the limit first, at most
 * `RUN_BOUNDS.nearLimitEntries`, each name clipped.
 *
 * @param entries - What the task's entry of the results file holds
 * @returns The entries the report carries
 */
function nearLimitOf(entries: readonly NearLimit[]): NearLimitEntry[] {
  return [...entries]
    .sort((left, right) => right.durationMs / right.limitMs - left.durationMs / left.limitMs)
    .slice(0, RUN_BOUNDS.nearLimitEntries)
    .map((entry) => ({
      file: entry.file === null ? null : clipText(entry.file, TEXT.file),
      test: entry.test === null ? null : clipText(entry.test, TEXT.test),
      durationMs: entry.durationMs,
      limitMs: entry.limitMs,
    }))
}

/**
 * The report of how a task ended, from its entry of the results file, the coverage it measured and the tests it passed close to their
 * time limit included where the entry holds them.
 *
 * @param result - The task's entry
 * @param host - The service's name for the CI host
 * @returns The report
 */
export function taskEndedOf(result: TaskResult, host: string): EndedTaskReport {
  const report: EndedTaskReport = {
    id: result.id,
    state: 'ended',
    outcome: result.outcome,
    exitCode: result.exitCode,
    detail: result.detail === null ? null : clipText(result.detail, TEXT.detail),
    startedAt: result.startedAt,
    endedAt: result.endedAt,
    inherited: originOf(host, result.inherited),
  }
  const nearLimit = result.nearLimit ?? []
  return {
    ...report,
    ...(result.coverage === undefined ? {} : { coverage: result.coverage }),
    ...(nearLimit.length === 0 ? {} : { nearLimit: nearLimitOf(nearLimit) }),
  }
}

/**
 * The graph a plan was made from as the contract writes it, or null where it is heavier than the service takes.
 *
 * @param body - The graph, in its producer's own shape
 * @param commit - The commit it was read at
 * @param generatedAt - When it was written
 * @returns The document, or null over `RUN_BOUNDS.graphBytes`
 */
export function graphDocumentOf(body: unknown, commit: string, generatedAt: number): GraphDocument | null {
  const document: GraphDocument = { schema: 1, commit, generatedAt, body }
  return createTextEncoder().encode(stringify(document)).length > RUN_BOUNDS.graphBytes ? null : document
}
