import type { HostJob } from '../ci-host'
import type { HostFetch } from '../host-environment'
import { describe, expect, it } from '@hyperfrontend/testing'
import { isForgeError } from '../error'
import { answer, fakeFetch } from '../rest/__test-utils__/ci'
import { githubJobs, githubStartRun } from './ci-calls'

const VARIABLES = { GITHUB_TOKEN: 'a-token', GITHUB_REPOSITORY: 'o/r', GITHUB_API_URL: 'https://api.example' }

const RUN = { id: '42', attempt: 1 }

const LEGS = ['linux', 'windows', 'macos']

// how: The jobs a lister reads through a fetch.
async function jobsThrough(
  fetch: HostFetch,
  run = RUN,
  variables: Readonly<Record<string, string>> = VARIABLES
): Promise<readonly HostJob[]> {
  const list = githubJobs(variables, fetch, run, LEGS)
  if (list === null) throw new Error('no lister')
  return list()
}

// how: One page that holds every job of a run.
function onePage(...jobs: readonly unknown[]): HostFetch {
  return fakeFetch(() => answer(200, { total_count: jobs.length, jobs })).fetch
}

// how: What a call rejects with, as kind, message and detail.
async function failureOf(call: () => Promise<unknown>): Promise<unknown> {
  try {
    await call()
    return null
  } catch (error) {
    return isForgeError(error) ? { kind: error.kind, message: error.message, detail: error.detail } : error
  }
}

describe('githubJobs', () => {
  it.each([
    ['no token', { GITHUB_REPOSITORY: 'o/r' }],
    ['an empty token', { GITHUB_TOKEN: '', GITHUB_REPOSITORY: 'o/r' }],
    ['no repository', { GITHUB_TOKEN: 'a-token' }],
  ])('lists nothing with %s', (_case, variables) => {
    expect(githubJobs(variables, onePage(), RUN, LEGS)).toBeNull()
  })

  it('asks the API for the jobs of the run with the token, a page of a hundred at a time', async () => {
    const { fetch, sent } = fakeFetch(() => answer(200, { total_count: 0, jobs: [] }))
    await jobsThrough(fetch)
    expect(sent.map(({ address, init }) => ({ address, method: init.method, headers: init.headers }))).toEqual([
      {
        address: 'https://api.example/repos/o/r/actions/runs/42/jobs?per_page=100&page=1',
        method: 'GET',
        headers: { accept: 'application/vnd.github+json', authorization: 'Bearer a-token', 'x-github-api-version': '2022-11-28' },
      },
    ])
  })

  it.each([
    ['no API root', undefined, 'https://api.github.com/repos/o/r/actions/runs/42/jobs?per_page=100&page=1'],
    ['an empty API root', '', 'https://api.github.com/repos/o/r/actions/runs/42/jobs?per_page=100&page=1'],
    [
      'an API root with a slash at its end',
      'https://ghe.example/api/v3/',
      'https://ghe.example/api/v3/repos/o/r/actions/runs/42/jobs?per_page=100&page=1',
    ],
  ])('reaches the API with %s', async (_case, root, address) => {
    const { fetch, sent } = fakeFetch(() => answer(200, { total_count: 0, jobs: [] }))
    await jobsThrough(fetch, RUN, { ...VARIABLES, GITHUB_API_URL: root as string })
    expect(sent.map((request) => request.address)).toEqual([address])
  })

  it('lists the jobs of the run across pages', async () => {
    const pages: Readonly<Record<string, unknown>> = {
      '1': { total_count: 2, jobs: [{ name: 'linux', status: 'completed', conclusion: 'success', extra: 1 }] },
      '2': { total_count: 2, jobs: [{ name: 'b', status: 'queued', conclusion: null }] },
    }
    const { fetch } = fakeFetch((address) => answer(200, pages[address.slice(address.lastIndexOf('=') + 1)]))
    expect(await jobsThrough(fetch)).toEqual([
      { name: 'linux', leg: 'linux', state: 'ended', outcome: 'success', url: null, startedAt: null, endedAt: null },
      { name: 'b', leg: null, state: 'waiting', outcome: null, url: null, startedAt: null, endedAt: null },
    ])
  })

  it('stops on an empty page', async () => {
    expect(await jobsThrough(fakeFetch(() => answer(200, { total_count: 5, jobs: [] })).fetch)).toEqual([])
  })

  it.each([
    [
      { name: 'windows', status: 'queued', conclusion: null },
      { state: 'waiting', outcome: null },
    ],
    [
      { name: 'windows', status: 'in_progress', conclusion: null },
      { state: 'running', outcome: null },
    ],
    [
      { name: 'windows', status: 'completed', conclusion: 'success' },
      { state: 'ended', outcome: 'success' },
    ],
    [
      { name: 'macos', status: 'completed', conclusion: 'cancelled' },
      { state: 'ended', outcome: 'cancelled' },
    ],
    [
      { name: 'macos', status: 'completed', conclusion: 'skipped' },
      { state: 'ended', outcome: 'skipped' },
    ],
    [
      { name: 'status', status: 'completed', conclusion: 'neutral' },
      { state: 'ended', outcome: 'failure' },
    ],
    [
      { name: 'plan', status: 'completed', conclusion: 'timed_out' },
      { state: 'ended', outcome: 'failure' },
    ],
  ])('reads %j as %j', async (job, expected) => {
    expect((await jobsThrough(onePage(job)))[0]).toEqual(expect.objectContaining(expected))
  })

  it.each([
    ['a job named as a leg', 'linux', 'linux'],
    ['a job named as no leg', 'plan', null],
    ['a job named after a built-in member', 'toString', null],
  ])('reads the leg of %s', async (_case, name, leg) => {
    expect((await jobsThrough(onePage({ name, status: 'queued', conclusion: null })))[0]?.leg).toBe(leg)
  })

  it("reads a job's page and when it started and ended", async () => {
    const job = {
      name: 'plan',
      status: 'completed',
      conclusion: 'success',
      html_url: 'https://github.com/o/r/actions/runs/42/job/9001',
      started_at: '2026-12-20T10:00:00Z',
      completed_at: '2026-12-20T10:01:30Z',
      run_attempt: 2,
    }
    expect(await jobsThrough(onePage(job), { id: '42', attempt: 2 })).toEqual([
      {
        name: 'plan',
        leg: null,
        state: 'ended',
        outcome: 'success',
        url: 'https://github.com/o/r/actions/runs/42/job/9001',
        startedAt: 1797760800000,
        endedAt: 1797760890000,
      },
    ])
  })

  it('reads a time the host wrote that is no time as none', async () => {
    const job = { name: 'plan', status: 'in_progress', conclusion: null, started_at: 'soon', run_attempt: 1 }
    expect((await jobsThrough(onePage(job)))[0]?.startedAt).toBeNull()
  })

  it("keeps the times of the jobs of the run's own attempt only", async () => {
    const times = { started_at: '2026-12-20T10:00:00Z', completed_at: '2026-12-20T10:01:30Z' }
    const jobs = await jobsThrough(
      onePage(
        { name: 'plan', status: 'completed', conclusion: 'success', run_attempt: 1, ...times },
        { name: 'linux', status: 'completed', conclusion: 'success', run_attempt: 2, ...times }
      ),
      { id: '42', attempt: 2 }
    )
    expect(jobs.map((job) => [job.name, job.startedAt])).toEqual([
      ['plan', null],
      ['linux', 1797760800000],
    ])
  })

  it('rejects a refusal with the call and the host, without the token', async () => {
    const fetch = fakeFetch(() => answer(503, { message: 'down for a-token' })).fetch
    expect(await failureOf(() => jobsThrough(fetch))).toEqual({
      kind: 'unavailable',
      message: 'GitHub answered 503 to GET /repos/o/r/actions/runs/42/jobs: down for [token]',
      detail: '503',
    })
  })

  it('rejects a 403 whose limit is spent as a wait', async () => {
    const fetch = fakeFetch(() => answer(403, {}, { 'x-ratelimit-remaining': '0' })).fetch
    expect(((await failureOf(() => jobsThrough(fetch))) as { kind: string }).kind).toBe('limited')
  })

  it.each([
    ['a page that is no JSON', '<html>', "The host's answer does not hold JSON."],
    ['a page without its count', { jobs: [] }, "The host's answer does not hold total_count."],
    ['a page whose jobs are no list', { total_count: 1, jobs: {} }, "The host's answer does not hold a list."],
    ['a job without a name', { total_count: 1, jobs: [{ status: 'queued' }] }, "The host's answer does not hold name."],
    ['a job without a status', { total_count: 1, jobs: [{ name: 'plan' }] }, "The host's answer does not hold status."],
  ])('rejects %s as unavailable', async (_case, body, message) => {
    const fetch = fakeFetch(() => answer(200, body)).fetch
    expect(await failureOf(() => jobsThrough(fetch))).toEqual({ kind: 'unavailable', message, detail: 'unexpected-answer' })
  })
})

