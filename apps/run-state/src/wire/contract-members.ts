import type {
  AttemptEnd,
  ChangeLink,
  CoverageCount,
  CoverageTotals,
  GraphDocument,
  LegReport,
  Origin,
  PhaseReport,
  PlanReason,
  RunHeader,
  RunPlan,
  RunTask,
  TaskReport,
  Tested,
} from '@hyperfrontend/forge/runs'
import { fromEntries, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/**
 * Copies a change request's link with the members the contract names.
 *
 * @param link - The link of a checked header, or null.
 * @returns The copy, or null.
 */
function changeLink(link: ChangeLink | null): ChangeLink | null {
  return link === null ? null : { id: link.id, title: link.title }
}

/**
 * Copies what a plan or a leg stood on with the members the contract names.
 *
 * @param tested - The member of a checked document, or null.
 * @returns The copy, or null.
 */
function testedOf(tested: Tested | null): Tested | null {
  return tested === null ? null : { tree: tested.tree, head: tested.head, base: tested.base, merge: tested.merge }
}

/**
 * Copies where an inherited task ran with the members the contract names.
 *
 * @param origin - The member of a checked document, or null.
 * @returns The copy, or null.
 */
function originOf(origin: Origin | null): Origin | null {
  if (origin === null) {
    return null
  }
  const { ref, commit, url, tree, node, endedAt } = origin
  return { ref: ref === null ? null : { host: ref.host, run: ref.run, attempt: ref.attempt }, commit, url, tree, node, endedAt }
}

/**
 * Copies a list of reasons with the members the contract names.
 *
 * @param reasons - The reasons of a checked plan.
 * @returns The copies.
 */
function reasonsOf(reasons: readonly PlanReason[]): PlanReason[] {
  return reasons.map(({ rule, file, path, message }) => ({ rule, file, path: [...path], message }))
}

/**
 * Copies one task of a plan with the members the contract names.
 *
 * @param task - A task of a checked plan.
 * @returns The copy.
 */
function planTask(task: RunTask): RunTask {
  return {
    id: task.id,
    target: task.target,
    needs: [...task.needs],
    weight: task.weight,
    reasons: reasonsOf(task.reasons),
    reasonsOmitted: task.reasonsOmitted,
    inherited: originOf(task.inherited),
  }
}

/**
 * Copies a run's header with the members the contract names and no other, which is what the service stores and compares.
 *
 * @param header - A document that passed the check of a header.
 * @returns The header, holding nothing its writer added beside the contract.
 *
 * @example Dropping a member the contract does not name
 * ```typescript
 * declare const body: RunHeader & { note: string }
 *
 * 'note' in headerOf(body) // => false
 * ```
 */
export function headerOf(header: RunHeader): RunHeader {
  return {
    schema: 1,
    commit: header.commit,
    ref: header.ref,
    trigger: header.trigger,
    change: changeLink(header.change),
    merges: changeLink(header.merges),
    actor: header.actor,
    title: header.title,
    url: header.url,
    sequence: header.sequence,
    startedAt: header.startedAt,
  }
}

/**
 * Copies a plan with the members the contract names and no other, at every depth: what the service stores, and what its digest is taken of.
 *
 * @param plan - A document that passed the check of a plan.
 * @returns The plan, holding nothing its writer added beside the contract.
 *
 * @example Two plans that differ only in a member the contract does not name are one plan
 * ```typescript
 * import { canonicalJson } from '@hyperfrontend/forge/runs'
 *
 * declare const plan: RunPlan
 *
 * canonicalJson(planOf({ ...plan, command: 'npm test' } as RunPlan)) === canonicalJson(planOf(plan)) // => true
 * ```
 */
export function planOf(plan: RunPlan): RunPlan {
  return {
    schema: 1,
    base: plan.base,
    head: plan.head,
    mode: plan.mode,
    main: plan.main,
    legs: [...plan.legs],
    chains: plan.chains.map(({ project, leg, order, tasks }) => ({ project, leg, order, tasks: tasks.map(planTask) })),
    skipped: plan.skipped.map(({ task, reasons, reasonsOmitted }) => ({ task, reasons: reasonsOf(reasons), reasonsOmitted })),
    tested: testedOf(plan.tested),
  }
}

/**
 * Copies a leg's report with the members the contract names and no other.
 *
 * @param report - A document that passed the check of a leg's report.
 * @returns The report, holding nothing its writer added beside the contract.
 *
 * @example Storing a leg that started
 * ```typescript
 * declare const body: LegReport
 *
 * legReportOf(body).state // => 'running'
 * ```
 */
export function legReportOf(report: LegReport): LegReport {
  const { leg, startedAt, node } = report
  const tested = testedOf(report.tested)
  return report.state === 'running'
    ? { schema: 1, leg, state: 'running', startedAt, node, tested }
    : { schema: 1, leg, state: 'ended', startedAt, endedAt: report.endedAt, complete: report.complete, node, tested }
}

/**
 * Copies a task's report with the members the contract names and no other.
 *
 * @param report - One report of a document that passed the check of task reports.
 * @returns The report, holding nothing its writer added beside the contract.
 *
 * @example Storing a task that ended
 * ```typescript
 * declare const report: TaskReport
 *
 * taskReportOf(report).id // => 'lib-forge:test'
 * ```
 */
export function taskReportOf(report: TaskReport): TaskReport {
  if (report.state === 'running') {
    return { id: report.id, state: 'running', startedAt: report.startedAt }
  }
  const { id, outcome, exitCode, detail, startedAt, endedAt, coverage } = report
  const ended = { id, state: 'ended', outcome, exitCode, detail, startedAt, endedAt, inherited: originOf(report.inherited) } as const
  // why: a resend is compared with what is held by its canonical text, so an absent member and a null one are kept apart, as they were sent
  return coverage === undefined ? ended : { ...ended, coverage: coverage === null ? null : coverageOf(coverage) }
}

/**
 * Copies a test task's coverage with the members the contract names and no other.
 *
 * @param coverage - Coverage that passed the check of task reports.
 * @returns The three counts, each with its two members alone.
 */
function coverageOf(coverage: CoverageTotals): CoverageTotals {
  const count = ({ covered, total }: CoverageCount): CoverageCount => ({ covered, total })
  return { lines: count(coverage.lines), branches: count(coverage.branches), functions: count(coverage.functions) }
}

/**
 * Copies a phase's report with the members the contract names and no other.
 *
 * @param report - A document that passed the check of a phase's report.
 * @returns The report, holding nothing its writer added beside the contract.
 *
 * @example Storing a phase that ended
 * ```typescript
 * declare const body: PhaseReport
 *
 * phaseReportOf(body).phase // => 'plan'
 * ```
 */
export function phaseReportOf(report: PhaseReport): PhaseReport {
  return report.state === 'running'
    ? { schema: 1, phase: report.phase, state: 'running', startedAt: report.startedAt }
    : { schema: 1, phase: report.phase, state: 'ended', outcome: report.outcome, startedAt: report.startedAt, endedAt: report.endedAt }
}

/**
 * Copies an attempt's end with the members the contract names and no other.
 *
 * @param end - A document that passed the check of an end.
 * @returns The end, holding nothing its writer added beside the contract.
 *
 * @example Storing what the job that always runs said
 * ```typescript
 * declare const body: AttemptEnd
 *
 * endOf(body).outcome // => 'success'
 * ```
 */
export function endOf(end: AttemptEnd): AttemptEnd {
  const { legs } = end
  return { schema: 1, outcome: end.outcome, legs: legs === null ? null : fromEntries(keys(legs).map((leg) => [leg, legs[leg]])) }
}

/**
 * Copies a graph document with the members the contract names and no other. Its body is its producer's, and is kept whole.
 *
 * @param document - A document that passed the check of a graph.
 * @returns The envelope and the body.
 *
 * @example Storing the graph a main run planned from
 * ```typescript
 * declare const body: GraphDocument
 *
 * graphOf(body).body === body.body // => true
 * ```
 */
export function graphOf(document: GraphDocument): GraphDocument {
  return { schema: 1, commit: document.commit, generatedAt: document.generatedAt, body: document.body }
}
