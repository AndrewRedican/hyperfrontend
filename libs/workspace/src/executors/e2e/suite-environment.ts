/**
 * What the processes of an e2e run's suites read from their environment: the workspace, the
 * aliases that replace its own, the packed tarball, and the limit on a spec file.
 *
 * @module executors/e2e/suite-environment
 */

import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'
import { isSafeInteger } from '@hyperfrontend/immutable-api-utils/built-in-copy/number'

/** What an e2e run hands its suites. */
export interface SuiteSettings {
  /** The workspace root, absolute. */
  readonly workspaceRoot: string
  /** The path aliases the suites resolve with, in place of the workspace's. */
  readonly aliases: Readonly<Record<string, readonly string[]>>
  /** The packed tarball the suites may install into an isolated consumer, when one was packed. */
  readonly tarballPath: string | undefined
  /** Longest a spec file's process may live, in milliseconds, when the target sets a limit. */
  readonly fileTimeout: number | undefined
}

/**
 * Whether a target's limit on a spec file can be honoured.
 *
 * @param value - The option as the configuration or the command line gives it
 * @returns True for a positive whole number
 *
 * @example A limit written as seconds and a fraction
 * ```typescript
 * isFileTimeout(300_000) // => true
 * isFileTimeout(0.5) // => false
 * ```
 */
export function isFileTimeout(value: unknown): boolean {
  return isSafeInteger(value) && (value as number) > 0
}

/**
 * The environment entries of an e2e run's suites, set over the process's own.
 *
 * @param settings - The workspace, the aliases, the tarball and the limit
 * @returns The entries, leaving out the tarball and the limit where the run has none
 *
 * @example A run that packed a tarball and bounds each spec file to five minutes
 * ```typescript
 * suiteEnvironment({ workspaceRoot: '/repo', aliases: {}, tarballPath: '/repo/tmp/e2e-packs/acme-core-1.2.0.tgz', fileTimeout: 300_000 })
 * // => {
 * //   HF_TEST_WORKSPACE_ROOT: '/repo',
 * //   HF_TEST_ALIASES: '{}',
 * //   HF_E2E_TARBALL: '/repo/tmp/e2e-packs/acme-core-1.2.0.tgz',
 * //   HF_TEST_FILE_TIMEOUT_MS: '300000',
 * // }
 * ```
 */
export function suiteEnvironment(settings: SuiteSettings): Record<string, string> {
  const { workspaceRoot, aliases, tarballPath, fileTimeout } = settings
  return {
    HF_TEST_WORKSPACE_ROOT: workspaceRoot,
    HF_TEST_ALIASES: stringify(aliases),
    // why: the suites that drive the package under plain Node install this tarball into a directory outside the workspace, so they get its path rather than guessing it from the project's manifest.
    ...(tarballPath === undefined ? {} : { HF_E2E_TARBALL: tarballPath }),
    // why: the test runtime's preload reads the limit, so a file that outlives it is ended with the report a project's own tests give
    ...(fileTimeout === undefined ? {} : { HF_TEST_FILE_TIMEOUT_MS: `${fileTimeout}` }),
  }
}
