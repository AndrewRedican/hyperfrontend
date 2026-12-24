import type { RepositoryAddress } from '../address/types'
import type { HostEnvironment } from '../host-environment'
import type { VariableNames } from '../rest/variables'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { environmentFrom } from '../rest/variables'

// note: The names Forgejo's CI gives a job.
const NAMES: VariableNames = /*#__PURE__*/ freeze({
  token: 'FORGEJO_TOKEN',
  publicToken: null,
  server: 'FORGEJO_SERVER_URL',
  apiRoot: 'FORGEJO_API_URL',
  // why: Forgejo is run by its users, so a token without a server's name could be any instance's
  publicServer: null,
})

/**
 * Reads what Forgejo's adapter is handed from environment variables: the token from `FORGEJO_TOKEN`, and the API's root from
 * `FORGEJO_API_URL`. Both are for the server `FORGEJO_SERVER_URL` names, and are left out without it and for a repository anywhere else.
 *
 * @param repository - The repository, as its remote names it, or null.
 * @param variables - The environment variables, by name.
 * @returns The environment, its token null where the variables hold none for the repository's server.
 *
 * @example The server is always named, since no instance is the usual one
 * ```typescript
 * import { forgejoEnvironment } from '@hyperfrontend/forge/forgejo'
 * import { repositoryAt } from '@hyperfrontend/forge/hosts'
 *
 * const repository = repositoryAt('https://codeberg.org/acme/app.git')
 *
 * forgejoEnvironment(repository, { FORGEJO_TOKEN: 'a-token', FORGEJO_SERVER_URL: 'https://codeberg.org' }).token // => 'a-token'
 * forgejoEnvironment(repository, { FORGEJO_TOKEN: 'a-token' }).token // => null
 * ```
 */
export function forgejoEnvironment(
  repository: RepositoryAddress | null,
  variables: Readonly<Record<string, string | undefined>>
): HostEnvironment {
  return environmentFrom(repository, variables, NAMES)
}
