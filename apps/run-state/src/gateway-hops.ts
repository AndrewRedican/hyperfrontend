import type { TrustedProxyHops } from '@hyperfrontend/server'
import type { Secret } from '@hyperfrontend/server/environment'
import { createHash, timingSafeEqual } from 'node:crypto'

/**
 * The header the gateway sends its key under. A service imports nothing of another, so this is the gateway's own name written again, and a
 * spec holds it to that name.
 */
export const GATEWAY_KEY_HEADER = 'x-gateway-key'

// note: The gateway writes exactly one forwarded entry, the client it derived, and reaches the service over the private network with no proxy between.
const GATEWAY_HOPS = 1

/**
 * Digests a text with SHA-256, so that two texts of any lengths compare as 32 bytes each.
 *
 * @param text - What is digested, a key or a guess at one.
 * @returns Its digest.
 */
const sha256 = (text: string): Buffer => createHash('sha256').update(text).digest()

/**
 * Chooses how many forwarded entries of a request the service believes. Without the gateway's key, the platform's count, for every
 * request. With it, one entry for a request that presents the key under the gateway's header, compared by digest in constant time, so that
 * the comparison tells neither where a guess differs nor how long the key is; and the platform's count for any other request, one without
 * the header or with another key, which is served as it was before the gateway and never refused for it.
 *
 * @param key - The key the gateway is known by, or null where it is not set.
 * @param edgeHops - How many proxies stand in front of the service at the platform's edge.
 * @returns The service's trusted hops: the count itself without a key, a choice per request with one.
 *
 * @example Believing the gateway's one entry, and the edge's two for anyone else
 * ```typescript
 * const hops = trustedHops(gatewayKey, 2)
 * typeof hops === 'function' && hops({ 'x-gateway-key': gatewayKey.reveal() }) // => 1
 * typeof hops === 'function' && hops({}) // => 2
 * trustedHops(null, 2) // => 2
 * ```
 */
export function trustedHops(key: Secret | null, edgeHops: number): TrustedProxyHops {
  if (key === null) return edgeHops
  const expected = sha256(key.reveal())
  return (headers) => {
    const presented = headers[GATEWAY_KEY_HEADER]
    return typeof presented === 'string' && timingSafeEqual(sha256(presented), expected) ? GATEWAY_HOPS : edgeHops
  }
}
