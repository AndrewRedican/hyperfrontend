import type { ProviderBench, ProviderBenchOptions } from './__test-utils__/provider-bench'
import type { RecordingContext } from './__test-utils__/requests'
import type { IdentityStore } from './types'
import { describe, expect, it } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import { ecPair, rsaPair } from './__test-utils__/keys'
import { CLIENT_ID, CLIENT_SECRET, failureOf, FLOW_CLEARED, ISSUER, providerBench, REDIRECT_URI } from './__test-utils__/provider-bench'
import { recordingContext } from './__test-utils__/requests'
import { ringOf } from './__test-utils__/rings'
import { jsonAnswer, textAnswer } from './__test-utils__/scripted-fetch'
import { pkceChallenge } from './flow'

/** What one completed or refused sign-in left behind. */
interface Finished {
  /** `resolved`, or the status, the code and the `Set-Cookie` header of the failure. */
  readonly result: unknown
  /** The context the callback ran with. */
  readonly context: RecordingContext
  /** The bench the sign-in ran on. */
  readonly bench: ProviderBench
}

const ENCODED_SECRET = 'bench+secret%2F%2B%3A%251'
const MISSING = { status: 400, code: 'sign-in-flow-missing', cookie: null }
const MALFORMED = { status: 400, code: 'sign-in-answer-malformed', cookie: null }
const MISMATCH = { status: 400, code: 'sign-in-state-mismatch', cookie: null }
const WRONG_ISSUER = { status: 400, code: 'sign-in-issuer-mismatch', cookie: null }
const DENIED = { status: 403, code: 'sign-in-denied', cookie: FLOW_CLEARED }
const NO_CODE = { status: 400, code: 'sign-in-answer-malformed', cookie: FLOW_CLEARED }
const SPENT = { status: 400, code: 'sign-in-flow-spent', cookie: FLOW_CLEARED }
const UNAVAILABLE = { status: 503, code: 'identity-unavailable', cookie: FLOW_CLEARED }
const EXCHANGE_FAILED = { status: 502, code: 'sign-in-exchange-failed', cookie: FLOW_CLEARED }
const TOKEN_INVALID = { status: 502, code: 'sign-in-token-invalid', cookie: FLOW_CLEARED }

/**
 * Begins a sign-in on a bench and sends the provider's answer to the callback.
 *
 * @param options - How the bench differs from the sound one.
 * @param query - Parameters that replace those of the sound answer; `null` leaves one out and a list repeats it.
 * @returns The outcome, the context and the bench.
 */
const finished = async (
  options: ProviderBenchOptions = {},
  query: Readonly<Record<string, string | readonly string[] | null>> = {}
): Promise<Finished> => {
  const bench = providerBench(options)
  const context = recordingContext()
  const result = await failureOf(bench.provider.complete(bench.answer(await bench.begin(), query), context))
  return { result, context, bench }
}

/**
 * Begins a sign-in at one relying party and sends its answer, with its flow cookie, to another: a second provider of the service, or a replica.
 *
 * @param begins - The relying party that begins.
 * @param completes - The relying party the callback reaches.
 * @param query - Parameters that replace those of the answer the second one expects.
 * @param cookieName - The name the flow cookie is sent under; the one it was set under when omitted.
 * @returns The outcome and the context of the callback.
 */
const crossed = async (
  begins: ProviderBench,
  completes: ProviderBench,
  query: Readonly<Record<string, string | null>> = {},
  cookieName?: string
): Promise<{ result: unknown; context: RecordingContext }> => {
  const begun = await begins.begin()
  const cookie = cookieName === undefined ? begun.cookie : `${cookieName}=${begun.cookie.split('=')[1]}`
  const context = recordingContext()
  return { result: await failureOf(completes.provider.complete(completes.answer(begun, query, cookie), context)), context }
}

