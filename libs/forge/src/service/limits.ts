/* lint-disable workspace/lib-require-jsdoc-example */
import type { Step } from '@hyperfrontend/server'
import type { Identified, MaybeIdentified } from '@hyperfrontend/server/identity'
import type { ForgeRuntime } from './runtime'
import { floor } from '@hyperfrontend/immutable-api-utils/built-in-copy/math'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { credentialKey, identityKey } from '@hyperfrontend/server/identity'
import { addressKey, reportRefusals } from '@hyperfrontend/server/shield'
import { rateLimit } from '@hyperfrontend/server/store'

/** The four rate limits of an instance. */
export interface ForgeLimits {
  /** Every request but the probes and an excluded client's, by address; a refusal reported to the shield. */
  readonly address: Step
  /** An identified caller's requests, by credential; never reported. */
  readonly caller: Step<MaybeIdentified>
  /** Each provider's sign-in route, by address; a refusal reported to the shield. */
  readonly signIn: Step
  /** Tokens made by one person, ten an hour. */
  readonly tokens: Step<Identified>
}

// note: A minute and an hour, the periods the limits are counted over.
const MINUTE_MS = 60000
const HOUR_MS = 3600000

/**
 * Builds the four rate limits over the key-value store, on the instance's clock, refusing while the store cannot be reached. The two keyed
 * by an address report their refusals to the shield as `rate.exceeded`; a caller who proved who it is has a limit, not an offence.
 *
 * @param runtime - The running instance.
 * @returns The four limits, each a step.
 */
export function createLimits(runtime: ForgeRuntime): ForgeLimits {
  const { stores, tenant, values, shield, now } = runtime
  const reported = (limit: Step): Step => (shield === null ? limit : reportRefusals(shield, limit))
  const byAddress = (name: string, limit: number, perMs: number): Step =>
    reported(
      rateLimit(
        {
          name,
          store: stores.keyValue,
          limit,
          perMs,
          whenUnavailable: 'refuse',
          subject: (_request, { client }) => ({ tenant, key: addressKey(client.address) }),
        },
        { now }
      )
    )
  return freeze({
    address: byAddress('address', values.limits.FORGE_REQUESTS_PER_MINUTE, MINUTE_MS),
    signIn: byAddress('sign-in', values.session.FORGE_SIGN_INS_PER_HOUR, HOUR_MS),
    caller: rateLimit<MaybeIdentified>(
      {
        name: 'caller',
        store: stores.keyValue,
        limit: values.limits.FORGE_CALLER_REQUESTS_PER_MINUTE,
        burst: floor(values.limits.FORGE_CALLER_REQUESTS_PER_MINUTE / 2),
        perMs: MINUTE_MS,
        whenUnavailable: 'refuse',
        subject: (_request, { principal }) => (principal === null ? null : { tenant, key: credentialKey(principal) }),
      },
      { now }
    ),
    tokens: rateLimit<Identified>(
      {
        name: 'tokens',
        store: stores.keyValue,
        limit: 10,
        perMs: HOUR_MS,
        whenUnavailable: 'refuse',
        subject: (_request, { principal }) => ({ tenant, key: identityKey(principal) }),
      },
      { now }
    ),
  })
}
