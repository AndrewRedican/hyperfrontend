import type { Step } from '@hyperfrontend/server'
import type { Secret } from '@hyperfrontend/server/environment'
import { createHash, timingSafeEqual } from 'node:crypto'
import { httpError } from '@hyperfrontend/server'

/**
 * The header the gateway sends its key under. A service imports nothing of another, so this is the gateway's own name written again, and a
 * spec holds it to that name.
 */
export const GATEWAY_KEY_HEADER = 'x-gateway-key'

/**
 * How many forwarded entries of a request the service believes: the gateway writes exactly one, the client it derived, and reaches the
 * service over the private network with no proxy between.
 */
export const GATEWAY_HOPS = 1

/**
 * Digests a text with SHA-256, so that two texts of any lengths compare as 32 bytes each.
 *
 * @param text - What is digested, a key or a guess at one.
 * @returns Its digest.
 */
const sha256 = (text: string): Buffer => createHash('sha256').update(text).digest()

/**
 * Builds the step that lets through the gateway's requests and no other. A request that presents the key under the gateway's header goes
 * on; one without the header, or with another key, is answered 403 and the line of its request carries `refused=gateway-only`. The
 * key is compared by digest in constant time, so that the comparison tells neither where a guess differs nor how long the key is. The step
 * stands after the probes, which the platform asks without a key, and before everything else, so that nothing the service holds is read or
 * counted for a caller that came round the gateway.
 *
 * @param key - The key the gateway is known by.
 * @returns The step.
 *
 * @example After the probes, ahead of every other step
 * ```typescript
 * steps: [health(), readiness({ checks }), gatewayOnly(gatewayKey), excludedClients(shield), router(routes)]
 * ```
 */
export function gatewayOnly(key: Secret): Step {
  const expected = sha256(key.reveal())
  return (request, context, next) => {
    const presented = request.headers[GATEWAY_KEY_HEADER]
    if (typeof presented === 'string' && timingSafeEqual(sha256(presented), expected)) return next()
    context.annotate('refused', 'gateway-only')
    throw httpError(403, 'gateway-only')
  }
}
