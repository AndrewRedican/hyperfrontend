/**
 * Whether a commit was planned by a main run, read from GitHub: the run published its plan as a
 * completed check run on the commit, whose text is the compact plan.
 *
 * @module host/github/planned
 */

import type { Capability } from '@hyperfrontend/forge'
import type { FetchLike, GitHubEnvironment } from './api'
import { absent, present } from '@hyperfrontend/forge'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { PLAN_CHECK_NAME } from '../../pipeline/live'
import { answeredError, apiUrlOf, githubHeaders } from './api'

/** What a listed check run shows, as far as it is read. */
interface ListedOutput {
  /** The machine-readable text, when there is one. */
  readonly text?: string | null
}

/** One check run of the list endpoint, as far as it is read. */
interface ListedCheckRun {
  /** The conclusion once completed, else null. */
  readonly conclusion: string | null
  /** What the check run shows. */
  readonly output?: ListedOutput
}

/** One page of the list endpoint, as far as it is read. */
interface CheckRunsPage {
  /** The check runs. */
  readonly check_runs: readonly ListedCheckRun[]
}

/** The part of the compact plan the lookup reads. */
interface PublishedPlan {
  /** Whether the plan publishes, which only a main run's does. */
  readonly main?: unknown
}

/**
 * Whether a check run is a completed main plan: a pull request publishes its plan under the same
 * name, and a commit planned only there ran nothing on main.
 *
 * @param run - The check run
 * @returns True for a successful plan whose compact plan publishes
 */
function isMainPlan(run: ListedCheckRun): boolean {
  if (run.conclusion !== 'success') return false
  try {
    return (parse(run.output?.text ?? '') as PublishedPlan).main === true
  } catch {
    return false
  }
}

/**
 * The lookup of planned commits through the check runs of a repository.
 *
 * @param env - The workflow environment
 * @param request - The request function
 * @returns The lookup, or the reason there is none when the environment lacks the token or repository
 */
export function githubPlanned(env: GitHubEnvironment, request: FetchLike): Capability<(sha: string) => Promise<boolean>> {
  const { GITHUB_TOKEN: token, GITHUB_REPOSITORY: repository } = env
  if (token === undefined || repository === undefined) return absent('no GitHub token or repository')
  const base = `${apiUrlOf(env)}/repos/${repository}/commits`
  return present(async (sha: string) => {
    const url = `${base}/${sha}/check-runs?check_name=${encodeURIComponent(PLAN_CHECK_NAME)}&status=completed`
    const response = await request(url, { headers: githubHeaders(token) })
    if (!response.ok) throw answeredError('GET', url, response.status)
    return (parse(await response.text()) as CheckRunsPage).check_runs.some(isMainPlan)
  })
}
