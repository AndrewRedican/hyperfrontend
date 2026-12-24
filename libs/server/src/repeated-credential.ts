import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

// note: The request headers that carry a credential and of which Node keeps the first and drops every repeat without a trace in the header object.
const FIRST_KEPT: readonly string[] = /*#__PURE__*/ freeze(['authorization', 'proxy-authorization'])

/**
 * Reports whether a request carries `Authorization` or `Proxy-Authorization` more than once, in any letter case.
 * Node's header object holds only the first of each, so a second one never reaches a step, while a proxy in front may have judged the last:
 * the raw header list is the only place the repeat still shows. A repeat of `Cookie`, or of any header Node joins into one value, shows in the header object itself and is left to whoever reads that header.
 *
 * @param rawHeaders - The header list as Node received it, names and values alternating, which is `rawHeaders` of the request.
 * @returns `true` when either header is named at least twice.
 *
 * @example Telling a request with two bearer tokens from one with a single token
 * ```typescript
 * repeatsCredential(['Host', 'api.example', 'Authorization', 'Bearer one', 'authorization', 'Bearer two']) // true
 * repeatsCredential(['Host', 'api.example', 'Authorization', 'Bearer one']) // false
 * ```
 */
export function repeatsCredential(rawHeaders: readonly string[]): boolean {
  // how: names stand at the even places of the list, so a value that spells a header name is never counted
  const names = rawHeaders.filter((_entry, index) => index % 2 === 0).map((name) => name.toLowerCase())
  return FIRST_KEPT.some((header) => names.indexOf(header) !== names.lastIndexOf(header))
}

/**
 * Reports whether a request carries `Host` more than once, in any letter case. Node keeps the first and drops the rest without a trace in
 * the header object, so a step, a host table included, would judge one host while a proxy in front may have routed on another.
 *
 * @param rawHeaders - The header list as Node received it, names and values alternating, which is `rawHeaders` of the request.
 * @returns `true` when `Host` is named at least twice.
 *
 * @example Telling a request with two hosts from one with a single host
 * ```typescript
 * repeatsHost(['Host', 'api.example', 'host', 'admin.example']) // true
 * repeatsHost(['Host', 'api.example', 'X-Note', 'host']) // false
 * ```
 */
export function repeatsHost(rawHeaders: readonly string[]): boolean {
  // how: names stand at the even places of the list, so a value that spells a header name is never counted
  return rawHeaders.filter((name, index) => index % 2 === 0 && name.toLowerCase() === 'host').length > 1
}
