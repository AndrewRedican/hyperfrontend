import type { RecordingContext } from './__test-utils__/requests'
import type { ScriptStep } from './__test-utils__/scripted-fetch'
import type { TokenRequest } from './token-exchange'
import type { HttpCall } from './types'
import { describe, expect, it } from '@hyperfrontend/testing'
import { handClock } from '../service/__test-utils__/hand-clock'
import { recordingContext } from './__test-utils__/requests'
import { jsonAnswer, scriptedFetch, textAnswer } from './__test-utils__/scripted-fetch'
import { exchangeCode, providerErrorNote, tokenCall } from './token-exchange'

/** What one exchange left behind. */
interface Exchanged {
  /** The id token, or the status and code the exchange rejected with. */
  readonly result: unknown
  /** The context the exchange ran with. */
  readonly context: RecordingContext
  /** The calls the provider received. */
  readonly calls: HttpCall[]
  /** Every text the exchange let out: what it annotated, the names and messages of what it reported, and the failure it threw. */
  readonly said: string
}

const SECRET = 's3cret value/+:%&=é'
const ENCODED_SECRET = 's3cret+value%2F%2B%3A%25%26%3D%C3%A9'
const VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'
const FORM =
  'grant_type=authorization_code&code=code%2F1+a&redirect_uri=https%3A%2F%2Fapp.example%2Fauth%2Fcallback' +
  '&code_verifier=dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'
const UNAVAILABLE = { status: 503, code: 'identity-unavailable' }
const ANSWERED_WRONGLY = { status: 502, code: 'sign-in-exchange-failed' }
const REGISTERED = [
  'access_denied',
  'invalid_request',
  'unauthorized_client',
  'unsupported_response_type',
  'invalid_scope',
  'server_error',
  'temporarily_unavailable',
  'interaction_required',
  'login_required',
  'account_selection_required',
  'consent_required',
  'invalid_client',
  'invalid_grant',
  'unsupported_grant_type',
]

/**
 * Builds one token request of a client with a secret that needs encoding.
 *
 * @param overrides - Members that replace the sound ones.
 * @returns What the exchange is asked to redeem.
 */
const request = (overrides: Partial<TokenRequest> = {}): TokenRequest => ({
  endpoint: 'https://idp.example/token',
  clientId: 'reports client',
  clientSecret: SECRET,
  secretInBody: false,
  redirectUri: 'https://app.example/auth/callback',
  code: 'code/1 a',
  verifier: VERIFIER,
  timeoutMs: 10000,
  ...overrides,
})

/**
 * Exchanges a code at a scripted provider and gathers what a spec asserts on.
 *
 * @param steps - The provider's script.
 * @param context - The context to exchange with; a fresh one when omitted.
 * @returns The outcome, the context, the calls and every text that was let out.
 */
const exchanged = async (steps: readonly ScriptStep[], context: RecordingContext = recordingContext()): Promise<Exchanged> => {
  const provider = scriptedFetch(steps)
  let thrown = ''
  const result = await exchangeCode(request(), provider.http, context).catch((error: { status: number; code: string; message: string }) => {
    thrown = `${error.message} ${JSON.stringify(error)}`
    return { status: error.status, code: error.code }
  })
  const reported = context.reports.map(([code, error]) => `${code} ${(error as Error).name} ${(error as Error).message}`)
  return { result, context, calls: provider.calls, said: [JSON.stringify(context.annotations), ...reported, thrown].join('\n') }
}

describe('providerErrorNote', () => {
  it.each(REGISTERED)('notes the registered error %s as it is', (code) => {
    expect(providerErrorNote(code)).toBe(code)
  })

  it.each([
    ['an unregistered word', 'slow_down'],
    ['free text', 'the user <script>alert(1)</script>'],
    ['a registered word in another case', 'Access_Denied'],
    ['an empty text', ''],
    ['nothing', undefined],
    ['a number', 400],
    ['a list that holds a registered word', ['access_denied']],
  ])('notes %s as other', (_label, value) => {
    expect(providerErrorNote(value)).toBe('other')
  })
})

