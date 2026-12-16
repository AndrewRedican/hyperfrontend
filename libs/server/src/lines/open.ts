import type { Secret } from '../environment/readers'
import type { LineShippingDeps, LineSink } from './ship'
import { shipLines } from './ship'

/** The values of the two variables `lineVariables` declares. */
export interface LineValues {
  /** The store's origin, or `null` for none. */
  readonly LOGS_ORIGIN: string | null
  /** The service's key at the store as the environment reads it, revealed only to send it, or `null` for none. */
  readonly LOGS_KEY: Secret | null
}

/**
 * Opens the sink a service's lines go to: a shipper when both the origin and the key are set, nothing otherwise. It is what the `lines` member
 * of a service's definition returns.
 *
 * @param values - The group `lineVariables` declared, as the environment loaded it.
 * @param deps - The report of the shipper's own faults, the transport, the clock and the bounds; the defaults when omitted, and then a key the store refuses is told nobody.
 * @returns The sink, or `null` when either value is missing.
 *
 * @example A service whose lines are shipped wherever the deployment sets both variables
 * ```typescript
 * import { defineService, health, startService } from '@hyperfrontend/server'
 * import { defineEnvironment } from '@hyperfrontend/server/environment'
 * import { lineVariables, openLines } from '@hyperfrontend/server/lines'
 *
 * export const service = defineService({
 *   environment: defineEnvironment({ logs: lineVariables() }),
 *   lines: (values, context) => openLines(values.logs, { report: context.report }),
 *   start: (values, context) => startService({ port: 8080, steps: [health()] }, { report: context.report }),
 * })
 * ```
 */
export function openLines(values: LineValues, deps?: LineShippingDeps): LineSink | null {
  const { LOGS_ORIGIN: origin, LOGS_KEY: key } = values
  return origin === null || key === null ? null : shipLines({ ...deps, origin, key: key.reveal() })
}
