import type { TestConfig } from '@hyperfrontend/testing/runner'

/**
 * How the question prompts are tested.
 *
 * The thresholds are the ones the former Jest configuration declared, unchanged. This
 * library drives a terminal, and the paths a test cannot reach are the ones that depend on
 * a real TTY.
 */
const config: TestConfig = {
  environments: [{ name: 'node', testMatch: ['src/**/*.spec.ts'] }],
  coverageInclude: ['src/**/*.ts'],
  coverageExclude: [
    // why: a re-export barrel has no behaviour of its own; every symbol it names is covered where it is defined.
    'src/**/index.ts',
  ],
  coverageThresholds: { lines: 98, branches: 93, functions: 100 },
  // why: Node bounds a test and never a spec file, so a file that leaves a child, a listener or a timer behind, or blocks its thread, would hold the run until the task's limit
  fileTimeout: 300_000,
}

export default config