describe('complete, a whole sign-in', () => {
  it('resolves with the verified claims, the sealed path and the line that clears the flow cookie', async () => {
    const bench = providerBench()
    const begun = await bench.begin('/reports?page=2')
    expect(await bench.provider.complete(bench.answer(begun), recordingContext())).toEqual({
      claims: { iss: ISSUER, sub: 'u-1', aud: CLIENT_ID, iat: 1700000000, exp: 1700000300, nonce: begun.nonce },
      returnTo: '/reports?page=2',
      cookies: [FLOW_CLEARED],
    })
  })

  it('freezes what it resolves with, the claims included', async () => {
    const bench = providerBench({ claims: { groups: ['admin'] } })
    const done = await bench.provider.complete(bench.answer(await bench.begin()), recordingContext())
    expect([
      Object.isFrozen(done),
      Object.isFrozen(done.claims),
      Object.isFrozen(done.claims['groups']),
      Object.isFrozen(done.cookies),
    ]).toEqual([true, true, true, true])
  })

  it('annotates and reports nothing on a sign-in that succeeds', async () => {
    const { context } = await finished()
    expect([context.annotations, context.reports]).toEqual([[], []])
  })

  it('accepts an id token signed with RS256', async () => {
    const { result } = await finished({ keys: [{ kid: 'r1', pair: rsaPair() }], header: { alg: 'RS256', kid: 'r1' }, signer: rsaPair() })
    expect(result).toBe('resolved')
  })

  it('exchanges the code once, at the token endpoint, with the verifier whose challenge it sent', async () => {
    const bench = providerBench()
    const begun = await bench.begin()
    await bench.provider.complete(bench.answer(begun, { code: 'code/7&x=y' }), recordingContext())
    const [call, ...others] = bench.tokenCalls()
    const form = new URLSearchParams(call?.body ?? '')
    expect({ url: call?.url, others, ...Object.fromEntries(form), code_verifier: pkceChallenge(form.get('code_verifier') ?? '') }).toEqual({
      url: 'https://idp.example/token',
      others: [],
      grant_type: 'authorization_code',
      code: 'code/7&x=y',
      redirect_uri: REDIRECT_URI,
      code_verifier: begun.url.searchParams.get('code_challenge'),
    })
  })

  it('signs a person in under the issuer, the client id and the redirect address it was built with', async () => {
    const registered = { client_id: 'billing', redirect_uri: 'https://billing.example/signed-in' }
    const bench = providerBench({
      provider: { issuer: 'https://login.example/people', clientId: registered.client_id, redirectUri: registered.redirect_uri },
      discovery: { token_endpoint_auth_methods_supported: ['client_secret_post'] },
    })
    const begun = await bench.begin()
    const result = await failureOf(bench.provider.complete(bench.answer(begun), recordingContext()))
    const exchanged = Object.fromEntries(new URLSearchParams(bench.tokenCalls()[0]?.body ?? ''))
    expect({ issuer: bench.provider.issuer, result, asked: Object.fromEntries(begun.url.searchParams), exchanged }).toEqual({
      issuer: 'https://login.example/people',
      result: 'resolved',
      asked: expect.objectContaining(registered),
      exchanged: expect.objectContaining(registered),
    })
  })

  it('proves itself with client_secret_basic by default', async () => {
    const { bench } = await finished()
    expect(bench.tokenCalls()[0]?.headers['Authorization']).toBe(
      `Basic ${Buffer.from(`${CLIENT_ID}:${ENCODED_SECRET}`).toString('base64')}`
    )
  })

  it('proves itself with client_secret_basic when the provider lists both methods', async () => {
    const { bench } = await finished({
      discovery: { token_endpoint_auth_methods_supported: ['client_secret_post', 'client_secret_basic'] },
    })
    expect(bench.tokenCalls()[0]?.body).not.toContain('client_')
  })

  it('puts the secret in the body only when the provider lists client_secret_post and not client_secret_basic', async () => {
    const { bench } = await finished({ discovery: { token_endpoint_auth_methods_supported: ['client_secret_post'] } })
    const call = bench.tokenCalls()[0]
    expect([call?.headers['Authorization'], call?.body.endsWith(`&client_id=${CLIENT_ID}&client_secret=${ENCODED_SECRET}`)]).toEqual([
      undefined,
      true,
    ])
  })

  it('sends only its id when it is a public client', async () => {
    const { bench } = await finished({ provider: { clientSecret: undefined } })
    const call = bench.tokenCalls()[0]
    expect([call?.headers['Authorization'], call?.body.endsWith(`&client_id=${CLIENT_ID}`), call?.body.includes('client_secret')]).toEqual([
      undefined,
      true,
      false,
    ])
  })

  it('ties the token request to the signal of the callback request, under the default time', async () => {
    const { bench, context } = await finished()
    expect(bench.tokenCalls()[0]).toEqual(expect.objectContaining({ signal: context.signal, timeoutMs: 10000, maxBytes: 65536 }))
  })

  it('allows the token request the time it was told', async () => {
    const { bench } = await finished({ provider: { exchangeTimeoutMs: 700 } })
    expect(bench.tokenCalls()[0]?.timeoutMs).toBe(700)
  })

  it('fetches the discovery document and the key set under the bounds it was told', async () => {
    const { bench } = await finished({ provider: { documents: { timeoutMs: 900, maxBytes: 20000 } } })
    const fetched = bench.fetch.calls.filter(({ method }) => method === 'GET')
    expect(fetched.map(({ url, timeoutMs, maxBytes }) => ({ url, timeoutMs, maxBytes }))).toEqual([
      { url: `${ISSUER}/.well-known/openid-configuration`, timeoutMs: 900, maxBytes: 20000 },
      { url: `${ISSUER}/jwks`, timeoutMs: 900, maxBytes: 20000 },
    ])
  })

  it('fetches the key set from the address the document names, once for two sign-ins', async () => {
    const bench = providerBench()
    await bench.provider.complete(bench.answer(await bench.begin()), recordingContext())
    await bench.provider.complete(bench.answer(await bench.begin()), recordingContext())
    expect(bench.fetch.calls.filter((call) => call.method === 'GET').map((call) => call.url)).toEqual([
      'https://idp.example/.well-known/openid-configuration',
      'https://idp.example/jwks',
    ])
  })

  it('completes a flow until the millisecond before it expires', async () => {
    const bench = providerBench()
    const begun = await bench.begin()
    bench.clock.shift(599999)
    expect(await failureOf(bench.provider.complete(bench.answer(begun), recordingContext()))).toBe('resolved')
  })

  it.each([
    ['completes a flow until the millisecond before the lifetime it was told', 59999, 'resolved'],
    ['refuses a flow from the end of the lifetime it was told', 60000, MISSING],
  ])('%s', async (_name, elapsed, expected) => {
    const bench = providerBench({ provider: { flowLifetimeMs: 60000 } })
    const begun = await bench.begin()
    bench.clock.shift(elapsed)
    expect(await failureOf(bench.provider.complete(bench.answer(begun), recordingContext()))).toEqual(expected)
  })

  it('completes a flow a replica on a rotated ring began', async () => {
    const clock = handClock()
    const older = providerBench({ clock })
    const newer = providerBench({ clock, provider: { keys: ringOf('k2', 'k1') } })
    expect((await crossed(older, newer)).result).toBe('resolved')
  })
})