describe('githubStartRun', () => {
  it.each([
    ['no token', { GITHUB_REPOSITORY: 'o/r' }],
    ['no repository', { GITHUB_TOKEN: 'a-token' }],
  ])('starts nothing with %s', (_case, variables) => {
    expect(githubStartRun(variables, fakeFetch(() => answer(204)).fetch)).toBeNull()
  })

  it('dispatches the workflow on a branch with its inputs', async () => {
    const { fetch, sent } = fakeFetch(() => answer(204))
    await githubStartRun(VARIABLES, fetch)?.({ pipeline: 'native builder', branch: 'main', inputs: { 'release-tag': 'v1' } })
    expect(sent.map(({ address, init }) => ({ address, method: init.method, body: init.body }))).toEqual([
      {
        address: 'https://api.example/repos/o/r/actions/workflows/native%20builder.yml/dispatches',
        method: 'POST',
        body: '{"ref":"main","inputs":{"release-tag":"v1"}}',
      },
    ])
  })

  it('rejects a start the host refuses, naming the call', async () => {
    const start = githubStartRun(VARIABLES, fakeFetch(() => answer(422)).fetch)
    expect(await failureOf(async () => start?.({ pipeline: 'x', branch: 'main', inputs: {} }))).toEqual({
      kind: 'refused',
      message: 'GitHub answered 422 to POST /repos/o/r/actions/workflows/x.yml/dispatches',
      detail: '422',
    })
  })
})
