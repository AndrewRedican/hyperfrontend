import type { ServiceEvent, Step } from '@hyperfrontend/server'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/**
 * Builds a step that notes the client's address on the request's event, under `client`, for `withClientAndHost` to move where a request
 * event carries it. The kernel adds no address to an event; the gateway is the one place that knows the client of a forwarded request.
 *
 * @returns The step, which always calls the next one.
 *
 * @example Noting the client ahead of the steps that refuse it
 * ```typescript
 * steps: [health(), readiness(), noteClient(), excludedClients(shield), ...]
 * ```
 */
export function noteClient(): Step {
  return (_request, context, next) => {
    context.annotate('client', context.client.address)
    return next()
  }
}

/**
 * Moves the client's address and the host a request was sent to from the annotations of a request event to the members the event keeps for
 * them, where a line writes them ahead of the annotations. `noteClient` notes the address and the host table the host it matched; an empty
 * address, which the socket gives where it knows none, is left out. Every other event passes as it is.
 *
 * @param event - An event the service reported.
 * @returns The event, with `client` and `host` filled in from its annotations when it is a request's.
 *
 * @example A forwarded request's event
 * ```typescript
 * withClientAndHost({ type: 'request', method: 'GET', route: null, path: '/v1/downloads', status: 200, outcome: 'sent', durationMs: 4,
 *   annotations: { client: '203.0.113.7', host: 'stats.example', upstream: 'statistics' } })
 * // => { ..., client: '203.0.113.7', host: 'stats.example', annotations: { upstream: 'statistics' } }
 * ```
 */
export function withClientAndHost(event: ServiceEvent): ServiceEvent {
  if (event.type !== 'request') return event
  const { client, host, ...annotations } = event.annotations
  return freeze({
    ...event,
    ...(typeof client === 'string' && client !== '' ? { client } : {}),
    ...(typeof host === 'string' ? { host } : {}),
    annotations: freeze(annotations),
  })
}