describe('complete, checks 1 to 4: a request that has not shown it belongs to the flow clears nothing', () => {
  it('refuses a callback without a flow cookie', async () => {
    const bench = providerBench()
    expect(await failureOf(bench.provider.complete(bench.answer(await bench.begin(), {}, null), recordingContext()))).toEqual(MISSING)
  })

  it('refuses a callback with two flow cookies', async () => {
    const bench = providerBench()
    const begun = await bench.begin()
    const twice = `${begun.cookie}; ${begun.cookie}`
    expect(await failureOf(bench.provider.complete(bench.answer(begun, {}, twice), recordingContext()))).toEqual(MISSING)
  })

  it('refuses a flow cookie that was changed', async () => {
    const bench = providerBench()
    const begun = await bench.begin()
    const changed = `${begun.cookie.slice(0, -2)}${begun.cookie.endsWith('AA') ? 'BB' : 'AA'}`
    expect(await failureOf(bench.provider.complete(bench.answer(begun, {}, changed), recordingContext()))).toEqual(MISSING)
  })

  it('refuses a flow that expired', async () => {
    const bench = providerBench()
    const begun = await bench.begin()
    bench.clock.shift(600000)
    expect(await failureOf(bench.provider.complete(bench.answer(begun), recordingContext()))).toEqual(MISSING)
  })

  it('refuses a flow begun at another provider of the same service, on the same ring and cookie name', async () => {
    const clock = handClock()
    const other = providerBench({ clock, provider: { issuer: 'https://other.example' } })
    expect((await crossed(providerBench({ clock }), other)).result).toEqual(MISSING)
  })

  it('refuses a flow begun for another client id at the same provider', async () => {
    const clock = handClock()
    const other = providerBench({ clock, provider: { clientId: 'billing' } })
    expect((await crossed(providerBench({ clock }), other)).result).toEqual(MISSING)
  })

  it('refuses a flow sealed for a cookie of another name and sent under this one', async () => {
    const clock = handClock()
    const other = providerBench({ clock, provider: { cookieName: 'sign-in-b' } })
    expect((await crossed(other, providerBench({ clock }), {}, '__Host-sign-in')).result).toEqual(MISSING)
  })

  it('refuses a flow sealed under a key the ring lacks, and leaves the cookie for the replica that holds the key', async () => {
    const clock = handClock()
    const ahead = providerBench({ clock, provider: { keys: ringOf('k9') } })
    expect((await crossed(ahead, providerBench({ clock }))).result).toEqual(MISSING)
  })

  it('reaches no endpoint of the provider for a callback without a flow', async () => {
    const bench = providerBench()
    const begun = await bench.begin()
    await failureOf(bench.provider.complete(bench.answer(begun, {}, null), recordingContext()))
    expect(bench.fetch.calls).toHaveLength(1)
  })

  it.each([
    ['without a state', { state: null }],
    ['with an empty state', { state: '' }],
    ['with a state of 513 characters', { state: 's'.repeat(513) }],
    ['with two codes', { code: ['a', 'b'] }],
    ['with two errors', { error: ['access_denied', 'server_error'] }],
    ['with two issuers', { iss: [ISSUER, ISSUER] }],
  ] as const)('refuses an answer %s as malformed', async (_label, query) => {
    expect((await finished({}, query)).result).toEqual(MALFORMED)
  })

  it('refuses an answer that repeats the right state as malformed', async () => {
    const bench = providerBench()
    const begun = await bench.begin()
    const twice = bench.answer(begun, { state: [begun.state, begun.state] })
    expect(await failureOf(bench.provider.complete(twice, recordingContext()))).toEqual(MALFORMED)
  })

  it.each([
    ['a state of its own making', { state: 'AAAAAAAAAAAAAAAAAAAAAA' }],
    ['a state of its own making and an error', { state: 'AAAAAAAAAAAAAAAAAAAAAA', error: 'access_denied', code: null }],
  ] as const)('refuses an answer with %s as a mismatch', async (_label, query) => {
    expect((await finished({}, query)).result).toEqual(MISMATCH)
  })

  it('notes nothing of an error an answer of another flow carries', async () => {
    const { context } = await finished({}, { state: 'AAAAAAAAAAAAAAAAAAAAAA', error: 'access_denied' })
    expect(context.annotations).toEqual([])
  })

  it('lets the real answer complete after a stray navigation to the callback', async () => {
    const bench = providerBench()
    const begun = await bench.begin()
    await failureOf(bench.provider.complete(bench.answer(begun, { state: 'AAAAAAAAAAAAAAAAAAAAAA' }), recordingContext()))
    expect(await failureOf(bench.provider.complete(bench.answer(begun), recordingContext()))).toBe('resolved')
  })

  it('fails the first of two sign-ins begun in one browser without clearing, and completes the second', async () => {
    const bench = providerBench()
    const first = await bench.begin()
    const second = await bench.begin()
    // note: the browser holds one flow cookie, the second, when the first tab's answer arrives
    const early = await failureOf(bench.provider.complete(bench.answer(first, {}, second.cookie), recordingContext()))
    expect([early, await failureOf(bench.provider.complete(bench.answer(second), recordingContext()))]).toEqual([MISMATCH, 'resolved'])
  })

  it('accepts the issuer parameter when it is the issuer, whether or not the provider says it sends one', async () => {
    const said = await finished({ discovery: { authorization_response_iss_parameter_supported: true } })
    const unsaid = await finished({ discovery: { authorization_response_iss_parameter_supported: undefined } })
    expect([said.result, unsaid.result]).toEqual(['resolved', 'resolved'])
  })

  it.each([
    ['says it sends one', { authorization_response_iss_parameter_supported: true }],
    ['says nothing', { authorization_response_iss_parameter_supported: undefined }],
    ['says it sends none', { authorization_response_iss_parameter_supported: false }],
  ])('refuses the issuer parameter of another provider when this one %s', async (_label, discovery) => {
    expect((await finished({ discovery }, { iss: 'https://other.example' })).result).toEqual(WRONG_ISSUER)
  })

  it.each([
    ['with a trailing slash', `${ISSUER}/`],
    ['in another case', 'https://IDP.example'],
    ['that is empty', ''],
  ])('refuses the issuer parameter %s', async (_label, iss) => {
    expect((await finished({}, { iss })).result).toEqual(WRONG_ISSUER)
  })

  it('refuses an answer without the issuer parameter when the provider says it sends one', async () => {
    expect((await finished({ discovery: { authorization_response_iss_parameter_supported: true } }, { iss: null })).result).toEqual(
      WRONG_ISSUER
    )
  })

  it.each([
    ['says nothing', { authorization_response_iss_parameter_supported: undefined }],
    ['says it sends none', { authorization_response_iss_parameter_supported: false }],
  ])('accepts an answer without the issuer parameter when the provider %s', async (_label, discovery) => {
    expect((await finished({ discovery }, { iss: null })).result).toBe('resolved')
  })

  it('answers 503 and clears nothing when the metadata that would settle a missing issuer parameter cannot be had', async () => {
    const clock = handClock()
    const replica = providerBench({ clock })
    replica.fetch.queue(new Error('down'))
    expect((await crossed(providerBench({ clock }), replica, { iss: null })).result).toEqual({
      status: 503,
      code: 'identity-unavailable',
      cookie: null,
    })
  })
})

