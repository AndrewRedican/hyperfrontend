/**
 * The variables and the payloads of two Forgejo Actions jobs, a push and a pull request.
 *
 * @module rest/__test-utils__/recorded/ci-forgejo
 */
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'

// note: Shapes checked against Forgejo 17.0.4 jobs on forgejo-runner 13.3.0, which write every variable here under both prefixes; the values are illustrative.

/** The variables of a job of a push to main. */
export const FORGEJO_PUSH: Readonly<Record<string, string>> = {
  CI: 'true',
  FORGEJO_ACTIONS: 'true',
  GITHUB_ACTIONS: 'true',
  FORGEJO_SERVER_URL: 'https://codeberg.org',
  GITHUB_SERVER_URL: 'https://codeberg.org',
  FORGEJO_API_URL: 'https://codeberg.org/api/v1',
  GITHUB_API_URL: 'https://codeberg.org/api/v1',
  FORGEJO_REPOSITORY: 'acme/app',
  GITHUB_REPOSITORY: 'acme/app',
  FORGEJO_RUN_ID: '9001',
  GITHUB_RUN_ID: '9001',
  FORGEJO_RUN_NUMBER: '7',
  GITHUB_RUN_NUMBER: '7',
  FORGEJO_RUN_ATTEMPT: '1',
  GITHUB_RUN_ATTEMPT: '1',
  FORGEJO_EVENT_NAME: 'push',
  GITHUB_EVENT_NAME: 'push',
  FORGEJO_EVENT_PATH: '/workspace/acme/app/event.json',
  GITHUB_EVENT_PATH: '/workspace/acme/app/event.json',
  FORGEJO_SHA: 'abc',
  GITHUB_SHA: 'abc',
  FORGEJO_REF: 'refs/heads/main',
  GITHUB_REF: 'refs/heads/main',
  FORGEJO_ACTOR: 'someone',
  GITHUB_ACTOR: 'someone',
}

/** The variables of a job of a pull request, which runs on the head itself. */
export const FORGEJO_CHANGE: Readonly<Record<string, string>> = {
  ...FORGEJO_PUSH,
  FORGEJO_EVENT_NAME: 'pull_request',
  GITHUB_EVENT_NAME: 'pull_request',
  FORGEJO_SHA: 'def',
  GITHUB_SHA: 'def',
  FORGEJO_REF: 'refs/pull/5/head',
  GITHUB_REF: 'refs/pull/5/head',
}

/** The payload of that pull request's event. */
export const FORGEJO_CHANGE_PAYLOAD = stringify({
  action: 'synchronized',
  number: 5,
  pull_request: {
    number: 5,
    title: 'Add a login page',
    head: { sha: 'def', ref: 'topic', repo: { full_name: 'acme/app' } },
    base: { sha: 'abc', ref: 'main', repo: { full_name: 'acme/app' } },
    labels: [{ name: 'docs' }],
  },
})
