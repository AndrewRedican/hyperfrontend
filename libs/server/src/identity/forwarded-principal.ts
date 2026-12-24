import type { ClockDeps, ServiceClock } from '../service/clock'
import type { BaseContext, ServiceRequest } from '../service/contract'
import type { Authenticator, IdentityStore, KeyRing, Reading } from './types'
import { floor } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { systemClock } from '../service/clock'
import { httpError } from '../service/http-error'
import { checkOptions, integerProblems } from '../service/option-checks'
import { forwardedKeys, readForwarded, sharedOptionProblems } from './forwarded-format'
import { clockProblems, isName } from './options'

/** What a service that receives forwarded principals is told. */
export interface ForwardedPrincipalOptions {
  /** The keys shared with the gateway, and with nobody else: never the ring this service or the gateway seals its own sessions under. Any of them verifies. */
  readonly keys: KeyRing
  /** This service's name: `[a-z0-9][a-z0-9.-]{0,62}`. */
  readonly audience: string
  /** Tolerance between the gateway's clock and this one, 10000 when omitted. */
  readonly clockSkewMs?: number
  /** The longest lifetime accepted, 300000 when omitted. */
  readonly maxLifetimeMs?: number
  /** Makes an assertion single use. */
  readonly store?: IdentityStore
  /** The prefix of every key written to the store: `[a-z][a-z0-9-]{0,31}`, `identity` when omitted. */
  readonly storePrefix?: string
}

// note: The names of the options, which are all an options object may hold.
const OPTIONS: readonly string[] = /*#__PURE__*/ freeze(['keys', 'audience', 'clockSkewMs', 'maxLifetimeMs', 'store', 'storePrefix'])

// note: The defaults and the bounds of the two numbers, in milliseconds.
const DEFAULT_CLOCK_SKEW = 10000
const LONGEST_CLOCK_SKEW = 60000
const DEFAULT_MAX_LIFETIME = 300000
const SHORTEST_MAX_LIFETIME = 1000
const LONGEST_MAX_LIFETIME = 300000

// note: What a store key starts with when no prefix is given, and how long an entry outlives the assertion it marks as spent.
const DEFAULT_PREFIX = 'identity'
const SPENT_MARGIN = 60000

// note: The three functions a store must have, in the order their problems are listed.
const STORE_FUNCTIONS: readonly string[] = /*#__PURE__*/ freeze(['get', 'set', 'compareAndSet'])

/**
 * Builds a refusal. Every refusal of a forwarded principal is a wrong credential.
 *
 * @param code - The failure code.
 * @returns The frozen reading, with status 401.
 */
function refused(code: string): Reading {
  return freeze({ outcome: 'refused', status: 401, code })
}

/**
 * Lists what is wrong with a store that was given.
 *
 * @param store - What the `store` option was given as.
 * @returns One line per function the value lacks.
 */
function storeProblems(store: unknown): string[] {
  const given = (typeof store === 'object' && store !== null ? store : {}) as Record<string, unknown>
  return STORE_FUNCTIONS.filter((name) => typeof given[name] !== 'function').map((name) => `"store.${name}" must be a function.`)
}

/**
 * Lists what is wrong with the options of the authenticator, in the order its documentation states them.
 *
 * @param given - The options as given, already known to be an object.
 * @param clock - The clock the authenticator will read.
 * @returns One line per problem: the ring, the audience, the two numbers, the store, its prefix, the clock.
 */
function forwardedProblems(given: Readonly<Record<string, unknown>>, clock: ServiceClock): string[] {
  const { keys, audience, clockSkewMs, maxLifetimeMs, store, storePrefix } = given
  return [
    ...sharedOptionProblems(keys, audience),
    ...(clockSkewMs === undefined ? [] : integerProblems('clockSkewMs', clockSkewMs, 0, LONGEST_CLOCK_SKEW)),
    ...(maxLifetimeMs === undefined ? [] : integerProblems('maxLifetimeMs', maxLifetimeMs, SHORTEST_MAX_LIFETIME, LONGEST_MAX_LIFETIME)),
    ...(store === undefined ? [] : storeProblems(store)),
    ...(storePrefix === undefined || isName(storePrefix)
      ? []
      : ['"storePrefix" must be a lower-case letter, then at most 31 lower-case letters, digits or hyphens.']),
    ...clockProblems(clock),
  ]
}

