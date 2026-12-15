/* lint-disable workspace/lib-require-jsdoc-example */
import type { RepositoryAddress } from '../address/types'
import type { HostEnvironment } from '../host-environment'
import { createURL } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'

/** The variables one host's tools and its CI agree on. */
export interface VariableNames {
  /** The name a token for the server is found under. */
  readonly token: string
  /** The name a token for the public server is found under, whichever server the rest is for, or null. It goes before the other. */
  readonly publicToken: string | null
  /** The web address of the server the variables are for. */
  readonly server: string
  /** The root of that server's API. */
  readonly apiRoot: string
  /** The server they are for where none is named, or null where the host has no such habit. */
  readonly publicServer: string | null
}

/**
 * Reads the origin of a web address.
 *
 * @param address - What a variable holds.
 * @returns The origin, or null where the text is no address.
 */
function originIn(address: string): string | null {
  try {
    return createURL(address).origin
  } catch {
    return null
  }
}

/**
 * Builds what a factory is handed from environment variables. The token is taken only for a repository on the server the variables are
 * for: a remote says where a repository is, and not that its server may have the token of another.
 *
 * @param repository - The repository, or null.
 * @param variables - The environment variables, by name.
 * @param names - The names the host gives them.
 * @returns The environment, without a token where the variables hold none for the repository's server.
 */
export function environmentFrom(
  repository: RepositoryAddress | null,
  variables: Readonly<Record<string, string | undefined>>,
  names: VariableNames
): HostEnvironment {
  // how: an empty value reads as unset, which is what a CI host hands a job for a secret it does not have
  const server = variables[names.server] || names.publicServer
  const origin = repository?.host.origin
  const isServers = server !== null && origin !== undefined && originIn(server) === origin
  const publicToken = names.publicToken !== null && origin === names.publicServer ? variables[names.publicToken] : undefined
  return {
    repository,
    token: publicToken || (isServers ? variables[names.token] : undefined) || null,
    apiRoot: (isServers ? variables[names.apiRoot] : undefined) || null,
  }
}
