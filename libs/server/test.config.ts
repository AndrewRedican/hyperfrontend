import type { TestConfig } from '@hyperfrontend/testing/runner'

/**
 * How the `@hyperfrontend/server` library is tested.
 */
const config: TestConfig = {
  environments: [{ name: 'node', testMatch: ['src/**/*.spec.ts'] }],
  coverageInclude: ['src/**/*.ts'],
  coverageExclude: [
    // why: a re-export barrel has no behaviour of its own; every symbol it names is covered where it is defined.
    'src/**/index.ts',
    // why: a declaration-only module erases to nothing at run time, so no test can load it.
    'src/service/contract.ts',
    'src/service/run-contract.ts',
    'src/service/schedule-contract.ts',
    'src/store/contract.ts',
    'src/identity/types.ts',
    'src/service/request-function.ts',
    // why: a stand-in a spec drives is test scaffolding, and what it does is asserted by the specs that use it.
    'src/**/__test-utils__/**',
  ],
  coverageThresholds: { lines: 100, branches: 100, functions: 100 },
  // why: Node bounds a test and never a spec file, so a file that leaves a child, a listener or a timer behind, or blocks its thread, would hold the run until the task's limit
  fileTimeout: 300_000,
}

export default config
