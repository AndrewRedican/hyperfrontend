import type { Capability } from '../../capability'
import type { ChangeRequest, ChangeRequestOptions, ChangeRequests } from '../../change-requests'
import type { HostEnvironment } from '../../host-environment'
import type { HostRecord } from '../record'
import type { ReceivedRequest } from './server'
import { forgejoChangeRequests } from '../../forgejo/change-requests'
import { githubChangeRequests } from '../../github/change-requests'
import { gitlabChangeRequests } from '../../gitlab/change-requests'
import { FORGEJO_CLOSED, FORGEJO_COMMENT, FORGEJO_FORK, FORGEJO_MERGED, FORGEJO_OPEN } from './recorded/forgejo'
import { GITHUB_CLOSED, GITHUB_COMMENT, GITHUB_FORK, GITHUB_MERGED, GITHUB_OPEN } from './recorded/github'
import { GITLAB_CLOSED, GITLAB_FORK, GITLAB_MERGED, GITLAB_NOTE, GITLAB_OPEN } from './recorded/gitlab'

/** What a host answers a call with. */
export interface HostAnswer {
  /** The HTTP status. */
  readonly status: number
  /** The body, before it is written as JSON. */
  readonly body: unknown
}

/** How a host answers a second change request for the same head. */
export interface DuplicateAnswer extends HostAnswer {
  /** What an error quotes of it. */
  readonly said: string
}

/** One host as the contract's cases need it: its recorded answers, its routes, and what the contract holds for each record. */
export interface HostCase {
  /** The host's name, as an error names it. */
  readonly name: string
  /** The key of the host's address scheme. */
  readonly kind: string
  /** The path of the repository the cases speak for. */
  readonly path: string
  /** The factory under test. */
  readonly factory: (environment: HostEnvironment, options?: ChangeRequestOptions) => Capability<ChangeRequests>
  /** The API's root below the origin of an instance, with the repository's routes. */
  readonly base: string
  /** The path the repository had before it was renamed. */
  readonly formerPath: string
  /** The base of its routes under that path. */
  readonly formerBase: string
  /** The repository, as its own route answers it. */
  readonly repository: HostRecord
  /** The route that answers the token's own user, or null where the adapter asks for none. */
  readonly userRoute: string | null
  /** What the token needs to be told its own user, where the adapter asks. */
  readonly userScope: string
  /** The path of the change requests below the base. */
  readonly requests: string
  /** The header a token is sent in. */
  readonly authorization: (token: string) => string
  /** A record per state, as the host answered it. */
  readonly records: Readonly<Record<'open' | 'fork' | 'merged' | 'closed', HostRecord>>
  /** What the contract holds for each of them. */
  readonly expected: Readonly<Record<'open' | 'fork' | 'merged' | 'closed', ChangeRequest>>
  /** The commit the merge of the merged one made. */
  readonly mergeCommit: string
  /** The member that holds a record's number. */
  readonly numberKey: string
  /** The host's words for the parts of a new one. */
  readonly opening: Readonly<Record<'headBranch' | 'baseBranch' | 'title' | 'body', string>>
  /** A record whose head is a branch of that name. */
  readonly onBranch: (record: HostRecord, branch: string) => HostRecord
  /** The short name of a record's head branch. */
  readonly branchOf: (record: HostRecord) => string
  /** How the host answers a second one for the same head. */
  readonly duplicate: DuplicateAnswer
  /** Whether the query asks for a branch, and which. */
  readonly wantedBranch: (query: ReceivedRequest['query']) => string | undefined
  /** The route of a commit's change requests. */
  readonly commitRoute: string
  /** How that route answers the ones it finds. */
  readonly commitAnswer: (found: readonly HostRecord[]) => HostAnswer
  /** The route of one change request's notes. */
  readonly notesOf: (id: string) => string
  /** The route of one note. */
  readonly noteRoute: (id: string, note: string) => string
  /** The method that replaces a note. */
  readonly edit: string
  /** A note of the token's own, as the host lists it. */
  readonly note: HostRecord
  /** A note of somebody who can only comment. */
  readonly strangersNote: HostRecord
  /** The short name of the branch a record is proposed to. */
  readonly baseBranchOf: (record: HostRecord) => string
  /** A record proposed to a branch of that name. */
  readonly ontoBase: (record: HostRecord, branch: string) => HostRecord
  /** The host's word for the base in a query. */
  readonly baseQuery: string
}

