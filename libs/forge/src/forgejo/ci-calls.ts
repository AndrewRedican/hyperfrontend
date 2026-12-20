/* lint-disable workspace/lib-require-jsdoc-example */
import type { HostJob, StartRunRequest } from '../ci-host'
import type { HostFetch } from '../host-environment'
import type { RestAnswer } from '../rest/answer'
import type { HostRecord } from '../rest/record'
import type { HostRest } from '../rest/transport'
import { jsonOf } from '../rest/answer'
import { textOf } from '../rest/ci-run'
import { recordsOf, textAt } from '../rest/record'
import { hostRest } from '../rest/transport'

// note: The statuses a job ends with, each the outcome of its own name.
const ENDED: readonly string[] = ['success', 'failure', 'cancelled', 'skipped']

/**
 * Reads a job as the contract has it. Forgejo's list carries no times.
 *
 * @param job - The job as the endpoint lists it.
 * @param legs - The job names that are legs.
 * @returns Its name, leg, state, outcome and page.
 */
function hostJobOf(job: HostRecord, legs: readonly string[]): HostJob {
  const name = textAt(job, 'name')
  const status = textAt(job, 'status')
  const ended = ENDED.includes(status)
  return {
    name,
    leg: legs.includes(name) ? name : null,
    state: ended ? 'ended' : status === 'running' ? 'running' : 'waiting',
    outcome: ended ? (status as HostJob['outcome']) : null,
    url: textOf(job['html_url']),
    startedAt: null,
    endedAt: null,
  }
}

/**
 * Opens the REST calls of the job's repository with the job's token.
 *
 * @param variables - The job's variables.
 * @param fetch - How a request is sent.
 * @returns The calls, or null where the job holds no token, no API root or names no repository.
 */
function restOf(variables: Readonly<Record<string, string | undefined>>, fetch: HostFetch): HostRest | null {
  const token = textOf(variables['FORGEJO_TOKEN'])
  const root = textOf(variables['FORGEJO_API_URL'])
  const repository = textOf(variables['FORGEJO_REPOSITORY'])
  if (token === null || root === null || repository === null) return null
  return hostRest({
    host: 'Forgejo',
    root: root.endsWith('/') ? root.slice(0, -1) : root,
    base: `/repos/${repository}`,
    token,
    limitPhrase: null,
    headers: { accept: 'application/json', authorization: `token ${token}` },
    fetch,
  })
}

/**
 * Builds the lister of a run's jobs, which Forgejo answers in one list.
 *
 * @param variables - The job's variables.
 * @param fetch - How a request is sent.
 * @param run - The run's id.
 * @param legs - The job names that are legs.
 * @returns The lister, or null where the job holds no token, no API root or names no repository.
 */
export function forgejoJobs(
  variables: Readonly<Record<string, string | undefined>>,
  fetch: HostFetch,
  run: string,
  legs: readonly string[]
): (() => Promise<readonly HostJob[]>) | null {
  const rest = restOf(variables, fetch)
  if (rest === null) return null
  return async () => {
    const answer = (await rest({ method: 'GET', path: `/actions/runs/${run}/jobs` })) as RestAnswer
    return recordsOf(jsonOf(answer)).map((job) => hostJobOf(job, legs))
  }
}

/**
 * Builds the starter of a run of another workflow on a branch, named by its file without the extension.
 *
 * @param variables - The job's variables.
 * @param fetch - How a request is sent.
 * @returns The starter, or null where the job holds no token, no API root or names no repository.
 */
export function forgejoStartRun(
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
