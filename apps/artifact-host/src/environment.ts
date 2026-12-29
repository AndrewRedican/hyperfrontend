import type { Reader, Secret, Variable } from '@hyperfrontend/server/environment'
import type { LineVariables } from '@hyperfrontend/server/lines'
import type { ShieldVariables } from '@hyperfrontend/server/shield'
import type { ArtifactHostSettings } from './settings'
import { isAbsolute } from 'node:path'
import { freeze, fromEntries } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { asPort, asSecret, asText, optional, required } from '@hyperfrontend/server/environment'
import { lineVariables } from '@hyperfrontend/server/lines'
import { shieldVariables } from '@hyperfrontend/server/shield'

// note: A whole number as a variable writes it: digits alone, no sign, no padding.
const DIGITS = /^(?:0|[1-9][0-9]{0,8})$/

/** Where the service listens, and how many proxies in front of it are believed. */
export type HttpVariables = {
  /** The port it listens on. */
  readonly PORT: Variable<number>
  /** The interface it listens on: every IPv6 and IPv4 interface by default. */
  readonly HOST: Variable<string>
  /** How many forwarded entries of a request the kernel believes. */
  readonly ARTIFACT_HOST_TRUSTED_PROXY_HOPS: Variable<number>
}

/** Where the service keeps its data. */
export type DataVariables = {
  /** The directory of the stores and the blobs, an absolute path. */
  readonly ARTIFACT_HOST_DATA_DIR: Variable<string>
}

/** How many requests the service answers, and how many bytes its answers may carry. */
export type LimitVariables = {
  /** How many requests one address may make a minute. */
  readonly ARTIFACT_HOST_REQUESTS_PER_MINUTE: Variable<number>
  /** How many bytes of answers the service may send in any sixty minutes. */
  readonly ARTIFACT_HOST_BYTES_PER_HOUR: Variable<number>
  /** How many bytes of answers one address may be sent in a UTC day. */
  readonly ARTIFACT_HOST_ADDRESS_BYTES_PER_DAY: Variable<number>
}

/** The variables the service reads, by group. */
export type ArtifactHostEnvironment = {
  /** Where it listens. */
  readonly http: HttpVariables
  /** Where it keeps its data. */
  readonly data: DataVariables
  /** How many requests it answers, and its budget of answer bytes. */
  readonly limits: LimitVariables
  /** Where its central shield is, and its key there. */
  readonly shield: ShieldVariables
  /** Where its lines are kept beside its standard output, and its key there. */
  readonly logs: LineVariables
  /** The secret of each service key, under the variable its settings name. */
  readonly keys: Readonly<Record<string, Variable<Secret>>>
}

/**
 * Reads a whole number between two bounds, both included, written in digits alone.
 *
 * @param least - The least it may be.
 * @param most - The most it may be.
 * @returns A frozen reader that yields the number.
 *
 * @example Reading how many requests an address may make
 * ```typescript
 * asCount(1, 1000000).read('600') // => 600
 * asCount(1, 1000000).read('0') // => undefined
 * asCount(1, 1000000).read('6e2') // => undefined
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
 * Declares the variables the service reads, by group: where it listens and how many proxies stand in front of it, where it keeps its data,
 * how many requests an address may make and how many bytes its answers may carry, in all and to one address, and the secret of each service key the settings name.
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
 * // => ['PORT', 'HOST', 'ARTIFACT_HOST_TRUSTED_PROXY_HOPS', 'ARTIFACT_HOST_DATA_DIR', 'ARTIFACT_HOST_REQUESTS_PER_MINUTE', 'ARTIFACT_HOST_BYTES_PER_HOUR', 'ARTIFACT_HOST_ADDRESS_BYTES_PER_DAY', ...]
 * ```
 */
export function environmentShape(settings: ArtifactHostSettings): ArtifactHostEnvironment {
  return {
    http: {
      // why: port 0 is allowed so that a spec and the docs site's round trip can let the operating system pick a free port
      PORT: optional(asPort({ allowZero: true }), 8080),
      // why: a platform's private network may reach the service over IPv6 alone, and `::` takes IPv4 too
      HOST: optional(asText(), '::'),
      // why: requests are counted by client address, which behind a platform's proxies is the address the kernel takes once it believes this many forwarded entries
      ARTIFACT_HOST_TRUSTED_PROXY_HOPS: optional(asCount(0, 16), 0),
    },
    data: {
      ARTIFACT_HOST_DATA_DIR: required(asDirectory()),
    },
    limits: {
      ARTIFACT_HOST_REQUESTS_PER_MINUTE: optional(asCount(1, 1000000), 600),
      // why: response bytes are the one cost a flood of reads can raise past the compute ceiling; an install of the docs site reads three tarballs of about 140 KB, so 128 MiB is some three hundred installs an hour, and the largest file the service holds, 64 MiB, still passes whole while the window holds less than the budget
      ARTIFACT_HOST_BYTES_PER_HOUR: optional(asCount(1, 999999999), 134217728),
      // why: one address inside its requests a minute would otherwise spend the service's hour for everyone; 32 MiB is some seventy-five installs of the docs site a day from one address, and four addresses must each give up a day to spend one hour of the service
      ARTIFACT_HOST_ADDRESS_BYTES_PER_DAY: optional(asCount(1, 999999999), 33554432),
    },
    // why: without both variables the service keeps its exclusions in the process, as it does in development and under its specs
    shield: shieldVariables(),
    // why: without both variables the service writes to its standard output alone, as it does in development and under its specs
    logs: lineVariables(),
    keys: fromEntries(settings.keys.map((key) => [key.variable, required(asSecret({ minLength: 32 }))])),
  }
}
