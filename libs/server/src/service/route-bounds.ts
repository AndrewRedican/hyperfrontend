import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { symbolFor } from '@hyperfrontend/immutable-api-utils/built-in-copy/symbol'
import { LONGEST_TIMER_MS } from './clock'
import { isIntegerBetween } from './option-checks'

/** The bounds a route may set in place of the service's, each in milliseconds; a member that is absent leaves the service's bound in force. */
export interface RouteBounds {
  /** The time allowed to receive the whole request once its head has arrived. */
  readonly requestTimeoutMs?: number
  /** How long the listener may wait on the client for the next byte of a body it is reading. */
  readonly readIdleTimeoutMs?: number
  /** How long a stream body may give no byte while nothing else is waited on. */
  readonly streamIdleTimeoutMs?: number
}

/** The name of one bound a route may set. */
export type RouteBoundName = keyof RouteBounds

/** What receives a route's bounds on the context: one argument, nothing returned, never a throw. */
export type RouteBoundsReceiver = (bounds: unknown) => void

/**
 * The symbol under which the listener puts, on each context, the receiver a router hands a route's bounds to. It is
 * registered, so a router and a listener of two copies of this package in one process meet on the same member.
 */
export const ROUTE_BOUNDS: symbol = /*#__PURE__*/ symbolFor('@hyperfrontend/server/route-bounds')

/** The bounds a route may set, in the order a router lists their problems. */
export const ROUTE_BOUND_NAMES: readonly RouteBoundName[] = /*#__PURE__*/ freeze([
  'requestTimeoutMs',
  'readIdleTimeoutMs',
  'streamIdleTimeoutMs',
] as const)

/**
 * Hands a route's bounds to the exchange behind a context, through the receiver the listener put on it under the registered symbol.
 * A context without a receiver, as one a spec builds by hand or one of an earlier copy's listener, bounds nothing.
 *
 * @param context - The context the router was given.
 * @param bounds - The bounds the route sets; only those set are sent.
 *
 * @example Sending a long upload's ceiling at dispatch
 * ```typescript
 * sendRouteBounds(context, { requestTimeoutMs: 900000, readIdleTimeoutMs: 30000 })
 * // the exchange now cuts this request at 900 seconds, or after 30 seconds of a silent upload
 * ```
 */
export function sendRouteBounds(context: object, bounds: RouteBounds): void {
  try {
    const receiver: unknown = (context as Record<symbol, unknown>)[ROUTE_BOUNDS]
    if (typeof receiver !== 'function') {
      return
    }
    const sent: Record<string, number> = {}
    for (const name of ROUTE_BOUND_NAMES) {
      const value = bounds[name]
      if (value !== undefined) {
        sent[name] = value
      }
    }
    receiver(freeze(sent))
  } catch {
    // why: a context is a step's to build, and a getter that throws on it must not fail the dispatch it rides on
  }
}

/**
 * Reads what a router sent to the receiver: each known bound apart, a value that is no integer from 1 to 2147483647 ignored,
 * and every other member ignored, so a later copy may send a bound this one does not know.
 *
 * @param value - The receiver's argument, from a router of any copy.
 * @returns The bounds that are valid, frozen; none for an argument that is no object or whose read throws.
 *
 * @example Reading a sender's argument
 * ```typescript
 * readRouteBounds({ requestTimeoutMs: 900000, streamIdleTimeoutMs: 0, responseTimeoutMs: 5000 })
 * // => { requestTimeoutMs: 900000 }
 * readRouteBounds('900000') // => {}
 * ```
 */
export function readRouteBounds(value: unknown): RouteBounds {
  if (typeof value !== 'object' || value === null) {
    return freeze({})
  }
  try {
    const read: Record<string, number> = {}
    for (const name of ROUTE_BOUND_NAMES) {
      const bound: unknown = (value as Record<string, unknown>)[name]
      if (isIntegerBetween(bound, 1, LONGEST_TIMER_MS)) {
        read[name] = bound
      }
    }
    return freeze(read)
  } catch {
    // why: the argument may come from another copy's code, and a getter that throws leaves the exchange under the bounds it has
    return freeze({})
  }
}
