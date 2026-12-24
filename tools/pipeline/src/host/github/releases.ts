/**
 * The releases of the repository a job runs for, through the forge contract: a release page found by
 * its tag, one created for a tag already pushed, and a file attached to one.
 *
 * @module host/github/releases
 */

import type { Capability, HostFetch, Releases } from '@hyperfrontend/forge'
import type { GitHubEnvironment } from './api'
import { githubEnvironment, githubReleases as forgeReleases } from '@hyperfrontend/forge/github'
import { repositoryAt } from '@hyperfrontend/forge/hosts'
import { serverUrlOf } from './api'

/**
 * The releases of the repository a workflow job runs for.
 *
 * @param env - The workflow environment, whose repository the token is for
 * @param request - Sends a request; the global `fetch` in a job, which streams a file's bytes
 * @returns The contract, or the reason there is none without a token or a repository
 *
 * @example The page of a tag the run pushed
 * ```typescript
 * const { value: releases } = githubReleases(process.env, fetch)
 * const page = await releases?.find('lib-forge@0.12.0')
 * ```
 */
export function githubReleases(env: GitHubEnvironment, request: HostFetch): Capability<Releases> {
  const { GITHUB_REPOSITORY: repository } = env
  const address = repository === undefined || repository === '' ? null : repositoryAt(`${serverUrlOf(env)}/${repository}`)
  return forgeReleases({ ...githubEnvironment(address, { ...env }), fetch: request })
}
