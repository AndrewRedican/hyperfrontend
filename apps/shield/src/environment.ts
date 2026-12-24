import type { Reader, Secret, Variable } from '@hyperfrontend/server/environment'
import type { LineVariables } from '@hyperfrontend/server/lines'
import type { ShieldSettings } from './settings'
import { isAbsolute } from 'node:path'
import { freeze, fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { asPort, asText, optional, required } from '@hyperfrontend/server/environment'
import { lineVariables } from '@hyperfrontend/server/lines'

// note: Text a header carries as it is: printable ASCII from `!` to `~`, no space.
const HEADER_TOKEN = /^[!-~]+$/

/** Where the service listens. */
export type HttpVariables = {
  /** The port it listens on. */
  readonly PORT: Variable<number>
  /** The interface it listens on: every IPv6 and IPv4 interface by default, since a private network may reach it over either. */
  readonly HOST: Variable<string>
}

/** Where the service keeps its data. */
export type DataVariables = {
  /** The directory of the store, an absolute path. */
  readonly SHIELD_DATA_DIR: Variable<string>
}

/** What the service asks the platform with. */
export type EdgeVariables = {
  /** An account token the edge rules are written with, sent as a bearer, or `null`. */
  readonly SHIELD_RAILWAY_TOKEN: Variable<Secret | null>
  /** A project token of the services' environment, sent as `Project-Access-Token` and preferred over the account token, or `null`. */
  readonly SHIELD_RAILWAY_PROJECT_TOKEN: Variable<Secret | null>
}

/** The variables the service reads, by group. */
export type ShieldEnvironment = {
  /** Where it listens. */
  readonly http: HttpVariables
  /** Where it keeps its data. */
  readonly data: DataVariables
  /** What it asks the platform with. */
  readonly edge: EdgeVariables
  /** Where its lines are kept beside its standard output, and its key there. */
  readonly logs: LineVariables
  /** The key of each caller, under the variable its settings name. */
  readonly keys: Readonly<Record<string, Variable<Secret | null>>>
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
 * Reads the platform token the edge rules are written with. The edge is optional, so the variable is too, and the kernel refuses a secret
 * with a fallback: this reader is declared no secret and keeps the text out of reach instead, behind `reveal`, as a secret is.
 *
 * @returns A frozen reader that yields the token.
 *
 * @example
 * ```typescript
 * asToken().read('a-token')?.reveal() // => 'a-token'
 * ```
 */
export function asToken(): Reader<Secret> {
  return freeze({
    expected: 'a platform token',
    secret: false,
    read: (raw: string): Secret => freeze({ reveal: () => raw }),
  })
}

/**
 * Reads a project token of the platform: text with no space, control character or character outside ASCII, since it is sent as a header's
 * value whole. A token pasted with a line break or with its header's name is refused at start, naming the variable, rather than failing
 * every write of the edge afterwards. The token is optional, as {@link asToken} explains, so this reader is declared no secret and keeps the
 * text behind `reveal`.
 *
 * @returns A frozen reader that yields the token.
 *
 * @example
 * ```typescript
 * asProjectToken().read('a-project-token')?.reveal() // => 'a-project-token'
 * asProjectToken().read('a-project-token\n') // => undefined
 * ```
 */
export function asProjectToken(): Reader<Secret> {
  return freeze({
    expected: 'a platform project token: printable ASCII without spaces',
    secret: false,
    read: (raw: string): Secret | undefined => (HEADER_TOKEN.test(raw) ? freeze({ reveal: () => raw }) : undefined),
  })
}

/**
 * Reads a caller's key: at least 32 characters. The key is optional, so that the shield boots before its keys are set, and the kernel refuses
 * a secret with a fallback: this reader is declared no secret and keeps the text out of reach instead, behind `reveal`, as a secret is.
 *
 * @returns A frozen reader that yields the key.
 *
 * @example
 * ```typescript
 * asCallerKey().read('k'.repeat(32))?.reveal() // => 'kkkk...'
 * asCallerKey().read('short') // => undefined
 * ```
 */
export function asCallerKey(): Reader<Secret> {
  return freeze({
    expected: 'a key of 32 characters or more',
    secret: false,
    read: (raw: string): Secret | undefined => (raw.length >= 32 ? freeze({ reveal: () => raw }) : undefined),
  })
}

/**
 * Declares the variables the service reads, by group: where it listens, where it keeps its data, the platform tokens, and the key of each
 * caller its settings name.
 *
 * @param settings - The structural settings, whose callers each name the variable their key is read from.
 * @returns The declaration, for the kernel's environment.
 *
 * @example Declaring the environment of the deployed settings
 * ```typescript
 * import { defineEnvironment } from '@hyperfrontend/server/environment'
 * import config from '../service.config'
 *
 * defineEnvironment(environmentShape(config.immutable)).variables.map(({ name }) => name)
 * // => ['PORT', 'HOST', 'SHIELD_DATA_DIR', 'SHIELD_RAILWAY_TOKEN', 'SHIELD_RAILWAY_PROJECT_TOKEN', 'LOGS_ORIGIN', 'LOGS_KEY', 'SHIELD_KEY_STATISTICS', 'SHIELD_KEY_RUN_STATE', 'SHIELD_KEY_ARTIFACT_HOST', 'SHIELD_KEY_FORGE', 'SHIELD_KEY_GATEWAY', 'SHIELD_KEY_OPERATOR']
 * ```
 */
export function environmentShape(settings: ShieldSettings): ShieldEnvironment {
  return {
    http: {
      // why: port 0 is allowed so that a spec can let the operating system pick a free port
      PORT: optional(asPort({ allowZero: true }), 8080),
      // why: a platform's private network may reach the service over IPv6 alone, and `::` takes IPv4 too
      HOST: optional(asText(), '::'),
    },
    data: {
      SHIELD_DATA_DIR: required(asDirectory()),
    },
    edge: {
      // why: the edge is optional, so the token is too, and the kernel refuses a secret with a fallback: this reader keeps the text behind `reveal` instead
      SHIELD_RAILWAY_TOKEN: optional<Secret | null>(asToken(), null),
      // why: a project token reaches one environment of one project where an account token reaches every project, and both may be set while one replaces the other, so the narrower one is a variable of its own that wins when set
      SHIELD_RAILWAY_PROJECT_TOKEN: optional<Secret | null>(asProjectToken(), null),
    },
    // why: without both variables the service writes to its standard output alone, as it does in development and under its specs
    logs: lineVariables(),
    // why: a caller whose key is not set yet cannot call, and the shield still boots, so its first deploy never waits on the keys being set by hand
    keys: fromEntries(settings.callers.map((caller) => [caller.variable, optional<Secret | null>(asCallerKey(), null)])),
  }
}
