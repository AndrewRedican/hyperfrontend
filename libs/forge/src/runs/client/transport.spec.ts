import type { RunStateRequestInit, RunStateResponse } from './types'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { describe, expect, it } from '@hyperfrontend/testing'
import { scriptedService } from './__test-utils__/harness'
import { exchange, refusalCode, retryAfterMs } from './transport'

const GET: RunStateRequestInit = { method: 'GET', headers: {} }

/**
 * Builds a refusing answer with the headers and the body given.
 *
 * @param headers - The headers, by lowercase name.
 * @param body - The body, as JSON, or nothing.
 * @returns The answer, as `fetch` resolves it.
 */
function answerWith(headers: Readonly<Record<string, string>>, body: unknown): RunStateResponse {
  return {
    status: 400,
    headers: { get: (name) => headers[name] ?? null },
    text: async () => (body === undefined ? '' : stringify(body)),
  }
}

describe('exchange', () => {
  it('hands the request on with a signal that ends it when the service does not answer in time', async () => {
    const seen: RunStateRequestInit[] = []
    await exchange(
      async (_address, init) => {
        seen.push(init)
        return { status: 200, headers: { get: () => null }, text: async () => '' }
      },
      'https://runs.example.com/v1',
      GET
    )
    expect(seen).toEqual([{ method: 'GET', headers: {}, signal: expect.any(AbortSignal) }])
  })

  it('answers null where the request failed', async () => {
    expect(await exchange(scriptedService(['silence']).fetch, 'https://runs.example.com/v1', GET)).toBeNull()
  })
})

describe('retryAfterMs', () => {
  it('reads a wait in seconds', async () => {
    expect(retryAfterMs(answerWith({ 'retry-after': '3' }, undefined))).toBe(3000)
  })

  it('answers null where the answer names no wait', async () => {
    expect(retryAfterMs(answerWith({}, undefined))).toBeNull()
  })

  it('answers null for a wait written as a date', async () => {
    expect(retryAfterMs(answerWith({ 'retry-after': 'Wed, 21 Oct 2026 07:28:00 GMT' }, undefined))).toBeNull()
  })
})

describe('refusalCode', () => {
  it('reads the code of a refusal', async () => {
    expect(await refusalCode(answerWith({}, { schema: 1, code: 'plan-unknown', member: null }))).toBe('plan-unknown')
  })

  it('answers null for a body without a code', async () => {
    expect(await refusalCode(answerWith({}, { schema: 1, applied: true, conflicts: [] }))).toBeNull()
  })

  it('answers null for a code that is no text', async () => {
    expect(await refusalCode(answerWith({}, { schema: 1, code: 409 }))).toBeNull()
  })

  it('answers null for a body that is no object', async () => {
    expect(await refusalCode(answerWith({}, ['plan-unknown']))).toBeNull()
  })

  it('answers null for an empty body', async () => {
    expect(await refusalCode(answerWith({}, undefined))).toBeNull()
  })
})