describe('complete, checks 5 to 10: the answer was this flow`s, and every failure clears the flow cookie', () => {
  it.each([['access_denied'], ['login_required'], ['server_error']])(
    'refuses a sign-in the provider answered with %s, and notes it',
    async (error) => {
      const { result, context } = await finished({}, { error, code: null })
      expect([result, context.annotations]).toEqual([DENIED, [['provider_error', error]]])
    }
  )

  it('notes an error it does not know as other, and never echoes it', async () => {
    const { result, context } = await finished({}, { error: 'you <b>lost</b>', error_description: 'free text', code: null })
    expect([result, context.annotations]).toEqual([DENIED, [['provider_error', 'other']]])
  })

  it('refuses an answer that carries both an error and a code as denied, and exchanges nothing', async () => {
    const { result, bench } = await finished({}, { error: 'access_denied' })
    expect([result, bench.tokenCalls()]).toEqual([DENIED, []])
  })

  it.each([
    ['without a code', { code: null }],
    ['with an empty code', { code: '' }],
    ['with a code of 2049 characters', { code: 'c'.repeat(2049) }],
    ['with a code that holds a line break', { code: 'a\nb' }],
  ] as const)('refuses an answer %s, with the clearing line', async (_label, query) => {
    expect((await finished({}, query)).result).toEqual(NO_CODE)
  })

  it('marks a flow as spent in the store for its remaining life and a minute', async () => {
    const bench = providerBench({ store: true })
    const begun = await bench.begin()
    bench.clock.shift(1500)
    await bench.provider.complete(bench.answer(begun), recordingContext())
    expect(bench.store.writes).toEqual([{ key: expect.stringMatching(/^identity:flow:[A-Za-z0-9_-]{22}$/), value: '1', ttlMs: 658500 }])
  })

  it('writes under the prefix it was told', async () => {
    const { bench } = await finished({ store: true, provider: { storePrefix: 'forge' } })
    expect(bench.store.keys()).toEqual([expect.stringMatching(/^forge:flow:/)])
  })

  it('refuses the second completion of one flow when a store is given, a replayed flow cookie and answer included', async () => {
    const bench = providerBench({ store: true })
    const answer = bench.answer(await bench.begin())
    await bench.provider.complete(answer, recordingContext())
    expect([await failureOf(bench.provider.complete(answer, recordingContext())), bench.tokenCalls().length]).toEqual([SPENT, 1])
  })

  it('refuses a flow another replica completed, through the store they share', async () => {
    const clock = handClock()
    const first = providerBench({ clock, store: true })
    const second = providerBench({ clock, provider: { store: first.store } })
    const answer = first.answer(await first.begin())
    await first.provider.complete(answer, recordingContext())
    expect(await failureOf(second.provider.complete(answer, recordingContext()))).toEqual(SPENT)
  })

  it('takes anything but true from the store as a flow already spent', async () => {
    const store = { get: async () => null, set: async () => undefined, compareAndSet: async () => 1 } as unknown as IdentityStore
    expect((await finished({ provider: { store } })).result).toEqual(SPENT)
  })

  it('leaves a replayed answer to the provider when no store is given, which is asked for the spent code again', async () => {
    const bench = providerBench()
    const answer = bench.answer(await bench.begin())
    await bench.provider.complete(answer, recordingContext())
    await failureOf(bench.provider.complete(answer, recordingContext()))
    expect(bench.tokenCalls().map((call) => new URLSearchParams(call.body).get('code'))).toEqual(['code-1', 'code-1'])
  })

  it('answers 503 with the clearing line when the store cannot be reached, and reports the store`s own error', async () => {
    const bench = providerBench({ store: true })
    const begun = await bench.begin()
    const failure = new Error('store down')
    bench.store.fail(failure)
    const context = recordingContext()
    const result = await failureOf(bench.provider.complete(bench.answer(begun), context))
    expect([result, context.reports, bench.tokenCalls()]).toEqual([UNAVAILABLE, [['identity-store-failed', failure]], []])
  })

  it('answers 503 with the clearing line when the token endpoint cannot be reached, and reports it', async () => {
    const failure = new Error('identity http: the call failed')
    const { result, context } = await finished({ token: () => Promise.reject(failure) })
    expect([result, context.reports]).toEqual([UNAVAILABLE, [['token-exchange-failed', failure]]])
  })

  it('answers 503 with the clearing line when the metadata that names the token endpoint cannot be had', async () => {
    const clock = handClock()
    const replica = providerBench({ clock })
    replica.fetch.queue(new Error('down'))
    expect((await crossed(providerBench({ clock }), replica)).result).toEqual(UNAVAILABLE)
  })

  it('answers 502 with the clearing line when the token endpoint refuses the code, and notes what it said', async () => {
    const { result, context } = await finished({ token: () => jsonAnswer(400, { error: 'invalid_grant' }) })
    expect([result, context.annotations]).toEqual([EXCHANGE_FAILED, [['provider_error', 'invalid_grant']]])
  })

  it.each([
    ['answers a page', () => textAnswer(200, '<html>')],
    ['answers without an id token', () => jsonAnswer(200, { access_token: 'a' })],
    ['answers 65537 bytes', () => textAnswer(200, '{"id_token":"h.p.s"}'.padEnd(65537, ' '))],
    ['answers a redirect', () => textAnswer(302, '')],
  ])('answers 502 with the clearing line when the token endpoint %s', async (_label, token) => {
    expect((await finished({ token })).result).toEqual(EXCHANGE_FAILED)
  })

  it.each([
    ['whose nonce is that of another sign-in', { claims: { nonce: 'AAAAAAAAAAAAAAAAAAAAAA' } }, 'token-claims'],
    ['without a nonce', { claims: { nonce: undefined } }, 'token-claims'],
    ['made for another client', { claims: { aud: 'billing' } }, 'token-audience'],
    ['for two audiences without an azp', { claims: { aud: [CLIENT_ID, 'billing'] } }, 'token-audience'],
    ['of another issuer', { claims: { iss: 'https://other.example' } }, 'token-issuer-unknown'],
    ['that has expired', { claims: { exp: 1700000000 - 61 } }, 'token-expired'],
    ['without an iat', { claims: { iat: undefined } }, 'token-claims'],
    ["signed by another provider's key", { signer: ecPair('another-provider') }, 'token-signature'],
    ['under a key id the provider does not publish', { header: { kid: 'p9' } }, 'token-key-unknown'],
    ['typed as an access token', { header: { typ: 'at+jwt' } }, 'token-type'],
    ['under an algorithm the relying party does not list', { provider: { algorithms: ['RS256'] } }, 'token-algorithm'],
  ] as const)('answers 502 with the clearing line to an id token %s, and notes the check', async (_label, options, code) => {
    const { result, context } = await finished(options as ProviderBenchOptions)
    expect([result, context.annotations]).toEqual([TOKEN_INVALID, [['id_token', code]]])
  })

  it('answers 502 to an answer whose id token is no token at all', async () => {
    const { result, context } = await finished({ token: () => jsonAnswer(200, { id_token: '' }) })
    expect([result, context.annotations]).toEqual([TOKEN_INVALID, [['id_token', 'token-malformed']]])
  })

  it('applies the clock tolerance it was told to the id token', async () => {
    const { result } = await finished({ provider: { clockSkewMs: 0 }, claims: { exp: 1700000000 } })
    expect(result).toEqual(TOKEN_INVALID)
  })

  it.each([
    ['takes an id token that expired 59 seconds ago', 1699999941, 'resolved'],
    ['refuses an id token that expired a minute ago', 1699999940, TOKEN_INVALID],
  ])('%s when it was told no clock tolerance', async (_name, exp, expected) => {
    expect((await finished({ claims: { exp } })).result).toEqual(expected)
  })

  it('answers 503 with the clearing line when the key set cannot be had, and reports it', async () => {
    const { result, context } = await finished({ keys: [] })
    expect([result, context.reports.map(([code]) => code)]).toEqual([UNAVAILABLE, ['jwks-fetch-failed']])
  })

  it('keeps the headers a failure already carries when it adds the clearing line', async () => {
    const bench = providerBench()
    const begun = await bench.begin()
    const error = await bench.provider.complete(bench.answer(begun, { code: null }), recordingContext()).catch((thrown: unknown) => thrown)
    expect((error as { headers: unknown }).headers).toEqual({ 'Set-Cookie': FLOW_CLEARED })
  })

  it('clears the flow cookie under the name and attributes it was set with', async () => {
    const bench = providerBench({
      provider: { cookieName: 'sign-in-b', insecure: true, redirectUri: 'http://localhost:8080/auth/callback' },
    })
    const result = await failureOf(bench.provider.complete(bench.answer(await bench.begin(), { code: null }), recordingContext()))
    expect(result).toEqual({ ...NO_CODE, cookie: 'sign-in-b=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax' })
  })

  it('lets a fault that is no failure of the sign-in through as it is', async () => {
    const bench = providerBench({ token: () => ({ status: 200, body: null }) as never })
    const error = await bench.provider.complete(bench.answer(await bench.begin()), recordingContext()).catch((thrown: unknown) => thrown)
    expect([error instanceof TypeError, (error as { headers?: unknown }).headers]).toEqual([true, undefined])
  })
})

