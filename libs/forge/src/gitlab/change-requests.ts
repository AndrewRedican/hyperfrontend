import type { Capability } from '../capability'
import type { ChangeRequest, ChangeRequestOptions, ChangeRequests } from '../change-requests'
import type { HostEnvironment } from '../host-environment'
import type { HostDialect } from '../rest/change-requests'
import type { HostProfile } from '../rest/open-host'
import type { PageSize } from '../rest/pages'
import type { HostRecord } from '../rest/record'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { absent, present } from '../capability'
import { writtenByToken } from '../rest/authors'
import { changeRequestsOver } from '../rest/change-requests'
import { notePrefixOf } from '../rest/notes'
import { openHost } from '../rest/open-host'
import { firstRecord } from '../rest/pages'
import { idAt, namesAt, pageAt, textAt, valueAt } from '../rest/record'

// note: The longest page GitLab answers, and how many notes of a million characters fit in one that is read.
const PAGE: PageSize = /*#__PURE__*/ freeze({ name: 'per_page', count: 100, fewer: 5 })

// note: How GitLab's API is reached and called.
const PROFILE: HostProfile = /*#__PURE__*/ freeze({
  kind: 'gitlab',
  name: 'GitLab',
  tokenSource: 'GITLAB_TOKEN holds one for gitlab.com, or for the server CI_SERVER_URL names',
  nested: true,
  limitPhrase: null,
  rootOf: (origin: string) => `${origin}/api/v4`,
  baseOf: (path: string) => `/projects/${encodeURIComponent(path)}`,
  headersOf: (token: string) => ({ accept: 'application/json', authorization: `Bearer ${token}` }),
})

/**
 * Reads the state of a merge request. One that is locked is being merged, and has not landed yet.
 *
 * @param row - The merge request.
 * @returns The contract's word for it.
 */
function stateOf(row: HostRecord): ChangeRequest['state'] {
  const state = textAt(row, 'state')
  return state === 'opened' || state === 'locked' ? 'open' : state === 'merged' ? 'merged' : 'closed'
}

/**
 * Tells whether the merge of a merge request made a commit: the merge commit, the squashed one, or, where the merge only moved the
 * branch forward, the last commit of the source branch.
 *
 * @param row - The merge request.
 * @param commit - The commit's whole id.
 * @returns Whether the merge put it on the target branch.
 */
function madeCommit(row: HostRecord, commit: string): boolean {
  const merge = valueAt(row, 'merge_commit_sha')
  const squash = valueAt(row, 'squash_commit_sha')
  return (
    valueAt(row, 'state') === 'merged' &&
    (merge === commit || squash === commit || (typeof merge !== 'string' && typeof squash !== 'string' && valueAt(row, 'sha') === commit))
  )
}

// note: What GitLab does its own way with the merge requests of a project.
const DIALECT: HostDialect = /*#__PURE__*/ freeze<HostDialect>({
  requests: '/merge_requests',
  size: PAGE,
  opening: ({ headBranch, baseBranch, title, body }) => ({
    source_branch: headBranch,
    target_branch: baseBranch,
    title,
    description: body,
  }),
  search: async (branch, base) => [
    ['state', 'opened'],
    ['source_branch', branch],
    ['target_branch', base],
    ['order_by', 'created_at'],
    ['sort', 'desc'],
  ],
  isHeadOf: (row, branch) =>
    valueAt(row, 'source_branch') === branch && valueAt(row, 'source_project_id') === valueAt(row, 'target_project_id'),
  read: (row) => ({
    id: idAt(row, 'iid'),
    url: pageAt(row, 'web_url'),
    title: textAt(row, 'title'),
    state: stateOf(row),
    head: {
      branch: textAt(row, 'source_branch'),
      commit: textAt(row, 'sha'),
      // how: the source project of a deleted fork is null, which is not the target either
      fork: valueAt(row, 'source_project_id') !== valueAt(row, 'target_project_id'),
    },
    base: { branch: textAt(row, 'target_branch') },
    labels: namesAt(row, 'labels'),
  }),
  merging: (rest, commit, ownId) =>
    firstRecord(
      rest,
      { path: `/repository/commits/${commit}/merge_requests`, query: [], size: PAGE, absent: [404] },
      (row) => madeCommit(row, commit) && `${valueAt(row, 'target_project_id')}` === ownId
    ),
  notes: (id) => ({
    list: {
      path: `/merge_requests/${id}/notes`,
      query: [
        ['sort', 'asc'],
        ['order_by', 'created_at'],
      ],
      size: PAGE,
      absent: [404],
    },
    path: `/merge_requests/${id}/notes`,
    one: `/merge_requests/${id}/notes`,
    edit: 'PUT',
  }),
  // why: GitLab lists what it wrote itself under the name of whoever caused it
  authorship: async (rest) => {
    const isOwn = await writtenByToken(rest, 'author', 'read_user')
    return (row) => row['system'] !== true && isOwn(row)
  },
})

/**
 * Answers the merge requests of a project on GitLab, self-managed or not, over the REST API. No request is made until a member is called.
 * The token needs the `api` scope. An id is the number a merge request has in its project. GitLab runs a quick action it finds at the
 * start of a line of a description or a note, so text from somebody else belongs in a fenced block.
 *
 * @param environment - The project, the token, and where the API is when the instance is mounted below a path.
 * @param options - The prefix of the notes' markers, `forge-note:` when omitted.
 * @returns The capability, absent with its reason without a token, a project of GitLab's, or an API reached over HTTPS.
 * @throws {TypeError} `Invalid change request options:` for a member that is no option or a prefix of the wrong form.
 *
 * @example Keeping one note on a merge request, and removing it once it no longer holds
 * ```typescript
 * import { gitlabChangeRequests, gitlabEnvironment } from '@hyperfrontend/forge/gitlab'
 * import { repositoryAt } from '@hyperfrontend/forge/hosts'
 *
 * const repository = repositoryAt('git@gitlab.com:acme/team/app.git')
 * const { value: changes } = gitlabChangeRequests(gitlabEnvironment(repository, process.env))
 *
 * await changes?.setNote('42', 'version-check', 'The version of `app` has to be raised.') // posts it, or replaces the earlier one
 * await changes?.setNote('42', 'version-check', null) // removes it
 * ```
 */
export function gitlabChangeRequests(environment: HostEnvironment, options?: ChangeRequestOptions): Capability<ChangeRequests> {
  const notePrefix = notePrefixOf(options)
  const { value: rest, reason } = openHost(environment, PROFILE, 'change requests')
  return rest === null ? absent(reason) : present(changeRequestsOver(rest, DIALECT, notePrefix))
}