describe('tokenCall', () => {
  const signal = new AbortController().signal

  it('proves a client with a secret by Basic authentication over its form-encoded id and secret', () => {
    expect(tokenCall(request(), signal).headers).toEqual({
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
      Authorization: `Basic ${Buffer.from(`reports+client:${ENCODED_SECRET}`).toString('base64')}`,
    })
  })

  it('sends the grant, the code, the redirect address and the verifier, and nothing of the client, when it proves itself by Basic', () => {
    expect(tokenCall(request(), signal).body).toBe(FORM)
  })

  it('puts the id and the secret in the body for a provider that takes a secret only there', () => {
    expect(tokenCall(request({ secretInBody: true }), signal).body).toBe(`${FORM}&client_id=reports+client&client_secret=${ENCODED_SECRET}`)
  })

  it('sends no Authorization header to a provider that takes a secret only in the body', () => {
    expect(tokenCall(request({ secretInBody: true }), signal).headers).toEqual({
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    })
  })

  it('sends the id of a public client in the body, without a secret', () => {
    expect(tokenCall(request({ clientSecret: null }), signal).body).toBe(`${FORM}&client_id=reports+client`)
  })

  it('sends no Authorization header for a public client', () => {
    expect(Object.keys(tokenCall(request({ clientSecret: null }), signal).headers)).toEqual(['Content-Type', 'Accept'])
  })

  it('sends no secret for a public client even when the provider takes secrets in the body', () => {
    expect(tokenCall(request({ clientSecret: null, secretInBody: true }), signal).body).toBe(`${FORM}&client_id=reports+client`)
  })

  it('posts to the endpoint under the bound of a token answer, the timeout it was given and the signal of the request', () => {
    expect(tokenCall(request({ timeoutMs: 700 }), signal)).toEqual(
      expect.objectContaining({ url: 'https://idp.example/token', method: 'POST', maxBytes: 65536, timeoutMs: 700, signal })
    )
  })

  it('freezes the call and its headers', () => {
    const call = tokenCall(request(), signal)
    expect([Object.isFrozen(call), Object.isFrozen(call.headers)]).toEqual([true, true])
  })
})

