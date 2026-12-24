import type { Reader, Secret } from '@hyperfrontend/server/environment'
import { isAbsolute } from 'node:path'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import {
  asCorsOrigin,
  asDuration,
  asList,
  asPort,
  asSecret,
  asText,
  defineEnvironment,
  optional,
  required,
} from '@hyperfrontend/server/environment'
import { lineVariables } from '@hyperfrontend/server/lines'
import { shieldVariables } from '@hyperfrontend/server/shield'
import { MIN_REQUEST_GAP_MS } from './collector/model'
import { asLogLevel } from './log-level'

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

// note: a whole number as a variable writes it: digits alone, no sign, no padding
const DIGITS = /^(?:0|[1-9][0-9]{0,8})$/

// note: the key the gateway is known by, as the gateway reads its own copy: 32 to 512 visible ASCII characters
const GATEWAY_KEY = /^[!-~]{32,512}$/

/**
 * Reads a whole number between two bounds, both included, written in digits alone.
 *
 * @param least - The least it may be.
 * @param most - The most it may be.
 * @returns A frozen reader that yields the number.
 *
 * @example Reading how many reads an address may make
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
 * Reads the token the repository's host is asked with. The service works without one, so the variable is optional, and the kernel refuses
 * a secret with a fallback: this reader is declared no secret and keeps the text out of reach instead, behind `reveal`, as a secret is.
 * No text is refused, so the kernel never names the value as malformed.
 *
 * @returns A frozen reader that yields the token.
 *
 * @example
 * ```typescript
 * asToken().read('github_pat_...')?.reveal() // => 'github_pat_...'
 * ```
 */
export function asToken(): Reader<Secret> {
  return freeze({
    expected: 'a token that reads public repositories',
    secret: false,
    read: (raw: string): Secret => freeze({ reveal: () => raw }),
  })
}

/**
 * Reads the key the gateway in front of the service is known by: 32 to 512 visible characters, as the gateway reads its copy. The key is
 * optional, so that the service is called directly until it is set, and the kernel refuses a secret with a fallback, so this reader is declared
 * no secret and keeps the text behind `reveal`, as a secret is.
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
    secret: false,
    read: (raw: string): Secret | undefined => (GATEWAY_KEY.test(raw) ? secret.read(raw) : undefined),
  })
}

/** The variables the service reads, by group. */
export const environmentShape = {
  http: {
    // why: port 0 is allowed so that a spec can let the operating system pick a free port
    PORT: optional(asPort({ allowZero: true }), 8080),
    // why: a platform's private network may reach the service over IPv6 alone, and `::` takes IPv4 too
    HOST: optional(asText(), '::'),
    // why: reads are counted by client address, which behind a platform's proxies is the address the kernel takes once it believes this many forwarded entries
    STATISTICS_TRUSTED_PROXY_HOPS: optional(asCount(0, 16), 0),
    // why: the service is called directly as well as through the gateway until its public name moves, so it boots without the key and reads every request at the platform's hops until the key is set
    STATISTICS_GATEWAY_KEY: optional<Secret | null>(asGatewayKey(), null),
  },
  site: {
    STATISTICS_ALLOWED_ORIGINS: required(asList(asCorsOrigin())),
  },
  data: {
    STATISTICS_DATA_DIR: required(asDirectory()),
  },
  collector: {
    // why: npm counts a day once, some hours after the UTC midnight that ends it, so an hourly probe of one request finds the new day within the hour it appears
    // why: the bounds are those of the schedule's interval, 1 millisecond to 366 days, so an interval the schedule would refuse is refused with the environment
    STATISTICS_COLLECT_EVERY: optional(asDuration({ minMs: 1, maxMs: 31_622_400_000 }), 3_600_000),
    // why: the gap is a courtesy of seconds inside a collection that is given thirty minutes, so one past an hour is a slip of the unit, refused with the environment
    STATISTICS_REQUEST_GAP: optional(asDuration({ maxMs: 3_600_000 }), MIN_REQUEST_GAP_MS),
  },
  reads: {
    STATISTICS_READS_PER_MINUTE: optional(asCount(1, 1000000), 600),
    // why: a report is a blob of up to 8 MiB, so it is read at a tenth of the rate of the other JSON routes
    STATISTICS_REPORT_READS_PER_MINUTE: optional(asCount(1, 1000000), 60),
  },
  repository: {
    // why: without a token the host is asked on the allowance it shares among every client of the service's address
    STATISTICS_REPOSITORY_TOKEN: optional<Secret | null>(asToken(), null),
  },
  // why: without both variables the service keeps its exclusions in the process, as it does in development and under its specs
  shield: shieldVariables(),
  // why: without both variables the service writes to its standard output alone, as it does in development and under its specs
  logs: lineVariables(),
  log: {
    // why: at `log` a collection that brought something new and one that failed are written, and the hourly turn that found nothing new, an `info` line, is not
    STATISTICS_LOG_LEVEL: optional(asLogLevel(), 'log'),
  },
}

/** The environment the service reads: where it listens, which sites may read it from a browser, where it keeps its data, and how it paces itself against npm. */
export const environment = defineEnvironment(environmentShape)
