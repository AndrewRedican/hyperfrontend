import type { Refuse } from './types'
import { createTypeError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { httpError } from '../service/http-error'

/**
 * Builds the headers a 401 of an identity step carries: its challenge, or nothing when the step has none.
 * No scheme is registered for a cookie session, so a step that reads only cookies has no challenge and its 401 goes out without `WWW-Authenticate`.
 *
 * @param challenge - The step's `WWW-Authenticate` value, or `null` for none.
 * @returns The one header, or an empty record.
 *
 * @example Writing the challenge of a step that reads bearer tokens
 * ```typescript
 * challengeHeaders('Bearer') // { 'WWW-Authenticate': 'Bearer' }
 * challengeHeaders(null) // {}
 * ```
 */
export function challengeHeaders(challenge: string | null): Readonly<Record<string, string>> {
  return challenge === null ? {} : { 'WWW-Authenticate': challenge }
}

/**
 * Builds the refusal that belongs to one identity step: the function a handler behind that step turns a caller away with. It always throws.
 * Nobody identified is answered 401 `unauthenticated` with the step's challenge; a step without a challenge answers 404 `hidden` when the thing must stay hidden, and a bare 401 otherwise.
 * Somebody identified is answered 404 `hidden` when the thing must stay hidden and 403 `forbidden` otherwise.
 * The 404 is rendered exactly as the 404 of an unknown path, so a handler that refuses a missing thing and a hidden one the same way tells a caller nothing; only the logged code differs.
 * A caller that is neither a principal nor `null` means the handler stands behind no identity step, which is 500 `identity-step-missing`.
 *
 * @param challenge - The `WWW-Authenticate` value of the step, or `null` for none.
 * @returns The refusal. Write it in return position, so the compiler sees the path end there.
 * @throws {TypeError} When `hide` is not a boolean, which is the handler's own fault and a 500.
 *
 * @example Hiding a release from everybody outside its tenant
 * ```typescript
 * import type { Handler } from '@hyperfrontend/server'
 * import type { MaybeIdentified } from '@hyperfrontend/server/identity'
 * import { jsonResponse } from '@hyperfrontend/server'
 * import { bearerToken, optionalIdentity } from '@hyperfrontend/server/identity'
 *
 * const readers = optionalIdentity([bearerToken(verifier)], { challenge: null })
 *
 * const read: Handler<MaybeIdentified> = (_request, { principal }) => {
 *   const release = findRelease()
 *   if (release !== null && release.visibility === 'public') return jsonResponse(200, release)
 *   if (principal === null) return readers.refuse(principal, { hide: true })
 *   if (release === null || principal.tenant !== release.tenant) return readers.refuse(principal, { hide: true })
 *   return jsonResponse(200, release)
 * }
 * // a stranger, a caller of another tenant and a request for a release that does not exist all get the same 404
 * ```
 */
export function createRefuse(challenge: string | null): Refuse {
  return (principal, how) => {
    if (typeof principal !== 'object') {
      throw httpError(500, 'identity-step-missing')
    }
    if (typeof how?.hide !== 'boolean') {
      throw createTypeError('refuse: "hide" must be a boolean.')
    }
    if (principal === null) {
      throw challenge === null && how.hide ? httpError(404, 'hidden') : httpError(401, 'unauthenticated', challengeHeaders(challenge))
    }
    throw how.hide ? httpError(404, 'hidden') : httpError(403, 'forbidden')
  }
}
