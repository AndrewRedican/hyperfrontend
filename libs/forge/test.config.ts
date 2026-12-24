import type { TestConfig } from '@hyperfrontend/testing/runner'

/**
 * How the `@hyperfrontend/forge` library is tested.
 */
const config: TestConfig = {
  environments: [
    { name: 'node', testMatch: ['src/**/*.spec.ts'], testIgnore: ['**/*.dom.spec.ts'] },
    { name: 'dom', testMatch: ['src/service/web/script.dom.spec.ts'], dom: true },
  ],
  coverageInclude: ['src/**/*.ts'],
  coverageExclude: [
    // why: a re-export barrel has no behaviour of its own; every symbol it names is covered where it is defined.
    'src/**/index.ts',
    // why: a declaration-only module erases to nothing at run time, so no test can load it.
    'src/address/types.ts',
    'src/change-requests.ts',
    'src/ci-host.ts',
    'src/host-environment.ts',
    'src/releases.ts',
    'src/runs/contracts.ts',
    'src/runs/model.ts',
    'src/runs/client/types.ts',
    'src/service/runtime.ts',
    'src/webhook.ts',
    // why: a sample a spec starts from is test scaffolding, and what it holds is asserted by the specs that use it.
    'src/**/__test-utils__/**',
  ],
  coverageThresholds: { lines: 100, branches: 100, functions: 100 },
  // why: Node bounds a test and never a spec file, so a file that leaves a child, a listener or a timer behind would hold the run for ever; the slowest file here takes 15 s on Linux.
  fileTimeout: 300_000,
}

export default config
