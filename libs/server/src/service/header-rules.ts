import type { ServeHeaderRule } from '../policy/serve-types'
import type { ServiceResponse, Step } from './contract'
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { freeze, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { applyFailureHeaderRules, applyHeaderRules } from '../policy/expand'
import { validateHeaderRule } from '../policy/serve-config'

/**
 * Reports whether a response is one nothing may store: a `Cache-Control`, in any spelling of its name, that is exactly `no-store`, on a response
 * with a status of 400 or above, which is how the kernel renders every failure, or on a response that sets a cookie.
 * A response sets a cookie when its `cookies` is an array with at least one entry, or when it has a header named `set-cookie` in any case.
 * A response a handler built with the same two marks is treated alike, and that costs it only a lifetime it had refused itself.
 *
 * @param response - The response on its way out through the step.
 * @returns `true` when no rule may give the response a lifetime in a cache.
 */
function isUnstored(response: ServiceResponse): boolean {
  const names = keys(response.headers)
  const cacheControl = names.find((key) => key.toLowerCase() === 'cache-control')
  if (cacheControl === undefined || response.headers[cacheControl] !== 'no-store') {
    return false
  }
  return (
    response.status >= 400 ||
    (isArray(response.cookies) && response.cookies.length > 0) ||
    names.some((key) => key.toLowerCase() === 'set-cookie')
  )
}

/**
 * Applies ordered header rules to every response that passes through it, failures included, matched against the canonical request path; later rules win one header at a time. Throws at construction for a rule the policy entry's validator refuses.
 * A rule's header replaces the header of the same name in any spelling. `Content-Length`, `Content-Encoding`, `ETag`, `Transfer-Encoding` and `Trailer` are never set by a rule,
 * and neither are `Connection`, `Keep-Alive`, `Upgrade` and `TE`, which belong to the connection: a rule that names one is accepted and that header is left out, as the static server leaves it out.
 * The status, the cookies and the body pass through untouched. Responses written outside the pipeline, such as the 400 for a refused target, are not reached.
 * A failure nothing may store stays that way: a response with a status of 400 or above whose `Cache-Control` is exactly `no-store`, which is how every failure the kernel renders leaves it,
 * keeps that header and takes no `Expires`, `Surrogate-Control`, `X-Accel-Expires` or header ending in `-Cache-Control` from a rule. It takes every other header of a matching rule.
 * So does a response that sets a cookie and says exactly `no-store`, whatever its status: one whose `cookies` holds at least one entry, or that has a `Set-Cookie` header in any spelling.
 * A rule that made such a response cacheable would put a session cookie in a shared cache. Only the exact value counts: a response that sets a cookie beside `no-cache, no-store`,
 * `no-store, private`, any other `Cache-Control` or none takes a rule's lifetime like any other response, and so does one that says `no-store` and sets no cookie.
 *
 * @param rules - The rules, in the order they are applied; a rule matches a path that starts with its `prefix` and ends with its `suffix`.
 * @returns The step. Place it outside the steps whose responses it should mark.
 * @throws {Error} For the first faulty rule, one line per problem, each starting with `headerRules: `.
 *
 * @example Sending routed responses the headers a preset declares
 * ```typescript
 * import { headerRules, jsonResponse, route, router, startService } from '@hyperfrontend/server'
 *
 * const hardened = headerRules([
 *   { headers: { 'X-Content-Type-Options': 'nosniff' } },
 *   { prefix: '/reports/', headers: { 'Cache-Control': 'private, no-store' } },
 * ])
 * const api = router({ 'reports.read': route('GET', '/reports/:id', (request) => jsonResponse(200, { id: request.params.id })) })
 * const service = await startService({ port: 8080, steps: [hardened, api] })
 * // GET /reports/7 carries X-Content-Type-Options: nosniff and Cache-Control: private, no-store
 * // GET /nothing answers 404 and carries X-Content-Type-Options: nosniff too
 * ```
 *
 * @example Writing a lifetime for every path without making a failure cacheable
 * ```typescript
 * import { headerRules, jsonResponse, route, router, startService } from '@hyperfrontend/server'
 *
 * const cached = headerRules([{ headers: { 'Cache-Control': 'max-age=600', 'X-Frame-Options': 'DENY' } }])
 * const api = router({ 'prices.list': route('GET', '/prices', () => jsonResponse(200, { prices: [] })) })
 * const service = await startService({ port: 8080, steps: [cached, api] })
 * // GET /prices answers 200 with Cache-Control: max-age=600 and X-Frame-Options: DENY
 * // GET /nothing answers 404 with Cache-Control: no-store and X-Frame-Options: DENY
 * ```
 *
 * @example Keeping a rotated session out of a cache under a rule with a year's lifetime
 * ```typescript
 * import { headerRules, route, router, startService } from '@hyperfrontend/server'
 *
 * const assets = headerRules([
 *   { headers: { 'Cache-Control': 'public, max-age=31536000, immutable', 'CDN-Cache-Control': 'max-age=31536000', 'X-Content-Type-Options': 'nosniff' } },
 * ])
 * const api = router({
 *   'app.script': route('GET', '/assets/app.js', () => ({
 *     status: 200,
 *     headers: { 'Content-Type': 'text/javascript', 'Cache-Control': 'no-store' },
 *     cookies: ['__Host-session=rotated; Path=/; Max-Age=3600; HttpOnly; Secure; SameSite=Lax'],
 *     body: Buffer.from('export {}'),
 *   })),
 * })
 * const service = await startService({ port: 8080, steps: [assets, api] })
 * // GET /assets/app.js keeps Cache-Control: no-store, takes no CDN-Cache-Control and carries X-Content-Type-Options: nosniff
 * // the same response without the cookie, or with Cache-Control: no-cache, no-store, takes the year's lifetime
 * ```
 */
export function headerRules(rules: readonly ServeHeaderRule[]): Step {
  // how: spreading turns a hole into `undefined`, which the validator refuses, where a plain walk would skip it
  const validated = freeze([...rules].map((rule, index) => validateHeaderRule(rule, index, 'headerRules')))
  return (request, _context, next) =>
    next().then((response) => ({
      ...response,
      headers: (isUnstored(response) ? applyFailureHeaderRules : applyHeaderRules)(validated, request.path, response.headers),
    }))
}
