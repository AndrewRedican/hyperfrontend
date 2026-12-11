import type { TestConfig } from '@hyperfrontend/testing/runner'

/**
 * How the built `service-artifact-host` service is tested end to end: the suite builds it, runs it as a process of its own and drives it over HTTP.
 */
const config: TestConfig = {
  environments: [{ name: 'node', testMatch: ['e2e/**/*.spec.ts'] }],
  coverageInclude: ['e2e/**/*.ts'],
  coverageExclude: [
    // why: the service runs in a process of its own, where nothing is measured, so the suite's process holds only its scaffolding
    'e2e/**',
  ],
  // why: one test waits on the hooks that build the service once and boot it twice
  testTimeout: 120000,
  // why: Node bounds a test and never a spec file, so a file left holding a child or a listener would hold the run until the task's limit; a file here builds the service once and boots it twice before its tests, so it is given ten minutes
  fileTimeout: 600_000,
}

export default config