describe('complete, what it lets out', () => {
  it.each([
    ['succeeds', {}, {}],
    ['is refused by the provider', {}, { error: 'access_denied' }],
    ['meets a token endpoint that is down', { token: () => Promise.reject(new Error('identity http: the call failed')) }, {}],
    ['meets a token endpoint that refuses the client', { token: () => jsonAnswer(401, { error: 'invalid_client' }) }, {}],
    ['gets an id token that fails a check', { claims: { nonce: 'AAAAAAAAAAAAAAAAAAAAAA' } }, {}],
    ['meets a store that is down', { provider: { store: { get: failing, set: failing, compareAndSet: failing } } }, {}],
  ] as const)(
    'holds nothing of the secret, the code, the state or the cookie in an annotation, a report or a failure when it %s',
    async (...row) => {
      const [, options, query] = row
      const bench = providerBench(options as ProviderBenchOptions)
      const begun = await bench.begin()
      const context = recordingContext()
      const thrown = await bench.provider.complete(bench.answer(begun, { code: 'the-code-of-this-answer', ...query }), context).then(
        () => '',
        (error: Error) => `${error.message} ${JSON.stringify(error)}`.replace(FLOW_CLEARED, '')
      )
      const said = [
        JSON.stringify(context.annotations),
        ...context.reports.map(([code, error]) => `${code} ${String(error)}`),
        thrown,
      ].join('\n')
      const secrets = [
        CLIENT_SECRET,
        ENCODED_SECRET,
        'the-code-of-this-answer',
        begun.state,
        begun.nonce,
        begun.cookie.split('=')[1] as string,
      ]
      expect(secrets.filter((secret) => said.includes(secret))).toEqual([])
    }
  )
})

/**
 * Stands in for a store operation that fails.
 *
 * @returns Never: it rejects.
 */
async function failing(): Promise<never> {
  throw new Error('store down')
}
