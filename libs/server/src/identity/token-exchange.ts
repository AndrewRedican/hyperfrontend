import type { HttpAnswer, HttpCall, HttpFetch, IdentityContext } from './types'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { httpError } from '../service/http-error'
import { formEncode, readJsonObject } from './encoding'

/** One exchange of an authorization code at a provider's token endpoint. */
export interface TokenRequest {
  /** The provider's token endpoint. */
  readonly endpoint: string
  /** The client id the relying party is registered under. */
  readonly clientId: string
  /** The client's secret, or `null` for a public client, which proves itself by PKCE alone. */
  readonly clientSecret: string | null
  /** `true` when the provider takes a secret only in the body of the request. */
  readonly secretInBody: boolean
  /** The redirect address the code was issued to. */
  readonly redirectUri: string
  /** The authorization code of the provider's answer. */
  readonly code: string
  /** The PKCE verifier sealed in the flow. */
  readonly verifier: string
  /** The time allowed to the request, in milliseconds. */
  readonly timeoutMs: number
}

// note: The error codes OAuth 2.0 and OpenID Connect register for an authorization answer and a token answer. Only these reach a log line; any other text a provider sends is noted as `other`.
const REGISTERED_ERRORS: readonly string[] = /*#__PURE__*/ freeze([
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
])

// note: The most bytes of a token answer that are read, and the most characters of the id token in it.
const LARGEST_ANSWER = 65536
const LONGEST_ID_TOKEN = 32768

/**
 * Chooses what the request's event shows under `provider_error`: the error a provider named when it is one of the registered codes, and `other` for anything else.
 * A provider's own text is never echoed: it is free text from another party, and it would reach a log through a query string anybody can write.
 *
 * @param value - The `error` of a provider's answer, as it arrived.
 * @returns A registered error code, or `other`.
 *
 * @example Noting what a provider said without quoting it
 * ```typescript
 * providerErrorNote('access_denied') // 'access_denied'
 * providerErrorNote('the user <script>') // 'other'
 * providerErrorNote(undefined) // 'other'
 * ```
 */
export function providerErrorNote(value: unknown): string {
  return typeof value === 'string' && REGISTERED_ERRORS.includes(value) ? value : 'other'
}

/**
 * Writes the token request: a `POST` of a form with `grant_type=authorization_code`, the code, the redirect address and the PKCE verifier, asking for JSON.
 * A client with a secret proves itself with `Authorization: Basic` over its form-encoded id, a colon and its form-encoded secret,
 * unless the provider takes a secret only in the body, where `client_id` and `client_secret` then go. A public client sends its `client_id` in the body and no secret.
 *
 * @param request - The endpoint, the client, the code and the verifier.
 * @param signal - The signal of the request the exchange belongs to, which cuts the call when it aborts.
 * @returns The call, ready for the HTTP function. It is bounded at 65536 bytes of answer and the request's own timeout.
 *
 * @example Proving a client by Basic authentication
 * ```typescript
 * const call = tokenCall({ endpoint, clientId: 'reports', clientSecret: 's e:cret', secretInBody: false, redirectUri, code, verifier, timeoutMs: 10000 }, signal)
 * call.headers['Authorization'] // 'Basic ' and the base64 of 'reports:s+e%3Acret'
 * call.body // 'grant_type=authorization_code&code=...&redirect_uri=...&code_verifier=...'
 * ```
 */
export function tokenCall(request: TokenRequest, signal: AbortSignal): HttpCall {
  const { clientId, clientSecret } = request
  const basic = clientSecret !== null && !request.secretInBody
  const form: readonly (readonly [name: string, value: string])[] = [
    ['grant_type', 'authorization_code'],
    ['code', request.code],
    ['redirect_uri', request.redirectUri],
    ['code_verifier', request.verifier],
    ...(basic ? [] : [['client_id', clientId] as const]),
    ...(clientSecret === null || basic ? [] : [['client_secret', clientSecret] as const]),
  ]
  return freeze({
    url: request.endpoint,
    method: 'POST',
    headers: freeze({
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
      ...(basic ? { Authorization: `Basic ${Buffer.from(`${formEncode(clientId)}:${formEncode(clientSecret)}`).toString('base64')}` } : {}),
    }),
    body: form.map(([name, value]) => `${name}=${formEncode(value)}`).join('&'),
    maxBytes: LARGEST_ANSWER,
    timeoutMs: request.timeoutMs,
    signal,
  })
}

/**
 * Reads the body of a token answer as a JSON object, when it is one of at most 65536 bytes.
 *
 * @param answer - What the token endpoint answered.
 * @returns The object, or `null` for a body that is too large, is not UTF-8 or is no JSON object.
 */
function bodyOf(answer: HttpAnswer): Record<string, unknown> | null {
  return answer.body.length > LARGEST_ANSWER ? null : readJsonObject(answer.body)
}

/**
 * Exchanges an authorization code for the id token. The call is tied to the request's signal and never follows a redirect.
 * An endpoint that cannot be reached is an outage: it is reported as `token-exchange-failed`, unless the request itself was aborted, and rejects with 503 `identity-unavailable`.
 * An endpoint that answers anything but a 200 with a JSON object of at most 65536 bytes whose `id_token` is a string of at most 32768 characters answered wrongly: 502 `sign-in-exchange-failed`.
 * On another status the request's event notes under `provider_error` what the provider said, by {@link providerErrorNote}.
 * Of the answer only `id_token` is read: the access token and any refresh token are dropped, and nothing of the code, the verifier or the secret is reported or annotated.
 *
 * @param request - The endpoint, the client, the code and the verifier.
 * @param http - How the provider is reached.
 * @param context - The context of the callback request.
 * @returns The id token as the provider sent it, not yet verified.
 * @throws {HttpError} 503 `identity-unavailable` or 502 `sign-in-exchange-failed`. It rejects; it never throws synchronously.
 *
 * @example Redeeming the code a provider answered with
 * ```typescript
 * const idToken = await exchangeCode({ endpoint, clientId, clientSecret, secretInBody: false, redirectUri, code, verifier, timeoutMs: 10000 }, http, context)
 * ```
 */
export async function exchangeCode(request: TokenRequest, http: HttpFetch, context: IdentityContext): Promise<string> {
  let answer: HttpAnswer
  try {
    answer = await http(tokenCall(request, context.signal))
  } catch (error) {
    if (!context.signal.aborted) {
      context.report('token-exchange-failed', error)
    }
    throw httpError(503, 'identity-unavailable')
  }
  const body = bodyOf(answer)
  if (answer.status !== 200) {
    context.annotate('provider_error', providerErrorNote(body?.['error']))
    throw httpError(502, 'sign-in-exchange-failed')
  }
  const idToken = body?.['id_token']
  if (typeof idToken !== 'string' || idToken.length > LONGEST_ID_TOKEN) {
    throw httpError(502, 'sign-in-exchange-failed')
  }
  return idToken
}
