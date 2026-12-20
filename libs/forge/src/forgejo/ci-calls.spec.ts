import type { HostFetch } from '../host-environment'
import { describe, expect, it } from '@hyperfrontend/testing'
import { isForgeError } from '../error'
import { answer, fakeFetch } from '../rest/__test-utils__/ci'
import { forgejoJobs, forgejoStartRun } from './ci-calls'

const VARIABLES = { FORGEJO_TOKEN: 'a-token', FORGEJO_API_URL: 'https://codeberg.org/api/v1/', FORGEJO_REPOSITORY: 'acme/app' }

// how: The jobs a lister reads through a fetch.
async function jobsThrough(fetch: HostFetch): Promise<unknown> {
  const list = forgejoJobs(VARIABLES, fetch, '9001', ['linux'])
  if (list === null) throw new Error('no lister')
  return list()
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

describe('forgejoJobs', () => {
  it.each([
    ['no token', { ...VARIABLES, FORGEJO_TOKEN: undefined }],
    ['no API root', { ...VARIABLES, FORGEJO_API_URL: '' }],
    ['no repository', { ...VARIABLES, FORGEJO_REPOSITORY: undefined }],
  ])('lists nothing with %s', (_case, variables) => {
    expect(forgejoJobs(variables, fakeFetch(() => answer(200, [])).fetch, '9001', [])).toBeNull()
  })

  it('asks the API for the jobs of the run with the token, in one request', async () => {
    const { fetch, sent } = fakeFetch(() => answer(200, []))
    await jobsThrough(fetch)
    expect(sent.map(({ address, init }) => ({ address, method: init.method, headers: init.headers }))).toEqual([
      {
        address: 'https://codeberg.org/api/v1/repos/acme/app/actions/runs/9001/jobs',
        method: 'GET',
        headers: { accept: 'application/json', authorization: 'token a-token' },
      },
    ])
  })

  it('reads each job, its page included, and no times', async () => {
    const job = {
      id: 1,
      run_id: 9001,
      name: 'linux',
      status: 'running',
      html_url: 'https://codeberg.org/acme/app/actions/runs/7/jobs/0/attempt/1',
    }
    expect(await jobsThrough(fakeFetch(() => answer(200, [job])).fetch)).toEqual([
      {
        name: 'linux',
        leg: 'linux',
        state: 'running',
        outcome: null,
        url: 'https://codeberg.org/acme/app/actions/runs/7/jobs/0/attempt/1',
        startedAt: null,
        endedAt: null,
      },
    ])
  })

  it.each([
    ['success', 'ended', 'success'],
    ['failure', 'ended', 'failure'],
    ['cancelled', 'ended', 'cancelled'],
    ['skipped', 'ended', 'skipped'],
    ['running', 'running', null],
    ['waiting', 'waiting', null],
    ['blocked', 'waiting', null],
    ['unknown', 'waiting', null],
    ['something new', 'waiting', null],
  ])('reads the status %s as %s with the outcome %j', async (status, state, outcome) => {
    const jobs = (await jobsThrough(fakeFetch(() => answer(200, [{ name: 'fails', status }])).fetch)) as readonly unknown[]
    expect(jobs[0]).toEqual(expect.objectContaining({ leg: null, state, outcome, url: null }))
  })

  it('rejects an answer that is no list', async () => {
    expect(await failureOf(() => jobsThrough(fakeFetch(() => answer(200, { jobs: [] })).fetch))).toEqual({
      kind: 'unavailable',
      message: "The host's answer does not hold a list.",
      detail: 'unexpected-answer',
    })
  })

  it('rejects a refusal with the call and the host, without the token', async () => {
    expect(await failureOf(() => jobsThrough(fakeFetch(() => answer(403, { message: 'no access for a-token' })).fetch))).toEqual({
      kind: 'refused',
      message: 'Forgejo answered 403 to GET /repos/acme/app/actions/runs/9001/jobs: no access for [token]',
      detail: '403',
    })
  })
})

describe('forgejoStartRun', () => {
  it('starts nothing without the token', () => {
    expect(forgejoStartRun({ ...VARIABLES, FORGEJO_TOKEN: '' }, fakeFetch(() => answer(204)).fetch)).toBeNull()
  })

  it('dispatches the workflow on a branch with its inputs', async () => {
    const { fetch, sent } = fakeFetch(() => answer(204))
    await forgejoStartRun(VARIABLES, fetch)?.({ pipeline: 'dispatched', branch: 'main', inputs: { tag: 'v1' } })
    expect(sent.map(({ address, init }) => ({ address, method: init.method, body: init.body }))).toEqual([
      {
        address: 'https://codeberg.org/api/v1/repos/acme/app/actions/workflows/dispatched.yml/dispatches',
        method: 'POST',
        body: '{"ref":"main","inputs":{"tag":"v1"}}',
      },
    ])
  })

  it.each([201, 204])('takes the answer %i for a run started', async (status) => {
    const start = forgejoStartRun(VARIABLES, fakeFetch(() => answer(status)).fetch)
    expect(await failureOf(async () => start?.({ pipeline: 'dispatched', branch: 'main', inputs: {} }))).toBeNull()
  })

  it('rejects a start the host refuses', async () => {
    const start = forgejoStartRun(VARIABLES, fakeFetch(() => answer(404)).fetch)
    expect(await failureOf(async () => start?.({ pipeline: 'missing', branch: 'main', inputs: {} }))).toEqual({
      kind: 'refused',
      message: 'Forgejo answered 404 to POST /repos/acme/app/actions/workflows/missing.yml/dispatches',
      detail: '404',
    })
  })
})