describe('exchangeCode', () => {
  it('resolves with the id token of the answer', async () => {
    const { result } = await exchanged([jsonAnswer(200, { access_token: 'a', refresh_token: 'r', id_token: 'h.p.s' })])
    expect(result).toBe('h.p.s')
  })

  it('makes the one call of the token request, tied to the signal of the request', async () => {
    const { calls, context } = await exchanged([jsonAnswer(200, { id_token: 'h.p.s' })])
    expect(calls).toEqual([tokenCall(request(), context.signal)])
  })

  it('accepts an id token of 32768 characters', async () => {
    const { result } = await exchanged([jsonAnswer(200, { id_token: 't'.repeat(32768) })])
    expect((result as string).length).toBe(32768)
  })

  it('accepts an answer of exactly 65536 bytes', async () => {
    const { result } = await exchanged([textAnswer(200, '{"id_token":"h.p.s"}'.padEnd(65536, ' '))])
    expect(result).toBe('h.p.s')
  })

  it.each([
    ['rejects', new Error('identity http: the call failed')],
    [
      'throws',
      (): never => {
        throw new Error('boom')
      },
    ],
  ] as const)('rejects 503 when the HTTP function %s', async (_label, step) => {
    expect((await exchanged([step])).result).toEqual(UNAVAILABLE)
  })

  it('reports an endpoint that cannot be reached once, as token-exchange-failed, with the failure of the HTTP function', async () => {
    const failure = new Error('identity http: the call failed')
    expect((await exchanged([failure])).context.reports).toEqual([['token-exchange-failed', failure]])
  })

  it('does not report a call that failed because the request itself was aborted', async () => {
    const context = recordingContext()
    const { result } = await exchanged(
      [
        () => {
          context.abort()
          throw new Error('identity http: the call was aborted')
        },
      ],
      context
    )
    expect({ result, reports: context.reports }).toEqual({ result: UNAVAILABLE, reports: [] })
  })

  it('rejects 503 when the provider does not answer within the time allowed to the request', async () => {
    const clock = handClock()
    const context = recordingContext()
    const provider = scriptedFetch([
      (call) =>
        new Promise((_resolve, reject) => {
          clock.setTimeout(() => reject(new Error('identity http: the call timed out')), call.timeoutMs)
        }),
    ])
    const pending = exchangeCode(request({ timeoutMs: 10000 }), provider.http, context).catch((error: { status: number; code: string }) => [
      error.status,
      error.code,
      context.reports.map(([code]) => code),
    ])
    clock.advance(10000)
    expect(await pending).toEqual([503, 'identity-unavailable', ['token-exchange-failed']])
  })

  it.each(REGISTERED)('answers 502 to a 400 and notes its registered error %s', async (error) => {
    const { result, context } = await exchanged([jsonAnswer(400, { error, error_description: 'never read' })])
    expect({ result, annotations: context.annotations }).toEqual({ result: ANSWERED_WRONGLY, annotations: [['provider_error', error]] })
  })

  it.each([
    ['a 400 with an unregistered error', jsonAnswer(400, { error: 'the code was <b>used</b>' })],
    ['a 400 without an error member', jsonAnswer(400, { message: 'no' })],
    ['a 401 whose body is no JSON', textAnswer(401, 'Unauthorized')],
    ['a 500 with an empty body', textAnswer(500, '')],
    ['a 302, which is never followed', textAnswer(302, '')],
    ['a 201 that holds an id token', jsonAnswer(201, { id_token: 'h.p.s' })],
    ['a 400 whose body is too large to read', textAnswer(400, '{"error":"invalid_grant"}'.padEnd(65537, ' '))],
  ])('answers 502 to %s and notes the error as other', async (_label, answer) => {
    const { result, context } = await exchanged([answer])
    expect({ result, annotations: context.annotations }).toEqual({ result: ANSWERED_WRONGLY, annotations: [['provider_error', 'other']] })
  })

  it.each([
    ['whose body is no JSON', textAnswer(200, '<html>')],
    ['whose body is a JSON list', jsonAnswer(200, ['h.p.s'])],
    ['whose body is not UTF-8', { status: 200, body: Buffer.from([0x7b, 0xff, 0x7d]) }],
    ['without an id token', jsonAnswer(200, { access_token: 'a', token_type: 'Bearer' })],
    ['whose id token is no text', jsonAnswer(200, { id_token: 7 })],
    ['whose id token is null', jsonAnswer(200, { id_token: null })],
    ['whose id token has 32769 characters', jsonAnswer(200, { id_token: 't'.repeat(32769) })],
    ['of 65537 bytes', textAnswer(200, '{"id_token":"h.p.s"}'.padEnd(65537, ' '))],
  ])('answers 502 to a 200 %s, with no note', async (_label, answer) => {
    const { result, context } = await exchanged([answer])
    expect({ result, annotations: context.annotations }).toEqual({ result: ANSWERED_WRONGLY, annotations: [] })
  })

  it('reports nothing when the provider answered, however wrongly', async () => {
    expect((await exchanged([jsonAnswer(400, { error: 'invalid_grant' })])).context.reports).toEqual([])
  })

  it.each([
    ['is unreachable', new Error('identity http: the call failed')],
    ['refuses the client', jsonAnswer(401, { error: 'invalid_client', error_description: SECRET })],
    ['answers without an id token', jsonAnswer(200, { access_token: SECRET })],
    ['answers soundly', jsonAnswer(200, { id_token: 'h.p.s' })],
  ])('lets nothing of the client secret, the code or the verifier out when the provider %s', async (_label, step) => {
    const { said } = await exchanged([step])
    expect([SECRET, ENCODED_SECRET, 'code/1 a', 'code%2F1', VERIFIER].filter((text) => said.includes(text))).toEqual([])
  })
})
