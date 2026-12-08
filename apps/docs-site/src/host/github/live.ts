import type {
  ChainStatus,
  Execution,
  ExecutionChain,
  ExecutionLane,
  ExecutionStage,
  ExecutionStatus,
  ExecutionTask,
  JobStatus,
  TaskState,
  Workflow,
} from '@/lib/ci/execution'
import type { ChainState, CompactPlan, Environment, RunOutcome } from '@/lib/ci/model'
import type { GitHubCheckRun, GitHubJob, GitHubRun } from './model'
import { ENVIRONMENTS, conclusionOf, epochOf, spanOf } from '@/lib/ci/execution'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'

/** The name of the check run carrying the plan. */
export const PLAN_CHECK_NAME = 'pipeline plan'

/** The conclusions GitHub gives a job or run that did not succeed, cancel or get skipped. */
const FAILURE_CONCLUSIONS: readonly string[] = ['failure', 'timed_out', 'startup_failure', 'action_required', 'stale']

/**
 * Which workflow a run's file is.
 *
 * @param path - The workflow file, such as `.github/workflows/ci-main.yml`
 * @returns `ci`, `pr` or `other`
 */
export function workflowOf(path: string): Workflow {
  if (path.endsWith('/ci-main.yml')) return 'ci'
  if (path.endsWith('/ci-pr.yml')) return 'pr'
  return 'other'
}

/**
 * The outcome a conclusion maps to.
 *
 * @param conclusion - A conclusion as GitHub words it, or null
 * @returns The outcome, or null for none yet or one that maps to nothing
 */
export function outcomeOfConclusion(conclusion: string | null): RunOutcome | null {
  if (conclusion === 'success') return 'success'
  if (conclusion === 'cancelled') return 'cancelled'
  if (conclusion !== null && FAILURE_CONCLUSIONS.includes(conclusion)) return 'failure'
  return null
}

/** A document stamped with the schema the page reads. */
interface Versioned {
  /** The schema */
  schema: 1
}

/**
 * The JSON a check run's text carries, when it carries the expected schema.
 *
 * @param text - The text, or null
 * @returns The parsed value, or null
 */
function carried<Value extends Versioned>(text: string | null): Value | null {
  if (text === null) return null
  try {
    const value = parse(text) as Value
    return value.schema === 1 ? value : null
  } catch {
    return null
  }
}

/**
 * Where a check run stands.
 *
 * @param run - The check run
 * @returns Queued, running or completed
 */
function jobStatusOf(run: GitHubCheckRun): JobStatus {
  return run.status === 'completed' ? 'completed' : run.status === 'queued' ? 'queued' : 'running'
}

/**
 * The state of a task its chain's check run has not listed as ended.
 *
 * @param chainStatus - Where the chain stands
 * @param needs - The task's needs
 * @param ended - The ended tasks of the chain, by id
 * @param laneDone - Whether the environment's job has completed
 * @returns Unknown when the job is over, queued before the chain started, blocked behind a need, else ready
 */
function pendingState(
  chainStatus: JobStatus,
  needs: readonly string[],
  ended: ReadonlyMap<string, ChainState['tasks'][number]>,
  laneDone: boolean
): TaskState {
  if (laneDone) return 'unknown'
  if (chainStatus === 'queued') return 'queued'
  return needs.every((need) => ended.get(need)?.outcome === 'success') ? 'ready' : 'blocked'
}

/** The run and attempt a check run says wrote it. */
interface CheckOrigin {
  /** The run id */
  run: number
  /** The attempt */
  attempt: number
}

/**
 * The run and attempt a check run says wrote it.
 *
 * @param check - The check run
 * @returns The origin its `external_id` names, or null when it names none
 */
function originOf(check: GitHubCheckRun): CheckOrigin | null {
  const match = /^(\d+)\/(\d+)$/.exec(check.external_id ?? '')
  return match === null ? null : { run: Number(match[1]), attempt: Number(match[2]) }
}

/** Which attempt of a run a live read is of. */
export interface AttemptWindow {
  /** When the attempt after the one read started, or null when the one read is the newest */
  nextStartedAt?: number | null
}

/**
 * The check runs that describe one attempt of a run, one per name, out of every check run read
 * for it. A suite is shared by every run on the commit and by every attempt of a run, so a name
 * can come several times. A check run that names its origin belongs to that run and attempt; one
 * that names none is placed by its start: not before the run was created, and before the next
 * attempt started. Of several, the newest describes the attempt: a job or chain the attempt did
 * not execute again is the one an earlier attempt left.
 *
 * @param run - The run, as of the attempt read
 * @param checkRuns - Every check run read
 * @param nextStartedAt - When the next attempt started, or null
 * @returns The check runs by name
 */
