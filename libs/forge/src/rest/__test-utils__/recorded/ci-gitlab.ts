/**
 * The variables of three GitLab CI jobs, a push, a merge request pipeline and a merged results pipeline.
 *
 * @module rest/__test-utils__/recorded/ci-gitlab
 */

// note: Not recorded: built from GitLab's page of predefined variables, read on 2026-12-20, as no job on GitLab was run to dump them.

/** The variables of a job of a push to main. */
export const GITLAB_PUSH: Readonly<Record<string, string>> = {
  CI: 'true',
  GITLAB_CI: 'true',
  CI_SERVER_URL: 'https://gitlab.com',
  CI_PROJECT_PATH: 'acme/app',
  CI_PIPELINE_ID: '1500000001',
  CI_PIPELINE_IID: '12',
  CI_PIPELINE_SOURCE: 'push',
  CI_PIPELINE_URL: 'https://gitlab.com/acme/app/-/pipelines/1500000001',
  CI_JOB_URL: 'https://gitlab.com/acme/app/-/jobs/9000000001',
  CI_COMMIT_SHA: 'abc',
  CI_COMMIT_BRANCH: 'main',
  CI_COMMIT_REF_NAME: 'main',
  GITLAB_USER_LOGIN: 'someone',
}

/** The variables of a job of a merge request pipeline, which runs on the source branch's commit. */
export const GITLAB_CHANGE: Readonly<Record<string, string>> = {
  CI: 'true',
  GITLAB_CI: 'true',
  CI_SERVER_URL: 'https://gitlab.com',
  CI_PROJECT_PATH: 'acme/app',
  CI_PIPELINE_ID: '1500000002',
  CI_PIPELINE_IID: '13',
  CI_PIPELINE_SOURCE: 'merge_request_event',
  CI_PIPELINE_URL: 'https://gitlab.com/acme/app/-/pipelines/1500000002',
  CI_JOB_URL: 'https://gitlab.com/acme/app/-/jobs/9000000002',
  CI_COMMIT_SHA: 'def',
  CI_COMMIT_REF_NAME: 'topic',
  CI_MERGE_REQUEST_IID: '5',
  CI_MERGE_REQUEST_PROJECT_PATH: 'acme/app',
  CI_MERGE_REQUEST_EVENT_TYPE: 'detached',
  CI_MERGE_REQUEST_SOURCE_BRANCH_NAME: 'topic',
  CI_MERGE_REQUEST_TARGET_BRANCH_NAME: 'main',
  CI_MERGE_REQUEST_SOURCE_PROJECT_ID: '278964',
  CI_MERGE_REQUEST_PROJECT_ID: '278964',
  CI_MERGE_REQUEST_LABELS: 'pipeline-run-all,docs',
  CI_MERGE_REQUEST_TITLE: 'Add a login page',
  GITLAB_USER_LOGIN: 'other',
}

/** The variables of a job of a merged results pipeline, whose commit is GitLab's merge of the source into the target. */
export const GITLAB_MERGED: Readonly<Record<string, string>> = {
  ...GITLAB_CHANGE,
  CI_COMMIT_SHA: 'merge',
  CI_MERGE_REQUEST_EVENT_TYPE: 'merged_result',
  CI_MERGE_REQUEST_SOURCE_BRANCH_SHA: 'def',
}

/**
 * The variables of a job of a merge request pipeline from a fork: the pipeline runs in the fork, whose project and id the job's own
 * variables name, and the merge request is the target project's.
 */
export const GITLAB_FORK_CHANGE: Readonly<Record<string, string>> = {
  ...GITLAB_CHANGE,
  CI_PROJECT_PATH: 'someone/app',
  CI_PROJECT_ID: '391820',
  CI_MERGE_REQUEST_PROJECT_PATH: 'acme/app',
  CI_MERGE_REQUEST_SOURCE_PROJECT_PATH: 'someone/app',
  CI_MERGE_REQUEST_SOURCE_PROJECT_ID: '391820',
  CI_MERGE_REQUEST_PROJECT_ID: '278964',
}
