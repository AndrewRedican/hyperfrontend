/**
 * The change requests of the repository a job runs for, through the forge contract: the labels the
 * budget check reads, the change request a main run's commit merged, and the note the version check
 * keeps. Every note the pipeline keeps is marked under one prefix, so the notes posted before the
 * contract carried them are still found.
 *
 * @module host/github/change-requests
 */

import type { Capability, ChangeRequests, HostFetch } from '@hyperfrontend/forge'
import type { GitHubEnvironment } from './api'
import { githubChangeRequests, githubEnvironment } from '@hyperfrontend/forge/github'
import { repositoryAt } from '@hyperfrontend/forge/hosts'
import { serverUrlOf } from './api'

/** What the marker of every note the pipeline keeps starts with: a note of the key `version-check` is marked `<!-- hyperfrontend-version-check -->`. */
export const NOTE_PREFIX = 'hyperfrontend-'

/**
 * The change requests of the repository a workflow job runs for.
 *
 * @param env - The workflow environment, whose repository the token is for
 * @param request - Sends a request; the global `fetch` in a job
 * @returns The contract, or the reason there is none without a token or a repository
 *
 * @example The labels a pull request carries now
 * ```typescript
 * const { value: changes } = githubChanges(process.env, fetch)
 * const labels = (await changes?.get('218'))?.labels ?? []
 * ```
 */
export function githubChanges(env: GitHubEnvironment, request: HostFetch): Capability<ChangeRequests> {
  const { GITHUB_REPOSITORY: repository } = env
  const address = repository === undefined || repository === '' ? null : repositoryAt(`${serverUrlOf(env)}/${repository}`)
  return githubChangeRequests({ ...githubEnvironment(address, { ...env }), fetch: request }, { notePrefix: NOTE_PREFIX })
}
