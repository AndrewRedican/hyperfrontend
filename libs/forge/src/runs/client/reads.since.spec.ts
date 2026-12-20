import type { Scripted } from './__test-utils__/harness'
import { describe, expect, it } from '@hyperfrontend/testing'
import { isForgeError } from '../../error'
import { QUEUED } from '../__test-utils__/documents'
import { ORIGIN, REF, scriptedService } from './__test-utils__/harness'
import { runStateClient } from './client'

const ATTEMPT = { schema: 1, ref: REF, status: 'running' }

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
    client: runStateClient({ service: ORIGIN, tenant: 'acme-app', host: 'ci', audience: 'acme-run-state', ciHost: null }, { fetch }),
    calls,
  }
}

/**
 * Reads how a read failed.
 *
 * @param read - A read that is to fail.
 * @returns The failure's kind and detail, or what was thrown where it is no `ForgeError`.
 */
async function failureOf(read: Promise<unknown>): Promise<unknown> {
  try {
    await read
    return 'resolved'
  } catch (error) {
    return isForgeError(error) ? { kind: error.kind, detail: error.detail } : error
  }
}

describe('runStateClient queued', () => {
  it('reads the queued runs from their path, asking for JSON with no credential', async () => {
    const { client, calls } = reader([{ status: 200, body: QUEUED }])
    await client.queued()
    expect(calls).toEqual([{ method: 'GET', path: '/v1/acme-app/queued', headers: { Accept: 'application/json' }, body: undefined }])
  })

  it('answers the runs the service answered', async () => {
    expect(await reader([{ status: 200, body: QUEUED }]).client.queued()).toEqual(QUEUED.runs)
  })

  it('answers no run where the service holds none', async () => {
    expect(await reader([404]).client.queued()).toEqual([])
  })

  it('rejects as refused a question the service will not answer', async () => {
    expect(await failureOf(reader([403]).client.queued())).toEqual({ kind: 'refused', detail: '403' })
  })
})

describe('runStateClient attemptSince', () => {
  it('asks for the attempt without a tag where it was given none', async () => {
    const { client, calls } = reader([{ status: 200, body: ATTEMPT }])
    await client.attemptSince(REF, null)
    expect(calls).toEqual([
      { method: 'GET', path: '/v1/acme-app/runs/ci/8127/attempts/1', headers: { Accept: 'application/json' }, body: undefined },
    ])
  })

  it('sends the tag it was given as If-None-Match', async () => {
    const { client, calls } = reader([304])
    await client.attemptSince(REF, '"a1"')
    expect(calls[0]?.headers).toEqual({ Accept: 'application/json', 'If-None-Match': '"a1"' })
  })

  it('answers that nothing changed for a 304', async () => {
    expect(await reader([304]).client.attemptSince(REF, '"a1"')).toEqual({ changed: false })
  })

  it('answers the attempt and the tag of the answer', async () => {
    expect(await reader([{ status: 200, body: ATTEMPT, headers: { etag: '"b2"' } }]).client.attemptSince(REF, '"a1"')).toEqual({
      changed: true,
      state: ATTEMPT,
      tag: '"b2"',
    })
  })

  it('answers no tag for an answer that carries none', async () => {
    expect(await reader([{ status: 200, body: ATTEMPT }]).client.attemptSince(REF, null)).toEqual({
      changed: true,
      state: ATTEMPT,
      tag: null,
    })
  })

  it('answers no attempt where the service holds none', async () => {
    expect(await reader([404]).client.attemptSince(REF, '"a1"')).toEqual({ changed: true, state: null, tag: null })
  })

  it('rejects as unavailable a 304 to a read that sent no tag', async () => {
    expect(await failureOf(reader([304]).client.attemptSince(REF, null))).toEqual({ kind: 'unavailable', detail: '304' })
  })

  it('rejects as limited where the service asks to wait', async () => {
    expect(await failureOf(reader([429]).client.attemptSince(REF, '"a1"'))).toEqual({ kind: 'limited', detail: '429' })
  })

  it('rejects as unavailable a body that is no JSON', async () => {
    expect(await failureOf(reader([{ status: 200, body: '<html>' }]).client.attemptSince(REF, null))).toEqual({
      kind: 'unavailable',
      detail: '200',
    })
  })

  it('rejects as unavailable where the service does not answer', async () => {
    expect(await failureOf(reader(['silence']).client.attemptSince(REF, null))).toEqual({ kind: 'unavailable', detail: null })
  })
})
