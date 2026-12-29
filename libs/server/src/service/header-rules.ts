import type { ServeHeaderRule } from '../policy/serve-types'
import type { Step } from './contract'
import { entries, freeze, fromEntries, keys } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { applyFailureHeaderRules, applyHeaderRules, setsLifetime } from '../policy/expand'
import { validateHeaderRule } from '../policy/serve-config'

// note: The two directives by which a response refuses a lifetime in a shared cache.
const UNSHARED: readonly string[] = /*#__PURE__*/ freeze(['no-store', 'private'])

/**
 * Lists the names of the directives of the `Cache-Control` a header record holds, in any spelling of the header's name.
 * The value is read as directives separated by commas. A name is lower-cased, the whitespace around it is dropped, and so is an argument,
 * so `Private="set-cookie"` reads as `private`. A header record with no `Cache-Control` has no directive.
 *
 * @param headers - The headers of a response, or the headers rules write.
 * @returns The directive names, in the order they are written.
 */
function cacheDirectives(headers: Readonly<Record<string, string>>): readonly string[] {
  return (
    keys(headers)
      .filter((name) => name.toLowerCase() === 'cache-control')
      // how: a name ends at the first equals sign, so an argument is never read as a directive of its own name
      .flatMap((name) => (headers[name] as string).split(',').map((directive) => directive.split('=', 1).join('').trim().toLowerCase()))
  )
}

/**
 * Copies a rule without the headers that say how a cache may keep a response: `Cache-Control`, and every header that gives a response a lifetime.
 *
 * @param rule - A validated rule.
 * @returns The rule with the same bounds and its other headers.
 */
function withoutCaching(rule: ServeHeaderRule): ServeHeaderRule {
  return {
    ...rule,
    headers: fromEntries(entries(rule.headers).filter(([name]) => name.toLowerCase() !== 'cache-control' && !setsLifetime(name))),
  }
}

/**
 * Applies ordered header rules to every response that passes through it, failures included, matched against the canonical request path; later rules win one header at a time. Throws at construction for a rule the policy entry's validator refuses.
 * A rule's header replaces the header of the same name in any spelling. `Content-Length`, `Content-Encoding`, `ETag`, `Transfer-Encoding` and `Trailer` are never set by a rule,
 * and neither are `Connection`, `Keep-Alive`, `Upgrade` and `TE`, which belong to the connection: a rule that names one is accepted and that header is left out, as the static server leaves it out.
 * The status, the cookies and the body pass through untouched. Responses written outside the pipeline, such as the 400 for a refused target or for a repeated credential, are not reached.
 * A response that refuses a shared cache is never loosened by a rule. It refuses one when its `Cache-Control`, in any spelling of the name, carries the directive `no-store` or `private`:
 * the value is read as directives separated by commas, without regard to letter case, to the whitespace around a directive or to an argument such as the one of `private="set-cookie"`.
 * Such a response keeps its `Cache-Control` as it was written and takes no `Cache-Control`, `Expires`, `Surrogate-Control`, `X-Accel-Expires` or header ending in `-Cache-Control` from a rule,
 * whatever its status and whether or not it sets a cookie. It takes every other header of a matching rule. Every failure the boundary renders says `no-store`, so each leaves this way.
 * A rule can still tighten such a response: where the rules that match the path write a `Cache-Control` that carries `no-store`, the response leaves with `Cache-Control: no-store`.
 * A response with no `Cache-Control`, or with one that carries neither directive, such as `no-cache` or `max-age=60`, takes a rule's cache headers like any other header,
 * so a handler that wants the lifetime of a rule says nothing about caching, and one whose answer belongs to one caller says `private` or `no-store`.
 * A step of the identity entry says `private` for a handler that said nothing to a caller it identified, so a rule placed outside that step gives such an answer no lifetime.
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
 * @example Keeping an answer its handler marked private out of a shared cache under a rule with a year's lifetime
 * ```typescript
 * import { headerRules, jsonResponse, route, router, startService } from '@hyperfrontend/server'
 *
 * const assets = headerRules([
 *   { headers: { 'Cache-Control': 'public, max-age=31536000, immutable', 'CDN-Cache-Control': 'max-age=31536000', 'X-Content-Type-Options': 'nosniff' } },
 * ])
 * const api = router({
 *   'account.read': route('GET', '/me', () => jsonResponse(200, { subject: 'alice' }, { 'Cache-Control': 'private, no-cache' })),
 *   'app.script': route('GET', '/assets/app.js', () => ({ status: 200, headers: { 'Content-Type': 'text/javascript' }, body: Buffer.from('export {}') })),
 * })
 * const service = await startService({ port: 8080, steps: [assets, api] })
 * // GET /me keeps Cache-Control: private, no-cache, takes no CDN-Cache-Control and carries X-Content-Type-Options: nosniff
 * // GET /assets/app.js says nothing about caching itself, so it takes the year's lifetime and the CDN-Cache-Control
 * ```
 *
 * @example Tightening an answer its handler marked private with a rule that forbids storing
 * ```typescript
 * import { headerRules, jsonResponse, route, router, startService } from '@hyperfrontend/server'
 *
 * const unstored = headerRules([{ prefix: '/reports/', headers: { 'Cache-Control': 'no-store' } }])
 * const api = router({
 *   'reports.read': route('GET', '/reports/:id', (request) => jsonResponse(200, { id: request.params.id }, { 'Cache-Control': 'private, max-age=60' })),
 *   'account.read': route('GET', '/me', () => jsonResponse(200, { subject: 'alice' }, { 'Cache-Control': 'private, max-age=60' })),
 * })
 * const service = await startService({ port: 8080, steps: [unstored, api] })
 * // GET /reports/7 leaves with Cache-Control: no-store, the stricter of the two
 * // GET /me, which no rule matches, keeps Cache-Control: private, max-age=60
 * ```
 */
export function headerRules(rules: readonly ServeHeaderRule[]): Step {
  // how: spreading turns a hole into `undefined`, which the validator refuses, where a plain walk would skip it
  const validated = freeze([...rules].map((rule, index) => validateHeaderRule(rule, index, 'headerRules')))
  const silent = freeze(validated.map(withoutCaching))
  const fold = (path: string, headers: Readonly<Record<string, string>>): Record<string, string> => {
    if (!cacheDirectives(headers).some((directive) => UNSHARED.includes(directive))) {
      return applyHeaderRules(validated, path, headers)
    }
    // why: no word of a handler on caching is stricter than a rule's `no-store`, so that one word of a rule still holds; any other would loosen what the handler refused
    return cacheDirectives(applyHeaderRules(validated, path)).includes('no-store')
      ? applyFailureHeaderRules(validated, path, headers)
      : applyHeaderRules(silent, path, headers)
  }
  return (request, _context, next) => next().then((response) => ({ ...response, headers: fold(request.path, response.headers) }))
}
