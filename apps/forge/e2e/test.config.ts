import type { TestConfig } from '@hyperfrontend/testing/runner'

/**
 * How the built `service-forge` service is tested end to end: the suite builds it, runs it as a process of its own and drives it with a Git client and over HTTP.
 */
const config: TestConfig = {
  environments: [{ name: 'node', testMatch: ['e2e/**/*.spec.ts'] }],
  coverageInclude: ['e2e/**/*.ts'],
  coverageExclude: [
    // why: the service runs in a process of its own, where nothing is measured, so the suite's process holds only its scaffolding
    'e2e/**',
  ],
  // why: the suite's hooks build the service, boot it three times and run three commands, which a loaded machine took over two minutes for
  testTimeout: 300_000,
  // why: Node bounds a test and never a spec file, so a file left holding a child or a listener would hold the run until the task's limit; the one file here builds the service and then uses it step by step, so it is given ten minutes
  fileTimeout: 600_000,
}

export default config
