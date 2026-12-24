import type { Step } from '../service/contract'
import type { Identified, MaybeIdentified, Principal } from './types'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { httpError } from '../service/http-error'
import { refuseOptions } from '../service/option-checks'
import { originListProblems } from './options'
import { isToken } from './principal'

// note: The most roles one check names, and the most characters of a role and of a scope.
const MOST_ROLES = 16
const LONGEST_ROLE = 64
const LONGEST_SCOPE = 128

// note: The methods a browser sends without an `Origin` header on a navigation, and which change nothing. Every other method is held to the listed origins.
const SAFE_METHODS: readonly string[] = /*#__PURE__*/ freeze(['GET', 'HEAD', 'OPTIONS'])

/**
 * Reads the caller an identity step put in the context, for a check that needs one.
 *
 * @param context - The context of a step that stands, or should stand, behind an identity step.
 * @returns The principal an identity step checked and froze.
 * @throws {HttpError} 500 `identity-step-missing` when the context holds no caller: no identity step ran, or an optional one found nobody.
 */
function callerOf(context: Identified): Principal {
  const { principal } = context
  if (typeof principal !== 'object' || principal === null) {
    throw httpError(500, 'identity-step-missing')
  }
  return principal
}

/**
 * Builds the step that lets a caller through who has at least one of the roles, and turns every other caller away with 403 `role-missing`.
 * It needs a caller, so it stands behind `requireIdentity`. Behind an optional identity step it answers 500 `identity-step-missing` to every request without a credential,
 * and so it does when no identity step ran at all: wrong wiring fails the request, it never lets it through.
 *
 * @param roles - 1 to 16 roles, each 1 to 64 visible ASCII characters.
 * @returns The step.
 * @throws {TypeError} `Invalid requireRole options:` and one line per problem.
 *
 * @example Letting publishers and administrators publish
 * ```typescript
 * import { chain, guard, jsonResponse, route } from '@hyperfrontend/server'
 * import { bearerToken, requireIdentity, requireRole } from '@hyperfrontend/server/identity'
 *
 * const callers = requireIdentity([bearerToken(verifier)], { challenge: 'Bearer' })
 * const publishers = chain(callers.step, requireRole('publisher', 'admin'))
 * const publish = route('POST', '/releases', guard(publishers, () => jsonResponse(201, {})))
 * // a caller with the role reader only: 403, logged as role-missing
 * ```
 */
export function requireRole(...roles: string[]): Step<Identified> {
  refuseOptions('requireRole', [
    ...(roles.length >= 1 && roles.length <= MOST_ROLES ? [] : [`"roles" must be 1 to ${MOST_ROLES} roles.`]),
    ...roles.flatMap((role, index) =>
      isToken(role, LONGEST_ROLE) ? [] : [`"roles[${index}]" must be 1 to ${LONGEST_ROLE} visible ASCII characters.`]
    ),
  ])
  const wanted: readonly string[] = freeze([...roles])
  return (_request, context, next) => {
    const held = callerOf(context).roles
    if (!wanted.some((role) => held.includes(role))) {
      throw httpError(403, 'role-missing')
    }
    return next()
  }
}

/**
 * Builds the step that lets a caller through whose credential is not narrowed below a scope: its scopes are `null`, which narrows nothing, or list the scope.
 * Every other caller is turned away with 403 `scope-missing`, whatever roles it has. Without a caller in the context it answers 500 `identity-step-missing`, as `requireRole` does.
 * A scope only narrows a credential that carries scopes, so a credential whose scopes are `null` passes every scope, and a session is one:
 * behind a step that also reads a session cookie, a route that must keep sessions out needs `requireRole` or a check of `principal.credential.kind` as well.
 *
 * @param scope - The scope: 1 to 128 visible ASCII characters.
 * @returns The step.
 * @throws {TypeError} `Invalid requireScope options:` and one line.
 *
 * @example Holding a deploy key to what it was issued for
 * ```typescript
 * import { chain, guard, jsonResponse, route } from '@hyperfrontend/server'
 * import { requireIdentity, requireScope, serviceKey } from '@hyperfrontend/server/identity'
 *
 * const callers = requireIdentity([serviceKey(keys)], { challenge: null })
 * const deployers = chain(callers.step, requireScope('deploys:write'))
 * const deploy = route('POST', '/deploys', guard(deployers, () => jsonResponse(202, {})))
 * // a key whose scopes are ['deploys:read']: 403, logged as scope-missing; a key whose scopes are null passes
 * ```
 */
export function requireScope(scope: string): Step<Identified> {
  refuseOptions('requireScope', isToken(scope, LONGEST_SCOPE) ? [] : [`"scope" must be 1 to ${LONGEST_SCOPE} visible ASCII characters.`])
  return (_request, context, next) => {
    const { scopes } = callerOf(context).credential
    if (scopes !== null && !scopes.includes(scope)) {
      throw httpError(403, 'scope-missing')
    }
    return next()
  }
}

/**
 * Builds the step that holds a credential a browser attaches by itself to the origins a service lists.
 * It applies when the caller's credential is of kind `session` and the method is not `GET`, `HEAD` or `OPTIONS`, `QUERY` included:
 * the request's `Origin` header must then be one of the listed origins, compared exactly, or the request is answered 403 `origin-not-allowed`.
 * A request without the header and one with `Origin: null` are refused alike, so the page whose forms post to such a route must not be served with `Referrer-Policy: no-referrer`,
 * under which a browser sends `Origin: null` with a form submission. Every other request passes untouched: nobody, and a caller with a token or a key, which no other site can make a browser send.
 * A session credential a gateway forwarded is held to it too, so the gateway passes `Origin` on. It stands behind either identity step, and answers 500 `identity-step-missing` behind none.
 * It does not cover a `GET` handler that changes something, and `SameSite` on the cookie does not replace it: sibling subdomains are same-site.
 *
 * @param origins - 1 to 32 origins as a browser serialises them, such as `https://site.example`. The opaque origin `null` cannot be listed.
 * @returns The step.
 * @throws {TypeError} `Invalid ambientOrigin options:` and one line per problem.
 *
 * @example Refusing a form another site posts with the visitor's session
 * ```typescript
 * import { chain, guard, jsonResponse, route } from '@hyperfrontend/server'
 * import { ambientOrigin, bearerToken, requireIdentity, sessionCookie } from '@hyperfrontend/server/identity'
 *
 * const callers = requireIdentity([sessionCookie(sessions, { refresh: 'keep' }), bearerToken(verifier)], { challenge: null })
 * const sameOrigin = chain(callers.step, ambientOrigin(['https://app.example']))
 * const rename = route('POST', '/settings/name', guard(sameOrigin, () => jsonResponse(200, {})))
 * // a session cookie with Origin: https://evil.example is a 403; the same request with a bearer token is not looked at
 * ```
 */
export function ambientOrigin(origins: readonly string[]): Step<MaybeIdentified> {
  refuseOptions('ambientOrigin', originListProblems('origins', origins))
  const listed: readonly string[] = freeze([...origins])
  return (request, context, next) => {
    const { principal } = context
    // why: a caller is an object and nobody is `null`; anything else, a missing key included, means no identity step put it there
    if (!('principal' in context) || typeof principal !== 'object') {
      throw httpError(500, 'identity-step-missing')
    }
    const held = principal !== null && principal.credential.kind === 'session' && !SAFE_METHODS.includes(request.method)
    const { origin } = request.headers
    if (held && (origin === undefined || !listed.includes(origin))) {
      throw httpError(403, 'origin-not-allowed')
    }
    return next()
  }
}
