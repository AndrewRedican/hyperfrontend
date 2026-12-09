import type { Execution, ExecutionStatus, Workflow } from './execution'
import type { Environment, RunOutcome } from './model'
import { ceil, max } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { ENDED_STATES } from './vocabulary'

/**
 * What a run is for: a pull request's check before merge, the run of a merge on `main`, the run
 * of any other push to `main`, a run of every task that someone or the weekly schedule
 * dispatched, or a dispatched run of what changed.
 */
export type RunKind = 'pull-request' | 'merge' | 'push' | 'full' | 'dispatch'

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
  /** Whether the host itself started the run, as the weekly schedule does, rather than a person */
  scheduled: boolean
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
  /** The run-state service's name for the CI host the run is of, when the service holds the run; null when only the records branch or GitHub know it */
  stateHost: string | null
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
    live: execution.source !== 'record',
    readAt: execution.readAt,
  }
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
