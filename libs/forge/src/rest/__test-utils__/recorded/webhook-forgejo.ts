/* lint-disable workspace/lib-require-jsdoc-example */
/**
 * The bodies of Forgejo webhook deliveries: a push, the run events of both families, and a job event, which also carries its run.
 *
 * @module rest/__test-utils__/recorded/webhook-forgejo
 */
import type { HostRecord } from '../../record'

// note: Not recorded: shaped from Forgejo's source on codeberg.org, branch `forgejo` at commit 6a127ba8f1d8fd91524c1576d66f4dea9cfccaf2,
// note: read on 2026-12-20: the payloads `PushPayload`, `ActionPayload`, `WorkflowRunPayload` and `WorkflowJobPayload` in
// note: modules/structs/hook.go, `ActionRun` and `ActionRunJob` in modules/structs/action.go, `ToActionRun` in services/convert/action.go,
// note: `PrettyRef` in models/actions/run.go, and the actions and event types in services/webhook/notifier.go. A recording of real
// note: deliveries against a Forgejo with a runner replaces these; the values are illustrative.

/** The repository every body names, as `ToRepo` writes it, trimmed. */
const REPOSITORY: HostRecord = {
  id: 73144,
  owner: { id: 2, login: 'acme' },
  name: 'app',
  full_name: 'acme/app',
  private: false,
  fork: false,
  html_url: 'https://codeberg.org/acme/app',
  default_branch: 'main',
}

/** Who triggered the run and pushed, as `ToUser` writes it, trimmed. */
const USER: HostRecord = { id: 1001, login: 'someone', full_name: '' }

/**
 * A run, as `ToActionRun` writes it: `ScheduleID` has no JSON name of its own, and `prettyref` is a branch's or a tag's short name, or
 * `#<number>` for a pull request.
 *
 * @param status - The run's status, as `Status.String` names it.
 * @returns The members `ToActionRun` writes, the status among them.
 */
export function forgejoRun(status: string): HostRecord {
  return {
    id: 9001,
    title: 'Add a login page',
    repository: REPOSITORY,
    workflow_id: 'ci.yml',
    index_in_repo: 7,
    trigger_user: USER,
    ScheduleID: 0,
    prettyref: 'main',
    is_ref_deleted: false,
    commit_sha: 'acb5820ced9479c074f688cc328bf03f341a511d',
    is_fork_pull_request: false,
    need_approval: false,
    approved_by: 0,
    event: 'push',
    event_payload: '{"ref":"refs/heads/main"}',
    trigger_event: 'push',
    status,
    started: '2026-12-20T09:03:17Z',
    stopped: '2026-12-20T09:05:44Z',
    created: '2026-12-20T09:03:15Z',
    updated: '2026-12-20T09:05:44Z',
    duration: 147000000000,
    html_url: 'https://codeberg.org/acme/app/actions/runs/7',
  }
}

/** A `push` delivery's body: main moved. */
export const FORGEJO_PUSH_EVENT: HostRecord = {
  ref: 'refs/heads/main',
  before: '6113728f27ae82c7b1a177c8d03f9e96e0adf246',
  after: 'acb5820ced9479c074f688cc328bf03f341a511d',
  compare_url: 'https://codeberg.org/acme/app/compare/6113728f27ae82c7b1a177c8d03f9e96e0adf246...acb5820ced9479c074f688cc328bf03f341a511d',
  commits: [],
  total_commits: 0,
  head_commit: null,
  repository: REPOSITORY,
  pusher: USER,
  sender: USER,
}

/**
 * A `workflow_run_<status>` delivery's body, a `WorkflowRunPayload`.
 *
 * @param action - `new_run_attempt`, `run_status_changed` or `run_completed`.
 * @param status - The run's status, which the type's suffix names.
 * @returns The body.
 */
export function forgejoWorkflowRunEvent(action: string, status: string): HostRecord {
  return { action, run: forgejoRun(status) }
}

/**
 * An `action_run_<success|failure>` delivery's body, an `ActionPayload`: `success` for a run that succeeded, `failure` for any other end.
 *
 * @param action - `success` or `failure`.
 * @param status - What `Status.String` names the run's status.
 * @returns The body.
 */
export function forgejoActionRunEvent(action: string, status: string): HostRecord {
  return { action, run: forgejoRun(status), prior_status: 'running' }
}

/** A `workflow_job_failure` delivery's body, a `WorkflowJobPayload`, which carries the whole run beside the job. */
export const FORGEJO_WORKFLOW_JOB_EVENT: HostRecord = {
  action: 'job_completed',
  job: {
    id: 40,
    run_id: 9001,
    attempt: 1,
    handle: 'a1b2c3',
    repo_id: 73144,
    owner_id: 2,
    name: 'test',
    html_url: 'https://codeberg.org/acme/app/actions/runs/7/jobs/0',
    needs: [],
    runs_on: ['docker'],
    task_id: 77,
    status: 'failure',
  },
  run: forgejoRun('failure'),
}
