import type { TestConfig } from '@hyperfrontend/testing/runner'

/**
 * How the project-scope library is tested.
 *
 * The thresholds are the ones the former Jest configuration declared, unchanged.
 * `__test-utils__` holds the sample projects the suites analyse, and the code that writes
 * them to disk: scaffolding the suites import rather than code under test.
 */
const config: TestConfig = {
  environments: [{ name: 'node', testMatch: ['src/**/*.spec.ts'] }],
  coverageInclude: ['src/**/*.ts'],
  coverageExclude: [
    // why: a re-export barrel has no behaviour of its own; every symbol it names is covered where it is defined.
    'src/**/index.ts',
    'src/**/__test-utils__/**',
    // why: declaration-only modules. They hold no runtime code, so no test can load them and V8 has nothing to measure. `src/vfs/types.ts` is not among them, since it declares a value.
    'src/cli/types.ts',
    'src/tech/*/types.ts',
  ],
  coverageThresholds: { lines: 99, branches: 94, functions: 99 },
  // why: Node bounds a test and never a spec file, so a file that leaves a child, a listener or a timer behind, or blocks its thread, would hold the run until the task's limit
  fileTimeout: 300_000,
}

export default config