/**
 * Gives a record of GitHub or Forgejo a head branch of another name.
 *
 * @param record - A pull request, as either host answers it.
 * @param branch - The name.
 * @returns A copy of it.
 */
function onHeadRef(record: HostRecord, branch: string): HostRecord {
  return { ...record, head: { ...(record['head'] as HostRecord), ref: branch, label: branch } }
}

/**
 * Reads the head branch of a record of GitHub or Forgejo.
 *
 * @param record - A pull request, as either host answers it.
 * @returns The ref of its head.
 */
function headRefOf(record: HostRecord): string {
  return (record['head'] as HostRecord)['ref'] as string
}

const SAME_NAMES = { headBranch: 'head', baseBranch: 'base', title: 'title', body: 'body' } as const

const GITHUB: HostCase = {
  name: 'GitHub',
  kind: 'github',
  path: 'acme/app',
  factory: githubChangeRequests,
  base: '/api/v3/repos/acme/app',
  formerPath: 'former/app',
  formerBase: '/api/v3/repos/former/app',
  repository: { id: 212613049, owner: { login: 'acme' } },
  userRoute: null,
  userScope: '',
  requests: '/pulls',
  authorization: (token) => `Bearer ${token}`,
  records: { open: GITHUB_OPEN, fork: GITHUB_FORK, merged: GITHUB_MERGED, closed: GITHUB_CLOSED },
  expected: {
    open: {
      id: '15341',
      url: 'https://github.com/cli/cli/pull/15341',
      title: 'chore(deps): Bump golang.org/x/term from 0.48.0 to 0.49.0',
      state: 'open',
      head: {
        branch: 'dependabot/go_modules/golang.org/x/term-0.49.0',
        commit: (GITHUB_OPEN['head'] as HostRecord)['sha'] as string,
        fork: false,
      },
      base: { branch: 'trunk' },
      labels: ['dependencies', 'go'],
    },
    fork: {
      id: '15251',
      url: 'https://github.com/cli/cli/pull/15251',
      title: 'Use golang:1.27 by default in api-host-gateway test runner',
      state: 'open',
      head: { branch: 'fix/api-host-gateway-go127', commit: (GITHUB_FORK['head'] as HostRecord)['sha'] as string, fork: true },
      base: { branch: 'trunk' },
      labels: [],
    },
    merged: {
      id: '15340',
      url: 'https://github.com/cli/cli/pull/15340',
      title: 'chore(deps): Bump golang.org/x/text from 0.44.0 to 0.45.0',
      state: 'merged',
      head: { branch: 'dependabot/go_modules/golang.org/x/text-0.45.0', commit: '3d5782fd35e1a19c5b950d47e7e0332dad9a7285', fork: false },
      base: { branch: 'trunk' },
      labels: ['dependencies', 'go'],
    },
    closed: {
      id: '15348',
      url: 'https://github.com/cli/cli/pull/15348',
      title: 'Preserve quotes in standalone search keywords',
      state: 'closed',
      head: {
        branch: 'copilot/task-59704711-212613049-e6677823-045d-59fd-af0a-494a82b221c8',
        commit: (GITHUB_CLOSED['head'] as HostRecord)['sha'] as string,
        fork: false,
      },
      base: { branch: 'trunk' },
      labels: [],
    },
  },
  mergeCommit: '46f1565c7f32772bc99abba1602d2919135b154e',
  numberKey: 'number',
  opening: SAME_NAMES,
  onBranch: onHeadRef,
  branchOf: headRefOf,
  duplicate: {
    status: 422,
    body: {
      message: 'Validation Failed',
      errors: [{ resource: 'PullRequest', code: 'custom', message: 'A pull request already exists for acme:feature.' }],
      status: '422',
    },
    said: 'Validation Failed; A pull request already exists for acme:feature.',
  },
  wantedBranch: ({ head }) => (head?.startsWith('acme:') ? head.slice('acme:'.length) : undefined),
  commitRoute: '/commits/<commit>/pulls',
  commitAnswer: (found) =>
    found.length === 0 ? { status: 422, body: { message: 'No commit found for SHA' } } : { status: 200, body: found },
  notesOf: (id) => `/issues/${id}/comments`,
  noteRoute: (_id, note) => `/issues/comments/${note}`,
  edit: 'PATCH',
  note: { ...GITHUB_COMMENT, author_association: 'NONE', user: { id: 7, login: 'a-job[bot]', type: 'Bot' } },
  strangersNote: { ...GITHUB_COMMENT, author_association: 'CONTRIBUTOR' },
  baseBranchOf: (record) => (record['base'] as HostRecord)['ref'] as string,
  ontoBase: (record, branch) => ({ ...record, base: { ...(record['base'] as HostRecord), ref: branch } }),
  baseQuery: 'base',
}

