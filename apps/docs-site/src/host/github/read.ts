import type { Execution } from '@/lib/ci/execution'
import type { RunRecord } from '@/lib/ci/model'
import type { AttemptSummary, RunSummary } from '@/lib/ci/run-browser'
import type { CheckRunsPage, GitHubCheckRun, GitHubRun, JobsPage } from './model'
import type { PollPace } from './poll'
import { epochOf, fromRecord } from '@/lib/ci/execution'
import { dateNow } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'
import { promiseAll } from '@hyperfrontend/immutable-api-utils/built-in-copy/promise'
import { rateLimit, readCached } from './cache'
import { PLAN_CHECK_NAME, fromLive, jobsAsChecks, planCheckFor } from './live'
import { CHECK_RUNS_PER_PAGE, laterPages, pollPace } from './poll'
import { API_URL, planChecksUrl, recordUrl } from './sources'

/** How old a completed attempt's check runs or its record may be: they never change, so a copy lasts the visit. */
export const COMPLETED_MAX_AGE_MS = 86_400_000

/** How old a listing of the followed attempt may be before a poll reads it again: always, the pace decides. */
const FOLLOWED_MAX_AGE_MS = 0

/** A read of an attempt from the records branch or GitHub, and when to read it again. */
export interface GitHubRead {
  /** The execution */
  execution: Execution
  /** When a run under way is read next, or null for one that will not change */
  pace: PollPace | null
}

/** The suite each run's plan and chain check runs were found in, which never changes for a run. */
const planSuites = createMap<number, number>()

/** One read of an attempt from GitHub. */
interface LiveRead {
  /** The execution */
  execution: Execution
  /** How many requests the read made */
  requests: number
}

/**
 * One read of an attempt from GitHub. The newest attempt is read from the run's own suite, whose
 * newest check run per name is that attempt's. An earlier attempt is read from the jobs GitHub
 * keeps for it and from every check run of the suite its plan went to, since the newest per name
 * is by then a later attempt's. A plan that is not in the run's own suite, as a pull request's
 * never is, is found by name among the commit's check runs, once for the run.
 * @param summary - The run
 * @param attempt - Which attempt
 * @param known - The run as GitHub listed it, or null
 * @param token - The reader's token
 * @param signal - Aborts the read
 * @returns The execution and how many requests the read made
 */
