import type { Execution, ExecutionStatus, Workflow } from './execution'
import type { AttemptEntry, Environment, GitHubRun, RunIndex, RunIndexEntry, RunOutcome } from './model'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { ceil, max, min } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'
import { epochOf, outcomeOfConclusion, workflowOf } from './execution'
import { ENDED_STATES } from './vocabulary'

/**
 * What a run is for: a pull request's check before merge, the run of a merge on `main`, the run
 * of any other push to `main`, a run of every task that someone or the weekly schedule
 * dispatched, or a dispatched run of what changed.
 */
export type RunKind = 'pull-request' | 'merge' | 'push' | 'full' | 'dispatch'

/** The login GitHub gives a run a workflow started, as the weekly full run is. */
export const WORKFLOW_ACTOR = 'github-actions[bot]'

/** What a run planned, as far as a list needs. */
export interface PlanSummary {
  /** Whether the plan was selected or ran everything */
  mode: 'affected' | 'all'
  /** Whether the plan published */
  main: boolean
  /** The environments with chains */
  environments: readonly Environment[]
  /** How many chains */
  chains: number
  /** How many tasks */
  tasks: number
}

/** How far the tasks of a run under way have come. */
export interface Progress {
  /** The tasks that ended */
  ended: number
  /** The tasks planned */
  total: number
}

/** One attempt of a run. */
export interface AttemptSummary {
  /** Which attempt, from 1 */
  attempt: number
  /** Where it stands, or null when nothing has been read of it yet */
  status: ExecutionStatus | null
  /** What it ended as, or null */
  outcome: RunOutcome | null
  /** The conclusion as GitHub words it, or null */
  conclusion: string | null
  /** When it started, or null when unknown */
  startedAt: number | null
  /** When it ended, or null while it runs or when unknown */
  endedAt: number | null
  /** The path of its record on the records branch, or null when it has none and is read from GitHub */
  record: string | null
  /** The environments it executed itself, or null when unknown; a rerun of some jobs carries the others over */
  executed: readonly Environment[] | null
  /** Who started it, or null when unknown */
  actor: string | null
  /** How far its tasks have come, known while it is followed */
  progress: Progress | null
}

/** One run as the browser lists it: what the records branch, GitHub and the reads of this visit together know of it. */
export interface RunSummary {
  /** The run id, the one key every source shares */
  id: number
  /** The run's number in its own workflow's count */
  number: number
  /** Which workflow */
  workflow: Workflow
  /** What the run is for */
  kind: RunKind
  /** The pull request the run checks or merges, or null when none is known */
  pr: number | null
  /** The event that started it */
  event: string
  /** Who started the run, or null when unknown */
  actor: string | null
  /** The commit */
  sha: string
  /** The branch, or null */
  branch: string | null
  /** The title: the pull request's, else the commit's, or null */
  title: string | null
  /** The run's page */
  url: string
  /** Whether GitHub still lists the run: false once it no longer has it, null when that cannot be told */
  listed: boolean | null
  /** The newest attempt */
  attempt: number
  /** Every attempt, oldest first */
  attempts: readonly AttemptSummary[]
  /** Where the newest attempt stands */
  status: ExecutionStatus
  /** What the newest attempt ended as, or null */
  outcome: RunOutcome | null
  /** The newest attempt's conclusion as GitHub words it, or null */
  conclusion: string | null
  /** Whether the records branch holds the newest attempt's record */
  recorded: boolean
  /** What the run planned, or null when neither a record nor a read has said */
  plan: PlanSummary | null
  /** When the newest attempt started, or null when unknown */
  startedAt: number | null
  /** When the newest attempt ended, or null while it runs or when unknown */
  endedAt: number | null
  /** The time the browser orders by: the newest attempt's start, or its recording when only that is known */
  at: number
}

