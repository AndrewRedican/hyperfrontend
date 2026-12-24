import type { TestConfig } from '@hyperfrontend/testing/runner'

/**
 * How the built `service-gateway` service is tested end to end: the suite builds it and the run-state service, runs each as a process of its
 * own, the gateway in front, and drives the gateway over HTTP.
 */
const config: TestConfig = {
  environments: [{ name: 'node', testMatch: ['e2e/**/*.spec.ts'] }],
  coverageInclude: ['e2e/**/*.ts'],
  coverageExclude: [
    // why: the services run in processes of their own, where nothing is measured, so the suite's process holds only its scaffolding
    'e2e/**',
  ],
  // why: one test waits on the hook that builds two services and boots them
  testTimeout: 120000,
  // why: Node bounds a test and never a spec file, so a file left holding a child or a listener would hold the run until the task's limit; a file here builds two services before its tests, so it is given ten minutes
  fileTimeout: 600_000,
}

export default config