function attemptChecks(run: GitHubRun, checkRuns: readonly GitHubCheckRun[], nextStartedAt: number | null): Map<string, GitHubCheckRun> {
  const created = epochOf(run.created_at)
  const picked = createMap<string, GitHubCheckRun>()
  const rank = (check: GitHubCheckRun): [number, number, number] => [
    originOf(check)?.attempt ?? 0,
    epochOf(check.started_at) ?? Infinity,
    check.id,
  ]
  for (const check of checkRuns) {
    const origin = originOf(check)
    const started = epochOf(check.started_at)
    const belongs =
      origin !== null
        ? origin.run === run.id && origin.attempt <= run.run_attempt
        : started === null || ((created === null || started >= created) && (nextStartedAt === null || started < nextStartedAt))
    if (!belongs) continue
    const held = picked.get(check.name)
    if (held === undefined) {
      picked.set(check.name, check)
      continue
    }
    const [left, right] = [rank(held), rank(check)]
    const order = right[0] - left[0] || right[1] - left[1] || right[2] - left[2]
    if (order > 0) picked.set(check.name, check)
  }
  return picked
}

/**
 * The jobs of an attempt in the shape of their check runs, which they are.
 *
 * @param jobs - The jobs GitHub lists for the attempt
 * @returns One check run per job, carrying no output
 */
export function jobsAsChecks(jobs: readonly GitHubJob[]): GitHubCheckRun[] {
  return jobs.map((job) => ({
    id: job.id,
    name: job.name,
    status: job.status,
    conclusion: job.conclusion,
    started_at: job.started_at,
    completed_at: job.completed_at,
    html_url: job.html_url,
    output: { title: null, summary: null, text: null },
    check_suite: { id: 0 },
  }))
}

/**
 * The execution the check runs describe for one attempt of a run: the plan from the
 * `pipeline plan` check run, each chain from its own check run, the environments and the other
 * jobs from theirs. A job the attempt did not execute again is marked as carried over, and a
 * chain check an earlier attempt left on an environment this attempt executes again is not read
 * as this attempt's.
 *
 * @param run - The run as GitHub lists it, as of the attempt read
 * @param checkRuns - Every check run read for it
 * @param readAt - When they were read, epoch milliseconds
 * @param window - When the next attempt started, for an attempt that is not the newest
 * @returns The execution
 */