const GITLAB: HostCase = {
  name: 'GitLab',
  kind: 'gitlab',
  path: 'acme/team/app',
  factory: gitlabChangeRequests,
  base: '/api/v4/projects/acme%2Fteam%2Fapp',
  formerPath: 'former/app',
  formerBase: '/api/v4/projects/former%2Fapp',
  repository: { id: 34675721 },
  userRoute: '/api/v4/user',
  userScope: 'read_user',
  requests: '/merge_requests',
  authorization: (token) => `Bearer ${token}`,
  records: { open: GITLAB_OPEN, fork: GITLAB_FORK, merged: GITLAB_MERGED, closed: GITLAB_CLOSED },
  expected: {
    open: {
      id: '4746',
      url: 'https://gitlab.com/gitlab-org/cli/-/merge_requests/4746',
      title: 'Draft: feat(minder): match OpenCode tool calls against the policy snapshot',
      state: 'open',
      head: { branch: '634680-opencode-policy-hook', commit: '758631261db9065c89bed78d0a11811f9eb6a060', fork: false },
      base: { branch: 'main' },
      labels: GITLAB_OPEN['labels'] as string[],
    },
    fork: {
      id: '4740',
      url: 'https://gitlab.com/gitlab-org/cli/-/merge_requests/4740',
      title: 'chore(deps): update module software.sslmate.com/src/go-pkcs12 to v0.8.0',
      state: 'open',
      head: {
        branch: 'renovate/software.sslmate.com-src-go-pkcs12-0.x',
        commit: 'f7683aa2b45994acbca9a7b96fd78ef113486db5',
        fork: true,
      },
      base: { branch: 'main' },
      labels: GITLAB_FORK['labels'] as string[],
    },
    merged: {
      id: '4733',
      url: 'https://gitlab.com/gitlab-org/cli/-/merge_requests/4733',
      title: 'docs(artifact-central): apply the publish --go help-text wording',
      state: 'merged',
      head: { branch: 'a-person/8861-publish-help-wording', commit: 'ce76f96915144e94fd1ef50b99d50e80c27d1510', fork: false },
      base: { branch: 'main' },
      labels: GITLAB_MERGED['labels'] as string[],
    },
    closed: {
      id: '4736',
      url: 'https://gitlab.com/gitlab-org/cli/-/merge_requests/4736',
      title: 'chore(deps): bump golangci-lint to v2.16.0',
      state: 'closed',
      head: { branch: 'bump-golangci-lint-2.16.0', commit: '4c0c66ae46871ea780edddbe0b07e045fd22ad19', fork: false },
      base: { branch: 'main' },
      labels: GITLAB_CLOSED['labels'] as string[],
    },
  },
  mergeCommit: '7b8d72b7faab5e740842fc50d48425279a33e0bf',
  numberKey: 'iid',
  opening: { headBranch: 'source_branch', baseBranch: 'target_branch', title: 'title', body: 'description' },
  onBranch: (record, branch) => ({ ...record, source_branch: branch }),
  branchOf: (record) => record['source_branch'] as string,
  duplicate: {
    status: 409,
    body: { message: ['Another open merge request already exists for this source branch: !4746'] },
    said: 'Another open merge request already exists for this source branch: !4746',
  },
  wantedBranch: ({ source_branch: branch }) => branch,
  commitRoute: '/repository/commits/<commit>/merge_requests',
  commitAnswer: (found) => (found.length === 0 ? { status: 404, body: { message: '404 Commit Not Found' } } : { status: 200, body: found }),
  notesOf: (id) => `/merge_requests/${id}/notes`,
  noteRoute: (id, note) => `/merge_requests/${id}/notes/${note}`,
  edit: 'PUT',
  note: { ...GITLAB_NOTE, author: { id: 7, username: 'a-job', name: 'A Job' } },
  strangersNote: GITLAB_NOTE,
  baseBranchOf: (record) => record['target_branch'] as string,
  ontoBase: (record, branch) => ({ ...record, target_branch: branch }),
  baseQuery: 'target_branch',
}

