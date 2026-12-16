/**
 * Public records of GitHub's REST API, fetched without an account on 2026-12-15 and trimmed to the members around those the adapter reads.
 * Every person in them is replaced; a title, a branch, a label, an id and an address are as they were answered.
 *
 * @module rest/__test-utils__/recorded/github
 */
import type { HostRecord } from '../../record'

/** An open pull request from a branch of the repository itself, as `GET /repos/cli/cli/pulls` listed it. */
export const GITHUB_OPEN: HostRecord = {
  id: 5823013465,
  number: 15341,
  state: 'open',
  locked: false,
  title: 'chore(deps): Bump golang.org/x/term from 0.48.0 to 0.49.0',
  html_url: 'https://github.com/cli/cli/pull/15341',
  created_at: '2026-12-14T14:02:33Z',
  updated_at: '2026-12-14T19:15:37Z',
  closed_at: null,
  merged_at: null,
  merge_commit_sha: '380f70bc16060c45164efd1c75c3e9901344f132',
  draft: false,
  user: {
    id: 1001,
    login: 'a-person',
    type: 'User',
  },
  body: 'The description.',
  labels: [
    {
      id: 5922267844,
      name: 'dependencies',
      color: '0366d6',
      default: false,
    },
    {
      id: 6051677949,
      name: 'go',
      color: '16e2e2',
      default: false,
    },
  ],
  head: {
    ref: 'dependabot/go_modules/golang.org/x/term-0.49.0',
    sha: '1493e8f3f7c9f92051c1951a543bfadbe41ad382',
    repo: {
      id: 212613049,
      name: 'cli',
      private: false,
      fork: false,
      default_branch: 'trunk',
    },
  },
  base: {
    ref: 'trunk',
    sha: '46f1565c7f32772bc99abba1602d2919135b154e',
    repo: {
      id: 212613049,
      name: 'cli',
      private: false,
      fork: false,
      default_branch: 'trunk',
    },
  },
}

/** An open pull request from a fork, as the same route listed it. */
export const GITHUB_FORK: HostRecord = {
  id: 5659421271,
  number: 15251,
  state: 'open',
  locked: false,
  title: 'Use golang:1.27 by default in api-host-gateway test runner',
  html_url: 'https://github.com/cli/cli/pull/15251',
  created_at: '2026-12-05T05:52:20Z',
  updated_at: '2026-12-05T06:00:53Z',
  closed_at: null,
  merged_at: null,
  merge_commit_sha: '68bff4a9d1ffe485303c3b402fb311fce6297d85',
  draft: false,
  user: {
    id: 1001,
    login: 'a-person',
    type: 'User',
  },
  body: 'The description.',
  labels: [],
  head: {
    ref: 'fix/api-host-gateway-go127',
    sha: '170ccbfe762dc9398f59211bdf427e0b9dab7518',
    repo: {
      id: 623770944,
      name: 'cli',
      private: false,
      fork: true,
      default_branch: 'trunk',
    },
  },
  base: {
    ref: 'trunk',
    sha: 'a2e5290fb623f189fd78b631d755e295a454ee42',
    repo: {
      id: 212613049,
      name: 'cli',
      private: false,
      fork: false,
      default_branch: 'trunk',
    },
  },
}

/** A merged pull request, as `GET /repos/cli/cli/commits/<its merge commit>/pulls` listed it. */
export const GITHUB_MERGED: HostRecord = {
  id: 5823011042,
  number: 15340,
  state: 'closed',
  locked: false,
  title: 'chore(deps): Bump golang.org/x/text from 0.44.0 to 0.45.0',
  html_url: 'https://github.com/cli/cli/pull/15340',
  created_at: '2026-12-14T14:02:26Z',
  updated_at: '2026-12-14T18:18:51Z',
  closed_at: '2026-12-14T18:18:49Z',
  merged_at: '2026-12-14T18:18:49Z',
  merge_commit_sha: '46f1565c7f32772bc99abba1602d2919135b154e',
  draft: false,
  user: {
    id: 1001,
    login: 'a-person',
    type: 'User',
  },
  body: 'The description.',
  labels: [
    {
      id: 5922267844,
      name: 'dependencies',
      color: '0366d6',
      default: false,
    },
    {
      id: 6051677949,
      name: 'go',
      color: '16e2e2',
      default: false,
    },
  ],
  head: {
    ref: 'dependabot/go_modules/golang.org/x/text-0.45.0',
    sha: '3d5782fd35e1a19c5b950d47e7e0332dad9a7285',
    repo: {
      id: 212613049,
      name: 'cli',
      private: false,
      fork: false,
      default_branch: 'trunk',
    },
  },
  base: {
    ref: 'trunk',
    sha: '850c8d1c6f400eb0a37e24e90ab64100b6cb12e7',
    repo: {
      id: 212613049,
      name: 'cli',
      private: false,
      fork: false,
      default_branch: 'trunk',
    },
  },
}

/** A pull request closed without a merge, as `GET /repos/cli/cli/pulls?state=closed` listed it. */
export const GITHUB_CLOSED: HostRecord = {
  id: 5827942192,
  number: 15348,
  state: 'closed',
  locked: false,
  title: 'Preserve quotes in standalone search keywords',
  html_url: 'https://github.com/cli/cli/pull/15348',
  created_at: '2026-12-14T18:24:47Z',
  updated_at: '2026-12-14T19:14:17Z',
  closed_at: '2026-12-14T19:14:17Z',
  merged_at: null,
  merge_commit_sha: '7b456551ebc3332ed42a08797b9ece616501625b',
  draft: true,
  user: {
    id: 1001,
    login: 'a-person',
    type: 'User',
  },
  body: 'The description.',
  labels: [],
  head: {
    ref: 'copilot/task-59704711-212613049-e6677823-045d-59fd-af0a-494a82b221c8',
    sha: '7544a44e932e5d43077b5ee808164c18a82385ae',
    repo: {
      id: 212613049,
      name: 'cli',
      private: false,
      fork: false,
      default_branch: 'trunk',
    },
  },
  base: {
    ref: 'trunk',
    sha: '46f1565c7f32772bc99abba1602d2919135b154e',
    repo: {
      id: 212613049,
      name: 'cli',
      private: false,
      fork: false,
      default_branch: 'trunk',
    },
  },
}

/** A comment, as `GET /repos/cli/cli/issues/<number>/comments` listed it. */
export const GITHUB_COMMENT: HostRecord = {
  id: 7702499309,
  html_url: 'https://github.com/cli/cli/pull/15342#issuecomment-7702499309',
  created_at: '2026-12-14T14:32:45Z',
  updated_at: '2026-12-14T14:32:45Z',
  author_association: 'CONTRIBUTOR',
  user: {
    id: 1001,
    login: 'a-person',
    type: 'User',
  },
  body: 'A comment.',
}