export function fromLive(run: GitHubRun, checkRuns: readonly GitHubCheckRun[], readAt: number, window: AttemptWindow = {}): Execution {
  const started = epochOf(run.run_started_at) ?? epochOf(run.created_at)
  const picked = attemptChecks(run, checkRuns, window.nextStartedAt ?? null)
  const isCarried = (check: GitHubCheckRun): boolean => {
    if (run.run_attempt <= 1) return false
    const origin = originOf(check)
    if (origin !== null) return origin.attempt < run.run_attempt
    const at = epochOf(check.started_at)
    return at !== null && started !== null && at < started
  }
  const earlier = (check: GitHubCheckRun): number | null => originOf(check)?.attempt ?? (run.run_attempt === 2 ? 1 : null)
  const planRun = picked.get(PLAN_CHECK_NAME) ?? null
  const compact = planRun === null ? null : carried<CompactPlan>(planRun.output.text)
  const chainRuns = createMap<string, GitHubCheckRun>()
  const laneRuns = createMap<Environment, GitHubCheckRun>()
  const stages: ExecutionStage[] = []
  for (const check of picked.values()) {
    if (check === planRun) continue
    if ((ENVIRONMENTS as readonly string[]).includes(check.name)) {
      laneRuns.set(check.name as Environment, check)
      continue
    }
    if (/ \((linux|windows|macos)\)$/.test(check.name)) {
      chainRuns.set(check.name, check)
      continue
    }
    stages.push({
      name: check.name,
      status: jobStatusOf(check),
      conclusion: check.conclusion,
      startedAt: epochOf(check.started_at),
      endedAt: epochOf(check.completed_at),
      url: check.html_url,
      carried: isCarried(check),
    })
  }
  const environments = compact?.environments ?? ENVIRONMENTS.filter((environment) => laneRuns.has(environment))
  const lanes: ExecutionLane[] = ENVIRONMENTS.filter((environment) => environments.includes(environment)).map((environment) => {
    const found = laneRuns.get(environment) ?? null
    const status = found === null ? 'queued' : jobStatusOf(found)
    const over = found !== null && isCarried(found)
    return {
      environment,
      status,
      conclusion: found?.conclusion ?? null,
      startedAt: epochOf(found?.started_at),
      endedAt: epochOf(found?.completed_at),
      url: found?.html_url ?? null,
      complete: status === 'completed',
      carried: over,
      ranIn: over && found !== null ? earlier(found) : null,
    }
  })
  const laneOf = (environment: Environment): ExecutionLane | undefined => lanes.find((lane) => lane.environment === environment)
  const laneDone = (environment: Environment): boolean => laneOf(environment)?.status === 'completed'
  const chains: ExecutionChain[] = [...(compact?.chains ?? [])]
    .sort((left, right) => left.order - right.order)
    .map((chain) => {
      const listed = chainRuns.get(`${chain.project} (${chain.environment})`) ?? null
      // why: a chain's check run opens when its first task ends, so until then the newest one by its name is the one the attempt before left
      const found = listed !== null && isCarried(listed) && laneOf(chain.environment)?.carried !== true ? null : listed
      const state = found === null ? null : carried<ChainState>(found.output.text)
      const ended = createMap((state?.tasks ?? []).map((task) => [task.id, task] as const))
      const chainStatus: JobStatus = found === null ? 'queued' : jobStatusOf(found)
      const tasks: ExecutionTask[] = chain.tasks.map((task) => {
        const result = ended.get(task.id) ?? null
        const startedAt = result?.startedAt ?? null
        const endedAt = result?.endedAt ?? null
        return {
          id: task.id,
          project: chain.project,
          target: task.target,
          environment: chain.environment,
          weight: task.weight,
          needs: task.needs,
          state: result?.outcome ?? pendingState(chainStatus, task.needs, ended, laneDone(chain.environment)),
          exitCode: result?.exitCode ?? null,
          detail: result?.detail ?? null,
          startedAt,
          endedAt,
          durationMs: startedAt === null || endedAt === null ? null : endedAt - startedAt,
          reasons: [],
          reasonsOmitted: 0,
        }
      })
      const status: ChainStatus =
        chainStatus === 'completed'
          ? tasks.some((task) => task.state === 'unknown')
            ? 'incomplete'
            : (outcomeOfConclusion(found?.conclusion ?? null) ?? conclusionOf(tasks.map((task) => task.state)))
          : chainStatus === 'running'
            ? 'running'
            : laneDone(chain.environment)
              ? 'incomplete'
              : 'queued'
      return {
        project: chain.project,
        environment: chain.environment,
        order: chain.order,
        tasks,
        status,
        startedAt: epochOf(found?.started_at),
        endedAt: epochOf(found?.completed_at),
        url: found?.html_url ?? null,
      }
    })
  const status: ExecutionStatus = run.status === 'completed' ? 'completed' : run.status === 'queued' ? 'queued' : 'in_progress'
  const ends = [
    ...lanes.filter((lane) => !lane.carried).map((lane) => lane.endedAt),
    ...stages.filter((stage) => !stage.carried).map((stage) => stage.endedAt),
    epochOf(run.updated_at),
  ]
  return {
    source: 'live',
    run: {
      id: run.id,
      number: run.run_number,
      attempt: run.run_attempt,
      sha: run.head_sha,
      branch: run.head_branch,
      event: run.event,
      url: run.html_url,
      workflow: workflowOf(run.path),
    },
    status,
    outcome: outcomeOfConclusion(run.conclusion),
    conclusion: run.conclusion,
    plan:
      compact === null
        ? null
        : {
            mode: compact.mode,
            main: compact.main,
            base: compact.base,
            head: compact.head,
            environments: compact.environments,
            skipped: compact.skipped,
            truncated: compact.truncated,
          },
    chains,
    lanes,
    stages: stages.sort((left, right) => (left.startedAt ?? 0) - (right.startedAt ?? 0)),
    clock: { start: started, end: status === 'completed' ? spanOf([], ends).end : readAt },
    readAt,
  }
}

/**
 * The plan check run of a run among those of its commit. A check run that names the run is its
 * own. One that names none is placed by time: a pull request's plan and chains land in a suite
 * of their own, so the one that started first after the run was created is the run's.
 *
 * @param candidates - The commit's check runs named for the plan
 * @param createdAt - When the run was created, or null
 * @param runId - The run, or null to go by time alone
 * @returns The run's plan check run, or null when the commit has none
 */
export function planCheckFor(
  candidates: readonly GitHubCheckRun[],
  createdAt: number | null,
  runId: number | null = null
): GitHubCheckRun | null {
  const timed = candidates.map((check) => ({ check, at: epochOf(check.started_at) ?? 0 })).sort((left, right) => left.at - right.at)
  const own = timed.filter((entry) => runId !== null && originOf(entry.check)?.run === runId)
  if (own.length > 0) return (own[own.length - 1] as (typeof own)[number]).check
  const unnamed = timed.filter((entry) => originOf(entry.check) === null)
  const after = createdAt === null ? null : unnamed.find((entry) => entry.at >= createdAt)
  return after?.check ?? unnamed[unnamed.length - 1]?.check ?? null
}

/**
 * The compact plan a `pipeline plan` check run carries.
 *
 * @param check - The check run
 * @returns The plan, or null when its text is not one
 */
export function planOfCheck(check: GitHubCheckRun): CompactPlan | null {
  return carried<CompactPlan>(check.output.text)
}
