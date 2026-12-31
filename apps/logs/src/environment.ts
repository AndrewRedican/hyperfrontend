import type { Reader, Secret, Variable } from '@hyperfrontend/server/environment'
import type { LogsSettings } from './settings'
import { isAbsolute } from 'node:path'
import { freeze, fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { asPort, asText, optional, required } from '@hyperfrontend/server/environment'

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
  readonly LOGS_DATA_DIR: Variable<string>
}

/** The variables the service reads, by group. */
export type LogsEnvironment = {
  /** Where it listens. */
  readonly http: HttpVariables
  /** Where it keeps its data. */
  readonly data: DataVariables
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
 * Reads a caller's key: at least 32 characters. The key is optional, so that the service boots before its keys are set, and the kernel
 * refuses a secret with a fallback: this reader is declared no secret and keeps the text out of reach instead, behind `reveal`, as a secret is.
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
 * Declares the variables the service reads, by group: where it listens, where it keeps its data, and the key of each caller its settings name.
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
 * // => ['PORT', 'HOST', 'LOGS_DATA_DIR', 'LOGS_KEY_STATISTICS', 'LOGS_KEY_RUN_STATE', 'LOGS_KEY_ARTIFACT_HOST', 'LOGS_KEY_SHIELD', 'LOGS_KEY_FORGE', 'LOGS_KEY_GATEWAY', 'LOGS_KEY_FEEDBACK', 'LOGS_KEY_OPERATOR']
 * ```
 */
export function environmentShape(settings: LogsSettings): LogsEnvironment {
  return {
    http: {
      // why: port 0 is allowed so that a spec can let the operating system pick a free port
      PORT: optional(asPort({ allowZero: true }), 8080),
      // why: a platform's private network may reach the service over IPv6 alone, and `::` takes IPv4 too
      HOST: optional(asText(), '::'),
    },
    data: {
      LOGS_DATA_DIR: required(asDirectory()),
    },
    // why: a caller whose key is not set yet cannot call, and the service still boots, so its first deploy never waits on the keys being set by hand
    keys: fromEntries(settings.callers.map((caller) => [caller.variable, optional<Secret | null>(asCallerKey(), null)])),
  }
}
