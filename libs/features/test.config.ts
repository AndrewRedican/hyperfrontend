import type { TestConfig } from '@hyperfrontend/testing/runner'

/**
 * How the features library is tested.
 *
 * The browser suites drive the host and hostee sides against a DOM; everything else runs
 * under plain Node. The two environments' coverage reports are merged, so a file only the
 * browser suites reach is still measured.
 *
 * The thresholds are set from measurement under the merged report, which gives the same
 * figures on repeated runs; a flat 100 is not reachable for this project.
 */
const config: TestConfig = {
  environments: [
    { name: 'node', testMatch: ['src/**/*.spec.ts'], testIgnore: ['**/*.browser.spec.ts'], setupFiles: ['test.setup.ts'] },
    { name: 'browser', testMatch: ['src/**/*.browser.spec.ts'], dom: true, setupFiles: ['test.setup.ts'] },
  ],
  coverageInclude: ['src/**/*.ts'],
  coverageExclude: [
    // why: a re-export barrel has no behaviour of its own; every symbol it names is covered where it is defined.
    'src/**/index.ts',
    // why: declaration-only modules. They hold no runtime code, so no test can load them and V8 has nothing to measure.
    'src/shared/types.ts',
    'src/host/types.ts',
    'src/host/plugins.ts',
    'src/hostee/types.ts',
    'src/nx/model.ts',
    // why: the bin entry is a thin re-export wired to the builder bootstrap; the runner it exposes is covered by bin.spec.ts.
    'src/**/bin/**',
    // why: spec-only helpers exist to exercise other files, not to be shipped or gated themselves.
    'src/testing/**',
  ],
  coverageThresholds: { lines: 99, branches: 99, functions: 100 },
  // why: Node bounds a test and never a spec file, so a file that leaves a child, a listener or a timer behind, or blocks its thread, would hold the run until the task's limit
  fileTimeout: 300_000,
}

export default config
