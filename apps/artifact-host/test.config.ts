import type { TestConfig } from '@hyperfrontend/testing/runner'

/**
 * How the `service-artifact-host` service is tested.
 */
const config: TestConfig = {
  environments: [{ name: 'node', testMatch: ['src/**/*.spec.ts'] }],
  coverageInclude: ['src/**/*.ts'],
  coverageExclude: [
    // why: src/main.ts only hands the service to the runner, which takes over the process that loads it
    'src/main.ts',
    // why: src/service.ts only hands the definition the process's own SQLite stores, blob directory and clock; the specs drive that definition through the runner with a stand-in for each
    'src/service.ts',
    // why: scaffolding the specs import, a tar writer, recorded answers of npm and node-semver and their recorders, a stand-in issuer and a stand-in process, with no behaviour of the service in it
    'src/**/__test-utils__/**',
  ],
  coverageThresholds: { lines: 100, branches: 100, functions: 100 },
  // why: Node bounds a test and never a spec file, so a file that leaves a child, a listener or a timer behind, or blocks its thread, would hold the run until the task's limit
  fileTimeout: 300_000,
}

export default config
