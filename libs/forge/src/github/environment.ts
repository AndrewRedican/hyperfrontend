import type { RepositoryAddress } from '../address/types'
import type { HostEnvironment } from '../host-environment'
import type { VariableNames } from '../rest/variables'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { environmentFrom } from '../rest/variables'

// note: The names GitHub's command line and its CI share.
const NAMES: VariableNames = /*#__PURE__*/ freeze({
  token: 'GITHUB_TOKEN',
  publicToken: 'GH_TOKEN',
  server: 'GITHUB_SERVER_URL',
  apiRoot: 'GITHUB_API_URL',
  publicServer: 'https://github.com',
})

/**
 * Reads what GitHub's adapter is handed from environment variables. `GITHUB_TOKEN` and `GITHUB_API_URL` are for the server
 * `GITHUB_SERVER_URL` names, or github.com without it. `GH_TOKEN` is for github.com alone, as it is to GitHub's command line, and goes
 * before the other there. A repository anywhere else gets no token, so a remote cannot name a server that is then sent one.
 *
 * @param repository - The repository, as its remote names it, or null.
 * @param variables - The environment variables, by name.
 * @returns The environment, its token null where the variables hold none for the repository's server.
 *
 * @example The token of github.com is not for a server that only has a similar name
 * ```typescript
 * import { githubEnvironment } from '@hyperfrontend/forge/github'
 * import { repositoryAt } from '@hyperfrontend/forge/hosts'
 *
 * const variables = { GITHUB_TOKEN: 'a-token' }
 *
 * githubEnvironment(repositoryAt('https://github.com/acme/app'), variables).token // => 'a-token'
 * githubEnvironment(repositoryAt('https://github.example.com/acme/app'), variables).token // => null
 * ```
 */
export function githubEnvironment(
  repository: RepositoryAddress | null,
  variables: Readonly<Record<string, string | undefined>>
): HostEnvironment {
  return environmentFrom(repository, variables, NAMES)
}
