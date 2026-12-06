/* lint-disable workspace/lib-require-jsdoc-example */
import type { RunQuery, RunRecords, RunStatus } from '../contracts'
import type { AttemptState, GraphDocument, LegList, LegResults, PlannedCommits, ProjectStatus, RunList, RunPlan } from '../model'
import type { RunStatePaths } from '../paths'
import type { RunStateFetch } from './types'
import { parse } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { createURLSearchParams } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'
import { forgeError } from '../../error'
import { exchange, retryAfterMs } from './transport'

/** The reads of the run-state service: every member of both contracts but the writes. */
export type RunStateReads = Omit<RunStatus, 'write'> & Omit<RunRecords, 'putGraph'>

// note: How many commits one question of the planned base may name; a longer list is asked in parts, in order.
const COMMITS_PER_QUESTION = 64

/**
 * Asks the service for one document. A 404 is "there is none"; every other failure rejects with a `ForgeError`: `limited` for a 429,
 * `refused` for any other answer below 500, `unavailable` for no answer, an answer of 500 or above, or a body that is no JSON.
 *
 * @param fetch - How a request is sent.
 * @param address - The whole address.
 * @returns The parsed document, or null for a 404.
 */
async function read<T>(fetch: RunStateFetch, address: string): Promise<T | null> {
  const response = await exchange(fetch, address, { method: 'GET', headers: { Accept: 'application/json' } })
  if (response === null) {
    throw forgeError('unavailable', `The run-state service did not answer ${address}.`)
  }
  const { status } = response
  if (status === 404) {
    return null
  }
  const detail = `${status}`
  if (status === 429) {
    const wait = retryAfterMs(response)
    throw forgeError('limited', `The run-state service asked to wait before ${address} is read again.`, {
      detail,
      ...(wait === null ? {} : { retryAfterMs: wait }),
    })
  }
  if (status >= 400 && status < 500) {
    throw forgeError('refused', `The run-state service refused to answer ${address} (${status}).`, { detail })
  }
  if (status < 200 || status >= 300) {
    throw forgeError('unavailable', `The run-state service failed to answer ${address} (${status}).`, { detail })
  }
  try {
    return parse(await response.text()) as T
  } catch {
    // why: a body cut short or a page a proxy wrote in the service's place is no answer of the service's
    throw forgeError('unavailable', `The run-state service answered ${address} with no JSON document.`, { detail })
  }
}

/**
 * Builds the reads of one repository on the service. No read sends a credential: the service answers reads of a public repository to anyone.
 *
 * @param fetch - How a request is sent.
 * @param origin - The service's address, without a trailing slash.
 * @param paths - The paths of the repository's resources.
 * @returns Every read of `RunStatus` and `RunRecords`.
 */
export function createReads(fetch: RunStateFetch, origin: string, paths: RunStatePaths): RunStateReads {
  const get = <T>(path: string, query: readonly (readonly [string, string])[] = []): Promise<T | null> => {
    const search = createURLSearchParams(query as [string, string][]).toString()
    return read<T>(fetch, `${origin}${path}${search === '' ? '' : `?${search}`}`)
  }
  const plannedOf = async (commits: readonly string[]): Promise<readonly string[]> => {
    if (commits.length === 0) {
      return []
    }
    const answer = await get<PlannedCommits>(
      paths.planned,
      commits.slice(0, COMMITS_PER_QUESTION).map((commit) => ['commit', commit] as const)
    )
    return [...(answer?.planned ?? []), ...(await plannedOf(commits.slice(COMMITS_PER_QUESTION)))]
  }
  return {
    attempt: (ref) => get<AttemptState>(paths.attempt(ref)),
    plan: (ref) => get<RunPlan>(paths.plan(ref)),
    planned: plannedOf,
    legs: async (ref) => (await get<LegList>(paths.legs(ref)))?.legs ?? [],
    project: async (name) =>
      (await get<ProjectStatus>(paths.status, [['project', name]])) ?? {
        schema: 1,
        project: name,
        status: 'unknown',
        ref: null,
        commit: null,
        endedAt: null,
      },
    runs: async (query: RunQuery) => {
      const { commit, change, kind, after, limit } = query
      const asked: readonly (readonly [string, string | undefined])[] = [
        ['commit', commit],
        ['change', change],
        ['kind', kind],
        ['after', after],
        ['limit', limit === undefined ? undefined : `${limit}`],
      ]
      const answer = await get<RunList>(
        paths.runs,
        asked.filter((pair): pair is readonly [string, string] => pair[1] !== undefined)
      )
      return answer === null ? { runs: [], next: null } : { runs: answer.runs, next: answer.next }
    },
    results: (ref, leg) => get<LegResults>(paths.results(ref, leg)),
    graph: () => get<GraphDocument>(paths.graph),
  }
}
