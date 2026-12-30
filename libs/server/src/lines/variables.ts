import type { Variable } from '../environment/contract'
import type { Reader, Secret } from '../environment/readers'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { optional } from '../environment/contract'
import { asOrigin } from '../environment/readers'
import { isLinesKey } from './key'

/** The variables a service reads to reach its store of lines. */
export type LineVariables = {
  /** The store's origin, `http://logs.svc.internal:8080`, or `null` to ship nothing. */
  readonly LOGS_ORIGIN: Variable<string | null>
  /** The service's key at the store, or `null`. */
  readonly LOGS_KEY: Variable<Secret | null>
}

/**
 * Reads a writer's key: 32 to 256 characters of base64 or base64url. The key is optional, with the origin, and the environment declaration refuses a secret with a
 * fallback, so this reader is declared no secret and keeps the text behind `reveal`, as a secret is.
 *
 * @returns A frozen reader that yields the key.
 */
function asLinesKey(): Reader<Secret> {
  return freeze({
    expected: 'a key of 32 to 256 characters of A-Z, a-z, 0-9 and "+/=_-"',
    secret: false,
    read: (raw: string): Secret | undefined => (isLinesKey(raw) ? freeze({ reveal: () => raw }) : undefined),
  })
}

/**
 * Declares the variables a service reads to reach its store of lines, as one group of its environment. Both are optional, and an empty one reads as
 * unset: without both the service writes to standard output alone, as it does in development and under its specs. Hand the group to `openLines`.
 *
 * @returns The group: `LOGS_ORIGIN` and `LOGS_KEY`.
 *
 * @example A service's environment with the group
 * ```typescript
 * const environment = defineEnvironment({ http: { PORT: optional(asPort(), 8080) }, logs: lineVariables() })
 * const lines = openLines(environment.load(process.env).logs)
 * ```
 */
export function lineVariables(): LineVariables {
  return {
    // why: the store is reached over the platform's private network, which speaks plain http
    LOGS_ORIGIN: optional<string | null>(asOrigin({ allowHttp: true }), null),
    LOGS_KEY: optional<Secret | null>(asLinesKey(), null),
  }
}
