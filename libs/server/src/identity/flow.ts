import type { QueryView } from '../service/contract'
import type { SealedFlow, Sealer } from './sealed'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { readCookie } from './cookies'
import { digestEquals, sha256 } from './crypto'
import { formEncode, toBase64Url } from './encoding'
import { isReturnPath } from './options'
import { isToken } from './principal'
import { openFlow } from './sealed'

/** The provider and the client a sign-in belongs to. A flow begun for one pair is refused by every other. */
export interface FlowBinding {
  /** The provider's issuer. */
  readonly issuer: string
  /** The client id the relying party is registered under. */
  readonly clientId: string
}

/** What the relying party asks a provider for, fixed when it is built. */
export interface AuthorizationRequest {
  /** The client id the relying party is registered under. */
  readonly clientId: string
  /** The public URL of the callback, exactly as it is registered. */
  readonly redirectUri: string
  /** The scopes asked for, `openid` among them. */
  readonly scopes: readonly string[]
}

// note: How many random bytes make a flow id, a state and a nonce (22 characters of base64url), and a PKCE verifier (43 characters).
const ID_BYTES = 16
const VERIFIER_BYTES = 32

// note: The parameters of a provider's answer the relying party reads. One that arrives twice has no single value to judge.
const ANSWER_PARAMETERS: readonly string[] = freeze(['state', 'code', 'error', 'iss'])

// note: The most characters of a state and of an authorization code an answer may carry.
const LONGEST_STATE = 512
const LONGEST_CODE = 2048

/**
 * Chooses where a browser is sent after sign-in: the path asked for when it can only lead back to this origin, and `/` otherwise.
 * A path is accepted when it is 1 to 1024 visible ASCII characters, starts with one slash, has neither a slash nor a backslash second, and holds no backslash anywhere.
 *
 * @param value - The value asked for, from a request or from a provider's own reading, which no compiler need have seen.
 * @returns The path, or `/`.
 *
 * @example Turning a way off the origin into the root
 * ```typescript
 * returnPath('/reports?page=2') // '/reports?page=2'
 * returnPath('//evil.example') // '/'
 * returnPath('https://evil.example/') // '/'
 * returnPath(undefined) // '/'
 * ```
 */
export function returnPath(value: unknown): string {
  return isReturnPath(value) ? value : '/'
}

/**
 * Computes the PKCE challenge of a verifier by the S256 method: the base64url SHA-256 of the verifier's ASCII text.
 *
 * @param verifier - The verifier sealed in the flow.
 * @returns The challenge the provider is sent, 43 base64url characters.
 *
 * @example Deriving the challenge of the verifier RFC 7636 gives
 * ```typescript
 * pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk') // 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'
 * ```
 */
export function pkceChallenge(verifier: string): string {
  return toBase64Url(sha256(verifier))
}

/**
 * Makes the values of one sign-in: a flow id, a state and a nonce of 16 random bytes each, and a PKCE verifier of 32, drawn in that order and written as base64url.
 *
 * @param binding - The provider and the client the sign-in belongs to.
 * @param returnTo - Where the browser is sent afterwards, already chosen by {@link returnPath}.
 * @param expiresAt - Unix milliseconds after which the flow is refused.
 * @param randomBytes - Where the four values come from.
 * @returns The flow, frozen, ready to be sealed.
 *
 * @example Beginning a sign-in that may take ten minutes
 * ```typescript
 * const flow = newFlow({ issuer: 'https://idp.example', clientId: 'reports' }, '/reports', clock.now() + 600000, randomBytes)
 * flow.state.length // 22
 * flow.verifier.length // 43
 * ```
 */
export function newFlow(
  binding: FlowBinding,
  returnTo: string,
  expiresAt: number,
  randomBytes: (length: number) => Uint8Array
): SealedFlow {
  return freeze({
    id: toBase64Url(randomBytes(ID_BYTES)),
    issuer: binding.issuer,
    clientId: binding.clientId,
    state: toBase64Url(randomBytes(ID_BYTES)),
    nonce: toBase64Url(randomBytes(ID_BYTES)),
    verifier: toBase64Url(randomBytes(VERIFIER_BYTES)),
    returnTo,
    expiresAt,
  })
}

