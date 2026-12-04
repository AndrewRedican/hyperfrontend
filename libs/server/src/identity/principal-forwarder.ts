import type { ServiceClock } from '../service/clock'
import type { IdentityDeps, KeyRing, Principal } from './types'
import { createTypeError } from '@hyperfrontend/immutable-api-utils/built-in-copy/error'
import { floor } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { systemClock } from '../service/clock'
import { canonicalTarget } from '../service/request-target'
import { randomBytes } from './crypto'
import { toBase64Url } from './encoding'
import { forwardedKeys, isForwardedMethod, sharedOptionProblems, writeForwarded } from './forwarded-format'
import { checkOptions, clockProblems, integerProblems } from './options'
import { checkPrincipal } from './principal'

/** The request a gateway is about to send, as far as a forwarded principal is bound to it. */
export interface ForwardedRequest {
  /** The method of the request the gateway is about to send: 1 to 16 upper-case letters. */
  readonly method: string
  /** Its request target as sent: the path, percent-encoded, with its query. */
  readonly target: string
}

/** What a gateway's signer is built from. */
export interface PrincipalForwarderOptions {
  /** The keys shared with the one receiving service. The first signs. */
  readonly keys: KeyRing
  /** The receiving service's name, as that service configures it: `[a-z0-9][a-z0-9.-]{0,62}`. */
  readonly audience: string
  /** How long an assertion is good for, 30000 when omitted. */
  readonly lifetimeMs?: number
}

/** Signs a caller over to one receiving service. */
export interface PrincipalForwarder {
  /**
   * The header's value for one request. Rejects with a `TypeError` for a principal outside the alphabets and bounds of one, a method outside its rule,
   * a target the kernel would refuse, or a value longer than 8192 characters.
   */
  sign(principal: Principal, request: ForwardedRequest): Promise<string>
}

// note: The names of the options, which are all an options object may hold.
const OPTIONS: readonly string[] = freeze(['keys', 'audience', 'lifetimeMs'])

// note: The default and the bounds of an assertion's lifetime, in milliseconds.
const DEFAULT_LIFETIME = 30000
const SHORTEST_LIFETIME = 1000
const LONGEST_LIFETIME = 300000

// note: An assertion's id is 16 random bytes, 22 characters as base64url.
const ID_BYTES = 16

/**
 * Lists what is wrong with the options of a signer, in the order its documentation states them.
 *
 * @param given - The options as given, already known to be an object.
 * @param clock - The clock the signer will read.
 * @returns One line per problem: the ring, the audience, the lifetime, the clock.
 */
function forwarderProblems(given: Readonly<Record<string, unknown>>, clock: ServiceClock): string[] {
  const { keys, audience, lifetimeMs } = given
  return [
    ...sharedOptionProblems(keys, audience),
    ...(lifetimeMs === undefined ? [] : integerProblems('lifetimeMs', lifetimeMs, SHORTEST_LIFETIME, LONGEST_LIFETIME)),
    ...clockProblems(clock),
  ]
}

/**
 * Builds the signer a gateway forwards a verified caller with. Each value is good for one request of one receiving service: it is signed with HMAC-SHA-256
 * under a key derived from the ring's first secret for that service's name, and bound to the method, the canonical path and the query of the request, for a short time.
 * The path and the query are what the kernel's own target reading makes of the target, the same function the receiving listener runs, so the two cannot spell one path two ways.
 * The body of the request is not bound, with or without a store on the receiving side.
 * The key is symmetric and the trust pairwise: one ring per receiving service, held by that service and its gateway, and by nobody else.
 * Whoever can verify can also sign, so a receiving service that is taken over can forge callers towards itself, and towards a neighbour as well when the two share a ring.
 * A gateway strips `Authorization`, `X-Api-Key` and `Cookie` from what it passes on, since the receiver refuses the header beside another credential.
 *
 * @param options - The ring, the receiving service's name and the lifetime of an assertion.
 * @param deps - The clock and the source of random bytes; the system clock and the platform's generator when omitted.
 * @returns The signer. `sign` rejects with a `TypeError` whose message holds nothing of the principal or the target.
 * @throws {TypeError} `Invalid createPrincipalForwarder options:` and one line per problem, a member that is no option among them.
 *
 * @example Passing a verified caller on to a private service
 * ```typescript
 * import { defineEnvironment, required } from '@hyperfrontend/server/environment'
 * import { asKeyRing, createPrincipalForwarder } from '@hyperfrontend/server/identity'
 *
 * const environment = defineEnvironment({ gateway: { REPORTS_RING: required(asKeyRing()) } })
 * const { REPORTS_RING } = environment.load(process.env).gateway
 * const forwarder = createPrincipalForwarder({ keys: REPORTS_RING, audience: 'reports' })
 * const value = await forwarder.sign(context.principal, { method: request.method, target: request.url })
 * // send it as the Forwarded-Principal header of the request to the service named reports, and sign again for a retry
 * ```
 */
export function createPrincipalForwarder(options: PrincipalForwarderOptions, deps?: IdentityDeps): PrincipalForwarder {
  const clock = deps?.clock ?? systemClock
  checkOptions('createPrincipalForwarder', options, OPTIONS, (given) => forwarderProblems(given, clock))
  const draw = deps?.randomBytes ?? randomBytes
  const { audience } = options
  const lifetimeMs = options.lifetimeMs ?? DEFAULT_LIFETIME
  const keyId = options.keys.ids[0] as string
  const keys = forwardedKeys(options.keys, audience)
  return freeze({
    sign: async (principal: Principal, request: ForwardedRequest): Promise<string> => {
      const caller = checkPrincipal(principal)
      if (caller === null) {
        throw createTypeError('sign: the principal is outside the alphabets and bounds of a principal.')
      }
      // why: a value that is no object reads as a request without a method, so it fails as a refused method and not as a platform error
      const { method, target } = (typeof request === 'object' && request !== null ? request : {}) as Partial<ForwardedRequest>
      if (!isForwardedMethod(method)) {
        throw createTypeError('sign: the method must be 1 to 16 upper-case letters.')
      }
      const canonical = typeof target === 'string' ? canonicalTarget(target) : null
      if (canonical === null) {
        throw createTypeError('sign: the target must be a request target the kernel accepts.')
      }
      const key = keys(keyId)
      if (key === null) {
        throw createTypeError('sign: the key ring holds no secret under its first id.')
      }
      const issuedAt = floor(clock.now())
      return writeForwarded(keyId, await key, {
        audience,
        id: toBase64Url(draw(ID_BYTES)),
        issuedAt,
        expiresAt: issuedAt + lifetimeMs,
        method,
        path: canonical.path,
        query: canonical.query,
        principal: caller,
      })
    },
  })
}
