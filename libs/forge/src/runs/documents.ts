import type { CoverageCount, RunPlan, RunTrigger } from './model'
import type { RunStateName } from './names'
import type { Rule } from './rules'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { MAX_SAFE_INTEGER, MIN_SAFE_INTEGER, POSITIVE_INFINITY } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { RUN_BOUNDS } from './bounds'
import { isRunStateName } from './names'
import {
  both,
  flag,
  integer,
  list,
  matching,
  nullable,
  oneOf,
  optional,
  originTime,
  pageAddress,
  present,
  shape,
  table,
  text,
  time,
  variants,
} from './rules'

/** A document a write carries, or the list of queued runs a read answers, by the short name of what it says. */
export type WireKind = 'header' | 'plan' | 'leg' | 'tasks' | 'phase' | 'end' | 'graph' | 'queued'

/** What a kind of document is held to. */
export interface DocumentRule {
  /** The most bytes of JSON text it may weigh. */
  readonly maxBytes: number
  /** The rule of its members. */
  readonly rule: Rule
}

// note: Every trigger a run has; the type holds the list to the union a header's member is declared with.
const TRIGGERS: readonly RunTrigger[] = ['push', 'change', 'manual', 'schedule', 'other']

// note: What a job outside the tasks ends as; a task has a fourth word, for one that was skipped.
const ENDS: readonly string[] = ['success', 'failure', 'cancelled']

/**
 * Builds the rule of a name of one kind.
 *
 * @param kind - Which kind of name the member is.
 * @returns The rule.
 */
function named(kind: RunStateName): Rule {
  return (value) => (typeof value === 'string' && isRunStateName(kind, value) ? null : '')
}

/**
 * Checks what no single member of a plan can say: every chain is on a leg of the plan, and no leg and no plan has too many tasks.
 *
 * @param value - A plan whose members hold.
 * @returns `null`, or the path of the chain that breaks a bound.
 */
function planTotals(value: unknown): string | null {
  const plan = value as RunPlan
  const onLeg = createMap<string, number>()
  let inAll = 0
  for (const [index, { leg, tasks }] of plan.chains.entries()) {
    if (!plan.legs.includes(leg)) {
      return `chains[${index}].leg`
    }
    const legTasks = (onLeg.get(leg) ?? 0) + tasks.length
    onLeg.set(leg, legTasks)
    inAll += tasks.length
    if (legTasks > RUN_BOUNDS.legTasks || inAll > RUN_BOUNDS.planTasks) {
      return `chains[${index}].tasks`
    }
  }
  return null
}

/**
 * Builds what each kind of document is held to. The rules read the bounds, properties of an object a bundler cannot see into, so the
 * table is built by one call it is told is pure, and a bundle that reads none of it drops it.
 *
 * @returns The rule of each kind of document, by its short name.
 */
