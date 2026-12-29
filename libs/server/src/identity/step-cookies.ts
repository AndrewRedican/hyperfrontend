import type { ServiceResponse } from '../service/contract'
import { entries, fromEntries, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { setsLifetime } from '../policy/expand'
import { setHeader } from '../service/headers'
import { cookieLineName } from './cookies'

/**
 * Lists the names of the cookies a response already sets: every line of its `cookies`, and a header named `Set-Cookie` in any spelling.
 *
 * @param response - A response on its way out through an identity step.
 * @returns The cookie names, in the order they are set.
 */
function namesSet(response: ServiceResponse): string[] {
  return [
    ...(response.cookies ?? []).map(cookieLineName),
    ...keys(response.headers)
      .filter((name) => name.toLowerCase() === 'set-cookie')
      .map((name) => cookieLineName(response.headers[name] as string)),
  ]
}

/**
 * Makes response headers say that nothing may store the response: `Cache-Control` becomes exactly `no-store`, under one spelling,
 * and every other header that gives a response a lifetime in a cache is removed: `Expires`, `Surrogate-Control`, `X-Accel-Expires`
 * and any header whose name ends with `-Cache-Control`, in any case. The list is the one the boundary keeps for the answer to a failure.
 *
 * @param headers - The headers of a response that is about to carry a credential.
 * @returns A new record; the one passed in is left as it was.
 *
 * @example Taking the lifetime off a page that is about to carry a rotated session
 * ```typescript
 * unstoredHeaders({ 'content-type': 'text/html', 'cache-control': 'max-age=600', 'CDN-Cache-Control': 'max-age=3600' })
 * // => { 'content-type': 'text/html', 'Cache-Control': 'no-store' }
 * ```
 */
export function unstoredHeaders(headers: Readonly<Record<string, string>>): Record<string, string> {
  // why: built from entries, so a header named like the prototype accessor stays an own entry
  return setHeader(fromEntries(entries(headers).filter(([name]) => !setsLifetime(name))), 'Cache-Control', 'no-store')
}

/**
 * Puts the cookies an identity step collected from its authenticators on a response. A collected cookie yields to a cookie of the same name
 * the response already sets, in `cookies` or in a `Set-Cookie` header of any spelling: a handler that has just signed the caller in is not undone
 * by the rotation of the session it replaced, and one that has just signed the caller out is not answered with that session renewed.
 * The cookies that are left go ahead of the response's own. A response that got one is a response nothing may store: its headers are passed through {@link unstoredHeaders}.
 * The status and the body are left alone, a stream body included.
 *
 * @param response - The response of the rest of the pipeline, or the step's own refusal.
 * @param collected - Complete `Set-Cookie` lines from the readings, in the order they were read.
 * @returns The response itself when no cookie was added, else a copy that carries them.
 *
 * @example Carrying a rotated session on a handler's response
 * ```typescript
 * const rotated = '__Host-session=AQEC; Path=/; Max-Age=3600; HttpOnly; Secure; SameSite=Lax'
 * withStepCookies({ status: 200, headers: { 'Cache-Control': 'max-age=600' }, cookies: ['theme=dark'], body: null }, [rotated])
 * // => { status: 200, headers: { 'Cache-Control': 'no-store' }, cookies: [rotated, 'theme=dark'], body: null }
 * ```
 */
export function withStepCookies(response: ServiceResponse, collected: readonly string[]): ServiceResponse {
  const taken = namesSet(response)
  const added = collected.filter((line) => !taken.includes(cookieLineName(line)))
  return added.length === 0
    ? response
    : { ...response, headers: unstoredHeaders(response.headers), cookies: [...added, ...(response.cookies ?? [])] }
}

/**
 * Keeps a response to an identified caller out of shared caches when the response says nothing about caching itself:
 * a response with no `Cache-Control` header, in any spelling, gets `Cache-Control: private`. One that carries the header is left as it is, whatever it says,
 * so a handler that answers `public, max-age=60` on purpose keeps that, and so does a response the step has just made `no-store`.
 * `private` never makes a response more cacheable than saying nothing does, and `headerRules` gives such a response no lifetime from a rule.
 * The status and the body are left alone, a stream body included.
 *
 * @param response - The response of the rest of the pipeline, on its way to a caller the step identified.
 * @returns The response itself when it carries a `Cache-Control`, else a copy that says `private`.
 *
 * @example Marking a caller's own data that a handler sent without a word on caching
 * ```typescript
 * withPrivateDefault({ status: 200, headers: { 'Content-Type': 'application/json' }, body: null })
 * // => { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private' }, body: null }
 * withPrivateDefault({ status: 200, headers: { 'cache-control': 'public, max-age=60' }, body: null })
 * // => the same response, untouched
 * ```
 */
export function withPrivateDefault(response: ServiceResponse): ServiceResponse {
  return keys(response.headers).some((name) => name.toLowerCase() === 'cache-control')
    ? response
    : { ...response, headers: setHeader(response.headers, 'Cache-Control', 'private') }
}
