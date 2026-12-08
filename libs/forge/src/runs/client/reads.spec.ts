import type { Scripted } from './__test-utils__/harness'
import { from } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { describe, expect, it } from '@hyperfrontend/testing'
import { isForgeError } from '../../error'
import { ORIGIN, REF, scriptedService } from './__test-utils__/harness'
import { runStateClient } from './client'

const COMMIT = '4f2a9c1e5b7d3a6f8c0e1d2b3a4f5c6d7e8f9a0b'

/**
 * Builds a client that may not write, against a scripted service.
 *
 * @param script - What the service answers.
 * @returns The client and the requests the service received.
 */
function reader(script: readonly Scripted[] = []): {
  readonly client: ReturnType<typeof runStateClient>
  readonly calls: ReturnType<typeof scriptedService>['calls']
} {
  const { fetch, calls } = scriptedService(script)
  return {
    client: runStateClient({ service: `${ORIGIN}/`, tenant: 'acme-app', host: 'ci', audience: 'acme-run-state', ciHost: null }, { fetch }),
    calls,
  }
}

/**
 * Reads how a read failed.
 *
 * @param read - A read that is to fail.
 * @returns The failure's kind, wait and detail, or what was thrown where it is no `ForgeError`.
 */
async function failureOf(read: Promise<unknown>): Promise<unknown> {
  try {
    await read
    return 'resolved'
  } catch (error) {
    return isForgeError(error) ? { kind: error.kind, retryAfterMs: error.retryAfterMs, detail: error.detail } : error
  }
}

