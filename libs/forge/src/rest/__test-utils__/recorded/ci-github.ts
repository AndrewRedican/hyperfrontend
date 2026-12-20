/**
 * The variables and the payloads of two GitHub Actions jobs, a push and a pull request, built from the shapes the pipeline of this
 * repository runs on.
 *
 * @module rest/__test-utils__/recorded/ci-github
 */
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'

/** The variables of a job of a push to main. */
export const GITHUB_PUSH: Readonly<Record<string, string>> = {
  CI: 'true',
  GITHUB_ACTIONS: 'true',
  GITHUB_SERVER_URL: 'https://github.com',
  GITHUB_API_URL: 'https://api.github.com',
  GITHUB_REPOSITORY: 'o/r',
  GITHUB_RUN_ID: '42',
  GITHUB_RUN_NUMBER: '7',
  GITHUB_RUN_ATTEMPT: '2',
  GITHUB_EVENT_NAME: 'push',
  GITHUB_EVENT_PATH: '/home/runner/work/_temp/_github_workflow/event.json',
  GITHUB_SHA: 'abc',
  GITHUB_REF: 'refs/heads/main',
  GITHUB_ACTOR: 'someone',
  GITHUB_TRIGGERING_ACTOR: 'someone',
}

/** The variables of a job of a pull request, whose commit is GitHub's merge of the head into the base. */
export const GITHUB_CHANGE: Readonly<Record<string, string>> = {
  ...GITHUB_PUSH,
  GITHUB_EVENT_NAME: 'pull_request',
  GITHUB_SHA: 'merge',
  GITHUB_REF: 'refs/pull/5/merge',
  GITHUB_TRIGGERING_ACTOR: 'other',
}

/** The payload of that pull request's event. */
export const GITHUB_CHANGE_PAYLOAD = stringify({
  action: 'synchronize',
  number: 5,
  pull_request: {
    number: 5,
    title: 'Forge service and webhook entries',
    head: { sha: 'def', ref: 'topic', repo: { full_name: 'o/r' } },
    base: { sha: 'abc', ref: 'main', repo: { full_name: 'o/r' } },
    labels: [{ name: 'pipeline-run-all' }, { id: 1 }],
  },
})
