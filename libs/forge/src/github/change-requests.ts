import type { Capability } from '../capability'
import type { ChangeRequestOptions, ChangeRequests } from '../change-requests'
import type { HostEnvironment } from '../host-environment'
import type { HostDialect } from '../rest/change-requests'
import type { HostProfile } from '../rest/open-host'
import type { PageSize } from '../rest/pages'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { absent, present } from '../capability'
import { changeRequestsOver } from '../rest/change-requests'
import { notePrefixOf } from '../rest/notes'
import { openHost } from '../rest/open-host'
import { firstRecord } from '../rest/pages'
import { idAt, namesAt, pageAt, textAt, valueAt } from '../rest/record'

// note: The one origin whose API is served from another host.
const PUBLIC_ORIGIN = 'https://github.com'

// note: The API of that origin.
const PUBLIC_API = 'https://api.github.com'

// note: The longest page GitHub answers.
const PAGE: PageSize = /*#__PURE__*/ freeze({ name: 'per_page', count: 100, fewer: 25 })

// note: How GitHub's API is reached and called.
const PROFILE: HostProfile = /*#__PURE__*/ freeze({
  kind: 'github',
  name: 'GitHub',
  tokenSource: 'GH_TOKEN or GITHUB_TOKEN holds one for github.com, or for the server GITHUB_SERVER_URL names',
  nested: false,
  // why: GitHub's limit on many calls in a short time may come as a bare 403, with nothing but its words to tell it by
  limitPhrase: /secondary rate limit|abuse detection/i,
  rootOf: (origin: string) => (origin === PUBLIC_ORIGIN ? PUBLIC_API : `${origin}/api/v3`),
  baseOf: (path: string) => `/repos/${path}`,
  headersOf: (token: string) => ({
    accept: 'application/vnd.github+json',
    authorization: `Bearer ${token}`,
    'x-github-api-version': '2022-11-28',
  }),
})

// note: What ties a person to the repository. Anybody else who can comment is a stranger, a past contributor included.
const MEMBERS: readonly unknown[] = /*#__PURE__*/ freeze(['OWNER', 'MEMBER', 'COLLABORATOR'])

// note: What GitHub does its own way with the pull requests of a repository.
const DIALECT: HostDialect = /*#__PURE__*/ freeze<HostDialect>({
  requests: '/pulls',
  size: PAGE,
  opening: ({ headBranch, baseBranch, title, body }) => ({ title, head: headBranch, base: baseBranch, body }),
  search: async (branch, base, own) => [
    ['state', 'open'],
    // why: the filter knows the account by its present name only, while every other route still follows the one it had
    ['head', `${textAt(await own(), 'owner', 'login')}:${branch}`],
    ['base', base],
    ['sort', 'created'],
    ['direction', 'desc'],
  ],
  // why: the filter names an account, so it also answers a fork that is in the same organisation; a deleted fork has no repository
  isHeadOf: (row, branch) =>
    valueAt(row, 'head', 'ref') === branch && valueAt(row, 'head', 'repo', 'id') === valueAt(row, 'base', 'repo', 'id'),
  read: (row) => ({
    id: idAt(row, 'number'),
    url: pageAt(row, 'html_url'),
    title: textAt(row, 'title'),
    state: typeof valueAt(row, 'merged_at') === 'string' ? 'merged' : textAt(row, 'state') === 'open' ? 'open' : 'closed',
    head: {
      branch: textAt(row, 'head', 'ref'),
      commit: textAt(row, 'head', 'sha'),
      fork: valueAt(row, 'head', 'repo', 'id') !== valueAt(row, 'base', 'repo', 'id'),
    },
    base: { branch: textAt(row, 'base', 'ref') },
    labels: namesAt(row, 'labels'),
  }),
  merging: (rest, commit, ownId) =>
    // why: GitHub answers 422 for a commit it does not hold, and 404 only for a repository the token cannot see
    firstRecord(
      rest,
      { path: `/commits/${commit}/pulls`, query: [], size: PAGE, absent: [422] },
      // why: a fork holds the commits of the repository it came from, and is answered that one's pull requests
      (row) =>
        typeof valueAt(row, 'merged_at') === 'string' &&
        valueAt(row, 'merge_commit_sha') === commit &&
        `${valueAt(row, 'base', 'repo', 'id')}` === ownId
    ),
  notes: (id) => ({
    list: { path: `/issues/${id}/comments`, query: [], size: PAGE, absent: [404] },
    path: `/issues/${id}/comments`,
    one: '/issues/comments',
    edit: 'PATCH',
  }),
  // why: a job's token cannot ask who it is, and each comment says what its author is to the repository
  authorship: async () => (row) => valueAt(row, 'user', 'type') === 'Bot' || MEMBERS.includes(row['author_association']),
})

/**
 * Answers the pull requests of a repository on GitHub or on a GitHub Enterprise Server, over the REST API. No request is made until a
 * member is called. The token needs to read and write pull requests; notes are comments, which the same permission covers.
 *
 * @param environment - The repository, the token, and where the API is when that does not follow from the repository's address.
 * @param options - The prefix of the notes' markers, `forge-note:` when omitted.
 * @returns The capability, absent with its reason without a token, a repository of GitHub's, or an API reached over HTTPS.
 * @throws {TypeError} `Invalid change request options:` for a member that is no option or a prefix of the wrong form.
 *
 * @example Opening a pull request for a branch that has none
 * ```typescript
 * import { githubChangeRequests, githubEnvironment } from '@hyperfrontend/forge/github'
 * import { repositoryAt } from '@hyperfrontend/forge/hosts'
 *
 * const repository = repositoryAt('git@github.com:acme/app.git')
 * const { value: changes, reason } = githubChangeRequests(githubEnvironment(repository, process.env))
 *
 * if (changes === null) {
 *   console.log(reason)
 * } else {
 *   const request = { headBranch: 'feature/login', baseBranch: 'main', title: 'Add a login page', body: '' }
 *   const { url } = (await changes.find('feature/login', 'main')) ?? (await changes.open(request))
 *   console.log(url) // => https://github.com/acme/app/pull/42
 * }
 * ```
 */
export function githubChangeRequests(environment: HostEnvironment, options?: ChangeRequestOptions): Capability<ChangeRequests> {
  const notePrefix = notePrefixOf(options)
  const { value: rest, reason } = openHost(environment, PROFILE)
  return rest === null ? absent(reason) : present(changeRequestsOver(rest, DIALECT, notePrefix))
}
