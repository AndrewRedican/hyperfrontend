/**
 * Public records of GitLab's release routes, fetched from gitlab.com without an account on 2026-12-25 and trimmed to the members around
 * those the adapter reads. The description is replaced; a name, an id and an address are as they were answered. What only a token is
 * answered is as GitLab's documentation and source give it, and says so.
 *
 * @module rest/__test-utils__/recorded/releases-gitlab
 */
import type { HostRecord } from '../../record'

/** A release, as `GET /projects/gitlab-org%2Fgitlab-runner/releases/v17.0.0` answered it. */
export const GITLAB_RELEASE: HostRecord = {
  name: 'v17.0.0',
  tag_name: 'v17.0.0',
  description: 'The notes.',
  created_at: '2024-05-16T13:54:18.071Z',
  released_at: '2024-05-16T13:54:18.071Z',
  upcoming_release: false,
  commit_path: '/gitlab-org/gitlab-runner/-/commit/44feccdf3a5f65891017ef143a78c7a0d22bb63b',
  tag_path: '/gitlab-org/gitlab-runner/-/tags/v17.0.0',
  _links: {
    closed_issues_url: 'https://gitlab.com/gitlab-org/gitlab-runner/-/issues?release_tag=v17.0.0&scope=all&state=closed',
    self: 'https://gitlab.com/gitlab-org/gitlab-runner/-/releases/v17.0.0',
  },
}

/** What GitLab answers for a tag without a release, as `GET /projects/gitlab-org%2Fgitlab-runner/releases/v0.1.0-nope` did. */
export const GITLAB_NO_RELEASE: HostRecord = { message: '404 Not Found' }

/** An annotated tag, as `GET /projects/gitlab-org%2Fgitlab-runner/repository/tags/v17.0.0` answered it. */
export const GITLAB_TAG: HostRecord = {
  name: 'v17.0.0',
  message: 'Version v17.0.0',
  target: 'b1c9d313fc57c7677eae3eb78bddb84bc360f056',
  commit: { id: '44feccdf3a5f65891017ef143a78c7a0d22bb63b', short_id: '44feccdf' },
  release: { tag_name: 'v17.0.0', description: 'The notes.' },
  protected: true,
}

/** What GitLab answers for a tag it does not hold, as `GET /projects/gitlab-org%2Fgitlab-runner/repository/tags/nope-xyz` did. */
export const GITLAB_NO_TAG: HostRecord = { message: '404 Tag Not Found' }

/** A link of a release, as `GET /projects/gitlab-org%2Fgitlab-runner/releases/v17.0.0/assets/links` listed it. */
export const GITLAB_LINK: HostRecord = {
  id: 4163947,
  name: 'checksums GPG signature',
  url: 'https://gitlab-runner-downloads.s3.amazonaws.com/v17.0.0/release.sha256.asc',
  direct_asset_url: 'https://gitlab.com/gitlab-org/gitlab-runner/-/releases/v17.0.0/downloads/release.sha256.asc',
  link_type: 'other',
}

/** What GitLab answers, with 409, to a release of a tag that has one already, as its release service writes it. */
export const GITLAB_TAKEN: HostRecord = { message: 'Release already exists' }
