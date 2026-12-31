import type { Reader, Secret, Variable } from '@hyperfrontend/server/environment'
import type { LineVariables } from '@hyperfrontend/server/lines'
import type { ShieldVariables } from '@hyperfrontend/server/shield'
import type { FeedbackSettings } from './settings'
import { isAbsolute } from 'node:path'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { asCorsOrigin, asList, asPort, asSecret, asText, optional, required } from '@hyperfrontend/server/environment'
import { lineVariables } from '@hyperfrontend/server/lines'
import { shieldVariables } from '@hyperfrontend/server/shield'

// note: The key the gateway is known by, as the gateway reads its own copy: 32 to 512 visible ASCII characters.
const GATEWAY_KEY = /^[!-~]{32,512}$/

/** Where the service listens, and the gateway it listens behind. */
export type HttpVariables = {
  /** The port it listens on. */
  readonly PORT: Variable<number>
  /** The interface it listens on: every IPv6 and IPv4 interface by default. */
  readonly HOST: Variable<string>
  /** The key the gateway in front of the service sends: a submission without it is refused. */
  readonly FEEDBACK_GATEWAY_KEY: Variable<Secret>
}

/** Which sites may submit from a browser. */
export type SiteVariables = {
  /** The origins, comma-separated, each an origin or a pattern with one `*` in the first label of its host. */
  readonly FEEDBACK_ALLOWED_ORIGINS: Variable<readonly string[]>
}

/** Where the service keeps its data. */
export type DataVariables = {
  /** The directory of the store, an absolute path. */
  readonly FEEDBACK_DATA_DIR: Variable<string>
}

/** The variables the service reads, by group. */
export type FeedbackEnvironment = {
  /** Where it listens. */
  readonly http: HttpVariables
  /** Who may submit from a browser. */
  readonly site: SiteVariables
  /** Where it keeps its data. */
  readonly data: DataVariables
  /** The operator's key, under the variable the settings name, or null while it is not set. */
  readonly operator: Readonly<Record<string, Variable<Secret | null>>>
  /** Where its central shield is, and its key there. */
  readonly shield: ShieldVariables
  /** Where its lines are kept beside its standard output, and its key there. */
  readonly logs: LineVariables
}

/**
 * Reads the directory the service keeps its data in: an absolute path. A built service may not write beside its own files, so the directory
 * is a volume the deployment mounts.
 *
 * @returns A frozen reader that yields the path as it is written.
 *
 * @example Reading where the volume is mounted
 * ```typescript
 * asDirectory().read('/data') // => '/data'
 * asDirectory().read('data') // => undefined
 * ```
 */
export function asDirectory(): Reader<string> {
  return freeze({
    expected: 'the absolute path of a directory',
    secret: false,
    read: (raw: string): string | undefined => (isAbsolute(raw) ? raw : undefined),
  })
}

/**
 * Reads the key the gateway in front of the service is known by: 32 to 512 visible characters, as the gateway reads its copy.
 *
 * @returns A frozen reader that yields the key.
 *
 * @example Reading a key long enough, and one with a space
 * ```typescript
 * asGatewayKey().read('a-gateway-key-of-at-least-32-characters')?.reveal() // => 'a-gateway-key-of-at-least-32-characters'
 * asGatewayKey().read('a gateway key of at least 32 characters') // => undefined
 * ```
 */
export function asGatewayKey(): Reader<Secret> {
  const secret = asSecret({ minLength: 32 })
  return freeze({
    expected: 'a key of 32 to 512 visible characters',
    secret: true,
    read: (raw: string): Secret | undefined => (GATEWAY_KEY.test(raw) ? secret.read(raw) : undefined),
  })
}

/**
 * Reads the operator's key: at least 32 characters. The key is optional, so that the service boots and takes submissions before it is set,
 * and the kernel refuses a secret with a fallback: this reader is declared no secret and keeps the text out of reach instead, behind
 * `reveal`, as a secret is.
 *
 * @returns A frozen reader that yields the key.
 *
 * @example
 * ```typescript
 * asOperatorKey().read('k'.repeat(32))?.reveal() // => 'kkkk...'
 * asOperatorKey().read('short') // => undefined
 * ```
 */
export function asOperatorKey(): Reader<Secret> {
  const secret = asSecret({ minLength: 32 })
  return freeze({ expected: secret.expected, secret: false, read: (raw: string): Secret | undefined => secret.read(raw) })
}

/**
 * Declares the variables the service reads, by group: where it listens and the key the gateway is known by, which sites may submit from a
 * browser, where it keeps its data and how many copies, the operator's key, and the shield and the log store it reports to.
 *
 * @param settings - The structural settings, which name the operator's variable.
 * @returns The declaration, for the kernel's environment.
 *
 * @example Declaring the environment of the deployed settings
 * ```typescript
 * import { defineEnvironment } from '@hyperfrontend/server/environment'
 * import config from '../service.config'
 *
 * defineEnvironment(environmentShape(config.immutable)).variables.map(({ name }) => name)
 * // => ['PORT', 'HOST', 'FEEDBACK_GATEWAY_KEY', 'FEEDBACK_ALLOWED_ORIGINS', 'FEEDBACK_DATA_DIR', 'FEEDBACK_OPERATOR_KEY', ...]
 * ```
 */
export function environmentShape(settings: FeedbackSettings): FeedbackEnvironment {
  return {
    http: {
      // why: port 0 is allowed so that a spec can let the operating system pick a free port
      PORT: optional(asPort({ allowZero: true }), 8080),
      // why: a platform's private network may reach the service over IPv6 alone, and `::` takes IPv4 too
      HOST: optional(asText(), '::'),
      // why: the service has no public name, and over the private network anything may call it: the key is what tells the gateway from the rest, so the service does not start without one
      FEEDBACK_GATEWAY_KEY: required(asGatewayKey()),
    },
    site: {
      FEEDBACK_ALLOWED_ORIGINS: required(asList(asCorsOrigin())),
    },
    data: {
      FEEDBACK_DATA_DIR: required(asDirectory()),
    },
    // why: an operator whose key is not set yet cannot read, and the service still boots and takes submissions, so its first deploy never waits on the key being set by hand
    operator: { [settings.operatorVariable]: optional<Secret | null>(asOperatorKey(), null) },
    // why: without both variables the service keeps its exclusions in the process, as it does in development and under its specs
    shield: shieldVariables(),
    // why: without both variables the service writes to its standard output alone, as it does in development and under its specs
    logs: lineVariables(),
  }
}
