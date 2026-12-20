/* lint-disable workspace/lib-require-jsdoc-example */
import type { CiRun, HostJob, StartRunRequest } from '../ci-host'
import type { HostFetch } from '../host-environment'
import type { RestAnswer } from '../rest/answer'
import type { HostRecord } from '../rest/record'
import type { HostRest } from '../rest/transport'
import { dateParse } from '@hyperfrontend/immutable-api-utils/built-in-copy/date'
import { isSafeInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'
import { jsonOf } from '../rest/answer'
import { textOf } from '../rest/ci-run'
import { recordsOf, textAt, unexpectedAnswer, valueAt } from '../rest/record'
import { hostRest } from '../rest/transport'

// note: The API of github.com, where the job names none.
const PUBLIC_API = 'https://api.github.com'

// note: How many jobs one page of the jobs endpoint holds.
const PAGE_SIZE = 100

/**
 * Reads a time of the jobs endpoint.
 *
 * @param value - The field, an ISO 8601 time or null.
 * @returns Milliseconds since the epoch, or null where the field holds no time.
 */
function timeOf(value: unknown): number | null {
  if (typeof value !== 'string') return null
  const time = dateParse(value)
  return isSafeInteger(time) ? time : null
}

/**
 * Reads a job as the contract has it.
 *
 * @param job - The job as the endpoint lists it.
 * @param attempt - The attempt of the run the list is read for.
 * @param legs - The job names that are legs.
 * @returns Its name, leg, state and outcome, its page, and when it started and ended where it ran in this attempt: a job kept from an
 * earlier attempt ran before this attempt began, by more than an attempt's times may be.
 */
function hostJobOf(job: HostRecord, attempt: number, legs: readonly string[]): HostJob {
  const name = textAt(job, 'name')
  const status = textAt(job, 'status')
  const leg = legs.includes(name) ? name : null
  const own = job['run_attempt'] === attempt
  const page = {
    url: textOf(job['html_url']),
    startedAt: own ? timeOf(job['started_at']) : null,
    endedAt: own ? timeOf(job['completed_at']) : null,
  }
  if (status !== 'completed') return { name, leg, state: status === 'in_progress' ? 'running' : 'waiting', outcome: null, ...page }
  const conclusion = job['conclusion']
  const outcome = conclusion === 'success' || conclusion === 'cancelled' || conclusion === 'skipped' ? conclusion : 'failure'
  return { name, leg, state: 'ended', outcome, ...page }
}

/**
 * Opens the REST calls of the job's repository with the job's token.
 *
 * @param variables - The job's variables.
 * @param fetch - How a request is sent.
 * @returns The calls, or null where the job holds no token or names no repository.
 */
function restOf(variables: Readonly<Record<string, string | undefined>>, fetch: HostFetch): HostRest | null {
  const token = textOf(variables['GITHUB_TOKEN'])
  const repository = textOf(variables['GITHUB_REPOSITORY'])
  if (token === null || repository === null) return null
  const root = textOf(variables['GITHUB_API_URL']) ?? PUBLIC_API
  return hostRest({
    host: 'GitHub',
    root: root.endsWith('/') ? root.slice(0, -1) : root,
    base: `/repos/${repository}`,
    token,
    // why: GitHub's limit on many calls in a short time may come as a bare 403, with nothing but its words to tell it by
    limitPhrase: /secondary rate limit|abuse detection/i,
    headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${token}`, 'x-github-api-version': '2022-11-28' },
    fetch,
  })
}

/**
 * Builds the lister of a run's jobs, read page by page until the count the host gives is reached or a page is empty.
 *
 * @param variables - The job's variables.
 * @param fetch - How a request is sent.
 * @param run - The run's id and attempt.
 * @param legs - The job names that are legs.
 * @returns The lister, or null where the job holds no token or names no repository.
 */
export function githubJobs(
  variables: Readonly<Record<string, string | undefined>>,
  fetch: HostFetch,
  run: Pick<CiRun, 'id' | 'attempt'>,
  legs: readonly string[]
): (() => Promise<readonly HostJob[]>) | null {
  const rest = restOf(variables, fetch)
  if (rest === null) return null
  const from = async (page: number, listed: readonly HostJob[]): Promise<readonly HostJob[]> => {
    const answer = (await rest({ method: 'GET', path: `/actions/runs/${run.id}/jobs?per_page=${PAGE_SIZE}&page=${page}` })) as RestAnswer
    const body = jsonOf(answer)
    const total = valueAt(body, 'total_count')
    if (!isSafeInteger(total)) throw unexpectedAnswer('total_count')
    const jobs = recordsOf(valueAt(body, 'jobs'))
    const read = [...listed, ...jobs.map((job) => hostJobOf(job, run.attempt, legs))]
    return read.length >= (total as number) || jobs.length === 0 ? read : from(page + 1, read)
  }
  return () => from(1, [])
}

/**
 * Builds the starter of a run of another workflow on a branch, named by its file without the extension.
 *
 * @param variables - The job's variables.
 * @param fetch - How a request is sent.
 * @returns The starter, or null where the job holds no token or names no repository.
 */
export function githubStartRun(
  variables: Readonly<Record<string, string | undefined>>,
  fetch: HostFetch
): ((request: StartRunRequest) => Promise<void>) | null {
  const rest = restOf(variables, fetch)
  if (rest === null) return null
  return async ({ pipeline, branch, inputs }) => {
    await rest({
      method: 'POST',
      path: `/actions/workflows/${encodeURIComponent(`${pipeline}.yml`)}/dispatches`,
      body: { ref: branch, inputs },
    })
  }
}
