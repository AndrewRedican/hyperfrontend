import type { Capability } from '../capability'
import type { ChangeRequestOptions, ChangeRequests } from '../change-requests'
import type { HostEnvironment } from '../host-environment'
import type { HostDialect } from '../rest/change-requests'
import type { HostProfile } from '../rest/open-host'
import type { HostRecord } from '../rest/record'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { absent, present } from '../capability'
import { jsonOf } from '../rest/answer'
import { writtenByToken } from '../rest/authors'
import { changeRequestsOver } from '../rest/change-requests'
import { notePrefixOf } from '../rest/notes'
import { openHost } from '../rest/open-host'
import { idAt, namesAt, pageAt, textAt, valueAt } from '../rest/record'

// note: What the head of a pull request is named by once its branch is gone, and where it was pushed without a branch.
const PULL_REF = 'refs/pull/'

// note: How Forgejo's API is reached and called.
const PROFILE: HostProfile = /*#__PURE__*/ freeze({
  kind: 'forgejo',
  name: 'Forgejo',
  tokenSource: 'FORGEJO_TOKEN holds one for the server FORGEJO_SERVER_URL names',
  nested: false,
  limitPhrase: null,
  rootOf: (origin: string) => `${origin}/api/v1`,
  baseOf: (path: string) => `/repos/${path}`,
  headersOf: (token: string) => ({ accept: 'application/json', authorization: `token ${token}` }),
})

/**
 * Reads the branch of a pull request's head. The label keeps the name where the ref no longer is one.
 *
 * @param row - The pull request.
 * @returns The short name of the branch.
 */
function headBranchOf(row: HostRecord): string {
  const ref = textAt(row, 'head', 'ref')
  return ref.startsWith(PULL_REF) ? textAt(row, 'head', 'label') : ref
}

// note: What Forgejo does its own way with the pull requests of a repository.
const DIALECT: HostDialect = /*#__PURE__*/ freeze<HostDialect>({
  requests: '/pulls',
  // note: The longest page an instance answers unless its owner raised the bound.
  size: /*#__PURE__*/ freeze({ name: 'limit', count: 50, fewer: 5 }),
  opening: ({ headBranch, baseBranch, title, body }) => ({ title, head: headBranch, base: baseBranch, body }),
  // compat: a server that does not know the filter by head answers every open pull request, and each is checked below all the same
  // how: the list is the newest first unless it is asked otherwise
  search: async (branch, base) => [
    ['state', 'open'],
    ['head', branch],
    ['base', base],
  ],
  isHeadOf: (row, branch) =>
    valueAt(row, 'head', 'ref') === branch && valueAt(row, 'head', 'repo', 'id') === valueAt(row, 'base', 'repo', 'id'),
  read: (row) => ({
    id: idAt(row, 'number'),
    url: pageAt(row, 'html_url'),
    title: textAt(row, 'title'),
    state: valueAt(row, 'merged') === true ? 'merged' : textAt(row, 'state') === 'open' ? 'open' : 'closed',
    head: {
      branch: headBranchOf(row),
      commit: textAt(row, 'head', 'sha'),
      fork: valueAt(row, 'head', 'repo', 'id') !== valueAt(row, 'base', 'repo', 'id'),
    },
    base: { branch: textAt(row, 'base', 'ref') },
    labels: namesAt(row, 'labels'),
  }),
  merging: async (rest, commit, ownId) => {
    const answer = await rest({ method: 'GET', path: `/commits/${commit}/pull`, absent: [404] })
    const row = answer === null ? null : jsonOf(answer)
    const isMade = valueAt(row, 'merged') === true && valueAt(row, 'merge_commit_sha') === commit
    return isMade && `${valueAt(row, 'base', 'repo', 'id')}` === ownId ? (row as HostRecord) : null
  },
  notes: (id) => ({
    // how: this route has no pages and answers every comment, the oldest first
    list: { path: `/issues/${id}/comments`, query: [], size: null, absent: [404] },
    path: `/issues/${id}/comments`,
    one: '/issues/comments',
    edit: 'PATCH',
  }),
  authorship: (rest) => writtenByToken(rest, 'user', 'read:user'),
})

/**
 * Answers the pull requests of a repository on a Forgejo instance, Codeberg among them, over the REST API. No request is made until a
 * member is called. The token needs to write repositories and issues: a note is a comment, which Forgejo
 * counts as an issue's. It also needs `read:user`, since a note is known by its author.
 *
 * @param environment - The repository, the token, and where the API is when the instance is mounted below a path.
 * @param options - The prefix of the notes' markers, `forge-note:` when omitted.
 * @returns The capability, absent with its reason without a token, a repository of Forgejo's, or an API reached over HTTPS.
 * @throws {TypeError} `Invalid change request options:` for a member that is no option or a prefix of the wrong form.
 *
 * @example Finding which pull request a commit on the main branch came from
 * ```typescript
 * import { forgejoChangeRequests } from '@hyperfrontend/forge/forgejo'
 * import { repositoryAt } from '@hyperfrontend/forge/hosts'
 *
 * const repository = repositoryAt('https://codeberg.org/acme/app.git')
 * const { value: changes } = forgejoChangeRequests({ repository, token: process.env['CODEBERG_TOKEN'] ?? null })
 *
 * const merged = await changes?.forCommit('4f2a9c1d0e5b6a7788990011223344556677aabb')
 * // => the pull request whose merge made the commit, or null for one that was pushed directly
 * ```
 */
export function forgejoChangeRequests(environment: HostEnvironment, options?: ChangeRequestOptions): Capability<ChangeRequests> {
  const notePrefix = notePrefixOf(options)
  const { value: rest, reason } = openHost(environment, PROFILE, 'change requests')
  return rest === null ? absent(reason) : present(changeRequestsOver(rest, DIALECT, notePrefix))
}
