import type { Secret } from '@hyperfrontend/server/environment'
import type { Upstream } from '@hyperfrontend/server/forward'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/** The header the gateway sends its key under, on every request it forwards: the services behind it read the same name to know a request came through it. */
export const GATEWAY_KEY_HEADER = 'x-gateway-key'

/** The hosts an upstream may be reached at over plain `http`, besides loopback: every name of the platform's private network. */
export const PLAIN_HTTP_HOSTS: readonly string[] = freeze(['.railway.internal'])

/** The services behind the gateway, by the name each request event gives the one it was forwarded to. */
export type UpstreamName = 'run-state' | 'statistics' | 'feedback'

/** Where one upstream is reached, and the key it knows the gateway by. */
export interface UpstreamAddress {
  /** The upstream's origin: `https`, or plain `http` on loopback or the private network. */
  readonly origin: string
  /** The key sent to it under the gateway's header, or `null` to send none. */
  readonly key: Secret | null
}

// note: The largest request body any service behind it takes, a run's graph or a size report of 8 MiB, and the minute the kernel gives a request by default, which each service keeps.
const MAX_BODY_BYTES = 8388608
const REQUEST_MS = 60000

// why: a kernel service says `Keep-Alive: timeout=5` and the forwarder keeps an idle connection a second less than any such hint, so about 4 s at most; 3 s stays under that while a connection is still reused between requests a moment apart, which measured 2 ms on the private network against 5 ms for a fresh one
const IDLE_CLOSE_MS = 3000

/**
 * Describes one upstream as the forward step takes it: its address, the bounds the services share, and the gateway's key under its own
 * header when one is set.
 *
 * @param name - The service, as each request event names it.
 * @param address - Its origin and the key it knows the gateway by.
 * @returns The upstream, for `forward`.
 *
 * @example The run-state service on the private network, before its key is set
 * ```typescript
 * upstreamOf('run-state', { origin: 'http://run-state.railway.internal:8080', key: null })
 * // => { origin: 'http://run-state.railway.internal:8080', name: 'run-state', plainHttpHosts: ['.railway.internal'], maxBodyBytes: 8388608, ... }
 * ```
 */
export function upstreamOf(name: UpstreamName, address: UpstreamAddress): Upstream {
  return {
    origin: address.origin,
    name,
    plainHttpHosts: PLAIN_HTTP_HOSTS,
    maxBodyBytes: MAX_BODY_BYTES,
    answerTimeoutMs: REQUEST_MS,
    requestTimeoutMs: REQUEST_MS,
    idleCloseMs: IDLE_CLOSE_MS,
    ...(address.key === null ? {} : { key: address.key, keyHeader: GATEWAY_KEY_HEADER }),
  }
}
