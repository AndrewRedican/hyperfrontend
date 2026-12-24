import type { RepositoryAddress } from '../address/types'
import type { Capability } from '../capability'
import type { ChangeRequestOptions, ChangeRequests } from '../change-requests'
import type { CiHost } from '../ci-host'
import type { HostEnvironment, HostFetch } from '../host-environment'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { absent } from '../capability'
import { forgeChangeRequests } from '../forge/capabilities'
import { forgejoChangeRequests } from '../forgejo/change-requests'
import { forgejoEnvironment } from '../forgejo/environment'
import { githubChangeRequests } from '../github/change-requests'
import { githubEnvironment } from '../github/environment'
import { gitlabChangeRequests } from '../gitlab/change-requests'
import { gitlabEnvironment } from '../gitlab/environment'
import { noteOptionsError, notePrefixProblems } from '../rest/notes'

/** What `changeRequestsOf` is given beside the CI host and the variables. */
export interface ChangeRequestsOfOptions extends ChangeRequestOptions {
  /** Sends a request: the global `fetch` when left out. */
  readonly fetch?: HostFetch
}

/** One host's change requests, as `changeRequestsOf` reaches them. */
interface ChangeRequestAdapter {
  /** The host's name, for a person. */
  readonly name: string
  /** Reads what the factory is handed from the variables. */
  environment(repository: RepositoryAddress, variables: Readonly<Record<string, string | undefined>>): HostEnvironment
  /** Opens the change requests. */
  changeRequests(environment: HostEnvironment, options: ChangeRequestOptions): Capability<ChangeRequests>
}

// note: The adapter of each kind of host a CI host can run on.
const ADAPTERS: Readonly<Record<string, ChangeRequestAdapter>> = /*#__PURE__*/ freeze({
  github: { name: 'GitHub', environment: githubEnvironment, changeRequests: githubChangeRequests },
  gitlab: { name: 'GitLab', environment: gitlabEnvironment, changeRequests: gitlabChangeRequests },
  forgejo: { name: 'Forgejo', environment: forgejoEnvironment, changeRequests: forgejoChangeRequests },
})

// note: The kinds that have an adapter, compared by identity so a foreign value is never converted.
const KINDS: readonly unknown[] = ['github', 'gitlab', 'forgejo']

// note: The most of a foreign kind a reason quotes.
const QUOTED_LENGTH = 64

/**
 * Lists what is wrong with the options, every problem at once.
 *
 * @param options - What the caller passed.
 * @returns One line per problem; for a value that is no object, that one alone.
 */
function problemsOf(options: unknown): readonly string[] {
  if (options === undefined || options === null) return []
  if (typeof options !== 'object') return ['The options must be an object.']
  const fetch = (options as Readonly<Record<string, unknown>>)['fetch']
  return [
    ...(fetch === undefined || typeof fetch === 'function' ? [] : ['"fetch" must be a function.']),
    ...notePrefixProblems(options, ['notePrefix', 'fetch']),
  ]
}

/**
 * Opens the change requests of a repository through the adapter of its kind of host, with the token that host's environment reader
 * takes from the variables for that repository's server.
 *
 * @param kind - A kind that has an adapter.
 * @param repository - Where the change requests are, as the CI host named it.
 * @param variables - The environment variables, by name.
 * @param options - The options, already checked.
 * @returns The change requests, or the adapter's reason there are none.
 */
function changeRequestsFor(
  kind: string,
  repository: RepositoryAddress,
  variables: Readonly<Record<string, string | undefined>>,
  options: ChangeRequestsOfOptions
): Capability<ChangeRequests> {
  const adapter = ADAPTERS[kind] as ChangeRequestAdapter
  const { fetch, notePrefix } = options
  const environment = adapter.environment(repository, variables)
  return adapter.changeRequests(
    fetch === undefined ? environment : { ...environment, fetch },
    notePrefix === undefined ? {} : { notePrefix }
  )
}

/**
 * Answers the change requests of the repository a CI job runs for, through the adapter of the host the job runs on: the CI host already
 * names both, so a Forgejo instance, a self-managed GitLab or a GitHub Enterprise Server needs nothing declared. The token is the one the
 * host's own environment reader takes from the variables, used only for the server they name: `GITHUB_TOKEN`, or `GH_TOKEN` first on
 * github.com; `GITLAB_TOKEN`, never the job's own token, which GitLab does not let write a note; `FORGEJO_TOKEN`. It makes no request,
 * and nothing waits or retries. Where the job's repository is a mirror, the answer is the mirror's change requests.
 *
 * @param ci - The CI host, as `ciHostOf` or a host's own factory answered it.
 * @param variables - The job's environment variables, `process.env` in a step; they hold the token, which the CI host does not.
 * @param options - The prefix of the notes' markers, and a `fetch` where the global one is not wanted.
 * @returns The change requests, or the reason there are none: the CI host does not say its host or its repository, the host has no
 * adapter, or the adapter's own reason, such as a missing token.
 * @throws {TypeError} `Invalid change request options:` and one line per problem, before anything else is looked at.
 *
 * @example The pull request a job's branch belongs to, on whichever host the job runs
 * ```typescript
 * import { appendFileSync, readFileSync } from 'node:fs'
 * import { changeRequestsOf, ciHostOf } from '@hyperfrontend/forge/any-host'
 *
 * const files = { readText: (path: string) => readFileSync(path, 'utf8'), append: (path: string, text: string) => appendFileSync(path, text) }
 * const { value: ci, reason: notCi } = ciHostOf(process.env, { files })
 * const change = ci?.run.change ?? null
 *
 * if (ci === null || change === null) {
 *   console.log(notCi ?? 'Not a pull request run.')
 * } else {
 *   const { value: changes, reason } = changeRequestsOf(ci, process.env)
 *   if (changes === null) throw new Error(reason) // => 'There is no token for https://gitlab.example.com: …'
 *   const request = await changes.find(change.headBranch, change.baseBranch)
 *   console.log(request?.url ?? 'no open pull request')
 * }
 * ```
 */
export function changeRequestsOf(
  ci: CiHost,
  variables: Readonly<Record<string, string | undefined>>,
  options?: ChangeRequestsOfOptions
): Capability<ChangeRequests> {
  const problems = problemsOf(options)
  if (problems.length > 0) throw noteOptionsError(problems)
  const { kind, repository } = ci
  if (kind === undefined) return absent('The CI host does not say which host it runs on.')
  if (kind === 'forge') return forgeChangeRequests()
  if (!KINDS.includes(kind)) return absent(`No change-request adapter for ${stringify(String(kind).slice(0, QUOTED_LENGTH))}.`)
  if (repository === undefined || repository === null) {
    return absent(
      `The CI job names no repository, or no server it is on: see the ${(ADAPTERS[kind] as ChangeRequestAdapter).name} adapter's page.`
    )
  }
  return changeRequestsFor(kind, repository, variables, options ?? {})
}