/**
 * Builds the authenticator for a caller a gateway verified and passed on in the `Forwarded-Principal` header. It is explicit and its name is `forwarded`.
 * The header is believed for everything it says (issuer, subject, tenant, roles, and the credential's kind, id and scopes) when a key of the ring signed it for this service's name
 * and for this request's method, path and query, within its short lifetime; the one thing added is `via`, the id of the key that signed.
 * It is accepted only alone: beside an `X-Api-Key` header it is refused, and an `Authorization` header beside it is the identity step's to refuse.
 * Without a store an assertion can be presented again for the same request until it expires; with one it is good once, and a gateway that retries signs again.
 * A store that cannot be reached is reported as `identity-store-failed` and is a 503, never a refusal and never a pass.
 *
 * @param options - The ring shared with the gateway, this service's name, the tolerances, and the store that makes an assertion single use.
 * @param deps - The clock; the system clock when omitted.
 * @returns The frozen authenticator. Every refusal is a 401.
 * @throws {TypeError} `Invalid forwardedPrincipal options:` and one line per problem, a member that is no option among them.
 *
 * @example Believing a gateway, and nobody else, about who is calling
 * ```typescript
 * import { defineEnvironment, required } from '@hyperfrontend/server/environment'
 * import { asKeyRing, forwardedPrincipal } from '@hyperfrontend/server/identity'
 *
 * const environment = defineEnvironment({ gateway: { GATEWAY_RING: required(asKeyRing()) } })
 * const { GATEWAY_RING } = environment.load(process.env).gateway
 * const gateway = forwardedPrincipal({ keys: GATEWAY_RING, audience: 'reports' })
 * // a request the gateway signed is its caller, with credential.via naming the ring key; the same header on another path is a 401
 * ```
 */
export function forwardedPrincipal(options: ForwardedPrincipalOptions, deps?: ClockDeps): Authenticator {
  const clock = deps?.clock ?? systemClock
  checkOptions('forwardedPrincipal', options, OPTIONS, (given) => forwardedProblems(given, clock))
  const { audience, store } = options
  const clockSkewMs = options.clockSkewMs ?? DEFAULT_CLOCK_SKEW
  const maxLifetimeMs = options.maxLifetimeMs ?? DEFAULT_MAX_LIFETIME
  const prefix = options.storePrefix ?? DEFAULT_PREFIX
  const keys = forwardedKeys(options.keys, audience)
  /**
   * Marks an assertion as spent, for as long as it could still be presented.
   *
   * @param held - The store.
   * @param id - The assertion's id.
   * @param ttlMs - How long the mark is kept.
   * @param context - The context a store failure is reported through.
   * @returns `true` when this presentation is the first.
   */
  const spend = async (held: IdentityStore, id: string, ttlMs: number, context: BaseContext): Promise<boolean> => {
    try {
      return (await held.compareAndSet(`${prefix}:fwd:${id}`, null, '1', { ttlMs })) === true
    } catch (error) {
      context.report('identity-store-failed', error)
      throw httpError(503, 'identity-unavailable')
    }
  }
  return freeze({
    name: 'forwarded',
    ambient: false,
    authorization: false,
    claims: (request: ServiceRequest) => request.headers['forwarded-principal'] !== undefined,
    read: async (request: ServiceRequest, context: BaseContext): Promise<Reading> => {
      if (request.headers['x-api-key'] !== undefined) {
        return refused('credential-ambiguous')
      }
      // why: a whole number of milliseconds, so the lifetime handed to a store is one too, whatever the clock's resolution
      const now = floor(clock.now())
      const reading = await readForwarded(request.headers['forwarded-principal'], keys, {
        audience,
        now,
        clockSkewMs,
        maxLifetimeMs,
        request,
      })
      if (reading.ok === false) {
        return refused(reading.code)
      }
      if (store !== undefined && !(await spend(store, reading.id, reading.expiresAt - now + clockSkewMs + SPENT_MARGIN, context))) {
        return refused('forwarded-replayed')
      }
      return freeze({ outcome: 'identified', principal: reading.principal })
    },
  })
}