function documentRules(): Readonly<Record<WireKind, DocumentRule>> {
  const objectId = matching(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/)

  const nodeRelease = matching(/^v\d+\.\d+\.\d+[\w.+-]*$/, 64)

  const taskId = matching(/^[!-~]{1,160}$/)

  const count = integer(0, MAX_SAFE_INTEGER)

  const anyInteger = integer(MIN_SAFE_INTEGER, MAX_SAFE_INTEGER)

  const changeLink = shape({ id: named('change'), title: nullable(text(256)), branch: optional(nullable(text(255))) })

  const attemptRef = shape({ host: named('host'), run: named('run'), attempt: integer(1, 999) })

  const tested = shape({ tree: objectId, head: nullable(objectId), base: nullable(objectId), merge: nullable(objectId) })

  const origin = shape({
    ref: nullable(attemptRef),
    commit: nullable(objectId),
    url: nullable(pageAddress),
    tree: objectId,
    node: nodeRelease,
    endedAt: originTime,
  })

  const reasons = list(
    shape({ rule: text(64), file: nullable(text(512)), path: list(text(200), 16), message: text(512) }),
    RUN_BOUNDS.taskReasons
  )

  const task = shape({
    id: taskId,
    target: matching(/^[!-~]{1,64}$/),
    needs: list(taskId, RUN_BOUNDS.taskNeeds),
    weight: oneOf(['light', 'heavy']),
    reasons,
    reasonsOmitted: count,
    inherited: nullable(origin),
  })

  const chain = shape({ project: named('project'), leg: named('leg'), order: anyInteger, tasks: list(task, RUN_BOUNDS.legTasks) })

  const header = shape({
    commit: objectId,
    ref: nullable(text(255)),
    trigger: oneOf(TRIGGERS),
    change: nullable(changeLink),
    merges: nullable(changeLink),
    actor: nullable(text(128)),
    title: nullable(text(256)),
    url: nullable(pageAddress),
    sequence: nullable(count),
    startedAt: time,
  })

  const plan = both(
    shape({
      base: text(255),
      head: nullable(text(255)),
      mode: oneOf(['affected', 'all']),
      main: flag,
      legs: list(named('leg'), RUN_BOUNDS.planLegs),
      chains: list(chain, POSITIVE_INFINITY),
      skipped: list(shape({ task: taskId, reasons, reasonsOmitted: count }), RUN_BOUNDS.skippedTasks),
      tested: nullable(tested),
    }),
    planTotals
  )

  // magic: the largest count a coverage figure may hold, the largest 32-bit signed integer
  const COVERAGE_MAX = 2147483647

  const coverageCount = both(shape({ covered: integer(0, COVERAGE_MAX), total: integer(0, COVERAGE_MAX) }), (value) => {
    const { covered, total } = value as CoverageCount
    return covered <= total ? null : 'covered'
  })

  const coverage = optional(nullable(shape({ lines: coverageCount, branches: coverageCount, functions: coverageCount })))

  const nearLimit = optional(
    nullable(
      list(shape({ file: nullable(text(512)), test: nullable(text(512)), durationMs: count, limitMs: count }), RUN_BOUNDS.nearLimitEntries)
    )
  )

  const jobPage = optional(nullable(pageAddress))

  const leg = variants('state', {
    running: shape({ leg: named('leg'), startedAt: time, node: nodeRelease, tested: nullable(tested), url: jobPage }),
    ended: shape({
      leg: named('leg'),
      startedAt: time,
      endedAt: time,
      complete: flag,
      node: nodeRelease,
      tested: nullable(tested),
      url: jobPage,
    }),
  })

  const taskReport = variants('state', {
    running: shape({ id: taskId, startedAt: time }),
    ended: shape({
      id: taskId,
      outcome: oneOf([...ENDS, 'skipped']),
      exitCode: nullable(anyInteger),
      detail: nullable(text(512)),
      startedAt: nullable(time),
      endedAt: nullable(time),
      inherited: nullable(origin),
      coverage,
      nearLimit,
    }),
  })

  // note: A phase's name has no shape of its own: the service holds it to the names it lists for the repository.
  const phaseName = text(POSITIVE_INFINITY, 1)

  const phase = variants('state', {
    running: shape({ phase: phaseName, startedAt: time, url: jobPage }),
    ended: shape({ phase: phaseName, outcome: oneOf(ENDS), startedAt: nullable(time), endedAt: time, url: jobPage }),
  })

  const queuedRun = shape({
    ref: attemptRef,
    commit: objectId,
    branch: nullable(text(255)),
    change: nullable(changeLink),
    trigger: oneOf(TRIGGERS),
    workflow: text(255, 1),
    url: nullable(pageAddress),
    actor: nullable(text(128)),
    queuedAt: time,
  })

  return freeze({
    header: { maxBytes: RUN_BOUNDS.headerBytes, rule: header },
    plan: { maxBytes: RUN_BOUNDS.planBytes, rule: plan },
    leg: { maxBytes: RUN_BOUNDS.legReportBytes, rule: leg },
    tasks: { maxBytes: RUN_BOUNDS.taskReportsBytes, rule: shape({ tasks: list(taskReport, RUN_BOUNDS.taskReports, 1) }) },
    phase: { maxBytes: RUN_BOUNDS.phaseReportBytes, rule: phase },
    end: {
      maxBytes: RUN_BOUNDS.endBytes,
      rule: shape({ outcome: oneOf(ENDS), legs: nullable(table(named('leg'), oneOf(ENDS), RUN_BOUNDS.planLegs)) }),
    },
    graph: { maxBytes: RUN_BOUNDS.graphBytes, rule: shape({ commit: objectId, generatedAt: time, body: present }) },
    // note: A read's answer, never a write's body: its size follows from how many runs it may hold.
    queued: { maxBytes: POSITIVE_INFINITY, rule: shape({ runs: list(queuedRun, RUN_BOUNDS.queuedRuns) }) },
  })
}

/** What each kind of document a write carries is held to. */
export const DOCUMENTS: Readonly<Record<WireKind, DocumentRule>> = /*#__PURE__*/ documentRules()
