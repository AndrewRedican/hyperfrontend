/**
 * Public records of Codeberg's Forgejo API, fetched without an account on 2026-12-15 and trimmed to the members around those the adapter reads.
 * Every person in them is replaced; a title, a branch, a label, an id and an address are as they were answered.
 *
 * @module rest/__test-utils__/recorded/forgejo
 */
import type { HostRecord } from '../../record'

/** An open pull request from a branch of the repository itself, as `GET /repos/forgejo/forgejo/pulls` listed it. */
export const FORGEJO_OPEN: HostRecord = {
  id: 3912359,
  number: 15664,
  state: 'open',
  is_locked: false,
  title: 'Update module github.com/ulikunitz/xz to v0.5.18 (forgejo)',
  html_url: 'https://codeberg.org/forgejo/forgejo/pulls/15664',
  draft: false,
  merged: false,
  merged_at: null,
  merge_commit_sha: null,
  merge_base: '764c11b45e8ea13965507a581094dbd9193449f4',
  flow: 0,
  created_at: '2026-12-14T02:08:18+01:00',
  updated_at: '2026-12-14T02:08:26+01:00',
  closed_at: null,
  user: {
    id: 1001,
    login: 'a-person',
  },
  body: 'The description.',
  labels: [
    {
      id: 223008,
      name: 'dependency-upgrade',
      color: '0052cc',
      exclusive: false,
    },
    {
      id: 201029,
      name: 'test/not-needed',
      color: '5319e7',
      exclusive: true,
    },
  ],
  head: {
    label: 'renovate/forgejo-github.com-ulikunitz-xz-0.x',
    ref: 'renovate/forgejo-github.com-ulikunitz-xz-0.x',
    sha: '21d6a9c7f7823db6a725313d51b045a8e525e3a0',
    repo_id: 73144,
    repo: {
      id: 73144,
      name: 'forgejo',
      fork: false,
      default_branch: 'forgejo',
    },
  },
  base: {
    label: 'forgejo',
    ref: 'forgejo',
    sha: '764c11b45e8ea13965507a581094dbd9193449f4',
    repo_id: 73144,
    repo: {
      id: 73144,
      name: 'forgejo',
      fork: false,
      default_branch: 'forgejo',
    },
  },
}

/** An open pull request from a fork, as the same route listed it. */
export const FORGEJO_FORK: HostRecord = {
  id: 3920129,
  number: 15672,
  state: 'open',
  is_locked: false,
  title: 'fix: prevent concurrent identity changes to repositories',
  html_url: 'https://codeberg.org/forgejo/forgejo/pulls/15672',
  draft: false,
  merged: false,
  merged_at: null,
  merge_commit_sha: null,
  merge_base: '9e3d54c5a42f6978b78571683a03cc41fdc88cad',
  flow: 0,
  created_at: '2026-12-15T01:27:48+01:00',
  updated_at: '2026-12-15T03:20:15+01:00',
  closed_at: null,
  user: {
    id: 1001,
    login: 'a-person',
  },
  body: 'The description.',
  labels: [
    {
      id: 201023,
      name: 'bug/confirmed',
      color: 'e11d21',
      exclusive: true,
    },
    {
      id: 79184,
      name: 'forgejo/security',
      color: 'eb6420',
      exclusive: false,
    },
    {
      id: 201030,
      name: 'test/present',
      color: '5319e7',
      exclusive: true,
    },
    {
      id: 209916,
      name: 'worth a release-note',
      color: 'f6c6c7',
      exclusive: false,
    },
  ],
  head: {
    label: 'fix-identity-concurrency',
    ref: 'fix-identity-concurrency',
    sha: '32038779f91262d9fe868b112a581b42b0952a29',
    repo_id: 283557,
    repo: {
      id: 283557,
      name: 'forgejo',
      fork: true,
      default_branch: 'forgejo',
    },
  },
  base: {
    label: 'forgejo',
    ref: 'forgejo',
    sha: '764c11b45e8ea13965507a581094dbd9193449f4',
    repo_id: 73144,
    repo: {
      id: 73144,
      name: 'forgejo',
      fork: false,
      default_branch: 'forgejo',
    },
  },
}

/** An open pull request pushed to the base repository without a branch, as `GET /repos/forgejo/forgejo/pulls/<number>` answered it: its ref is no branch. */
export const FORGEJO_BRANCHLESS: HostRecord = {
  id: 3917708,
  number: 15669,
  state: 'open',
  is_locked: false,
  title: 'Set Bot-Label during signup',
  html_url: 'https://codeberg.org/forgejo/forgejo/pulls/15669',
  draft: false,
  merged: false,
  merged_at: null,
  merge_commit_sha: null,
  merge_base: '764c11b45e8ea13965507a581094dbd9193449f4',
  flow: 1,
  created_at: '2026-12-14T17:57:05+01:00',
  updated_at: '2026-12-14T19:09:23+01:00',
  closed_at: null,
  user: {
    id: 1001,
    login: 'a-person',
  },
  body: 'The description.',
  labels: [
    {
      id: 78139,
      name: 'enhancement/feature',
      color: '207de5',
      exclusive: false,
    },
    {
      id: 87703,
      name: 'forgejo/ui',
      color: 'eb6420',
      exclusive: false,
    },
  ],
  head: {
    label: 'a-person/is-bot-signup',
    ref: 'refs/pull/15669/head',
    sha: '0e555b68319a7e58d252e0d067163e2b1ec7ca76',
    repo_id: 73144,
    repo: {
      id: 73144,
      name: 'forgejo',
      fork: false,
      default_branch: 'forgejo',
    },
  },
  base: {
    label: 'forgejo',
    ref: 'forgejo',
    sha: '764c11b45e8ea13965507a581094dbd9193449f4',
    repo_id: 73144,
    repo: {
      id: 73144,
      name: 'forgejo',
      fork: false,
      default_branch: 'forgejo',
    },
  },
}

