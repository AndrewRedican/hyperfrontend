/**
 * The change requests of the repository a remote names, through the adapter of its host's kind
 * and with the first credential found: the adapter's own variables, then Git's credential helper
 * for the host's web origin. A host with no adapter, or no credential, is absent with its reason.
 *
 * @module change-requests/host
 */

import type { Capability, ChangeRequests, HostEnvironment } from '@hyperfrontend/forge'
import type { RepositoryAddress } from '@hyperfrontend/forge/address'
import type { DeclaredHosts } from '@hyperfrontend/forge/hosts'
import { absent } from '@hyperfrontend/forge'
import { forgeChangeRequests } from '@hyperfrontend/forge/forge'
import { forgejoChangeRequests, forgejoEnvironment } from '@hyperfrontend/forge/forgejo'
import { githubChangeRequests, githubEnvironment } from '@hyperfrontend/forge/github'
import { gitlabChangeRequests, gitlabEnvironment } from '@hyperfrontend/forge/gitlab'
import { repositoryAt } from '@hyperfrontend/forge/hosts'
import { createMap } from '@hyperfrontend/immutable-api-utils/built-in-copy/map'

/** Asks for the token of a host's web origin, where the variables hold none. */
export type CredentialSource = (origin: string) => Promise<string | null>

/** What reaching a host takes. */
export interface HostReach {
  /** The hosts the settings declare. */
  readonly hosts: DeclaredHosts | undefined
  /** The environment variables, by name. */
  readonly variables: Readonly<Record<string, string | undefined>>
  /** Asks Git's credential helper. */
  readonly credential: CredentialSource
}

/** One host's adapter: what reads its variables, and what opens its change requests. */
interface Adapter {
  /** Reads the adapter's own variables. */
  readonly environment: (repository: RepositoryAddress, variables: Readonly<Record<string, string | undefined>>) => HostEnvironment
  /** Opens the change requests. */
  readonly open: (environment: HostEnvironment) => Capability<ChangeRequests>
}

/** The reason for a remote whose host nobody claims. */
export const UNCLAIMED = 'the remote is on a host nobody claims; declare it under changeRequests.hosts in hooks.config.ts'

/** The adapters, by the kind of host. */
const ADAPTERS: ReadonlyMap<string, Adapter> = /*#__PURE__*/ createMap<string, Adapter>([
  ['github', { environment: githubEnvironment, open: (environment) => githubChangeRequests(environment) }],
  ['gitlab', { environment: gitlabEnvironment, open: (environment) => gitlabChangeRequests(environment) }],
  ['forgejo', { environment: forgejoEnvironment, open: (environment) => forgejoChangeRequests(environment) }],
])

/**
 * The change requests of the repository a remote's address names.
 *
 * @param url - The remote's push address, as Git answers it
 * @param reach - The declared hosts, the variables and the credential helper
 * @returns The change requests, or why there are none
 *
 * @example A remote on GitHub, with a token in the helper
 * ```typescript
 * const { value: changes, reason } = await changeRequestsAt('git@github.com:acme/app.git', {
 *   hosts: undefined,
 *   variables: process.env,
 *   credential: (origin) => credentialOf(process.cwd(), origin),
 * })
 * // => the pull requests of acme/app, or the reason, such as no token for https://github.com
 * ```
 */
export async function changeRequestsAt(url: string, reach: HostReach): Promise<Capability<ChangeRequests>> {
  const repository = repositoryAt(url, reach.hosts)
  if (repository === null) return absent(UNCLAIMED)
  const { kind, origin } = repository.host
  if (kind === 'forge') return forgeChangeRequests()
  const adapter = ADAPTERS.get(kind)
  if (adapter === undefined) return absent(`${kind} has no change-request adapter`)
  const environment = adapter.environment(repository, reach.variables)
  return adapter.open({ ...environment, token: environment.token ?? (await reach.credential(origin)) })
}
