/**
 * A suite of an e2e project that the built-in formats do not name.
 */
export interface E2eFormatEntry {
  /** The name the run is reported under */
  name: string
  /** The spec files it runs, relative to the test project */
  specs: string[]
  /** Per-test timeout in milliseconds; 30000 when unset */
  timeoutMs?: number
  /** Whether the run needs the DOM preload */
  dom?: boolean
  /** The platforms (`process.platform` values) on which the suites run one at a time */
  serialOn?: string[]
}

/**
 * A format of the e2e target: a built-in name or a suite the project declares.
 */
export type E2eFormat = 'cjs' | 'esm' | 'browser' | E2eFormatEntry

/**
 * Options for the e2e executor.
 */
export interface E2eExecutorOptions {
  /** Path to built package directory relative to workspace root. Defaults to the build output of the first project this one implicitly depends on that has a build target. */
  packageDir?: string
  /** Path to E2E test project directory relative to workspace root. Defaults to the project the task runs in. */
  testDir?: string
  /**
   * What to run: the built-in `cjs`, `esm` and `browser` formats run the conventional spec files,
   * and a suite of the project's own runs its specs.
   *
   * @default ['cjs', 'esm', 'browser']
   */
  formats?: E2eFormat[]
  /** Longest a spec file's process may live, in milliseconds, before it is ended and the run fails, naming the file, its last test and what held it; a file is never bounded when unset */
  fileTimeout?: number
  /**
   * Skip npm pack and install step, for a package already installed.
   *
   * @default false
   */
  skipInstall?: boolean
  /**
   * Remove tarball after installation.
   *
   * @default true
   */
  cleanupTarball?: boolean
}
