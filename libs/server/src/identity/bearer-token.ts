import type { BaseContext, ServiceRequest } from '../service/contract'
import type { Authenticator, Reading, TokenVerifier } from './types'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { refuseOptions } from '../service/option-checks'
import { readAuthorization } from './authorization-header'

// note: Three runs of the base64url alphabet joined by dots: the shape of a compact JWS, which a registry token, having no dot, never has.
const COMPACT_JWS = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/

/**
 * Tells whether a value can verify a token.
 *
 * @param value - What was handed in as the verifier.
 * @returns `true` for an object with a `verify` function.
 */
function isVerifier(value: unknown): value is TokenVerifier {
  return typeof value === 'object' && value !== null && typeof (value as Record<string, unknown>)['verify'] === 'function'
}

/**
 * Reads the signed token of a request, when its `Authorization` header carries one.
 *
 * @param request - What an identity step is deciding about.
 * @returns The credentials of a `Bearer` header that have the shape of a compact JWS, or `null`.
 */
function tokenOf(request: ServiceRequest): string | null {
  const reading = readAuthorization(request.headers.authorization)
  return reading !== null && reading.scheme === 'bearer' && reading.credentials !== null && COMPACT_JWS.test(reading.credentials)
    ? reading.credentials
    : null
}

/**
 * Builds the authenticator for `Authorization: Bearer` with a signed token. It is explicit, its name is `bearer`, and it reads the `Authorization` header.
 * It claims a request whose header has the scheme `Bearer` and credentials shaped as three base64url segments joined by dots, so a registry token, which holds no dot, is not its to judge.
 * A token the verifier turns down is refused with 401 and the verifier's code; a key set that cannot be reached passes through as the 503 the verifier rejected with.
 * A step holds one of these, since its name is fixed: a service with several issuers lists them in one verifier.
 *
 * @param verifier - What verifies the token: one from `createTokenVerifier`, or the service's own.
 * @returns The frozen authenticator.
 * @throws {TypeError} `Invalid bearerToken options:` for a value without a `verify` function.
 *
 * @example Putting an API behind signed tokens
 * ```typescript
 * import { bearerToken, requireIdentity } from '@hyperfrontend/server/identity'
 *
 * const callers = requireIdentity([bearerToken(verifier)], { challenge: 'Bearer' })
 * // a request without a token is answered 401 with WWW-Authenticate: Bearer; an expired one the same, logged as token-expired
 * ```
 */
export function bearerToken(verifier: TokenVerifier): Authenticator {
  refuseOptions('bearerToken', isVerifier(verifier) ? [] : ['"verifier.verify" must be a function.'])
  return freeze({
    name: 'bearer',
    ambient: false,
    authorization: true,
    claims: (request: ServiceRequest) => tokenOf(request) !== null,
    read: async (request: ServiceRequest, context: BaseContext): Promise<Reading> => {
      const token = tokenOf(request)
      if (token === null) {
        // why: a caller that reads without asking first gets a refusal, and the verifier is never handed something that is no token
        return freeze({ outcome: 'refused', status: 401, code: 'token-malformed' })
      }
      const verdict = await verifier.verify(token, context)
      return verdict.ok === true
        ? freeze({ outcome: 'identified', principal: verdict.principal })
        : freeze({ outcome: 'refused', status: 401, code: verdict.code })
    },
  })
}
