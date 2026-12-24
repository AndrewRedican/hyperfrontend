import type { RepositoryAddress } from '../address/types'
import type { HostEnvironment } from '../host-environment'
import type { VariableNames } from '../rest/variables'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { environmentFrom } from '../rest/variables'

// note: The name GitLab's command line reads a token under, and the names its CI gives the server and the API.
const NAMES: VariableNames = /*#__PURE__*/ freeze({
  token: 'GITLAB_TOKEN',
  publicToken: null,
  server: 'CI_SERVER_URL',
  apiRoot: 'CI_API_V4_URL',
  publicServer: 'https://gitlab.com',
})

/**
 * Reads what GitLab's adapter is handed from environment variables: the token from `GITLAB_TOKEN`, and the API's root from
 * `CI_API_V4_URL`. Both are for the server `CI_SERVER_URL` names, or gitlab.com without it, and are left out for a project anywhere
 * else. The token a CI job is given by itself is not read: GitLab lets it neither open a merge request nor write a note.
 *
 * @param repository - The project, as its remote names it, or null.
 * @param variables - The environment variables, by name.
 * @returns The environment, its token null where the variables hold none for the project's server.
 *
 * @example A self-managed instance is named by the variable its CI sets
 * ```typescript
 * import { gitlabEnvironment } from '@hyperfrontend/forge/gitlab'
 * import { repositoryAt } from '@hyperfrontend/forge/hosts'
 *
 * const repository = repositoryAt('git@gitlab.example.com:acme/app.git')
 *
 * gitlabEnvironment(repository, { GITLAB_TOKEN: 'a-token', CI_SERVER_URL: 'https://gitlab.example.com' }).token // => 'a-token'
 * gitlabEnvironment(repository, { GITLAB_TOKEN: 'a-token' }).token // => null
 * ```
 */
export function gitlabEnvironment(
  repository: RepositoryAddress | null,
  variables: Readonly<Record<string, string | undefined>>
): HostEnvironment {
  return environmentFrom(repository, variables, NAMES)
}
