import type { GitHubHost } from './actions'
import type { FetchInit, FetchLike, FetchResponse, GitHubEnvironment } from './api'
import { isForgeError } from '@hyperfrontend/forge'
import { parse, stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it } from '@hyperfrontend/testing'
import { useTempDir } from '@hyperfrontend/testing/fs'
import {
  annotation,
  changeRunOf,
  changeTitleOf,
  CREDENTIAL_VARIABLES,
  githubActions,
  githubJobs,
  group,
  hostJobOf,
  jobUrlOf,
  runUrlOf,
} from './actions'
import { githubHeaders } from './api'

/**
 * A response.
 *
 * @param status - The status code
 * @param body - What the response carries
 * @returns The response
 */
function respond(status: number, body: unknown): FetchResponse {
  return { ok: status < 300, status, text: async () => stringify(body) }
}

/**
 * A request function no spec of the run's identity reaches.
 *
 * @returns A server error
 */
async function unused(): Promise<FetchResponse> {
  return respond(500, {})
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
function hostOf(env: GitHubEnvironment, request: FetchLike = unused): GitHubHost {
  const { value, reason } = githubActions(env, request)
  if (value === null) throw new Error(reason)
  return value
}

/**
 * The payload of a `pull_request` event.
 *
 * @param pull - The members of the pull request
 * @returns The payload
 */
function pullRequest(pull: Record<string, unknown>): Record<string, unknown> {
  return {
    pull_request: {
      number: 5,
      head: { sha: 'def', ref: 'topic', repo: { full_name: 'o/r' } },
      base: { sha: 'abc', ref: 'main', repo: { full_name: 'o/r' } },
      labels: [{ name: 'pipeline-run-all' }, { id: 1 }],
      ...pull,
    },
  }
}

describe('githubActions', () => {
  const directory = useTempDir({ prefix: 'github-actions-' })

  it('answers why there is no host outside a workflow job', () => {
    expect(githubActions({ ...PUSH, GITHUB_ACTIONS: undefined }, unused)).toEqual({ value: null, reason: 'not a GitHub Actions job' })
  })

  it('answers why there is no host when the job names no run', () => {
    expect(githubActions({ ...PUSH, GITHUB_RUN_ID: '' }, unused)).toEqual({ value: null, reason: 'the job names no run' })
  })

  it('answers why there is no host when the job names no commit', () => {
    expect(githubActions({ ...PUSH, GITHUB_SHA: undefined }, unused)).toEqual({ value: null, reason: 'the job names no commit' })
  })

  it('reads the run of a push', () => {
    expect(hostOf(PUSH).run).toEqual({
      id: '42',
      attempt: 2,
      sequence: 7,
      url: 'https://github.com/o/r/actions/runs/42',
      jobUrl: null,
      commit: 'abc',
      ref: 'refs/heads/main',
      trigger: 'push',
      actor: 'someone',
      change: null,
    })
  })

  it('reads the page of the job from the check run id the workflow hands the step', () => {
    expect(hostOf({ ...PUSH, HF_JOB_CHECK_RUN_ID: '9001' }).run.jobUrl).toBe('https://github.com/o/r/actions/runs/42/job/9001')
  })

  it('reads the run of a pull request from its event, whose head is the commit', () => {
    const path = directory.write('event.json', pullRequest({}))
    expect(hostOf({ ...PUSH, GITHUB_EVENT_NAME: 'pull_request', GITHUB_EVENT_PATH: path, GITHUB_TRIGGERING_ACTOR: 'other' }).run).toEqual(
      expect.objectContaining({
        commit: 'def',
        ref: null,
        trigger: 'change',
        actor: 'other',
        change: {
          id: '5',
          head: 'def',
          headBranch: 'topic',
          baseBranch: 'main',
          fork: false,
          labels: ['pipeline-run-all'],
          checkout: 'merged',
        },
      })
    )
  })

  it('hands the title of the pull request a run checks, as its event holds it', () => {
    const path = directory.write('event.json', pullRequest({ title: 'Forge service and webhook entries' }))
    expect(hostOf({ ...PUSH, GITHUB_EVENT_NAME: 'pull_request', GITHUB_EVENT_PATH: path }).changeTitle).toBe(
      'Forge service and webhook entries'
    )
  })

  it('hands no title on a run that checks no pull request, whatever its event holds', () => {
    const path = directory.write('event.json', pullRequest({ title: 'Forge service and webhook entries' }))
    expect(hostOf({ ...PUSH, GITHUB_EVENT_PATH: path }).changeTitle).toBeNull()
  })

  it("answers why there is no host when a pull request's event cannot be read", () => {
    expect(
      githubActions({ ...PUSH, GITHUB_EVENT_NAME: 'pull_request', GITHUB_EVENT_PATH: directory.resolve('missing.json') }, unused)
    ).toEqual({
      value: null,
      reason: "the pull request's event could not be read",
    })
  })

  it.each([
    ['workflow_dispatch', 'manual'],
    ['schedule', 'schedule'],
    ['workflow_run', 'other'],
    [undefined, 'other'],
  ])('reads the event %s as the trigger %s', (event, trigger) => {
    expect(hostOf({ ...PUSH, GITHUB_EVENT_NAME: event }).run.trigger).toBe(trigger)
  })

  it('reads a run without a number, an attempt, a ref or an actor', () => {
    const { run } = hostOf({
      ...PUSH,
      GITHUB_RUN_NUMBER: 'x',
      GITHUB_RUN_ATTEMPT: undefined,
      GITHUB_REF: undefined,
      GITHUB_ACTOR: undefined,
    })
    expect({ sequence: run.sequence, attempt: run.attempt, ref: run.ref, actor: run.actor }).toEqual({
      sequence: null,
      attempt: 1,
      ref: null,
      actor: null,
    })
  })

  it('marks a log with the workflow commands', () => {
    expect(hostOf(PUSH).log).toEqual({ group, annotation })
  })

  it('names the variables that hold the credentials of the job', () => {
    expect(hostOf(PUSH).credentialVariables).toBe(CREDENTIAL_VARIABLES)
  })

  it('hands values and the legs to later jobs through the output file', () => {
    const output = directory.write('output', '')
    const host = hostOf({ ...PUSH, GITHUB_OUTPUT: output })
    host.fanOut(['linux', 'macos'])
    host.handOff({ 'has-work': 'true', digest: 'd' })
    expect(directory.read('output')).toBe(
      'environments={"include":[{"os":"linux","runner":"ubuntu-latest"},{"os":"macos","runner":"macos-latest"}]}\nhas-work=true\ndigest=d\n'
    )
  })

  it('hands nothing on when the job has no output file', () => {
    expect(() => hostOf(PUSH).handOff({ 'has-work': 'true' })).not.toThrow()
  })

  it('refuses a leg no runner runs', () => {
    expect(() => hostOf(PUSH).fanOut(['solaris'])).toThrow('no runner runs the leg solaris')
  })

  it('appends the summary as it is given', () => {
    const summary = directory.write('summary', '# before\n')
    hostOf({ ...PUSH, GITHUB_STEP_SUMMARY: summary }).summary?.('## after\n\n')
    expect(directory.read('summary')).toBe('# before\n## after\n\n')
  })

  it('shows no summary when the job has none', () => {
    expect(hostOf(PUSH).summary).toBeNull()
  })

  it('can neither start a run nor list its jobs without the token', () => {
    const host = hostOf(PUSH)
    expect({ startRun: host.startRun, jobs: host.jobs, workloadToken: host.workloadToken }).toEqual({
      startRun: null,
      jobs: null,
      workloadToken: null,
    })
  })

  it('starts a run of another workflow on a branch', async () => {
    const seen: [string, FetchInit][] = []
    const host = hostOf({ ...PUSH, GITHUB_TOKEN: 't' }, async (url: string, init: FetchInit) => {
      seen.push([url, init])
      return respond(204, {})
    })
    await host.startRun?.({ pipeline: 'native-builder', branch: 'main', inputs: { 'release-tag': 'v1' } })
    const [url, init] = seen[0] as [string, FetchInit]
    expect({ url, method: init.method, body: parse((init.body as string | undefined) ?? '') }).toEqual({
      url: 'https://api.github.com/repos/o/r/actions/workflows/native-builder.yml/dispatches',
      method: 'POST',
      body: { ref: 'main', inputs: { 'release-tag': 'v1' } },
    })
  })

  it('rejects a start the host refuses', async () => {
    const host = hostOf({ ...PUSH, GITHUB_TOKEN: 't' }, async () => respond(404, {}))
    const failure = await host.startRun?.({ pipeline: 'p', branch: 'main', inputs: {} }).then(
      () => null,
      (error: unknown) => error
    )
    expect(isForgeError(failure) ? failure.kind : null).toBe('refused')
  })

  it('asks the identity provider for a token for an audience', async () => {
    const seen: [string, FetchInit][] = []
    const env = { ...PUSH, ACTIONS_ID_TOKEN_REQUEST_URL: 'https://id.example/token?v=1', ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'b' }
    const host = hostOf(env, async (url: string, init: FetchInit) => {
      seen.push([url, init])
      return respond(200, { value: 'jwt' })
    })
    expect({ token: await host.workloadToken?.('https://run-state.example'), seen }).toEqual({
      token: 'jwt',
      seen: [
        [
          'https://id.example/token?v=1&audience=https%3A%2F%2Frun-state.example',
          { headers: { accept: 'application/json', authorization: 'Bearer b' } },
        ],
      ],
    })
  })

  it.each([
    ['a refusal', 403, { value: 'jwt' }],
    ['an answer without a token', 200, {}],
  ])('rejects %s of the identity provider', async (_case, status, body) => {
    const env = { ...PUSH, ACTIONS_ID_TOKEN_REQUEST_URL: 'https://id.example/token?v=1', ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'b' }
    const host = hostOf(env, async () => respond(status, body))
    const failure = await host.workloadToken?.('aud').then(
      () => null,
      (error: unknown) => error
    )
    expect(isForgeError(failure)).toBe(true)
  })
})

describe('changeRunOf', () => {
  const directory = useTempDir({ prefix: 'github-change-run-' })

  it('answers null without a payload', () => {
    expect(changeRunOf(undefined)).toBeNull()
  })

  it('answers null for a payload that is not JSON', () => {
    expect(changeRunOf(directory.write('event.json', '{'))).toBeNull()
  })

  it('answers null for a payload without a pull request', () => {
    expect(changeRunOf(directory.write('event.json', { after: 'abc' }))).toBeNull()
  })

  it('answers null for a pull request without its number', () => {
    expect(changeRunOf(directory.write('event.json', pullRequest({ number: '5' })))).toBeNull()
  })

  it('takes a head in another repository for a fork', () => {
    const path = directory.write('event.json', pullRequest({ head: { sha: 'def', ref: 'topic', repo: { full_name: 'f/r' } } }))
    expect(changeRunOf(path)?.fork).toBe(true)
  })

  it('takes a head whose repository is gone for a fork', () => {
    const path = directory.write('event.json', pullRequest({ head: { sha: 'def', ref: 'topic', repo: null } }))
    expect(changeRunOf(path)?.fork).toBe(true)
  })

  it('reads a pull request without labels', () => {
    const path = directory.write('event.json', pullRequest({ labels: undefined }))
    expect(changeRunOf(path)?.labels).toEqual([])
  })
})

describe('changeTitleOf', () => {
  const directory = useTempDir({ prefix: 'github-change-title-' })

  it('reads the title of the pull request', () => {
    expect(changeTitleOf(directory.write('event.json', pullRequest({ title: 'Bound every task' })))).toBe('Bound every task')
  })

  it.each([
    ['without a title', pullRequest({})],
    ['whose title is empty', pullRequest({ title: '' })],
    ['whose title is no text', pullRequest({ title: 5 })],
    ['without a pull request', { after: 'abc' }],
  ])('answers null for a payload %s', (_case, payload) => {
    expect(changeTitleOf(directory.write('event.json', payload))).toBeNull()
  })

  it('answers null for a payload that cannot be read', () => {
    expect(changeTitleOf(directory.resolve('missing.json'))).toBeNull()
  })

  it('answers null without a payload', () => {
    expect(changeTitleOf(undefined)).toBeNull()
  })
})

describe('annotation', () => {
  it('escapes the title as a property and the message as data', () => {
    expect(annotation('error', '100% broke,\r\nhere', 'lib-a:test failed')).toBe(
      '::error title=lib-a%3Atest failed::100%25 broke,%0D%0Ahere'
    )
  })

  it('escapes a comma in the title', () => {
    expect(annotation('error', 'x', 'a,b failed')).toBe('::error title=a%2Cb failed::x')
  })

  it('writes a notice without a title', () => {
    expect(annotation('notice', 'check runs are off')).toBe('::notice::check runs are off')
  })
})

describe('group', () => {
  it('wraps the lines in the commands that fold them', () => {
    expect(group('lib-a:build (success, 3s)', ['one', 'two'])).toEqual(['::group::lib-a:build (success, 3s)', 'one', 'two', '::endgroup::'])
  })
})

describe('runUrlOf', () => {
  it('builds the run page on github.com by default', () => {
    expect(runUrlOf({ GITHUB_REPOSITORY: 'o/r', GITHUB_RUN_ID: '7' })).toBe('https://github.com/o/r/actions/runs/7')
  })

  it('builds the run page on the server the environment names', () => {
    expect(runUrlOf({ GITHUB_REPOSITORY: 'o/r', GITHUB_RUN_ID: '7', GITHUB_SERVER_URL: 'https://ghe.test' })).toBe(
      'https://ghe.test/o/r/actions/runs/7'
    )
  })

  it.each([
    { GITHUB_RUN_ID: '7' },
    { GITHUB_REPOSITORY: 'o/r' },
    { GITHUB_REPOSITORY: '', GITHUB_RUN_ID: '7' },
    { GITHUB_REPOSITORY: 'o/r', GITHUB_RUN_ID: '' },
  ])('answers null for %j', (env) => {
    expect(runUrlOf(env)).toBeNull()
  })
})

describe('hostJobOf', () => {
  it.each([
    [
      { name: 'windows', status: 'queued', conclusion: null },
      { name: 'windows', leg: 'windows', state: 'waiting', outcome: null, url: null, startedAt: null, endedAt: null },
    ],
    [
      { name: 'windows', status: 'in_progress', conclusion: null },
      { name: 'windows', leg: 'windows', state: 'running', outcome: null, url: null, startedAt: null, endedAt: null },
    ],
    [
      { name: 'windows', status: 'completed', conclusion: 'success' },
      { name: 'windows', leg: 'windows', state: 'ended', outcome: 'success', url: null, startedAt: null, endedAt: null },
    ],
    [
      { name: 'macos', status: 'completed', conclusion: 'cancelled' },
      { name: 'macos', leg: 'macos', state: 'ended', outcome: 'cancelled', url: null, startedAt: null, endedAt: null },
    ],
    [
      { name: 'macos', status: 'completed', conclusion: 'skipped' },
      { name: 'macos', leg: 'macos', state: 'ended', outcome: 'skipped', url: null, startedAt: null, endedAt: null },
    ],
    [
      { name: 'status', status: 'completed', conclusion: 'neutral' },
      { name: 'status', leg: null, state: 'ended', outcome: 'failure', url: null, startedAt: null, endedAt: null },
    ],
    [
      { name: 'plan', status: 'completed', conclusion: 'timed_out' },
      { name: 'plan', leg: null, state: 'ended', outcome: 'failure', url: null, startedAt: null, endedAt: null },
    ],
  ])('reads %j as %j', (job, expected) => {
    expect(hostJobOf(job, 1)).toEqual(expected)
  })

  it("reads a job's page and when it started and ended", () => {
    const job = {
      name: 'plan',
      status: 'completed',
      conclusion: 'success',
      html_url: 'https://github.com/o/r/actions/runs/42/job/9001',
      started_at: '2026-12-20T10:00:00Z',
      completed_at: '2026-12-20T10:01:30Z',
      run_attempt: 2,
    }
    expect(hostJobOf(job, 2)).toEqual({
      name: 'plan',
      leg: null,
      state: 'ended',
      outcome: 'success',
      url: 'https://github.com/o/r/actions/runs/42/job/9001',
      startedAt: 1797760800000,
      endedAt: 1797760890000,
    })
  })

  it('reads a time the host wrote that is no time as none', () => {
    expect(hostJobOf({ name: 'plan', status: 'in_progress', conclusion: null, started_at: 'soon', run_attempt: 1 }, 1).startedAt).toBeNull()
  })

  it('reads no times of a job kept from an earlier attempt, and still its page', () => {
    const job = {
      name: 'plan',
      status: 'completed',
      conclusion: 'success',
      html_url: 'https://github.com/o/r/actions/runs/42/job/9001',
      started_at: '2026-12-18T10:00:00Z',
      completed_at: '2026-12-18T10:01:30Z',
      run_attempt: 1,
    }
    expect(hostJobOf(job, 2)).toEqual(
      expect.objectContaining({ url: 'https://github.com/o/r/actions/runs/42/job/9001', startedAt: null, endedAt: null })
    )
  })
})

describe('jobUrlOf', () => {
  it.each([
    [{ GITHUB_REPOSITORY: 'o/r', GITHUB_RUN_ID: '42' }, null],
    [{ GITHUB_REPOSITORY: 'o/r', GITHUB_RUN_ID: '42', HF_JOB_CHECK_RUN_ID: '' }, null],
    [{ GITHUB_RUN_ID: '42', HF_JOB_CHECK_RUN_ID: '9001' }, null],
    [
      { GITHUB_REPOSITORY: 'o/r', GITHUB_RUN_ID: '42', HF_JOB_CHECK_RUN_ID: '9001', GITHUB_SERVER_URL: 'https://ghe.test' },
      'https://ghe.test/o/r/actions/runs/42/job/9001',
    ],
  ])('reads %j as %j', (env, expected) => {
    expect(jobUrlOf(env)).toBe(expected)
  })
})

describe('githubJobs', () => {
  const env = { GITHUB_TOKEN: 't', GITHUB_REPOSITORY: 'o/r', GITHUB_RUN_ID: '42', GITHUB_API_URL: 'https://api.example' }

  it('answers null without the token, the repository or the run', () => {
    expect([
      githubJobs({}, async () => respond(200, {})),
      githubJobs({ ...env, GITHUB_RUN_ID: undefined }, async () => respond(200, {})),
    ]).toEqual([null, null])
  })

  it('lists the jobs of the run across pages', async () => {
    const requests: string[] = []
    const pages: Record<string, unknown> = {
      'https://api.example/repos/o/r/actions/runs/42/jobs?per_page=100&page=1': {
        total_count: 2,
        jobs: [{ name: 'linux', status: 'completed', conclusion: 'success', extra: 1 }],
      },
      'https://api.example/repos/o/r/actions/runs/42/jobs?per_page=100&page=2': {
        total_count: 2,
        jobs: [{ name: 'b', status: 'queued', conclusion: null }],
      },
    }
    const list = githubJobs(env, async (url: string) => {
      requests.push(url)
      return respond(200, pages[url])
    })
    expect({ jobs: await list?.(), requests: requests.length }).toEqual({
      jobs: [
        { name: 'linux', leg: 'linux', state: 'ended', outcome: 'success', url: null, startedAt: null, endedAt: null },
        { name: 'b', leg: null, state: 'waiting', outcome: null, url: null, startedAt: null, endedAt: null },
      ],
      requests: 2,
    })
  })

  it("keeps the times of the jobs of the run's own attempt only, as the job hands its attempt", async () => {
    const times = { started_at: '2026-12-20T10:00:00Z', completed_at: '2026-12-20T10:01:30Z' }
    const list = githubJobs({ ...env, GITHUB_RUN_ATTEMPT: '2' }, async () =>
      respond(200, {
        total_count: 2,
        jobs: [
          { name: 'plan', status: 'completed', conclusion: 'success', run_attempt: 1, ...times },
          { name: 'linux', status: 'completed', conclusion: 'success', run_attempt: 2, ...times },
        ],
      })
    )
    expect((await list?.())?.map((job) => [job.name, job.startedAt])).toEqual([
      ['plan', null],
      ['linux', 1797760800000],
    ])
  })

  it('stops on an empty page', async () => {
    const list = githubJobs(env, async () => respond(200, { total_count: 5, jobs: [] }))
    expect(await list?.()).toEqual([])
  })

  it('reaches api.github.com by default, with the token', async () => {
    const seen: [string, FetchInit][] = []
    const list = githubJobs({ ...env, GITHUB_API_URL: undefined }, async (url: string, init: FetchInit) => {
      seen.push([url, init])
      return respond(200, { total_count: 0, jobs: [] })
    })
    await list?.()
    expect(seen).toEqual([['https://api.github.com/repos/o/r/actions/runs/42/jobs?per_page=100&page=1', { headers: githubHeaders('t') }]])
  })

  it('fails on a refused request', async () => {
    const list = githubJobs(env, async () => respond(403, {}))
    await expect(list?.()).rejects.toThrow("listing the run's jobs answered 403")
  })
})
