import type { TestConfig } from '@hyperfrontend/testing/runner'

/**
 * How the `service-forge` service is tested.
 */
const config: TestConfig = {
  environments: [{ name: 'node', testMatch: ['src/**/*.spec.ts'] }],
  coverageInclude: ['src/**/*.ts'],
  coverageExclude: [
    // why: src/main.ts only hands its process to the runner, or its thread to the Markdown parser; the end-to-end suite runs the built main as both
    'src/main.ts',
    // why: src/service.ts only hands the definition the settings and the process's own main; the specs of src/lines.ts and the end-to-end suite drive what it is made of
    'src/service.ts',
    // why: each file here only hands a command the process's arguments, streams and exit code; the specs drive the commands as functions, and the end-to-end suite runs the files
    'src/bin/**',
    // why: scaffolding the specs import, an instance, a Git client and a render worker's module, with no behaviour of the service in it
    'src/**/__test-utils__/**',
  ],
  coverageThresholds: { lines: 100, branches: 100, functions: 100 },
  // why: Node bounds a test and never a spec file, so a file that leaves a child, a listener or a worker behind would hold the run until the task's limit
  fileTimeout: 300_000,
}

export default config
