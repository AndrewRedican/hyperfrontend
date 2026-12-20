import type { HostFetch } from '../host-environment'
import { describe, expect, it } from '@hyperfrontend/testing'
import { isForgeError } from '../error'
import { answer, fakeFetch } from './__test-utils__/ci'
import { workloadTokenOf } from './workload-token'

const VARIABLES = { ACTIONS_ID_TOKEN_REQUEST_URL: 'https://id.example/token?v=1', ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'bearer' }

// how: What asking for a token with a fetch rejects with, as kind, message and detail, or the token it resolves.
async function outcomeOf(fetch: HostFetch): Promise<unknown> {
  try {
    return await workloadTokenOf(VARIABLES, fetch, 'GitHub')?.('aud')
  } catch (error) {
    return isForgeError(error) ? { kind: error.kind, message: error.message, detail: error.detail } : error
  }
}

describe('workloadTokenOf', () => {
  it.each([
    ['no address', { ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'bearer' }],
    ['no bearer', { ACTIONS_ID_TOKEN_REQUEST_URL: 'https://id.example/token?v=1' }],
    ['an empty address', { ...VARIABLES, ACTIONS_ID_TOKEN_REQUEST_URL: '' }],
    ['an empty bearer', { ...VARIABLES, ACTIONS_ID_TOKEN_REQUEST_TOKEN: '' }],
  ])('asks for none with %s', (_case, variables) => {
    expect(workloadTokenOf(variables, fakeFetch(() => answer(200)).fetch, 'GitHub')).toBeNull()
  })

  it('asks the provider for the audience, with the bearer, bounded and never following a redirect', async () => {
    const { fetch, sent } = fakeFetch(() => answer(200, { value: 'jwt' }))
    await workloadTokenOf(VARIABLES, fetch, 'GitHub')?.('https://run-state.example')
    expect(sent.map(({ address, init }) => ({ address, ...init }))).toEqual([
      {
        address: 'https://id.example/token?v=1&audience=https%3A%2F%2Frun-state.example',
        method: 'GET',
        headers: { accept: 'application/json', authorization: 'Bearer bearer' },
        redirect: 'manual',
        signal: expect.any(AbortSignal),
      },
    ])
  })

  it('resolves the token the provider answers', async () => {
    expect(await outcomeOf(fakeFetch(() => answer(200, { value: 'jwt' })).fetch)).toBe('jwt')
  })

  it('resolves an empty token as it is', async () => {
    expect(await outcomeOf(fakeFetch(() => answer(200, { value: '' })).fetch)).toBe('')
  })

  it('rejects as unavailable when the provider does not answer, quoting nothing of the failure', async () => {
    const fetch: HostFetch = async () => {
      throw new TypeError('fetch failed: bearer')
    }
    expect(await outcomeOf(fetch)).toEqual({ kind: 'unavailable', message: 'GitHub did not answer the token request', detail: 'no-answer' })
  })

  it('rejects an answer larger than is read', async () => {
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new Uint8Array(8 * 1024 * 1024))
      },
    })
    expect(await outcomeOf(async () => new Response(body, { status: 200 }))).toEqual({
      kind: 'unavailable',
      message: 'GitHub answered the token request with more than is read',
      detail: 'answer-too-large',
    })
  })

  it.each([
    ['a refusal', answer(403), 'refused', 403],
    ['a redirect', answer(302, '', { location: 'https://elsewhere.example/' }), 'refused', 302],
    ['a wait', answer(429), 'limited', 429],
    ['a failure on its side', answer(503), 'unavailable', 503],
    ['an answer that is no JSON', answer(200, '<html>'), 'refused', 200],
    ['an answer without a token', answer(200, {}), 'refused', 200],
    ['an answer whose token is no text', answer(200, { value: 5 }), 'refused', 200],
  ])('rejects %s with the request and the status, without the audience', async (_case, response, kind, status) => {
    expect(await outcomeOf(async () => response)).toEqual({
      kind,
      message: `GET https://id.example/token?v=1 answered ${status}`,
      detail: `${status}`,
    })
  })
})
