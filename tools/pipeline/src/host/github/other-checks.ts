/**
 * What others report on a commit on GitHub, read for the job that ends a run: the runs of the other
 * workflows, the check runs of the other apps and the commit statuses. The suites of GitHub Actions
 * are left unread: they hold the jobs of the workflow runs, which are read run by run, and the check
 * runs the pipeline itself creates, which nothing reads back.
 *
 * @module host/github/other-checks
 */

import type { OtherCheck } from '../../run-state/other-checks'
import type { FetchLike, GitHubEnvironment } from './api'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { answeredError, apiUrlOf, githubHeaders } from './api'

/** How many entries one page of each list holds. Only the first page is read. */
const PAGE_SIZE = 100

/** The app whose suites hold the jobs of the workflow runs and the check runs the pipeline creates. */
const ACTIONS_APP = 'github-actions'

/** One workflow run of the runs endpoint, as far as it is read. */
interface ListedRun {
  /** The run's id, higher for a later run. */
  readonly id: number
  /** The workflow's name. */
  readonly name?: string | null
  /** The workflow's file. */
  readonly path: string
  /** How far the run is. */
  readonly status: string | null
  /** What it concluded as, once completed. */
  readonly conclusion: string | null
  /** The run's page. */
  readonly html_url: string
}

/** One page of the runs endpoint, as far as it is read. */
interface RunsPage {
  /** The runs of the page. */
  readonly workflow_runs: readonly ListedRun[]
}

/** The app a check suite belongs to, as far as it is read. */
interface SuiteApp {
  /** The name its address is written with. */
  readonly slug?: string
}

/** One check suite of a commit, as far as it is read. */
interface ListedSuite {
  /** The suite's id. */
  readonly id: number
  /** The app the suite belongs to. */
  readonly app: SuiteApp | null
  /** How many check runs it holds, each name counted once. */
  readonly latest_check_runs_count: number
}

/** One page of the check suites endpoint, as far as it is read. */
interface SuitesPage {
  /** The suites of the page. */
  readonly check_suites: readonly ListedSuite[]
}

/** One check run of a suite, as far as it is read. */
interface ListedCheckRun {
  /** The check run's name. */
  readonly name: string
  /** How far it is. */
  readonly status: string
  /** What it concluded as, once completed. */
  readonly conclusion: string | null
  /** Its page. */
  readonly html_url: string | null
}

/** One page of a suite's check runs, as far as it is read. */
interface CheckRunsPage {
  /** The check runs of the page. */
  readonly check_runs: readonly ListedCheckRun[]
}

/** The combined status of a commit, as far as it is read. */
interface CombinedStatus {
  /** The newest status of each context. */
  readonly statuses: readonly ListedStatus[]
}

/** One commit status, as far as it is read. */
interface ListedStatus {
  /** What the status is for. */
  readonly context: string
  /** `success`, `pending`, `failure` or `error`. */
  readonly state: string
  /** The page it links. */
  readonly target_url: string | null
}

/** Reads the checks on a commit that are no job of a run, for that run. It rejects with what the host answered. */
export type ReadOtherChecks = (commit: string, run: string) => Promise<readonly OtherCheck[]>

/**
 * A workflow run or a check run as a check: running until it completed, then a success where it
 * concluded `success` or `neutral`, a cancellation where it was cancelled, and a failure for any other
 * conclusion. One that concluded `skipped` or `stale` is no check.
 *
 * @param listed - Its status and its conclusion
 * @param named - Its name, who reported it and its page
 * @returns The check, or none
 */
function checkOf(listed: Pick<ListedRun, 'status' | 'conclusion'>, named: Pick<OtherCheck, 'name' | 'from' | 'url'>): OtherCheck[] {
  if (listed.status !== 'completed') return [{ ...named, state: 'running', outcome: null, awaited: true }]
  const { conclusion } = listed
  if (conclusion === 'skipped' || conclusion === 'stale') return []
  const outcome = conclusion === 'success' || conclusion === 'neutral' ? 'success' : conclusion === 'cancelled' ? 'cancelled' : 'failure'
  return [{ ...named, state: 'ended', outcome, awaited: true }]
}

/**
 * The runs of the other workflows among the runs on a commit: none of the workflow of the run that
 * asks, since an earlier run of the same pipeline is no other check, and of each other workflow the
 * newest.
 *
 * @param runs - The runs on the commit
 * @param run - The id of the run that asks
 * @returns The newest run of each other workflow; without the asking run in the list, every run but that id
 */
function otherRuns(runs: readonly ListedRun[], run: string): readonly ListedRun[] {
  const own = runs.find((listed) => `${listed.id}` === run)
  const others = runs.filter((listed) => `${listed.id}` !== run && listed.path !== own?.path)
  return others.filter((listed) => !others.some((other) => other.path === listed.path && other.id > listed.id))
}

/**
 * A commit status as a check: a mark its author sets and may leave pending for days, so it is never waited for.
 *
 * @param status - The newest status of one context
 * @returns Running while pending, a success, or a failure for a failure and for an error
 */
function statusCheckOf(status: ListedStatus): OtherCheck {
  const named = { name: status.context, from: 'status', url: status.target_url, awaited: false }
  if (status.state === 'pending') return { ...named, state: 'running', outcome: null }
  return { ...named, state: 'ended', outcome: status.state === 'success' ? 'success' : 'failure' }
}

/**
 * The reader of what others report on a commit: the first hundred runs, suites, check runs of a suite and statuses.
 *
 * @param env - The workflow environment
 * @param request - The request function
 * @returns The reader, rejecting with what the host answered; null when the environment lacks the token or the repository
 *
 * @example What else is reported on the commit the run checks
 * ```typescript
 * const read = githubOtherChecks(process.env, fetch)
 * const checks = await read?.(host.run.commit, host.run.id)
 * ```
 */
export function githubOtherChecks(env: GitHubEnvironment, request: FetchLike): ReadOtherChecks | null {
  const { GITHUB_TOKEN: token, GITHUB_REPOSITORY: repository } = env
  if (token === undefined || repository === undefined) return null
  const base = `${apiUrlOf(env)}/repos/${repository}`
  const read = async <Body>(path: string): Promise<Body> => {
    const url = `${base}${path}`
    const response = await request(url, { headers: githubHeaders(token) })
    if (!response.ok) throw answeredError('GET', url, response.status)
    return parse(await response.text()) as Body
  }
  return async (commit, run) => {
    const runs = await read<RunsPage>(`/actions/runs?head_sha=${commit}&per_page=${PAGE_SIZE}`)
    const checks = otherRuns(runs.workflow_runs, run).flatMap((listed) =>
      checkOf(listed, { name: listed.name ?? listed.path, from: 'workflow', url: listed.html_url })
    )
    const suites = await read<SuitesPage>(`/commits/${commit}/check-suites?per_page=${PAGE_SIZE}`)
    for (const suite of suites.check_suites) {
      const from = suite.app?.slug ?? 'app'
      if (from === ACTIONS_APP || suite.latest_check_runs_count === 0) continue
      const listed = await read<CheckRunsPage>(`/check-suites/${suite.id}/check-runs?per_page=${PAGE_SIZE}`)
      checks.push(...listed.check_runs.flatMap((check) => checkOf(check, { name: check.name, from, url: check.html_url })))
    }
    const combined = await read<CombinedStatus>(`/commits/${commit}/status?per_page=${PAGE_SIZE}`)
    return [...checks, ...combined.statuses.map(statusCheckOf)]
  }
}