/** What a read of one attempt's execution learned, kept so the list says the same as the views. */
export interface Observation {
  /** The run id */
  id: number
  /** The attempt read */
  attempt: number
  /** Where it stood */
  status: ExecutionStatus
  /** What it ended as, or null */
  outcome: RunOutcome | null
  /** The conclusion as GitHub words it, or null */
  conclusion: string | null
  /** When it started, or null */
  startedAt: number | null
  /** When it ended, or null while it ran */
  endedAt: number | null
  /** What it planned, or null before the plan was published */
  plan: PlanSummary | null
  /** How far its tasks had come */
  progress: Progress | null
  /** The environments it executed itself, or null when the read did not reach its jobs */
  executed: readonly Environment[] | null
  /** Whether the read was of GitHub, whose word on a run under way is newer than a list read before it */
  live: boolean
  /** When it was read */
  readAt: number
}

/** The observations of a visit, by {@link attemptKey}. */
export type Observations = ReadonlyMap<string, Observation>

/** The plans read for runs whose executions were not, by run id. */
export type Plans = ReadonlyMap<number, PlanSummary>

/** What the rows are ordered by. */
export type SortKey = 'at' | 'outcome' | 'duration' | 'tasks'

/** Which rows are kept. */
export type RunFilter = 'all' | 'failed' | 'active' | 'ci' | 'pr'

/** What the browser shows. */
export interface BrowserQuery {
  /** The order */
  sort: SortKey
  /** Whether the order is reversed, newest or largest first */
  descending: boolean
  /** Text a row must contain, in its numbers, pull request, commit, branch, actor or title */
  text: string
  /** Which rows are kept */
  filter: RunFilter
  /** The page, from zero */
  page: number
}

/** How the browser opens. */
export const DEFAULT_QUERY: BrowserQuery = { sort: 'at', descending: true, text: '', filter: 'all', page: 0 }

/** How many rows a page holds. */
export const PAGE_SIZE = 10

/** One page of rows. */
export interface BrowserPage {
  /** The rows of the page */
  rows: RunSummary[]
  /** How many rows the query keeps across every page */
  total: number
  /** How many pages */
  pages: number
  /** The page shown, from zero, within the pages */
  page: number
}

/**
 * The key of one attempt of one run.
 *
 * @param id - The run id
 * @param attempt - Which of its attempts, from 1
 * @returns The two joined
 */
export function attemptKey(id: number, attempt: number): string {
  return `${id}/${attempt}`
}

/**
 * The name GitHub shows a workflow's runs under.
 *
 * @param workflow - Which workflow
 * @returns `ci`, `pr` or `run`
 */
export function workflowName(workflow: Workflow): string {
  return workflow === 'other' ? 'run' : workflow
}

/**
 * A run's number as GitHub words it. Each workflow counts its own runs, so the number means
 * nothing without the workflow.
 *
 * @param run - The workflow and the number, as a summary holds them
 * @returns `ci #151` or `pr #382`
 */
export function runRef(run: Pick<RunSummary, 'workflow' | 'number'>): string {
  return `${workflowName(run.workflow)} #${run.number}`
}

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

/**
 * How long an attempt took.
 *
 * @param attempt - The attempt, or a run for its newest
 * @returns Milliseconds, or null while it runs or when unknown
 */
export function durationOf(attempt: Pick<AttemptSummary, 'startedAt' | 'endedAt'>): number | null {
  return attempt.startedAt === null || attempt.endedAt === null ? null : attempt.endedAt - attempt.startedAt
}

/**
 * What a read of an execution learned about its attempt.
 *
 * @param execution - The execution read
 * @returns The observation
 */
