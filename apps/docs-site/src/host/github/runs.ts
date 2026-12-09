import type { Workflow, ExecutionStatus } from '@/lib/ci/execution'
import type { AttemptEntry, RunIndex, RunIndexEntry } from '@/lib/ci/model'
import type { AttemptSummary, Observation, Observations, PlanSummary, Plans, RunKind, RunSummary } from '@/lib/ci/run-browser'
import type { GitHubRun } from './model'
import { epochOf } from '@/lib/ci/execution'
import { attemptKey } from '@/lib/ci/run-browser'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { max, min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { outcomeOfConclusion, workflowOf } from './live'

/** The login GitHub gives a run a workflow started, as the weekly full run is. */
export const WORKFLOW_ACTOR = 'github-actions[bot]'

/** The pull request a title names. */
interface TitledPull {
  /** The pull request number */
  number: number
  /** The branch merged, or null when the title does not say */
  branch: string | null
}

/**
 * The pull request a commit title names: GitHub's merge commit, or a squash that ends in the number.
 *
 * @param title - The title, or null
 * @returns The pull request, or null when the title names none
 */
export function pullOfTitle(title: string | null): TitledPull | null {
  if (title === null) return null
  const merge = /^Merge pull request #(\d+) from [^/\s]+\/(\S+)/.exec(title)
  if (merge !== null) return { number: Number(merge[1]), branch: merge[2] as string }
  const squash = /\(#(\d+)\)$/.exec(title.trim())
  return squash === null ? null : { number: Number(squash[1]), branch: null }
}

/**
 * What a run is for.
 *
 * @param workflow - Which workflow
 * @param event - The event that started it
 * @param actor - Who started it, or null
 * @param mode - Whether it planned everything, or null when unknown
 * @param merges - Whether its commit merges a pull request
 * @returns What the run is for, a full run when the weekly schedule dispatched it before its plan is known
 */
export function kindOf(workflow: Workflow, event: string, actor: string | null, mode: 'affected' | 'all' | null, merges: boolean): RunKind {
  if (workflow === 'pr' || event === 'pull_request') return 'pull-request'
  if (event === 'workflow_dispatch') return mode === 'all' || (mode === null && actor === WORKFLOW_ACTOR) ? 'full' : 'dispatch'
  return merges ? 'merge' : 'push'
}

/** A recorded attempt with where its record is. */
interface RecordedAttempt extends AttemptEntry {
  /** The path of the record on the records branch */
  record: string
}

/**
 * What GitHub's own word on one attempt of a run says of it, without its jobs or its plan: enough
 * for a list to say how an attempt nobody opened ended, and when.
 *
 * @param run - The run as GitHub returns it for the attempt
 * @param readAt - When it was read
 * @returns The observation
 */
export function observeAttempt(run: GitHubRun, readAt: number): Observation {
  const status: ExecutionStatus = run.status === 'completed' ? 'completed' : run.status === 'queued' ? 'queued' : 'in_progress'
  return {
    id: run.id,
    attempt: run.run_attempt,
    status,
    outcome: outcomeOfConclusion(run.conclusion),
    conclusion: run.conclusion,
    startedAt: epochOf(run.run_started_at) ?? epochOf(run.created_at),
    endedAt: status === 'completed' ? epochOf(run.updated_at) : null,
    plan: null,
    progress: null,
    executed: null,
    live: true,
    readAt,
  }
}

/**
 * The attempts the index lists for a run. An entry written before attempts were kept apart has
 * one record, under the run's id alone.
 *
 * @param entry - The run as the index lists it
 * @returns Each recorded attempt with the path of its record
 */
function recordedAttempts(entry: RunIndexEntry): RecordedAttempt[] {
  if (entry.attempts !== undefined)
    return entry.attempts.map((attempt) => ({ ...attempt, record: `runs/${entry.id}-${attempt.attempt}.json` }))
  return [
    {
      attempt: entry.attempt,
      recordedAt: entry.recordedAt,
      outcome: entry.outcome,
      startedAt: entry.startedAt ?? null,
      endedAt: entry.endedAt ?? null,
      // why: an entry of that age cannot say which environments the attempt executed
      executed: [],
      record: `runs/${entry.id}.json`,
    },
  ]
}

/** The numbers of the runs GitHub listed, per workflow. */
interface ListedRange {
  /** The lowest number listed */
  low: number
  /** The highest number listed */
  high: number
}

/**
 * The runs the records branch, GitHub and the reads of this visit together know, each once,
 * newest first. A record is final for the attempt it is of. GitHub's list says where an attempt
 * under way stands, unless a read of that attempt is newer than the list. An attempt neither
 * recorded nor read is listed with nothing known of it.
 *
 * @param index - The records index, or null before it is read
 * @param listed - The runs GitHub listed, or null before they are read
 * @param observed - What reads of executions learned, by attempt
 * @param listedAt - When GitHub's list was read, or null
 * @param plans - The plans read on their own, for runs no record or read gives one
 * @returns The summaries
 */
export function mergeRuns(
  index: RunIndex | null,
  listed: readonly GitHubRun[] | null,
  observed: Observations = createMap(),
  listedAt: number | null = null,
  plans: Plans = createMap()
): RunSummary[] {
  const entries = createMap((index?.runs ?? []).map((entry) => [entry.id, entry] as const))
  const runs = createMap((listed ?? []).map((run) => [run.id, run] as const))
  const ranges = createMap<Workflow, ListedRange>()
  for (const run of listed ?? []) {
    const workflow = workflowOf(run.path)
    const held = ranges.get(workflow)
    ranges.set(workflow, { low: min(held?.low ?? run.run_number, run.run_number), high: max(held?.high ?? run.run_number, run.run_number) })
  }
  const titleOf = (id: number): string | null => runs.get(id)?.display_title ?? entries.get(id)?.title ?? null
  // why: GitHub names a closed pull request on no run, but the merge commit names it and the branch it came from
  const pullOfBranch = createMap<string, number>()
  for (const id of [...entries.keys(), ...runs.keys()]) {
    const pull = pullOfTitle(titleOf(id))
    if (pull !== null && pull.branch !== null) pullOfBranch.set(pull.branch, pull.number)
  }
  const pullTitles = createMap<number, string>()
  const summaries: RunSummary[] = []
  for (const id of createSet([...runs.keys(), ...entries.keys()])) {
    const run = runs.get(id) ?? null
    const entry = entries.get(id) ?? null
    const recorded = entry === null ? [] : recordedAttempts(entry)
    const workflow: Workflow = run === null ? 'ci' : workflowOf(run.path)
    const seen = [...observed.values()].filter((observation) => observation.id === id)
    const newest = max(
      run?.run_attempt ?? 0,
      ...recorded.map((attempt) => attempt.attempt),
      ...seen.map((observation) => observation.attempt)
    )
    const attempts: AttemptSummary[] = []
    for (let attempt = 1; attempt <= newest; attempt += 1) {
      const record = recorded.find((candidate) => candidate.attempt === attempt) ?? null
      const read = observed.get(attemptKey(id, attempt)) ?? null
      const current = run !== null && run.run_attempt === attempt ? run : null
      // why: a record is final; of GitHub's two words on an attempt under way, the newer one stands, and a completed read is never undone by an older list
      const fresh =
        read !== null && read.live && (read.status === 'completed' || listedAt === null || read.readAt >= listedAt) ? read : null
      const status: ExecutionStatus | null =
        record !== null
          ? 'completed'
          : fresh !== null
            ? fresh.status
            : current !== null
              ? current.status === 'completed'
                ? 'completed'
                : current.status === 'queued'
                  ? 'queued'
                  : 'in_progress'
              : (read?.status ?? null)
      const conclusion =
        record?.outcome ??
        fresh?.conclusion ??
        (current !== null && status === 'completed' ? current.conclusion : null) ??
        read?.conclusion ??
        null
      // why: GitHub words a run's start as its newest attempt's, and keeps the run's creation, which is when its first attempt started
      const startedAt =
        (current !== null ? (epochOf(current.run_started_at) ?? epochOf(current.created_at)) : null) ??
        (attempt === 1 && run !== null ? epochOf(run.created_at) : null) ??
        read?.startedAt ??
        record?.startedAt ??
        null
      const endedAt =
        status !== 'completed'
          ? null
          : ((current !== null && current.status === 'completed' ? epochOf(current.updated_at) : null) ??
            read?.endedAt ??
            record?.endedAt ??
            null)
      attempts.push({
        attempt,
        status,
        outcome:
          record?.outcome ?? fresh?.outcome ?? (status === 'completed' ? (outcomeOfConclusion(conclusion) ?? read?.outcome ?? null) : null),
        conclusion,
        startedAt,
        endedAt,
        record: record?.record ?? null,
        executed: record !== null && record.executed.length > 0 ? record.executed : (read?.executed ?? null),
        actor: record?.actor ?? (current !== null ? (current.triggering_actor?.login ?? null) : null),
        progress: status === 'completed' ? null : (fresh?.progress ?? null),
      })
    }
    const last = attempts[attempts.length - 1] as AttemptSummary
    const read = [...seen].sort((left, right) => right.attempt - left.attempt).map((observation) => observation.plan)
    const plan: PlanSummary | null =
      read.find((candidate) => candidate !== null) ??
      (entry === null
        ? null
        : { mode: entry.mode, main: entry.main, environments: entry.environments, chains: entry.chains, tasks: entry.tasks }) ??
      plans.get(id) ??
      null
    const title = titleOf(id)
    const event = run?.event ?? entry?.event ?? ''
    const branch =
      run?.head_branch ?? (entry !== null && entry.ref.startsWith('refs/heads/') ? entry.ref.slice('refs/heads/'.length) : null)
    const actor = run?.actor?.login ?? attempts[0]?.actor ?? entry?.actor ?? null
    const titled = pullOfTitle(title)
    const pull = workflow === 'pr' ? null : titled
    const kind = kindOf(workflow, event, actor, plan?.mode ?? null, pull !== null)
    const pr =
      kind === 'pull-request'
        ? (run?.pull_requests?.[0]?.number ?? (branch === null ? null : (pullOfBranch.get(branch) ?? null)))
        : (pull?.number ?? null)
    if (kind === 'pull-request' && pr !== null && title !== null) pullTitles.set(pr, title)
    const range = ranges.get(workflow)
    const number = run?.run_number ?? entry?.number ?? 0
    summaries.push({
      id,
      number,
      workflow,
      kind,
      pr,
      event,
      actor,
      scheduled: actor === WORKFLOW_ACTOR,
      sha: run?.head_sha ?? entry?.sha ?? '',
      branch,
      title,
      url: run?.html_url ?? entry?.url ?? '',
      // why: a run whose number falls among the numbers GitHub listed, yet is not listed, is one GitHub no longer has
      listed:
        run !== null ? true : listed === null || range === undefined ? null : number >= range.low && number <= range.high ? false : null,
      attempt: last.attempt,
      attempts,
      status: last.status ?? 'completed',
      outcome: last.outcome,
      conclusion: last.conclusion,
      recorded: last.record !== null,
      stateHost: null,
      plan,
      startedAt: last.startedAt,
      endedAt: last.endedAt,
      at: last.startedAt ?? entry?.recordedAt ?? 0,
    })
  }
  return summaries
    .map((summary) => {
      // why: a merge is titled by GitHub, a pull request by its author, and the author's words say what the change is
      const named = summary.kind === 'merge' && summary.pr !== null ? (pullTitles.get(summary.pr) ?? null) : null
      return named === null ? summary : { ...summary, title: named }
    })
    .sort((left, right) => right.at - left.at || right.id - left.id)
}
