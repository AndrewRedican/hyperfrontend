import type { Reader } from '@hyperfrontend/server/environment'
import { isAbsolute } from 'node:path'
import { freeze } from '@hyperfrontend/immutable-api-utils/built-in-copy/object'
import { asDuration, asList, asOrigin, asPort, asText, defineEnvironment, optional, required } from '@hyperfrontend/server/environment'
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

/** The variables the service reads, by group. */
export const environmentShape = {
  http: {
    // why: port 0 is allowed so that a spec can let the operating system pick a free port
    PORT: optional(asPort({ allowZero: true }), 8080),
    HOST: optional(asText(), '0.0.0.0'),
  },
  site: {
    STATISTICS_ALLOWED_ORIGINS: required(asList(asOrigin())),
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
  log: {
    // why: at `log` a collection that brought something new and one that failed are written, and the hourly turn that found nothing new, an `info` line, is not
    STATISTICS_LOG_LEVEL: optional(asLogLevel(), 'log'),
  },
}

/** The environment the service reads: where it listens, which sites may read it from a browser, where it keeps its data, and how it paces itself against npm. */
export const environment = defineEnvironment(environmentShape)
