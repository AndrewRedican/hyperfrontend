import type { ServiceEvent, Step } from '@hyperfrontend/server'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'

/**
 * Builds a step that notes the client's address on the request's event, under `client`, for `withClient` to move where a request event
 * carries it. The kernel adds no address to an event, and the service stands at the edge with no gateway in front to note it, so without
 * this step no line says whom a refusal, a spent budget or a publish came from.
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
 * Moves the client's address from the annotations of a request event to the member the event keeps for it, where a line writes it ahead
 * of the annotations. An empty address, which the socket gives where it knows none, is left out. Every other event passes as it is.
 *
 * @param event - An event the service reported.
 * @returns The event, with `client` filled in from its annotations when it is a request's.
 *
 * @example The event of a read
 * ```typescript
 * withClient({ type: 'request', method: 'GET', route: 'tarball', path: null, status: 200, outcome: 'sent', durationMs: 4,
 *   annotations: { client: '203.0.113.7', name: 'demo-clock-shell', version: '0.3.0' } })
 * // => { ..., client: '203.0.113.7', annotations: { name: 'demo-clock-shell', version: '0.3.0' } }
 * ```
 */
export function withClient(event: ServiceEvent): ServiceEvent {
  if (event.type !== 'request') return event
  const { client, ...annotations } = event.annotations
  return freeze({
    ...event,
    ...(typeof client === 'string' && client !== '' ? { client } : {}),
    annotations: freeze(annotations),
  })
}
