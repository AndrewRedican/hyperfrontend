import type { TestConfig } from './config'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { withDefaults } from './config'

/**
 * The name of the report a run leaves beside its coverage, holding every environment's entries.
 */
export const NEAR_LIMIT_REPORT = 'near-limit.json'

/**
 * The part of a limit past which a test or a spec file that passed is named, when a project states none.
 */
const DEFAULT_SHARE = 0.8

/**
 * A test or a spec file that passed, and took more than the named share of the time it is given.
 */
export type NearLimit = {
  /** The spec file, relative to the project root, with forward slashes, or null for a test whose spec file the runner does not say. */
  file: string | null
  /** The suites and the test, joined by ` > `, or null when the entry is the file itself. */
  test: string | null
  /** How long it took, in milliseconds; for a file, the life of its process. */
  durationMs: number
  /** The limit it ran under, in milliseconds. */
  limitMs: number
}

/**
 * What the reporter measures an environment's run against.
 */
export type NearLimitSettings = {
  /** The part of a limit past which an entry is named. */
  share: number
  /** The limit of a test that states none of its own, in milliseconds. */
  testTimeout: number
  /** The limit of a spec file, in milliseconds, or null when the project declares none. */
  fileTimeout: number | null
  /** Where the environment's entries are written, absolute. */
  reportPath: string
}

/**
 * Renders the limits of one environment's run for the reporter, which reads them from the
 * environment because it runs in a child process.
 *
 * @param config - The project's configuration.
 * @param reportPath - Where the reporter writes the environment's entries.
 * @returns The serialised settings.
 * @throws {Error} When the declared share is not above 0 and at most 1.
 * @example Rendering the value of `HF_TEST_NEAR_LIMIT`
 * ```ts
 * serialiseNearLimit({ ...config, fileTimeout: 300_000 }, '/repo/coverage/libs/example/near-limit.node.json')
 * // => '{"share":0.8,"testTimeout":300000,"fileTimeout":300000,"reportPath":"/repo/coverage/libs/example/near-limit.node.json"}'
 * ```
 */
export function serialiseNearLimit(config: TestConfig, reportPath: string): string {
  const share = config.nearLimitShare ?? DEFAULT_SHARE
  if (!(share > 0 && share <= 1)) throw new Error(`nearLimitShare must be above 0 and at most 1, received ${String(share)}`)
  const settings: NearLimitSettings = {
    share,
    testTimeout: withDefaults(config).testTimeout,
    fileTimeout: config.fileTimeout ?? null,
    reportPath,
  }
  return JSON.stringify(settings)
}

/**
 * Gathers what each environment's reporter wrote into the one report of the run.
 *
 * An environment whose process died before its reporter finished wrote nothing, and adds nothing.
 *
 * @param reportPaths - Where each environment's entries were written.
 * @param coverageDir - Absolute path to the project's coverage output directory, which the report is written into.
 * @returns Every entry, in the order of the environments.
 * @example Gathering the entries of two environments
 * ```ts
 * gatherNearLimits([resolve(coverageDir, 'near-limit.node.json'), resolve(coverageDir, 'near-limit.browser.json')], coverageDir)
 * // => [{ file: 'src/server.spec.ts', test: null, durationMs: 271_400, limitMs: 300_000 }], also in near-limit.json
 * ```
 */
export function gatherNearLimits(reportPaths: readonly string[], coverageDir: string): NearLimit[] {
  const entries = reportPaths.filter((path) => existsSync(path)).flatMap((path) => JSON.parse(readFileSync(path, 'utf8')) as NearLimit[])
  writeFileSync(resolve(coverageDir, NEAR_LIMIT_REPORT), JSON.stringify(entries))
  return entries
}