/** A merged pull request whose branch is deleted, as `GET /repos/forgejo/forgejo/commits/<its merge commit>/pull` answered it. */
export const FORGEJO_MERGED: HostRecord = {
  id: 3911690,
  number: 15659,
  state: 'closed',
  is_locked: false,
  title: 'Update dependency @codemirror/view to v6.44.3 (forgejo)',
  html_url: 'https://codeberg.org/forgejo/forgejo/pulls/15659',
  draft: false,
  merged: true,
  merged_at: '2026-12-14T01:42:12+01:00',
  merge_commit_sha: '764c11b45e8ea13965507a581094dbd9193449f4',
  merge_base: '1cb4c79d401e3c89c6b9807abe32388a776a3933',
  flow: 0,
  created_at: '2026-12-14T00:11:27+01:00',
  updated_at: '2026-12-14T01:48:35+01:00',
  closed_at: '2026-12-14T01:42:12+01:00',
  user: {
    id: 1001,
    login: 'a-person',
  },
  body: 'The description.',
  labels: [
    {
      id: 223008,
      name: 'dependency-upgrade',
      color: '0052cc',
      exclusive: false,
    },
    {
      id: 201029,
      name: 'test/not-needed',
      color: '5319e7',
      exclusive: true,
    },
  ],
  head: {
    label: 'renovate/forgejo-codemirror',
    ref: 'refs/pull/15659/head',
    sha: '8f71d38bc9ac9f48d7494a39bdbd29c38c53ade8',
    repo_id: 73144,
    repo: {
      id: 73144,
      name: 'forgejo',
      fork: false,
      default_branch: 'forgejo',
    },
  },
  base: {
    label: 'forgejo',
    ref: 'forgejo',
    sha: '764c11b45e8ea13965507a581094dbd9193449f4',
    repo_id: 73144,
    repo: {
      id: 73144,
      name: 'forgejo',
      fork: false,
      default_branch: 'forgejo',
    },
  },
}

/** A pull request closed without a merge, its branch deleted, as `GET /repos/forgejo/forgejo/pulls?state=closed` listed it. */
export const FORGEJO_CLOSED: HostRecord = {
  id: 3905588,
  number: 15651,
  state: 'closed',
  is_locked: false,
  title: 'Update module github.com/djherbis/buffer to v1.2.1 (forgejo)',
  html_url: 'https://codeberg.org/forgejo/forgejo/pulls/15651',
  draft: false,
  merged: false,
  merged_at: null,
  merge_commit_sha: null,
  merge_base: '7a8a4d34f9885bf50c9574948c24aebb517782cb',
  flow: 0,
  created_at: '2026-12-13T01:09:27+01:00',
  updated_at: '2026-12-13T09:42:30+01:00',
  closed_at: '2026-12-13T09:38:03+01:00',
  user: {
    id: 1001,
    login: 'a-person',
  },
  body: 'The description.',
  labels: [
    {
      id: 223008,
      name: 'dependency-upgrade',
      color: '0052cc',
      exclusive: false,
    },
    {
      id: 201029,
      name: 'test/not-needed',
      color: '5319e7',
      exclusive: true,
    },
  ],
  head: {
    label: 'renovate/forgejo-github.com-djherbis-buffer-1.x',
    ref: 'refs/pull/15651/head',
    sha: 'e768064045eb56d3b19ed7b8c883aa29347f39ee',
    repo_id: 73144,
    repo: {
      id: 73144,
      name: 'forgejo',
      fork: false,
      default_branch: 'forgejo',
    },
  },
  base: {
    label: 'forgejo',
    ref: 'forgejo',
    sha: '764c11b45e8ea13965507a581094dbd9193449f4',
    repo_id: 73144,
    repo: {
      id: 73144,
      name: 'forgejo',
      fork: false,
      default_branch: 'forgejo',
    },
  },
}

/** A comment, as `GET /repos/forgejo/forgejo/issues/<number>/comments` listed it. */
export const FORGEJO_COMMENT: HostRecord = {
  id: 29767856,
  html_url: 'https://codeberg.org/forgejo/forgejo/pulls/15654#issuecomment-29767856',
  created_at: '2026-12-13T04:29:47+01:00',
  updated_at: '2026-12-13T04:29:47+01:00',
  user: {
    id: 1001,
    login: 'a-person',
  },
  body: 'A comment.',
}
