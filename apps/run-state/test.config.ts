import type { TestConfig } from '@hyperfrontend/testing/runner'

/**
 * How the `service-run-state` service is tested.
 */
const config: TestConfig = {
  environments: [{ name: 'node', testMatch: ['src/**/*.spec.ts'] }],
  coverageInclude: ['src/**/*.ts'],
  coverageExclude: [
    // why: src/main.ts only hands the service to the runner, which takes over the process that loads it
    'src/main.ts',
    // why: src/service.ts only hands the definition the process's own SQLite stores and clock; the specs drive that definition through the runner with a stand-in for each
    'src/service.ts',
    // why: a declaration-only module erases to nothing at run time, so no test can load it
    'src/state/documents.ts',
    // why: scaffolding the specs import, a stand-in issuer, sample documents and a stand-in process, with no behaviour of the service in it
    'src/**/__test-utils__/**',
  ],
  coverageThresholds: { lines: 100, branches: 100, functions: 100 },
}

export default config