/**
 * Writes the address a browser is sent to: the provider's authorization endpoint with the parameters of the code flow appended in a fixed order,
 * `response_type=code`, `client_id`, `redirect_uri`, `scope` (the scopes joined by a space), `state`, `nonce`, `code_challenge` and `code_challenge_method=S256`.
 * A query the endpoint already has is kept as it is. The verifier never leaves the flow: only its challenge is sent.
 *
 * @param endpoint - The provider's authorization endpoint.
 * @param request - The client id, the redirect address and the scopes.
 * @param flow - The sign-in whose state, nonce and verifier the address carries or commits to.
 * @returns The complete address.
 *
 * @example Sending a browser to the provider
 * ```typescript
 * authorizationUrl('https://idp.example/authorize', { clientId: 'reports', redirectUri: 'https://app.example/auth/callback', scopes: ['openid', 'email'] }, flow)
 * // 'https://idp.example/authorize?response_type=code&client_id=reports&redirect_uri=https%3A%2F%2Fapp.example%2Fauth%2Fcallback&scope=openid+email&state=...'
 * ```
 */
export function authorizationUrl(endpoint: string, request: AuthorizationRequest, flow: SealedFlow): string {
  const parameters: readonly (readonly [name: string, value: string])[] = [
    ['response_type', 'code'],
    ['client_id', request.clientId],
    ['redirect_uri', request.redirectUri],
    ['scope', request.scopes.join(' ')],
    ['state', flow.state],
    ['nonce', flow.nonce],
    ['code_challenge', pkceChallenge(flow.verifier)],
    ['code_challenge_method', 'S256'],
  ]
  return `${endpoint}${endpoint.includes('?') ? '&' : '?'}${parameters.map(([name, value]) => `${name}=${formEncode(value)}`).join('&')}`
}

/**
 * Reads the sign-in a callback request belongs to off its flow cookie. The request must carry exactly one cookie of the name, which opens under the ring as a flow,
 * has not expired, and was begun for this provider and this client. Every other case answers `null`, a cookie sealed under a key the ring lacks included.
 *
 * @param sealer - The ring and the flow cookie's full name.
 * @param header - The request's `cookie` header, or `undefined` when it has none.
 * @param binding - The provider and the client this relying party is.
 * @param now - The clock's reading, in milliseconds.
 * @returns The flow, or `null` when the request shows none that is this provider's and still good.
 *
 * @example Refusing a callback that carries no flow of this provider
 * ```typescript
 * const flow = await openFlowCookie({ keys, cookieName: '__Host-sign-in', randomBytes }, request.headers.cookie, { issuer, clientId }, clock.now())
 * if (flow === null) throw httpError(400, 'sign-in-flow-missing')
 * ```
 */
export async function openFlowCookie(
  sealer: Sealer,
  header: string | undefined,
  binding: FlowBinding,
  now: number
): Promise<SealedFlow | null> {
  const cookie = readCookie(header, sealer.cookieName)
  if (cookie.state !== 'found') {
    return null
  }
  const opened = await openFlow(sealer, cookie.value)
  if (opened.ok === false) {
    return null
  }
  const flow = opened.payload
  return now < flow.expiresAt && flow.issuer === binding.issuer && flow.clientId === binding.clientId ? flow : null
}

/**
 * Judges whether a provider's answer belongs to a flow. Each of `state`, `code`, `error` and `iss` may occur once at most, and `state` must be 1 to 512 characters,
 * or the answer is malformed. The state must then equal the flow's, compared by digest in constant time: any site can send a browser to a callback with a state of its own making.
 *
 * @param query - The query of the callback request.
 * @param flow - The sign-in the request's flow cookie holds.
 * @returns `'sign-in-answer-malformed'`, `'sign-in-state-mismatch'`, or `null` for an answer that is this flow's.
 *
 * @example Telling this flow's answer from a stray navigation
 * ```typescript
 * const code = stateRefusal(request.query, flow)
 * if (code !== null) throw httpError(400, code)
 * ```
 */
export function stateRefusal(query: QueryView, flow: SealedFlow): string | null {
  const state = query.get('state')
  if (ANSWER_PARAMETERS.some((name) => query.getAll(name).length > 1) || state === null || state === '' || state.length > LONGEST_STATE) {
    return 'sign-in-answer-malformed'
  }
  return digestEquals(state, flow.state) ? null : 'sign-in-state-mismatch'
}

/**
 * Reads the authorization code of a provider's answer: 1 to 2048 visible ASCII characters.
 *
 * @param query - The query of the callback request.
 * @returns The code, or `null` for an answer without one or with one outside the rule.
 *
 * @example Taking the code to the token endpoint
 * ```typescript
 * const code = authorizationCode(request.query)
 * if (code === null) throw httpError(400, 'sign-in-answer-malformed')
 * ```
 */
export function authorizationCode(query: QueryView): string | null {
  const code = query.get('code')
  return isToken(code, LONGEST_CODE) ? code : null
}