async function readLive(
  summary: RunSummary,
  attempt: AttemptSummary,
  known: GitHubRun | null,
  token: string | null,
  signal: AbortSignal
): Promise<LiveRead> {
  let requests = 0
  const newest = attempt.attempt >= summary.attempt
  const active = newest && attempt.status !== 'completed'
  const get = async <Value>(url: string, maxAgeMs: number): Promise<Value> => {
    if (signal.aborted) throw new DOMException('the read was abandoned', 'AbortError')
    const before = dateNow()
    const entry = await readCached<Value>(url, { maxAgeMs, token })
    if (entry.fetchedAt >= before) requests += 1
    return entry.value
  }
  const moving = active ? FOLLOWED_MAX_AGE_MS : COMPLETED_MAX_AGE_MS
  const suiteRuns = async (suiteId: number, filter: 'latest' | 'all'): Promise<GitHubCheckRun[]> => {
    const suite = `${API_URL}/check-suites/${suiteId}/check-runs?per_page=${CHECK_RUNS_PER_PAGE}&filter=${filter}&page=`
    const first = await get<CheckRunsPage>(`${suite}1`, moving)
    const later = await promiseAll(laterPages(first.total_count).map((page) => get<CheckRunsPage>(`${suite}${page}`, moving)))
    return [first, ...later].flatMap((page) => page.check_runs)
  }
  const runUrl = `${API_URL}/actions/runs/${summary.id}`
  const listed = known !== null && known.run_attempt === attempt.attempt ? known : null
  const run = newest
    ? (listed ?? (await get<GitHubRun>(runUrl, moving)))
    : await get<GitHubRun>(`${runUrl}/attempts/${attempt.attempt}`, COMPLETED_MAX_AGE_MS)
  const last = run.run_attempt >= summary.attempt && newest
  let nextStartedAt: number | null = null
  let checkRuns: GitHubCheckRun[]
  if (last) checkRuns = await suiteRuns(run.check_suite_id, 'latest')
  else {
    const following = summary.attempts.find((candidate) => candidate.attempt === attempt.attempt + 1)?.startedAt ?? null
    nextStartedAt =
      following ?? epochOf((await get<GitHubRun>(`${runUrl}/attempts/${attempt.attempt + 1}`, COMPLETED_MAX_AGE_MS)).run_started_at)
    const jobs = await get<JobsPage>(`${runUrl}/attempts/${attempt.attempt}/jobs?per_page=100`, COMPLETED_MAX_AGE_MS)
    checkRuns = jobsAsChecks(jobs.jobs)
  }
  const holdsPlan = (checks: readonly GitHubCheckRun[]): boolean => checks.some((check) => check.name === PLAN_CHECK_NAME)
  if (!last || !holdsPlan(checkRuns)) {
    let suite = planSuites.get(run.id) ?? null
    if (suite === null) {
      const named = await get<CheckRunsPage>(planChecksUrl(run.head_sha), moving)
      suite = planCheckFor(named.check_runs, epochOf(run.created_at), run.id)?.check_suite.id ?? null
      if (suite !== null) planSuites.set(run.id, suite)
    }
    // why: the plan's suite is read for the plan and the chains alone; the attempt's jobs are already in hand
    if (suite !== null && !(last && suite === run.check_suite_id))
      checkRuns = [
        ...checkRuns,
        ...(await suiteRuns(suite, last ? 'latest' : 'all')).filter(
          (check) => check.name === PLAN_CHECK_NAME || / \((linux|windows|macos)\)$/.test(check.name)
        ),
      ]
  }
  const execution = fromLive(run, checkRuns, dateNow(), { nextStartedAt })
  // why: the list is read rarely, so once every runner's job has ended, its word that the run is still going is too old to trust, and the run is asked itself
  const settling =
    run === listed &&
    run.status !== 'completed' &&
    execution.lanes.length > 0 &&
    execution.lanes.every((lane) => lane.status === 'completed')
  if (!settling) return { execution, requests }
  return { execution: fromLive(await get<GitHubRun>(runUrl, FOLLOWED_MAX_AGE_MS), checkRuns, dateNow(), { nextStartedAt }), requests }
}

/**
 * One attempt of a run from GitHub's side: its record when the records branch holds one of that
 * attempt, else its check runs on GitHub, with the pace the rate limit allows a run under way.
 * @param summary - The run
 * @param attempt - Which attempt
 * @param known - The run as GitHub listed it, or null
 * @param token - The reader's token, or null
 * @param signal - Aborts the read
 * @returns The execution and when to read it next
 */
export async function readGitHub(
  summary: RunSummary,
  attempt: AttemptSummary,
  known: GitHubRun | null,
  token: string | null,
  signal: AbortSignal
): Promise<GitHubRead> {
  if (attempt.record !== null) {
    const entry = await readCached<RunRecord>(recordUrl(attempt.record), { maxAgeMs: COMPLETED_MAX_AGE_MS })
    // why: a record overwritten by a later attempt is of another attempt, and GitHub is asked instead
    if (entry.value.run.attempt === attempt.attempt) return { execution: fromRecord(entry.value), pace: null }
  }
  const live = await readLive(summary, attempt, known, token, signal)
  return {
    execution: live.execution,
    pace: live.execution.status === 'completed' ? null : pollPace(live.requests, rateLimit(), dateNow()),
  }
}

/**
 * The pace of the next read of a run under way after a read of GitHub failed.
 * @returns When to read again, as three requests fit the rate limit
 */
export function failedPace(): PollPace {
  return pollPace(3, rateLimit(), dateNow())
}
