import type { ActionsFetch, GitHubHost } from './actions'
import type { GitHubEnvironment } from './api'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import { CREDENTIAL_VARIABLES, githubActions } from './actions'

/**
 * A request function that answers every request with one page of jobs.
 *
 * @param jobs - What the page lists, each as the jobs endpoint writes it
 * @returns The request function
 */
function jobsPage(...jobs: readonly unknown[]): ActionsFetch {
  return async () => new Response(stringify({ total_count: jobs.length, jobs }), { status: 200 })
}

/** The environment of a push to main. */
const PUSH: GitHubEnvironment = {
  GITHUB_ACTIONS: 'true',
  GITHUB_REPOSITORY: 'o/r',
  GITHUB_RUN_ID: '42',
  GITHUB_RUN_NUMBER: '7',
  GITHUB_RUN_ATTEMPT: '2',
  GITHUB_EVENT_NAME: 'push',
  GITHUB_SHA: 'abc',
  GITHUB_REF: 'refs/heads/main',
  GITHUB_ACTOR: 'someone',
}

/**
 * The host of an environment, which the spec expects to be there.
 *
 * @param env - The workflow environment
 * @param request - The request function
 * @returns The CI host the factory answered
 */
function hostOf(env: GitHubEnvironment, request: ActionsFetch = jobsPage()): GitHubHost {
  const { value, reason } = githubActions(env, request)
  if (value === null) throw new Error(reason)
  return value
}

/**
 * The payload of a `pull_request` event.
 *
 * @param title - What the pull request is called
 * @returns The payload
 */
function pullRequest(title: string): Record<string, unknown> {
  return {
    pull_request: {
      number: 5,
      title,
      head: { sha: 'def', ref: 'topic', repo: { full_name: 'o/r' } },
      base: { sha: 'abc', ref: 'main', repo: { full_name: 'o/r' } },
      labels: [],
    },
  }
}

describe('githubActions', () => {
  const directory = useTempDir({ prefix: 'github-actions-' })

  it('answers why there is no host outside a workflow job', () => {
    expect(githubActions({ ...PUSH, GITHUB_ACTIONS: undefined }, jobsPage())).toEqual({ value: null, reason: 'not a GitHub Actions job' })
  })

  it('hands the title of the pull request a run checks, as its event holds it', () => {
    const path = directory.write('event.json', pullRequest('Forge service and webhook entries'))
    expect(hostOf({ ...PUSH, GITHUB_EVENT_NAME: 'pull_request', GITHUB_EVENT_PATH: path }).changeTitle).toBe(
      'Forge service and webhook entries'
    )
  })

  it('hands no title on a run that checks no pull request, whatever its event holds', () => {
    const path = directory.write('event.json', pullRequest('Forge service and webhook entries'))
    expect(hostOf({ ...PUSH, GITHUB_EVENT_PATH: path }).changeTitle).toBeNull()
  })

  it('hands the legs on as the matrix of their runners, through the output file', () => {
    const output = directory.write('output', '')
    hostOf({ ...PUSH, GITHUB_OUTPUT: output }).fanOut(['linux', 'macos'])
    expect(directory.read('output')).toBe(
      'environments={"include":[{"os":"linux","runner":"ubuntu-latest"},{"os":"macos","runner":"macos-latest"}]}\n'
    )
  })

  it('refuses a leg no runner runs', () => {
    expect(() => hostOf(PUSH).fanOut(['solaris'])).toThrow('no runner runs the leg solaris')
  })

  it('reads a job named after a runner as its leg', async () => {
    const jobs = await hostOf({ ...PUSH, GITHUB_TOKEN: 't' }, jobsPage({ name: 'linux', status: 'queued', conclusion: null })).jobs?.()
    expect(jobs?.map((job) => job.leg)).toEqual(['linux'])
  })

  it('reads the page of the job from the check run id the workflow hands the step', () => {
    expect(hostOf({ ...PUSH, HF_JOB_CHECK_RUN_ID: '9001' }).run.jobUrl).toBe('https://github.com/o/r/actions/runs/42/job/9001')
  })

  it('reads what others report on a commit with the token of the job', async () => {
    const answered = { workflow_runs: [], check_suites: [], statuses: [{ context: 'license/cla', state: 'pending', target_url: null }] }
    const host = hostOf({ ...PUSH, GITHUB_TOKEN: 't' }, async () => new Response(stringify(answered), { status: 200 }))
    expect(await host.otherChecks?.('abc', '42')).toEqual([
      { name: 'license/cla', from: 'status', state: 'running', outcome: null, url: null, awaited: false },
    ])
  })

  it('has no read of what others report where the job holds no token', () => {
    expect(hostOf(PUSH).otherChecks).toBeNull()
  })

  it('names the variables that hold the credentials of the job, as its fallback list does', () => {
    expect(hostOf(PUSH).credentialVariables).toEqual(CREDENTIAL_VARIABLES)
  })
})
