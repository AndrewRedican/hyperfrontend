import type { IncomingHttpHeaders } from 'node:http'
import type { TrustedProxyHops } from './contract'
import { isIntegerBetween } from './option-checks'

/** The trusted hops of one request, resolved to an address. */
export interface ClientResolved {
  /** The caller's address as far as it can be trusted. */
  readonly address: string
}

/** The trusted hops of one request, failed in the service's hop function. */
export interface HopsFailed {
  /** What the hop function threw or returned; only its name, `unknown` for a value, reaches an event. */
  readonly error: unknown
}

/** What the trusted hops of one request resolved to: the address steps see, or the failure of the service's hop function. */
export type ResolvedClient = ClientResolved | HopsFailed

/** A value that may carry a `then`, as a promise does. */
interface MaybeThenable {
  /** The member a thenable has. */
  readonly then?: unknown
}

// note: The most hops a service may believe, as `trustedProxyHops` takes them.
const MOST_HOPS = 16

/**
 * Receives what a thenable a hop function returned rejected with and drops it.
 *
 * @returns Nothing; the handler exists only so that the rejection has one.
 */
const ignoreRejection = (): undefined => undefined

/**
 * Finds the caller's address as far as it can be trusted: the socket's peer, or the forwarded entry as many places
 * from the right as there are trusted hops. The leftmost entry, which the client wrote, is never preferred.
 *
 * @param headers - The request's headers, as steps receive them.
 * @param peer - The socket's peer address, which Node may not know.
 * @param hops - How many proxies in front are believed; 0 believes none.
 * @returns The address, or an empty string when the socket reports none.
 *
 * @example Reading the client behind one proxy
 * ```typescript
 * clientAddress({ 'x-forwarded-for': '198.51.100.1, 203.0.113.5' }, '10.0.0.2', 1) // '203.0.113.5'
 * clientAddress({ 'x-forwarded-for': '198.51.100.1, 203.0.113.5' }, '10.0.0.2', 0) // '10.0.0.2'
 * ```
 */
export function clientAddress(headers: IncomingHttpHeaders, peer: string | undefined, hops: number): string {
  const forwarded = headers['x-forwarded-for']
  const listed = typeof forwarded === 'string' ? forwarded.split(',').map((entry) => entry.trim()) : []
  // how: with no trusted hop the index is one past the end, so nothing the client sent is ever read
  const entry = listed[listed.length - hops] ?? ''
  return entry.length >= 1 && entry.length <= 64 ? entry : (peer ?? '')
}

/**
 * Calls a hop function once and judges what it gave.
 *
 * @param choose - The service's hop function.
 * @param headers - The request's headers, the frozen copy steps receive.
 * @returns The hops, or the thrown or returned value that is no integer from 0 to 16.
 */
function callHops(choose: (headers: Readonly<IncomingHttpHeaders>) => number, headers: IncomingHttpHeaders): ResolvedClient | number {
  let chosen: unknown
  try {
    chosen = choose(headers)
  } catch (error) {
    return { error }
  }
  if (isIntegerBetween(chosen, 0, MOST_HOPS)) {
    return chosen
  }
  try {
    const then: unknown = (chosen as MaybeThenable | null)?.then
    if (typeof then === 'function') {
      // why: a promise a hop function returned is refused, and its rejection would otherwise be unhandled
      then.call(chosen, undefined, ignoreRejection)
    }
  } catch {
    // why: a thenable's getter or its `then` may throw, and the request is refused whatever it does
  }
  return { error: chosen }
}

/**
 * Resolves the trusted hops of one request and the address they give. A number applies as it is; a function is called once,
 * synchronously, with the copy of the headers steps receive, and fails when it throws, returns anything but an integer from 0 to 16,
 * or returns a thenable, whose rejection is then handled.
 *
 * @param hops - The service's `trustedProxyHops`, a number already checked or a function.
 * @param headers - The request's headers, the frozen copy steps receive.
 * @param peer - The socket's peer address, which Node may not know.
 * @returns The address, or the failure of the function, which the listener answers with 500 before any step.
 *
 * @example Believing one hop only for a request that carries the gateway's key, compared in constant time
 * ```typescript
 * const sha256 = (text: string) => createHash('sha256').update(text).digest()
 * // an empty or short key would let a client that sends an empty header choose its address, so it stops the service
 * if (gatewayKey.length < 32) throw new Error('the gateway key must be at least 32 characters')
 * const digest = sha256(gatewayKey)
 * const hops = (headers) => {
 *   const presented = headers['x-gateway-key']
 *   return typeof presented === 'string' && timingSafeEqual(sha256(presented), digest) ? 1 : 2
 * }
 * resolveHops(hops, { 'x-gateway-key': gatewayKey, 'x-forwarded-for': '203.0.113.5' }, '10.0.0.2') // { address: '203.0.113.5' }
 * resolveHops(hops, { 'x-gateway-key': 'guess', 'x-forwarded-for': '198.51.100.1, 203.0.113.5' }, '10.0.0.2') // { address: '198.51.100.1' }
 * resolveHops(() => 17, {}, '10.0.0.2') // { error: 17 }
 * ```
 */
export function resolveHops(hops: TrustedProxyHops, headers: IncomingHttpHeaders, peer: string | undefined): ResolvedClient {
  const chosen = typeof hops === 'function' ? callHops(hops, headers) : hops
  return typeof chosen === 'number' ? { address: clientAddress(headers, peer, chosen) } : chosen
}
