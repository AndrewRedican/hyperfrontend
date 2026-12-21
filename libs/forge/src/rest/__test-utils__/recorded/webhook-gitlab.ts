/**
 * The bodies of GitLab webhook deliveries: a push, a tag push and a pipeline.
 *
 * @module rest/__test-utils__/recorded/webhook-gitlab
 */
import type { HostRecord } from '../../record'

// note: Not recorded: built from GitLab's page of webhook events (docs.gitlab.com, "Webhook events"), read on 2026-12-20, and trimmed to the members around those the reader checks; the values are illustrative.

/** The project every body names. */
const PROJECT: HostRecord = {
  id: 278964,
  name: 'app',
  web_url: 'https://gitlab.com/acme/app',
  namespace: 'acme',
  path_with_namespace: 'acme/app',
  default_branch: 'main',
}

/** Who every event names. */
const USER: HostRecord = { id: 1, name: 'Someone', username: 'someone' }

/** A `Push Hook` delivery's body: main moved. */
export const GITLAB_PUSH_EVENT: HostRecord = {
  object_kind: 'push',
  event_name: 'push',
  before: '95790bf891e76fee5e1747ab589903a6a1f80f22',
  after: 'da1560886d4f094c3e6c9ef40349f7d38b5d27d7',
  ref: 'refs/heads/main',
  ref_protected: true,
  checkout_sha: 'da1560886d4f094c3e6c9ef40349f7d38b5d27d7',
  user_id: 1,
  user_username: 'someone',
  project_id: 278964,
  project: PROJECT,
  commits: [],
  total_commits_count: 0,
}

/** A `Tag Push Hook` delivery's body: a tag was created. */
export const GITLAB_TAG_PUSH_EVENT: HostRecord = {
  ...GITLAB_PUSH_EVENT,
  object_kind: 'tag_push',
  event_name: 'tag_push',
  before: '0000000000000000000000000000000000000000',
  ref: 'refs/tags/v1.0.0',
}

/** A `Pipeline Hook` delivery's body: a pipeline of a push to main failed. */
export const GITLAB_PIPELINE_EVENT: HostRecord = {
  object_kind: 'pipeline',
  object_attributes: {
    id: 1500000001,
    iid: 12,
    name: 'Pipeline for branch: main',
    ref: 'main',
    tag: false,
    sha: 'da1560886d4f094c3e6c9ef40349f7d38b5d27d7',
    before_sha: '95790bf891e76fee5e1747ab589903a6a1f80f22',
    source: 'push',
    status: 'failed',
    detailed_status: 'failed',
    stages: ['build', 'test'],
    created_at: '2026-12-20 09:03:17 UTC',
    finished_at: '2026-12-20 09:05:44 UTC',
    duration: 147,
    queued_duration: 2,
    variables: [],
    url: 'https://gitlab.com/acme/app/-/pipelines/1500000001',
  },
  merge_request: null,
  user: USER,
  project: PROJECT,
  commit: { id: 'da1560886d4f094c3e6c9ef40349f7d38b5d27d7', message: 'Add a login page', timestamp: '2026-12-20T09:03:00+00:00' },
  source_pipeline: null,
  builds: [],
}
