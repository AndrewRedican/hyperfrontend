import type { Step, TrustedProxyHops } from '@hyperfrontend/server'
import type { Secret } from '@hyperfrontend/server/environment'
import { createHash, timingSafeEqual } from 'node:crypto'
import { httpError } from '@hyperfrontend/server'

/**
 * The header the gateway sends its key under. A service imports nothing of another, so this is the gateway's own name written again, and a
 * spec holds it to that name.
 */
export const GATEWAY_KEY_HEADER = 'x-gateway-key'

/**
 * Digests a text with SHA-256, so that two texts of any lengths compare as 32 bytes each.
 *
 * @param text - What is digested, a key or a guess at one.
 * @returns Its digest.
 */
const sha256 = (text: string): Buffer => createHash('sha256').update(text).digest()

/**
 * Builds the check of the gateway's key: by digest and in constant time, so that the comparison tells neither where a guess differs nor how
 * long the key is.
 *
 * @param key - The key the gateway is known by.
 * @returns A function that tells whether a header's value is the key.
 */
function keyCheck(key: Secret): (presented: string | string[] | undefined) => boolean {
  const expected = sha256(key.reveal())
  return (presented) => typeof presented === 'string' && timingSafeEqual(sha256(presented), expected)
}

/**
 * Builds the number of forwarded entries the service believes: the one the gateway writes, the client it derived, for a request that carries
 * the gateway's key, and none for any other. A request from the operator's command, on the machine itself, is therefore read as its socket's
 * peer whatever forwarding header it carries, and a request through the gateway as the client the gateway saw.
 *
 * @param key - The key the gateway is known by.
 * @returns The function the listener asks once per request.
 *
 * @example
 * ```typescript
 * startService({ port, trustedProxyHops: gatewayHops(gatewayKey), steps })
 * ```
 */
export function gatewayHops(key: Secret): TrustedProxyHops {
  const isKey = keyCheck(key)
  return (headers) => (isKey(headers[GATEWAY_KEY_HEADER]) ? 1 : 0)
}

/**
 * Builds the step that lets through the gateway's requests and no other. A request that presents the key under the gateway's header goes
 * on; one without the header, or with another key, is answered 403 and the line of its request carries `refused=gateway-only`. The step
 * stands after the probes and the operator's routes, which are asked without the key, and before everything else, so that nothing the service
 * holds is counted or written for a caller that came round the gateway.
 *
 * @param key - The key the gateway is known by.
 * @returns The step.
 *
 * @example After the probes and the operator's door, ahead of every public step
 * ```typescript
 * steps: [health(), readiness({ checks }), router(operator), gatewayOnly(gatewayKey), excludedClients(shield), router(routes)]
 * ```
 */
export function gatewayOnly(key: Secret): Step {
  const isKey = keyCheck(key)
  return (request, context, next) => {
    if (isKey(request.headers[GATEWAY_KEY_HEADER])) return next()
    context.annotate('refused', 'gateway-only')
    throw httpError(403, 'gateway-only')
  }
}
