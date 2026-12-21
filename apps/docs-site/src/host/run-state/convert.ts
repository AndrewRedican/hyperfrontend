import type {
  ChainStatus,
  Execution,
  ExecutionChain,
  ExecutionLane,
  ExecutionStage,
  ExecutionStatus,
  ExecutionTask,
  NearLimit,
  TaskState,
} from '@/lib/ci/execution'
import type { Environment, PlanReason, RunRecord, RunResults, TaskResult } from '@/lib/ci/model'
import type { AttemptSummary, PlanSummary, RunKind, RunSummary } from '@/lib/ci/run-browser'
import type {
  AttemptState,
  AttemptSummary as StateAttempt,
  EndedTaskState,
  LegState,
  NearLimitEntry,
  PlanReason as StateReason,
  QueuedRun,
  RunHeader,
  RunPlan,
  RunSummary as StateRun,
  RunTrigger,
  TaskState as StateTask,
} from '@hyperfrontend/forge/runs'
import { ENVIRONMENTS, branchOf, conclusionOf, spanOf } from '@/lib/ci/execution'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { max } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { values } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** The event words the page lists a run under, by what started it. */
const EVENTS: Readonly<Record<RunTrigger, string>> = {
  push: 'push',
  change: 'pull_request',
  manual: 'workflow_dispatch',
  schedule: 'schedule',
  other: 'other',
}

/** The pull request a merge commit's title names: a merge's own words, or a squash ending in the number. */
const MERGE_TITLE = /^Merge pull request #(\d+) /

