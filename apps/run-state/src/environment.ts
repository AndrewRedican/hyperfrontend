import type { Reader, Secret, Variable } from '@hyperfrontend/server/environment'
import type { LineVariables } from '@hyperfrontend/server/lines'
import type { ShieldVariables } from '@hyperfrontend/server/shield'
import type { RunStateSettings } from './settings'
import { isAbsolute } from 'node:path'
import { freeze, fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { asCorsOrigin, asDuration, asList, asPort, asSecret, asText, optional, required } from '@hyperfrontend/server/environment'
import { lineVariables } from '@hyperfrontend/server/lines'
import { shieldVariables } from '@hyperfrontend/server/shield'

// note: A whole number as a variable writes it: digits alone, no sign, no padding.
const DIGITS = /^(?:0|[1-9][0-9]{0,8})$/

/** Where the service listens, and how many proxies in front of it are believed. */
export type HttpVariables = {
  /** The port it listens on. */
  readonly PORT: Variable<number>
  /** The interface it listens on. */
  readonly HOST: Variable<string>
  /** How many forwarded entries of a request the kernel believes. */
  readonly RUN_STATE_TRUSTED_PROXY_HOPS: Variable<number>
}

/** Which sites may read the service from a browser. */
export type SiteVariables = {
  /** The origins, comma-separated, each an origin or a pattern with one `*` in the first label of its host. */
  readonly RUN_STATE_ALLOWED_ORIGINS: Variable<readonly string[]>
}

/** Where the service keeps its data. */
export type DataVariables = {
  /** The directory of the store, an absolute path. */
  readonly RUN_STATE_DATA_DIR: Variable<string>
}

/** How much the service keeps, how it reads silence and how many reads it answers. */
export type StateVariables = {
  /** How many runs of each kind a repository keeps. */
  readonly RUN_STATE_RETAIN_RUNS: Variable<number>
  /** How long an attempt without an end may be silent before it reads as abandoned. */
  readonly RUN_STATE_ABANDONED_AFTER: Variable<number>
  /** How many reads one address may make a minute. */
  readonly RUN_STATE_READS_PER_MINUTE: Variable<number>
}

/** The variables the service reads, by group. */
export type RunStateEnvironment = {
  /** Where it listens. */
  readonly http: HttpVariables
  /** Who may read it from a browser. */
  readonly site: SiteVariables
  /** Where it keeps its data. */
  readonly data: DataVariables
  /** How much it keeps and how it counts. */
  readonly state: StateVariables
  /** Where its central shield is, and its key there. */
  readonly shield: ShieldVariables
  /** Where its lines are kept beside its standard output, and its key there. */
  readonly logs: LineVariables
  /** The secret of each service key, under the variable its settings name. */
  readonly keys: Readonly<Record<string, Variable<Secret>>>
  /** The secret of each repository's webhook, under the variable its settings name, or null where it is not set. */
  readonly webhooks: Readonly<Record<string, Variable<Secret | null>>>
}

/**
 * Reads a whole number between two bounds, both included, written in digits alone.
 *
 * @param least - The least it may be.
 * @param most - The most it may be.
 * @returns A frozen reader that yields the number.
 *
 * @example Reading how many runs are kept
 * ```typescript
 * asCount(1, 100000).read('500') // => 500
 * asCount(1, 100000).read('0') // => undefined
 * asCount(1, 100000).read('5e2') // => undefined
 * ```
 */
export function asCount(least: number, most: number): Reader<number> {
  return freeze({
    expected: `a whole number between ${least} and ${most}`,
    secret: false,
    read: (raw: string): number | undefined => {
      const count = DIGITS.test(raw) ? Number(raw) : -1
      return count >= least && count <= most ? count : undefined
    },
  })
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
 * Reads a webhook's secret: at least 32 characters. The secret is optional, so that the service boots before it is set, and the kernel refuses a
 * secret with a fallback, so this reader is declared no secret and keeps the text behind `reveal`, as a secret is.
 *
 * @returns A frozen reader that yields the secret.
 *
 * @example Reading a secret long enough, and one too short
 * ```typescript
 * asWebhookSecret().read('a-webhook-secret-of-at-least-32-characters')?.reveal() // => 'a-webhook-secret-of-at-least-32-characters'
 * asWebhookSecret().read('short') // => undefined
 * ```
 */
export function asWebhookSecret(): Reader<Secret> {
  const secret = asSecret({ minLength: 32 })
  return freeze({ expected: secret.expected, secret: false, read: (raw: string): Secret | undefined => secret.read(raw) })
}

/**
 * Declares the variables the service reads, by group: where it listens and how many proxies stand in front of it, which sites may read it
 * from a browser, where it keeps its data, how much it keeps and how it reads silence, the secret of each service key the settings name, and
 * the secret of each repository's webhook, which may be left unset.
 *
 * @param settings - The structural settings, whose keys each name the variable their secret is read from.
 * @returns The declaration, for the kernel's environment.
 *
 * @example Declaring the environment of a service without keys
 * ```typescript
 * import { defineEnvironment } from '@hyperfrontend/server/environment'
 * import config from '../service.config'
 *
 * defineEnvironment(environmentShape(config.immutable)).variables.map(({ name }) => name)
 * // => ['PORT', 'HOST', 'RUN_STATE_TRUSTED_PROXY_HOPS', 'RUN_STATE_ALLOWED_ORIGINS', 'RUN_STATE_DATA_DIR', ...]
 * ```
 */
export function environmentShape(settings: RunStateSettings): RunStateEnvironment {
  return {
    http: {
      // why: port 0 is allowed so that a spec can let the operating system pick a free port
      PORT: optional(asPort({ allowZero: true }), 8080),
      HOST: optional(asText(), '0.0.0.0'),
      // why: reads are counted by client address, which behind a platform's proxies is the address the kernel takes once it believes this many forwarded entries
      RUN_STATE_TRUSTED_PROXY_HOPS: optional(asCount(0, 16), 0),
    },
    site: {
      RUN_STATE_ALLOWED_ORIGINS: required(asList(asCorsOrigin())),
    },
    data: {
      RUN_STATE_DATA_DIR: required(asDirectory()),
    },
    state: {
      RUN_STATE_RETAIN_RUNS: optional(asCount(1, 100000), 500),
      // why: every task a leg starts or ends is a change to its attempt, and the pipeline that writes here ends a task at 75 minutes at the latest, so an attempt that still runs is never silent for three hours however long its jobs may take
      RUN_STATE_ABANDONED_AFTER: optional(asDuration({ minMs: 60000, maxMs: 604800000 }), 10800000),
      RUN_STATE_READS_PER_MINUTE: optional(asCount(1, 1000000), 600),
    },
    // why: without both variables the service keeps its exclusions in the process, as it does in development and under its specs
    shield: shieldVariables(),
    // why: without both variables the service writes to its standard output alone, as it does in development and under its specs
    logs: lineVariables(),
    keys: fromEntries(settings.keys.map((key) => [key.variable, required(asSecret({ minLength: 32 }))])),
    // why: a repository's webhook is set up on its host after the service that takes it is deployed, so the service boots without its secret and takes no delivery until it is set
    webhooks: fromEntries(
      settings.issuers.flatMap((issuer) =>
        issuer.repositories.flatMap(({ webhook }) =>
          webhook === undefined ? [] : [[webhook.variable, optional<Secret | null>(asWebhookSecret(), null)] as const]
        )
      )
    ),
  }
}
