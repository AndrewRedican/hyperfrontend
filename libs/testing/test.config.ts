import type { TestConfig } from './src/runner/config'

/**
 * How the test runtime tests itself.
 *
 * The suites import `node:test` and `node:assert` directly rather than this package's own
 * `expect` and `jest`, so a defect in the runtime surfaces as a failure instead of being
 * masked by the very code under test. The run itself still goes through the package's
 * preload, reporter and gate, which is the one dependence that cannot be removed; the e2e
 * project judges the built package from a separate process, by Node's own exit code.
 */
const config: TestConfig = {
  environments: [{ name: 'node', testMatch: ['src/**/*.spec.ts'] }],
  coverageInclude: ['src/**/*.ts'],
  coverageExclude: [
    // why: a re-export barrel has no behaviour of its own; every symbol it names is covered where it is defined.
    'src/index.ts',
    'src/browser/index.ts',
    'src/consumer/index.ts',
    'src/coverage/index.ts',
    'src/fs/index.ts',
    'src/process/index.ts',
    'src/runner/index.ts',
  ],
  /**
   * Measured, not chosen. Each shortfall below 100 was traced to a specific construct:
   *
   * - lines: `it.failing` raising when the pinned body unexpectedly passes. Reaching it
   *   needs a nested runner, since the throw is what marks the outer test failed.
   * - branches: V8 counts the untaken side of default parameters (`precision = 2`),
   *   optional chaining (`statSync(...)?.isFile()`), and internal ternaries. Istanbul
   *   did not count these, which is why the figure reads lower than a Jest project's.
   * - functions: V8 counts inline `sort` and `filter` callbacks as functions of their own.
   */
  coverageThresholds: { lines: 99, branches: 96, functions: 97 },
  // why: Node bounds a test and never a spec file, so a file that leaves a child, a listener or a timer behind, or blocks its thread, would hold the run until the task's limit
  fileTimeout: 300_000,
}

export default config
