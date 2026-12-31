/**
 * Addresses the local preview relays a request to, at an origin written in the repository and never taken from the request.
 *
 * @module lib/site-preview/relay-address
 */
import { createURL, createURLSearchParams } from '@hyperfrontend/immutable-api-utils/built-in-copy/url'

/** Host names that reach only the machine the preview runs on. */
const LOOPBACK_HOSTS = ['127.0.0.1', 'localhost', '[::1]']

/**
 * Write the address a request's path names at an origin, each part of the path encoded again.
 *
 * Nothing the request brought reaches the address as it came: a segment or a query value is decoded and encoded on its way in, so
 * none can carry a `/`, an `@` or a `:` that would be read as part of the host. What lands anywhere but the origin is refused all the same.
 *
 * @param origin - The origin relayed, without a trailing slash
 * @param requestPath - The path and query asked for
 * @returns The address, or null for a path that is malformed or does not start at the origin's root
 * @example
 * ```ts
 * relayAddress('https://stats.hyperfrontend.dev', '/v1/packages?limit=1') // 'https://stats.hyperfrontend.dev/v1/packages?limit=1'
 * relayAddress('https://stats.hyperfrontend.dev', '//elsewhere.dev/') // null
 * ```
 */
export function relayAddress(origin: string, requestPath: string): string | null {
  const cut = requestPath.indexOf('?')
  try {
    const segments = (cut === -1 ? requestPath : requestPath.slice(0, cut))
      .split('/')
      .map((segment) => encodeURIComponent(decodeURIComponent(segment)))
    // why: a path starts with `/`, so what precedes the first one is empty; an empty segment further in is how a path names a host
    if (segments[0] !== '' || segments.slice(1, -1).includes('')) return null
    const pairs = [...createURLSearchParams(cut === -1 ? '' : requestPath.slice(cut + 1))].map(
      ([name, value]) => `${encodeURIComponent(name)}=${encodeURIComponent(value)}`
    )
    const address = `${origin}${segments.join('/')}${pairs.length === 0 ? '' : `?${pairs.join('&')}`}`
    return createURL(address).origin === origin ? address : null
  } catch {
    // note: A percent sign that encodes nothing.
    return null
  }
}

/**
 * Whether an origin is served from the machine the preview runs on, over plain HTTP.
 *
 * Only such an origin is sent anything but a read: the services a preview reaches on the network are the deployed ones, and a review
 * never writes to them.
 *
 * @param origin - The origin, without a trailing slash
 * @returns Whether it names a loopback host over `http:`
 * @example
 * ```ts
 * isLoopbackOrigin('http://127.0.0.1:4310') // true
 * isLoopbackOrigin('https://runs.hyperfrontend.dev') // false
 * ```
 */
export function isLoopbackOrigin(origin: string): boolean {
  try {
    const url = createURL(origin)
    return url.protocol === 'http:' && LOOPBACK_HOSTS.includes(url.hostname) && url.origin === origin
  } catch {
    return false
  }
}