const FORGEJO: HostCase = {
  name: 'Forgejo',
  kind: 'forgejo',
  path: 'acme/app',
  factory: forgejoChangeRequests,
  base: '/api/v1/repos/acme/app',
  formerPath: 'former/app',
  formerBase: '/api/v1/repos/former/app',
  repository: { id: 73144 },
  userRoute: '/api/v1/user',
  userScope: 'read:user',
  requests: '/pulls',
  authorization: (token) => `token ${token}`,
  records: { open: FORGEJO_OPEN, fork: FORGEJO_FORK, merged: FORGEJO_MERGED, closed: FORGEJO_CLOSED },
  expected: {
    open: {
      id: '15664',
      url: 'https://codeberg.org/forgejo/forgejo/pulls/15664',
      title: 'Update module github.com/ulikunitz/xz to v0.5.18 (forgejo)',
      state: 'open',
      head: { branch: 'renovate/forgejo-github.com-ulikunitz-xz-0.x', commit: '21d6a9c7f7823db6a725313d51b045a8e525e3a0', fork: false },
      base: { branch: 'forgejo' },
      labels: ['dependency-upgrade', 'test/not-needed'],
    },
    fork: {
      id: '15672',
      url: 'https://codeberg.org/forgejo/forgejo/pulls/15672',
      title: 'fix: prevent concurrent identity changes to repositories',
      state: 'open',
      head: { branch: 'fix-identity-concurrency', commit: '32038779f91262d9fe868b112a581b42b0952a29', fork: true },
      base: { branch: 'forgejo' },
      labels: ['bug/confirmed', 'forgejo/security', 'test/present', 'worth a release-note'],
    },
    merged: {
      id: '15659',
      url: 'https://codeberg.org/forgejo/forgejo/pulls/15659',
      title: 'Update dependency @codemirror/view to v6.44.3 (forgejo)',
      state: 'merged',
      head: { branch: 'renovate/forgejo-codemirror', commit: '8f71d38bc9ac9f48d7494a39bdbd29c38c53ade8', fork: false },
      base: { branch: 'forgejo' },
      labels: ['dependency-upgrade', 'test/not-needed'],
    },
    closed: {
      id: '15651',
      url: 'https://codeberg.org/forgejo/forgejo/pulls/15651',
      title: 'Update module github.com/djherbis/buffer to v1.2.1 (forgejo)',
      state: 'closed',
      head: {
        branch: 'renovate/forgejo-github.com-djherbis-buffer-1.x',
        commit: (FORGEJO_CLOSED['head'] as HostRecord)['sha'] as string,
        fork: false,
      },
      base: { branch: 'forgejo' },
      labels: ['dependency-upgrade', 'test/not-needed'],
    },
  },
  mergeCommit: '764c11b45e8ea13965507a581094dbd9193449f4',
  numberKey: 'number',
  opening: SAME_NAMES,
  onBranch: onHeadRef,
  branchOf: headRefOf,
  duplicate: {
    status: 409,
    body: { message: 'pull request already exists for these targets [id: 1, issue_id: 1]', url: 'https://codeberg.org/api/swagger' },
    said: 'pull request already exists for these targets [id: 1, issue_id: 1]',
  },
  wantedBranch: ({ head }) => head,
  commitRoute: '/commits/<commit>/pull',
  commitAnswer: (found) =>
    found.length === 0 ? { status: 404, body: { message: 'pull request does not exist' } } : { status: 200, body: found[0] },
  notesOf: (id) => `/issues/${id}/comments`,
  noteRoute: (_id, note) => `/issues/comments/${note}`,
  edit: 'PATCH',
  note: { ...FORGEJO_COMMENT, user: { id: 7, login: 'a-job' } },
  strangersNote: FORGEJO_COMMENT,
  baseBranchOf: (record) => (record['base'] as HostRecord)['ref'] as string,
  ontoBase: (record, branch) => ({ ...record, base: { ...(record['base'] as HostRecord), ref: branch } }),
  baseQuery: 'base',
}

/** Every host the contract's cases run against. */
export const HOSTS: readonly HostCase[] = [GITHUB, GITLAB, FORGEJO]