/** A squash's title, which ends in the number. */
const SQUASH_TITLE = /\(#(\d+)\)$/

/**
 * Whether a leg's name is one of the environments the page draws.
 *
 * @param leg - The plan's name for the leg
 * @returns True for linux, windows and macos
 */
function isEnvironment(leg: string): leg is Environment {
  return (ENVIRONMENTS as readonly string[]).includes(leg)
}

/**
 * The branch a run is of: the one its ref names, else, for a pull request's run whose ref is its merge, the branch the change request
 * holds. A run written before the change request named its branch has none.
 *
 * @param header - What the run is
 * @returns The branch's short name, or null
 */
function branchOfHeader(header: RunHeader): string | null {
  return (header.ref === null ? null : branchOf(header.ref)) ?? header.change?.branch ?? null
}

/**
 * Where an attempt stands, in the page's words: anything not yet ended or abandoned is under way.
 *
 * @param status - The service's word
 * @returns `completed` or `in_progress`
 */
function statusOf(status: AttemptState['status']): ExecutionStatus {
  return status === 'ended' || status === 'abandoned' ? 'completed' : 'in_progress'
}

/**
 * The change request a run of the main branch merges: what the run wrote, else what the commit's title names.
 *
 * @param header - What the run is
 * @returns The pull request's number, or null
 */
function mergedOf(header: RunHeader): number | null {
  if (header.merges !== null) return Number(header.merges.id)
  const title = header.title?.trim() ?? ''
  const found = MERGE_TITLE.exec(title) ?? SQUASH_TITLE.exec(title)
  return found === null ? null : Number(found[1])
}

/**
 * What a run is for, from what started it and what it planned.
 *
 * @param run - The run as the service lists it
 * @returns A pull request, a merge, a push, a dispatch or a full run
 */
function kindOf(run: StateRun): RunKind {
  if (run.kind === 'change') return 'pull-request'
  if (run.header.trigger === 'manual' || run.header.trigger === 'schedule')
    return run.planned?.mode === 'all' || run.header.trigger === 'schedule' ? 'full' : 'dispatch'
  return mergedOf(run.header) === null ? 'push' : 'merge'
}

/**
 * One attempt of a run as the browser lists it.
 *
 * @param attempt - The attempt as the service sums it up
 * @param newest - Whether it is the run's newest, whose progress is known
 * @param run - The run it is of, whose plan counts its tasks
 * @returns The attempt as the browser lists it, with its progress where it is the newest and under way
 */
function attemptOf(attempt: StateAttempt, newest: boolean, run: StateRun): AttemptSummary {
  const status = statusOf(attempt.status)
  const total = run.planned?.tasks ?? null
  return {
    attempt: attempt.attempt,
    status,
    outcome: attempt.outcome,
    conclusion: attempt.outcome,
    startedAt: attempt.startedAt,
    endedAt: attempt.endedAt,
    executed: attempt.executed.filter(isEnvironment),
    actor: attempt.actor,
    progress: newest && status !== 'completed' && total !== null ? { ended: run.tasksEnded, total } : null,
  }
}

/**
 * A run the service lists, as the browser lists it.
 *
 * @param run - The run as the service sums it up
 * @returns The run
 */
export function summaryOfState(run: StateRun): RunSummary {
  const { header } = run
  const attempts = [...run.attempts].sort((left, right) => left.attempt - right.attempt)
  const listed = attempts.map((attempt) => attemptOf(attempt, attempt.attempt === run.ref.attempt, run))
  const last = listed.find((attempt) => attempt.attempt === run.ref.attempt) ?? listed[listed.length - 1]
  const kind = kindOf(run)
  const plan: PlanSummary | null =
    run.planned === null
      ? null
      : {
          mode: run.planned.mode,
          main: run.planned.main,
          environments: run.planned.legs.filter(isEnvironment),
          chains: run.planned.chains,
          tasks: run.planned.tasks,
        }
  const startedAt = last?.startedAt ?? header.startedAt
  return {
    id: Number(run.ref.run),
    number: header.sequence ?? 0,
    workflow: run.kind === 'main' ? 'ci' : 'pr',
    kind,
    pr: run.kind === 'change' ? (header.change === null ? null : Number(header.change.id)) : mergedOf(header),
    event: EVENTS[header.trigger],
    actor: header.actor,
    scheduled: header.trigger === 'schedule',
    sha: header.commit,
    branch: branchOfHeader(header),
    title: header.change?.title ?? header.title,
    url: header.url ?? '',
    attempt: run.ref.attempt,
    attempts: listed,
    status: statusOf(run.status),
    outcome: run.outcome,
    conclusion: run.outcome,
    plan,
    startedAt,
    endedAt: run.endedAt,
    at: startedAt ?? run.runReceivedAt,
  }
}

/**
 * A run the list does not reach, from one of its attempts read by itself: the run as the browser lists one, with that attempt as the only one known.
 *
 * @param state - The attempt as the service answers it
 * @returns The run, its newest attempt being the one read
 */
export function summaryOfAttempt(state: AttemptState): RunSummary {
  // why: the service's own list gives an attempt that changes no more the time of its last change as its end
  const endedAt = state.status === 'ended' || state.status === 'abandoned' ? state.updatedAt : null
  return summaryOfState({
    ref: state.ref,
    header: state.header,
    kind: state.kind,
    status: state.status,
    outcome: state.outcome,
    planned: state.planned,
    tasksEnded: values(state.tasks).reduce((count, tasks) => count + tasks.filter((task) => task.state === 'ended').length, 0),
    endedAt,
    runReceivedAt: state.runReceivedAt,
    attempts: [
      {
        attempt: state.ref.attempt,
        status: state.status,
        outcome: state.outcome,
        startedAt: state.header.startedAt,
        endedAt,
        actor: state.header.actor,
        executed: state.legs.filter((leg) => leg.carriedFrom === null).map((leg) => leg.leg),
      },
    ],
  })
}

/**
 * A run the host has queued and that has opened no attempt, as the browser lists one: queued, with nothing planned, started or
 * numbered yet, and ordered by when the host queued it.
 *
 * @param run - The run as the service lists the queued ones
 * @returns The run, its one attempt the one it will open
 */
export function summaryOfQueued(run: QueuedRun): RunSummary {
  const { ref, change, trigger, actor } = run
  return {
    id: Number(ref.run),
    // why: the host numbers a run in its workflow once it starts, and the queued list does not carry it
    number: 0,
    workflow: trigger === 'change' ? 'pr' : 'ci',
    kind: trigger === 'change' ? 'pull-request' : trigger === 'schedule' ? 'full' : trigger === 'manual' ? 'dispatch' : 'push',
    pr: change === null ? null : Number(change.id),
    event: EVENTS[trigger],
    actor,
    scheduled: trigger === 'schedule',
    sha: run.commit,
    branch: run.branch ?? change?.branch ?? null,
    title: change?.title ?? null,
    url: run.url ?? '',
    attempt: ref.attempt,
    attempts: [
      {
        attempt: ref.attempt,
        status: 'queued',
        outcome: null,
        conclusion: null,
        startedAt: null,
        endedAt: null,
        executed: null,
        actor,
        progress: null,
      },
    ],
    status: 'queued',
    outcome: null,
    conclusion: null,
    plan: null,
    startedAt: null,
    endedAt: null,
    at: run.queuedAt,
  }
}

/**
 * The queued runs the page shows beside the list: each one of a run the list does not hold, since a run the list holds is shown by
 * its own row, and the service may list a run's first write before the queued list forgets it.
 *
 * @param queued - The runs the host has queued, newest first
 * @param listed - The runs the list holds
 * @returns The queued runs of runs the list lacks, newest first
 */
export function queuedBeside(queued: readonly QueuedRun[], listed: readonly RunSummary[]): RunSummary[] {
  const ids = listed.map((run) => run.id)
  return queued.map(summaryOfQueued).filter((run) => !ids.includes(run.id))
}

/**
 * The reasons of a task, in the page's own shape.
 *
 * @param reasons - The reasons as the plan carries them
 * @returns The same, copied
 */
function reasonsOf(reasons: readonly StateReason[]): PlanReason[] {
  return reasons.map((reason) => ({ rule: reason.rule, file: reason.file, path: [...reason.path], message: reason.message }))
}

/**
 * How a task ended, as the page words it: a task whose report a later one contradicted reads as failed.
 *
 * @param task - The task's ended state
 * @returns The task's own outcome, or failure for a contradicted one
 */
function endedOutcome(task: EndedTaskState): TaskState {
  return task.conflict ? 'failure' : task.outcome
}

/**
 * The tests of an ended task that passed close to their time limit, in the page's own shape.
 *
 * @param entries - What the report holds: absent in a report written before it could say, null where none passed close
 * @returns The entries, copied, or none
 */
function nearLimitOf(entries: readonly NearLimitEntry[] | null | undefined): NearLimit[] {
  return (entries ?? []).map((entry) => ({ file: entry.file, test: entry.test, durationMs: entry.durationMs, limitMs: entry.limitMs }))
}

/**
 * Where a task stands that has no ended report.
 *
 * @param task - The task's state, or undefined where the leg holds none
 * @param needs - What must succeed first
 * @param ended - The ended tasks of the leg, by id
 * @param laneDone - Whether the leg's job is over
 * @param laneStarted - Whether the leg's job has begun
 * @returns Once the job is over, unended for a task that started and unknown for one that never did; before that, queued until the job begins, ready while the task runs or may, else blocked
 */
function pendingState(
  task: StateTask | undefined,
  needs: readonly string[],
  ended: ReadonlyMap<string, TaskState>,
  laneDone: boolean,
  laneStarted: boolean
): TaskState {
  if (laneDone) return task === undefined ? 'unknown' : 'unended'
  if (task !== undefined) return 'ready'
  if (!laneStarted) return 'queued'
  return needs.every((need) => ended.get(need) === 'success') ? 'ready' : 'blocked'
}

/**
 * A leg's job as the page draws it.
 *
 * @param environment - The leg
 * @param leg - Its state, or undefined where the service holds none
 * @param settled - Whether the attempt ended or was abandoned
 * @returns The lane: queued before the leg reports, running until it ends, completed once it or the attempt ends
 */
function laneOf(environment: Environment, leg: LegState | undefined, settled: boolean): ExecutionLane {
  const ended = leg?.state === 'ended'
  const carried = leg !== undefined && leg.carriedFrom !== null
  return {
    environment,
    status: ended || settled ? 'completed' : leg === undefined ? 'queued' : 'running',
    conclusion: leg?.outcome ?? null,
    startedAt: leg?.startedAt ?? null,
    endedAt: leg?.state === 'ended' ? leg.endedAt : null,
    url: leg?.url ?? null,
    complete: leg?.state === 'ended' && leg.complete,
    carried,
    ranIn: carried ? leg.carriedFrom : null,
  }
}

/**
 * The execution the service holds for one attempt: the plan's chains with each task's report, each leg's job and each phase.
 *
 * @param state - The attempt as the service answers it
 * @param plan - Its plan, or null before it was written or when it could not be read; the legs are then the ones the attempt itself names
 * @param readAt - When the attempt was read
 * @returns The execution, carrying when the page read it and when the run last reported
 */
export function fromState(state: AttemptState, plan: RunPlan | null, readAt: number): Execution {
  const settled = state.status === 'ended' || state.status === 'abandoned'
  const environments = (plan?.legs ?? state.planned?.legs ?? []).filter(isEnvironment)
  const legs = createMap(state.legs.map((leg) => [leg.leg, leg] as const))
  const lanes = ENVIRONMENTS.filter((environment) => environments.includes(environment)).map((environment) =>
    laneOf(environment, legs.get(environment), settled)
  )
  const laneDone = (environment: Environment): boolean => lanes.find((lane) => lane.environment === environment)?.status === 'completed'
  const chains: ExecutionChain[] = [...(plan?.chains ?? [])]
    .filter((chain) => isEnvironment(chain.leg))
    .sort((left, right) => left.order - right.order)
    .map((chain) => {
      const environment = chain.leg as Environment
      const reports = createMap((state.tasks[chain.leg] ?? []).map((task) => [task.id, task] as const))
      const ended = createMap<string, TaskState>()
      for (const [id, task] of reports) if (task.state === 'ended') ended.set(id, endedOutcome(task))
      const done = laneDone(environment)
      const started = legs.has(chain.leg)
      const tasks: ExecutionTask[] = chain.tasks.map((task) => {
        const report = reports.get(task.id)
        const startedAt = report?.startedAt ?? null
        const endedAt = report?.state === 'ended' ? report.endedAt : null
        return {
          id: task.id,
          project: chain.project,
          target: task.target,
          environment,
          weight: task.weight,
          needs: task.needs,
          state: report?.state === 'ended' ? endedOutcome(report) : pendingState(report, task.needs, ended, done, started),
          exitCode: report?.state === 'ended' ? report.exitCode : null,
          detail: report?.state === 'ended' ? report.detail : null,
          startedAt,
          endedAt,
          durationMs: startedAt === null || endedAt === null ? null : endedAt - startedAt,
          reasons: reasonsOf(task.reasons),
          reasonsOmitted: task.reasonsOmitted,
          nearLimit: report?.state === 'ended' ? nearLimitOf(report.nearLimit) : [],
        }
      })
      const span = spanOf(
        tasks.map((task) => task.startedAt),
        tasks.map((task) => task.endedAt)
      )
      const anyMoved = tasks.some((task) => task.startedAt !== null || task.endedAt !== null)
      const allEnded = tasks.every((task) => ended.has(task.id))
      const status: ChainStatus = allEnded
        ? conclusionOf(tasks.map((task) => task.state))
        : done
          ? 'incomplete'
          : anyMoved
            ? 'running'
            : 'queued'
      return { project: chain.project, environment, order: chain.order, tasks, status, startedAt: span.start, endedAt: span.end, url: null }
    })
  const stages: ExecutionStage[] = state.phases.map((phase) => ({
    name: phase.phase,
    status: phase.state === 'ended' ? 'completed' : 'running',
    conclusion: phase.state === 'ended' ? phase.outcome : null,
    startedAt: phase.startedAt,
    endedAt: phase.state === 'ended' ? phase.endedAt : null,
    url: phase.url ?? null,
    carried: false,
  }))
  const own = lanes.filter((lane) => !lane.carried)
  const ends = [...own.map((lane) => lane.endedAt), ...stages.map((stage) => stage.endedAt)]
  const status = statusOf(state.status)
  return {
    run: {
      id: Number(state.ref.run),
      number: state.header.sequence ?? 0,
      attempt: state.ref.attempt,
      sha: state.header.commit,
      branch: branchOfHeader(state.header),
      event: EVENTS[state.header.trigger],
      url: state.header.url ?? '',
      workflow: state.kind === 'main' ? 'ci' : 'pr',
    },
    status,
    outcome: state.outcome,
    conclusion: state.outcome,
    abandoned: state.status === 'abandoned',
    plan:
      plan === null
        ? null
        : {
            mode: plan.mode,
            main: plan.main,
            base: plan.base,
            head: plan.head,
            environments,
            skipped: plan.skipped.length,
          },
    chains,
    lanes,
    stages,
    clock: { start: state.header.startedAt, end: status === 'completed' ? (spanOf([], ends).end ?? state.updatedAt) : readAt },
    readAt,
    updatedAt: state.updatedAt,
  }
}

/**
 * An ended attempt the service holds, in the shape of a run's record: what the estimates read the durations of tasks from.
 *
 * @param state - The attempt
 * @param plan - Its plan
 * @returns A record of the attempt: its plan, and each leg's ended tasks as results
 */
export function recordOfState(state: AttemptState, plan: RunPlan): RunRecord {
  const execution = fromState(state, plan, state.updatedAt)
  const results: Partial<Record<Environment, RunResults>> = {}
  for (const lane of execution.lanes) {
    const tasks: TaskResult[] = execution.chains
      .filter((chain) => chain.environment === lane.environment)
      .flatMap((chain) => chain.tasks)
      .flatMap((task) =>
        task.state === 'success' || task.state === 'failure' || task.state === 'skipped' || task.state === 'cancelled'
          ? [
              {
                id: task.id,
                project: task.project,
                target: task.target,
                environment: task.environment,
                outcome: task.state,
                exitCode: task.exitCode,
                detail: task.detail,
                startedAt: task.startedAt,
                endedAt: task.endedAt,
                durationMs: task.durationMs ?? 0,
              },
            ]
          : []
      )
    const startedAt = lane.startedAt ?? 0
    const endedAt = lane.endedAt ?? startedAt
    results[lane.environment] = {
      environment: lane.environment,
      startedAt,
      endedAt,
      durationMs: max(0, endedAt - startedAt),
      complete: lane.complete,
      tasks,
      run: { id: execution.run.id, attempt: lane.ranIn ?? execution.run.attempt },
    }
  }
  return {
    schema: 1,
    run: {
      id: execution.run.id,
      number: execution.run.number,
      attempt: execution.run.attempt,
      sha: execution.run.sha,
      ref: state.header.ref ?? '',
      event: execution.run.event,
      url: execution.run.url,
    },
    recordedAt: state.updatedAt,
    plan: {
      base: plan.base,
      head: plan.head,
      mode: plan.mode,
      main: plan.main,
      chains: execution.chains.map((chain) => ({
        project: chain.project,
        environment: chain.environment,
        order: chain.order,
        tasks: chain.tasks.map((task) => ({
          id: task.id,
          project: task.project,
          target: task.target,
          environment: task.environment,
          needs: [...task.needs],
          weight: task.weight,
          reasons: [...task.reasons],
          reasonsOmitted: task.reasonsOmitted,
        })),
      })),
      skipped: [],
      environments: execution.plan?.environments.slice() ?? [],
    },
    results,
  }
}
