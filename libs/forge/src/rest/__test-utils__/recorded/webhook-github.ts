/**
 * The bodies of GitHub webhook deliveries: a push, a workflow run, and a deployment status, which also carries a workflow run.
 *
 * @module rest/__test-utils__/recorded/webhook-github
 */
import type { HostRecord } from '../../record'

// note: Not recorded: built from GitHub's webhook payload reference (docs.github.com, "Webhook events and payloads"), read on 2026-12-20, and trimmed to the members around those the reader checks; the values are illustrative.

/** The repository every body names. */
const REPOSITORY: HostRecord = {
  id: 1296269,
  name: 'app',
  full_name: 'acme/app',
  private: false,
  html_url: 'https://github.com/acme/app',
}

/** Who every event names as its sender. */
const SENDER: HostRecord = { login: 'someone', id: 1, type: 'User' }

/** A workflow run that completed and failed on main. */
export const GITHUB_WORKFLOW_RUN: HostRecord = {
  id: 30433642,
  name: 'CI',
  node_id: 'MDEyOldvcmtmbG93IFJ1bjI2OTI4OQ==',
  head_branch: 'main',
  head_sha: 'acb5820ced9479c074f688cc328bf03f341a511d',
  path: '.github/workflows/ci.yml',
  display_title: 'Add a login page',
  run_number: 562,
  event: 'push',
  status: 'completed',
  conclusion: 'failure',
  workflow_id: 159038,
  check_suite_id: 414944374,
  url: 'https://api.github.com/repos/acme/app/actions/runs/30433642',
  html_url: 'https://github.com/acme/app/actions/runs/30433642',
  pull_requests: [],
  created_at: '2026-12-20T09:03:17Z',
  updated_at: '2026-12-20T09:05:44Z',
  run_attempt: 1,
  run_started_at: '2026-12-20T09:03:17Z',
  actor: SENDER,
  triggering_actor: SENDER,
}

/** The workflow a run belongs to. */
const WORKFLOW: HostRecord = {
  id: 159038,
  name: 'CI',
  path: '.github/workflows/ci.yml',
  state: 'active',
  html_url: 'https://github.com/acme/app/blob/main/.github/workflows/ci.yml',
}

/** A `push` delivery's body: main moved. */
export const GITHUB_PUSH_EVENT: HostRecord = {
  ref: 'refs/heads/main',
  before: '6113728f27ae82c7b1a177c8d03f9e96e0adf246',
  after: 'acb5820ced9479c074f688cc328bf03f341a511d',
  created: false,
  deleted: false,
  forced: false,
  base_ref: null,
  compare: 'https://github.com/acme/app/compare/6113728f27ae...acb5820ced94',
  commits: [],
  head_commit: null,
  repository: REPOSITORY,
  pusher: { name: 'someone', email: 'someone@example.com' },
  sender: SENDER,
}

/** A `workflow_run` delivery's body: the run above completed. */
export const GITHUB_WORKFLOW_RUN_EVENT: HostRecord = {
  action: 'completed',
  workflow_run: GITHUB_WORKFLOW_RUN,
  workflow: WORKFLOW,
  repository: REPOSITORY,
  sender: SENDER,
}

/** A `deployment_status` delivery's body, which carries the workflow run that deployed. */
export const GITHUB_DEPLOYMENT_STATUS_EVENT: HostRecord = {
  action: 'created',
  deployment_status: { id: 1, state: 'success', environment: 'production' },
  deployment: { id: 145988746, sha: 'acb5820ced9479c074f688cc328bf03f341a511d', ref: 'main', environment: 'production' },
  workflow: WORKFLOW,
  workflow_run: GITHUB_WORKFLOW_RUN,
  repository: REPOSITORY,
  sender: SENDER,
}