export function observe(execution: Execution): Observation {
  const tasks = execution.chains.flatMap((chain) => chain.tasks)
  return {
    id: execution.run.id,
    attempt: execution.run.attempt,
    status: execution.status,
    outcome: execution.outcome,
    conclusion: execution.conclusion,
    startedAt: execution.clock.start,
    endedAt: execution.status === 'completed' ? execution.clock.end : null,
    plan:
      execution.plan === null
        ? null
        : {
            mode: execution.plan.mode,
            main: execution.plan.main,
            environments: execution.plan.environments,
            chains: execution.chains.length,
            tasks: tasks.length,
          },
    progress:
      execution.plan === null ? null : { ended: tasks.filter((task) => ENDED_STATES.includes(task.state)).length, total: tasks.length },
    executed: execution.lanes.filter((lane) => !lane.carried).map((lane) => lane.environment),
    live: execution.source === 'live',
    readAt: execution.readAt,
  }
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

/**
 * The run the browser opens with: the newest.
 *
 * @param runs - The merged runs
 * @returns The newest run, or null when there is none
 */
export function newestRun(runs: readonly RunSummary[]): RunSummary | null {
  return runs.reduce<RunSummary | null>((newest, run) => (newest === null || run.at > newest.at ? run : newest), null)
}

/**
 * The rank of a run's outcome when the rows are ordered by it: what needs attention first.
 *
 * @param summary - The run
 * @returns Lower for a failure, higher for a success
 */
export function outcomeRank(summary: RunSummary): number {
  if (summary.status !== 'completed') return 2
  switch (summary.outcome) {
    case 'failure':
      return 0
    case 'cancelled':
      return 1
    case 'incomplete':
      return 3
    case 'success':
      return 5
    default:
      return 4
  }
}

/**
 * Whether a run passes a filter.
 *
 * @param summary - The run
 * @param filter - Which runs are kept
 * @returns True when the run is kept
 */
export function passesFilter(summary: RunSummary, filter: RunFilter): boolean {
  switch (filter) {
    case 'failed':
      return summary.outcome === 'failure' || summary.outcome === 'cancelled' || summary.outcome === 'incomplete'
    case 'active':
      return summary.status !== 'completed'
    case 'ci':
      return summary.workflow === 'ci'
    case 'pr':
      return summary.workflow === 'pr'
    default:
      return true
  }
}

/**
 * Whether what identifies a run contains some text: its number in its workflow, its pull
 * request, commit, branch, actor, event or title.
 *
 * @param summary - The run
 * @param text - The text, matched without regard to case
 * @returns True when the text is empty or found
 */
export function matchesText(summary: RunSummary, text: string): boolean {
  const needle = text.trim().toLowerCase()
  if (needle === '') return true
  // why: the pull request ends its own field, so `#21` finds pull request 21 and never 215
  const fields = [
    runRef(summary),
    `${summary.id}`,
    summary.pr === null ? '' : `pr #${summary.pr}`,
    summary.sha,
    summary.branch ?? '',
    summary.actor ?? '',
    summary.event,
    summary.title ?? '',
  ]
  if (/^#\d+$/.test(needle)) return summary.pr !== null && `#${summary.pr}` === needle
  return fields.join('\n').toLowerCase().includes(needle)
}

/**
 * The order of two runs under a key.
 *
 * @param left - One run
 * @param right - The other
 * @param sort - The key
 * @returns Negative when the left comes first in ascending order
 */
function compare(left: RunSummary, right: RunSummary, sort: SortKey): number {
  switch (sort) {
    case 'outcome':
      return outcomeRank(left) - outcomeRank(right)
    case 'duration':
      return (durationOf(left) ?? -1) - (durationOf(right) ?? -1)
    case 'tasks':
      return (left.plan?.tasks ?? -1) - (right.plan?.tasks ?? -1)
    default:
      return left.at - right.at
  }
}

/**
 * The page of runs a query shows.
 *
 * @param runs - The merged runs
 * @param query - The order, the filter, the text and the page
 * @returns The rows of the page, with the totals
 */
export function queryRuns(runs: readonly RunSummary[], query: BrowserQuery): BrowserPage {
  const kept = runs
    .filter((run) => passesFilter(run, query.filter) && matchesText(run, query.text))
    .sort((left, right) => {
      const order = compare(left, right, query.sort) || left.at - right.at || left.id - right.id
      return query.descending ? -order : order
    })
  const pages = max(1, ceil(kept.length / PAGE_SIZE))
  const page = max(0, query.page >= pages ? pages - 1 : query.page)
  return { rows: kept.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE), total: kept.length, pages, page }
}
