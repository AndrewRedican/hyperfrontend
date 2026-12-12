import type { ExecutionStatus, Workflow } from './execution'
import type { Environment, RunOutcome } from './model'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { ceil, max } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { createSet } from '@hyperfrontend/immutable-api-utils/built-in-copy/set'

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
  /** Where it stands */
  status: ExecutionStatus
  /** What it ended as, or null */
  outcome: RunOutcome | null
  /** The conclusion in the run's own word, or null */
  conclusion: string | null
  /** When it started, or null when unknown */
  startedAt: number | null
  /** When it ended, or null while it runs or when unknown */
  endedAt: number | null
  /** The environments it executed itself, or null when unknown; a rerun of some jobs carries the others over */
  executed: readonly Environment[] | null
  /** Who started it, or null when unknown */
  actor: string | null
  /** How far its tasks have come, known for the newest attempt while it is under way */
  progress: Progress | null
}

/** One run as the browser lists it: what the run-state service's list says of it. */
export interface RunSummary {
  /** The run id, as the CI host counts it */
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
  /** The run's own page on the CI host, as the run wrote it */
  url: string
  /** The newest attempt */
  attempt: number
  /** Every attempt, oldest first */
  attempts: readonly AttemptSummary[]
  /** Where the newest attempt stands */
  status: ExecutionStatus
  /** What the newest attempt ended as, or null */
  outcome: RunOutcome | null
  /** The newest attempt's conclusion in the run's own word, or null */
  conclusion: string | null
  /** What the run planned, or null before its plan is written */
  plan: PlanSummary | null
  /** When the newest attempt started, or null when unknown */
  startedAt: number | null
  /** When the newest attempt ended, or null while it runs or when unknown */
  endedAt: number | null
  /** The time the browser orders by: the newest attempt's start, or when the service first heard of the run */
  at: number
}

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

/** How many families a page holds. */
export const PAGE_SIZE = 10

/**
 * The runs of one change: every check of a pull request and the run of its merge. Each run after the first supersedes the ones
 * before it, since it ran a later state of the same change. A run of no pull request is a family of its own.
 */
export interface RunFamily {
  /** What the runs share: the pull request, the branch of a check that names no pull request, or the run itself */
  key: string
  /** The newest run, which supersedes the rest */
  head: RunSummary
  /** The runs it supersedes, newest first */
  earlier: RunSummary[]
}

/** One page of families. */
export interface BrowserPage {
  /** The families of the page */
  rows: RunFamily[]
  /** How many families the query keeps across every page */
  total: number
  /** How many runs the query keeps across every page */
  runs: number
  /** How many pages */
  pages: number
  /** The page shown, from zero, within the pages */
  page: number
}

/**
 * A run's number with its workflow. Each workflow counts its own runs, so the number means
 * nothing without the workflow.
 *
 * @param run - The workflow and the number, as a summary holds them
 * @returns `ci #151` or `pr #382`
 */
export function runRef(run: Pick<RunSummary, 'workflow' | 'number'>): string {
  return `${run.workflow} #${run.number}`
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
 * The family a run belongs to: its pull request, for a check of one and for the run of its merge; the branch, for a check that
 * names no pull request; else the run alone.
 *
 * @param run - A run as the browser lists it
 * @returns `pr:227`, `branch:week-2026-12-07_8` or `run:48939215656`
 */
export function familyKey(run: Pick<RunSummary, 'id' | 'kind' | 'pr' | 'branch'>): string {
  if (run.kind !== 'pull-request' && run.kind !== 'merge') return `run:${run.id}`
  if (run.pr !== null) return `pr:${run.pr}`
  return run.kind === 'pull-request' && run.branch !== null ? `branch:${run.branch}` : `run:${run.id}`
}

/**
 * The order of two runs in time.
 *
 * @param left - One run
 * @param right - The other
 * @returns Negative when the left is the earlier
 */
function byTime(left: RunSummary, right: RunSummary): number {
  return left.at - right.at || left.id - right.id
}

/**
 * Some runs as their families, each newest first.
 *
 * @param runs - The runs, in any order
 * @returns One family per change, in the order its first run is met
 */
export function familiesOf(runs: readonly RunSummary[]): RunFamily[] {
  const members = createMap<string, RunSummary[]>()
  for (const run of runs) {
    const key = familyKey(run)
    const family = members.get(key)
    if (family === undefined) members.set(key, [run])
    else family.push(run)
  }
  return [...members].map(([key, family]) => {
    const [head, ...earlier] = family.sort((left, right) => byTime(right, left)) as [RunSummary, ...RunSummary[]]
    return { key, head, earlier }
  })
}

/**
 * The runs a later run of the same family supersedes, whatever a filter keeps of the family.
 *
 * @param runs - Every run listed
 * @returns The ids of the superseded runs
 */
export function supersededRuns(runs: readonly RunSummary[]): Set<number> {
  return createSet(familiesOf(runs).flatMap((family) => family.earlier.map((run) => run.id)))
}

/**
 * The run the browser opens with: the newest.
 *
 * @param runs - The runs listed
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
 * The page of families a query shows: the runs it keeps, gathered by family, and the families ordered by their newest run.
 *
 * @param runs - The runs listed
 * @param query - The order, the filter, the text and the page
 * @returns The families of the page, with the totals
 */
export function queryRuns(runs: readonly RunSummary[], query: BrowserQuery): BrowserPage {
  const kept = runs.filter((run) => passesFilter(run, query.filter) && matchesText(run, query.text))
  const families = familiesOf(kept).sort((left, right) => {
    const order = compare(left.head, right.head, query.sort) || byTime(left.head, right.head)
    return query.descending ? -order : order
  })
  const pages = max(1, ceil(families.length / PAGE_SIZE))
  const page = max(0, query.page >= pages ? pages - 1 : query.page)
  return { rows: families.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE), total: families.length, runs: kept.length, pages, page }
}
