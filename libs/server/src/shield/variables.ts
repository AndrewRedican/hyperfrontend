import type { Variable } from '../environment/contract'
import type { Reader, Secret } from '../environment/readers'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { optional } from '../environment/contract'
import { asOrigin } from '../environment/readers'
import { isShieldKey } from './key'

/** The variables a service reads to reach its central shield. */
export type ShieldVariables = {
  /** The central shield's origin, `http://shield.railway.internal:8080`, or `null` to keep the exclusions in the process. */
  readonly SHIELD_ORIGIN: Variable<string | null>
  /** The service's key at the central shield, or `null`. */
  readonly SHIELD_KEY: Variable<Secret | null>
}

/**
 * Reads a service's key at its shield: 32 to 256 characters, as a connection takes it. The key is optional, with the origin, and the kernel refuses a secret with a
 * fallback, so this reader is declared no secret and keeps the text behind `reveal`, as a secret is.
 *
 * @returns A frozen reader that yields the key.
 */
function asShieldKey(): Reader<Secret> {
  return freeze({
    expected: 'a key of 32 to 256 characters',
    secret: false,
    read: (raw: string): Secret | undefined => (isShieldKey(raw) ? freeze({ reveal: () => raw }) : undefined),
  })
}

/**
 * Declares the variables a service reads to reach its central shield, as one group of its environment. Both are optional: without them the
 * service keeps its exclusions in the process, as it does in development and under its specs. Hand both to `openShield`.
 *
 * @returns The group: `SHIELD_ORIGIN` and `SHIELD_KEY`.
 *
 * @example A service's environment with the shield's group
 * ```typescript
 * const environment = defineEnvironment({ http: { PORT: optional(asPort(), 8080) }, shield: shieldVariables() })
 * const values = environment.load(process.env)
 * openShield({ service: 'statistics', origin: values.shield.SHIELD_ORIGIN, key: values.shield.SHIELD_KEY?.reveal() ?? null })
 * ```
 */
export function shieldVariables(): ShieldVariables {
  return {
    // why: a shield is reached over the platform's private network, which speaks plain http
    SHIELD_ORIGIN: optional<string | null>(asOrigin({ allowHttp: true }), null),
    SHIELD_KEY: optional<Secret | null>(asShieldKey(), null),
  }
}
