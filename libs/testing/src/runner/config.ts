/**
 * Coverage percentages a run must reach to pass.
 *
 * Node measures lines, branches, and functions. It has no statements metric, so a
 * project's former statements threshold is carried by `lines`.
 */
export type CoverageThresholds = {
  /** Minimum percentage of lines executed. */
  lines?: number
  /** Minimum percentage of branches taken. */
  branches?: number
  /** Minimum percentage of functions entered. */
  functions?: number
}

/**
 * One environment a project's tests run under.
 *
 * A project with both Node-only and DOM-facing suites declares two, each selecting its
 * own files and loading its own setup.
 */
export type TestEnvironment = {
  /** Identifier used in output and in the coverage file name. */
  name: string
  /** Globs, relative to the project root, selecting this environment's spec files. */
  testMatch: string[]
  /** Globs excluded from `testMatch`, and from this environment's coverage. */
  testIgnore?: string[]
  /** Whether a DOM is installed on the global before the suites run. */
  dom?: boolean
  /** Modules preloaded before the suites, the equivalent of `setupFilesAfterEnv`. */
  setupFiles?: string[]
}

/**
 * A project's test configuration, replacing what `jest.config.ts` used to hold.
 */
export type TestConfig = {
  /** Environments to run, in order. */
  environments: TestEnvironment[]
  /** Globs, relative to the project root, naming every file that must be measured. */
  coverageInclude: string[]
  /** Globs naming files exempt from measurement. */
  coverageExclude?: string[]
  /** Percentages the run must reach. */
  coverageThresholds?: CoverageThresholds
  /** Specifier patterns redirected before normal resolution, like Jest's `moduleNameMapper`. */
  moduleNameMapper?: Record<string, string>
  /**
   * Longest one test or hook may take, in milliseconds. Absent, it is the file's own limit, `fileTimeout`, and 30,000 when that is absent
   * too. A limit ends a test that hangs: it is not a measure of how fast a test should be, and one that sits close to a test's usual
   * time fails on a slower or busier machine.
   */
  testTimeout?: number
  /** Longest a spec file's process may live, in milliseconds, before it is ended and what held it is reported. Absent, a file is never bounded. */
  fileTimeout?: number
  /**
   * The part of its limit, above 0 and at most 1, past which a test or a spec file that passed is named at the end of the run. Absent,
   * 0.8. It only reports: nothing fails for coming close.
   */
  nearLimitShare?: number
  /** Clears every mock's recorded calls before each test, like Jest's `clearMocks`. */
  clearMocks?: boolean
  /** Clears calls and drops implementations on every mock before each test, like Jest's `resetMocks`. */
  resetMocks?: boolean
  /** Restores every spy, replaced property, stubbed environment variable and stubbed global before each test, like Jest's `restoreMocks`. */
  restoreMocks?: boolean
}

// note: The longest timeout Node takes for a test: a 32-bit timer.
const LONGEST_TEST_TIMEOUT = 2_147_483_647

/**
 * Spec files are never part of what coverage measures, and neither is the configuration
 * that selects them. Every project inherits these exclusions so no project has to repeat
 * them.
 */
export const BASELINE_COVERAGE_EXCLUDE = ['**/*.spec.ts', '**/*.spec.tsx', '**/*.d.ts', 'test.config.ts']

/**
 * Fills in the defaults a project does not state.
 *
 * @param config - The configuration as authored.
 * @returns The configuration with baseline exclusions and a timeout applied.
 * @example Seeing what a minimal configuration resolves to
 * ```ts
 * const resolved = withDefaults({ environments: [{ name: 'node', testMatch: ['src/**\/*.spec.ts'] }], coverageInclude: ['src/**\/*.ts'] })
 * resolved.testTimeout // => 30000, or the configuration's fileTimeout when it declares one
 * resolved.coverageExclude // => BASELINE_COVERAGE_EXCLUDE, with a project's own exclusions appended after it
 * ```
 */
export function withDefaults(config: TestConfig): Required<Pick<TestConfig, 'coverageExclude' | 'testTimeout'>> & TestConfig {
  return {
    ...config,
    coverageExclude: [...BASELINE_COVERAGE_EXCLUDE, ...(config.coverageExclude ?? [])],
    // why: a file may be given a limit longer than a timer holds, which the file's own limit clamps and Node's per-test option refuses
    testTimeout: config.testTimeout ?? Math.min(config.fileTimeout ?? 30_000, LONGEST_TEST_TIMEOUT),
  }
}
