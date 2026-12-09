import type { Secret } from '../environment/readers'
import type { ShieldConnectionDeps } from './connect'
import type { ExclusionReason } from './reasons'
import type { Shield } from './shield'
import { connectShield } from './connect'
import { defineReasons } from './reasons'
import { localShield } from './shield'

/** What a service's shield is opened from: its name, and the central shield's origin and the service's key when it has one. */
export interface OpenShieldOptions {
  /** The name the service reports offences under. */
  readonly service: string
  /** The central shield's origin, or `null` for none. */
  readonly origin: string | null
  /** The service's key at the central shield as the environment reads it, revealed only to send it, or `null` for none. */
  readonly key: Secret | null
  /** Reasons of the service's own; none when omitted. */
  readonly reasons?: readonly ExclusionReason[]
}

/**
 * Opens a service's shield: connected to the central shield when both its origin and the service's key are given, kept in the process
 * otherwise, so a service runs the same steps deployed, in development and under its specs.
 *
 * @param options - The service's name, and the origin and key of the central shield or `null`.
 * @param deps - The transport, the clock and the report sink of a connection.
 * @returns A connected shield, or one that keeps its exclusions in the process.
 *
 * @example Opening from a service's environment
 * ```typescript
 * const shield = openShield(
 *   { service: 'statistics', origin: values.shield.SHIELD_ORIGIN, key: values.shield.SHIELD_KEY },
 *   { report: context.report }
 * )
 * ```
 */
export function openShield(options: OpenShieldOptions, deps?: ShieldConnectionDeps): Shield {
  const { service, origin, key, reasons } = options
  return origin !== null && key !== null
    ? connectShield({ origin, key: key.reveal(), service, ...(reasons === undefined ? {} : { reasons }) }, deps)
    : localShield({ service, catalog: defineReasons(reasons) })
}
