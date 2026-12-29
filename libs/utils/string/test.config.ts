import type { TestConfig } from '@hyperfrontend/testing/runner'

/**
 * How the string-utils library is tested.
 *
 * The package has a browser and a node implementation of the same four functions, and a
 * spec beside each importing the concrete file rather than relying on export conditions.
 * The two environments split those specs, and their coverage reports are merged, so a file
 * only one environment exercises is still measured.
 */
const config: TestConfig = {
  environments: [
    { name: 'node', testMatch: ['src/**/*.spec.ts'], testIgnore: ['**/browser.spec.ts'] },
    { name: 'browser', testMatch: ['src/**/browser.spec.ts'], dom: true },
  ],
  coverageInclude: ['src/**/*.ts'],
  coverageExclude: [
    // why: a re-export barrel has no behaviour of its own; every symbol it names is covered where it is defined.
    'src/**/index.ts',
    // why: sample data the suites assert against, not code under test.
    'src/lib/test-fixtures.ts',
  ],
  coverageThresholds: { lines: 100, branches: 100, functions: 100 },
  // why: Node bounds a test and never a spec file, so a file that leaves a child, a listener or a timer behind, or blocks its thread, would hold the run until the task's limit
  fileTimeout: 300_000,
}

export default config