describe('runStateClient reads', () => {
  it('answers no writer and no graph write where nothing may write', () => {
    const { client } = reader()
    expect({ write: client.write, putGraph: client.putGraph, host: client.host }).toEqual({ write: null, putGraph: null, host: 'ci' })
  })

  it('reads an attempt from its path, asking for JSON with no credential', async () => {
    const { client, calls } = reader([{ status: 200, body: { schema: 1, ref: REF } }])
    await client.attempt(REF)
    expect(calls).toEqual([
      { method: 'GET', path: '/v1/acme-app/runs/ci/8127/attempts/1', headers: { Accept: 'application/json' }, body: undefined },
    ])
  })

  it('answers the document the service answered', async () => {
    const { client } = reader([{ status: 200, body: { schema: 1, base: 'origin/main' } }])
    expect(await client.plan(REF)).toEqual({ schema: 1, base: 'origin/main' })
  })

  it.each([
    ['attempt', (client: ReturnType<typeof runStateClient>) => client.attempt(REF)],
    ['plan', (client: ReturnType<typeof runStateClient>) => client.plan(REF)],
    ['results', (client: ReturnType<typeof runStateClient>) => client.results(REF, 'linux')],
    ['graph', (client: ReturnType<typeof runStateClient>) => client.graph()],
  ])('answers null for %s where the service holds none', async (_name, read) => {
    expect(await read(reader([404]).client)).toBeNull()
  })

  it('reads the results of a leg from its path', async () => {
    const { client, calls } = reader([404])
    await client.results(REF, 'linux')
    expect(calls.map((call) => call.path)).toEqual(['/v1/acme-app/runs/ci/8127/attempts/1/legs/linux/results'])
  })

  it('answers the legs of an attempt', async () => {
    const { client } = reader([{ status: 200, body: { schema: 1, legs: [{ leg: 'linux' }] } }])
    expect(await client.legs(REF)).toEqual([{ leg: 'linux' }])
  })

  it('answers no legs for an attempt the service does not hold', async () => {
    expect(await reader([404]).client.legs(REF)).toEqual([])
  })

  it("asks a project's status by its name in the query", async () => {
    const { client, calls } = reader([{ status: 200, body: { schema: 1, project: '@acme/app', status: 'passing' } }])
    await client.project('@acme/app')
    expect(calls.map((call) => call.path)).toEqual(['/v1/acme-app/status?project=%40acme%2Fapp'])
  })

  it("answers a project's coverage as the service holds it", async () => {
    const coverage = {
      leg: 'linux',
      totals: { lines: { covered: 9, total: 10 }, branches: { covered: 0, total: 0 }, functions: { covered: 3, total: 3 } },
      ref: { host: 'ci', run: '8127', attempt: 1 },
      commit: COMMIT,
      endedAt: 1765000000000,
    }
    const { client } = reader([{ status: 200, body: { schema: 1, project: 'lib-app', status: 'passing', coverage } }])
    expect((await client.project('lib-app')).coverage).toEqual(coverage)
  })

  it('answers a status nothing is known of where the service answers none', async () => {
    expect(await reader([404]).client.project('@acme/app')).toEqual({
      schema: 1,
      project: '@acme/app',
      status: 'unknown',
      ref: null,
      commit: null,
      endedAt: null,
    })
  })

  it('asks nothing of the planned base for no commit', async () => {
    const { client, calls } = reader()
    await client.planned([])
    expect(calls).toEqual([])
  })

  it('asks the planned base in parts of 64 commits, in the order given', async () => {
    const commits = from({ length: 65 }, (_, index) => `${index}`.padStart(40, '0'))
    const { client, calls } = reader([
      { status: 200, body: { schema: 1, planned: [commits[0]] } },
      { status: 200, body: { schema: 1, planned: [commits[64]] } },
    ])
    const planned = await client.planned(commits)
    expect({ planned, asked: calls.map((call) => call.path.split('commit=').length - 1) }).toEqual({
      planned: [commits[0], commits[64]],
      asked: [64, 1],
    })
  })

  it('answers no commit planned where the service answers none', async () => {
    expect(await reader([404]).client.planned([COMMIT])).toEqual([])
  })

  it('asks for runs with the members of the query given, and no other', async () => {
    const { client, calls } = reader([{ status: 200, body: { schema: 1, runs: [], next: null } }])
    await client.runs({ change: '218', limit: 5 })
    expect(calls.map((call) => call.path)).toEqual(['/v1/acme-app/runs?change=218&limit=5'])
  })

  it('asks for runs by every member a query has', async () => {
    const { client, calls } = reader([404])
    await client.runs({ commit: COMMIT, kind: 'main', after: 'main/1' })
    expect(calls.map((call) => call.path)).toEqual([`/v1/acme-app/runs?commit=${COMMIT}&kind=main&after=main%2F1`])
  })

  it('answers a page of runs without its schema', async () => {
    const { client } = reader([{ status: 200, body: { schema: 1, runs: [{ ref: REF }], next: 'all/1' } }])
    expect(await client.runs({})).toEqual({ runs: [{ ref: REF }], next: 'all/1' })
  })

  it('answers an empty page where the service answers none', async () => {
    expect(await reader([404]).client.runs({})).toEqual({ runs: [], next: null })
  })

  it('rejects as unavailable where the service does not answer', async () => {
    expect(await failureOf(reader(['silence']).client.graph())).toEqual({ kind: 'unavailable', retryAfterMs: null, detail: null })
  })

  it('rejects as limited, with the wait, where the service asks to wait', async () => {
    expect(await failureOf(reader([{ status: 429, headers: { 'retry-after': '30' } }]).client.graph())).toEqual({
      kind: 'limited',
      retryAfterMs: 30000,
      detail: '429',
    })
  })

  it('rejects as limited without a wait where the service names none', async () => {
    expect(await failureOf(reader([429]).client.graph())).toEqual({ kind: 'limited', retryAfterMs: null, detail: '429' })
  })

  it('rejects as refused a question the service will not answer', async () => {
    expect(await failureOf(reader([400]).client.graph())).toEqual({ kind: 'refused', retryAfterMs: null, detail: '400' })
  })

  it('rejects as unavailable a failure of the service', async () => {
    expect(await failureOf(reader([503]).client.graph())).toEqual({ kind: 'unavailable', retryAfterMs: null, detail: '503' })
  })

  it('rejects as unavailable an answer that is neither a document nor a refusal', async () => {
    expect(await failureOf(reader([302]).client.graph())).toEqual({ kind: 'unavailable', retryAfterMs: null, detail: '302' })
  })

  it('rejects as unavailable a body that is no JSON', async () => {
    expect(await failureOf(reader([{ status: 200, body: '<html>' }]).client.graph())).toEqual({
      kind: 'unavailable',
      retryAfterMs: null,
      detail: '200',
    })
  })
})
