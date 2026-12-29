# runner

Run a project's tests from its `test.config.ts`, one `node --test` run per environment, then merge coverage and check it against thresholds and for completeness.

## Configuration

A project exports one [`TestConfig`](https://www.hyperfrontend.dev/docs/libraries/testing/runner/#api-TestConfig) from its `test.config.ts`, in place of a Jest configuration. Most fields keep their Jest names:

```typescript
import type { TestConfig } from '@hyperfrontend/testing/runner'

const config: TestConfig = {
  environments: [
    {
      name: 'node',
      testMatch: ['src/**/*.spec.ts'],
      testIgnore: ['**/*.browser.spec.ts'],
    },
    {
      name: 'browser',
      testMatch: ['src/**/*.browser.spec.ts'],
      dom: true,
      setupFiles: ['test.setup.ts'],
    },
  ],
  coverageInclude: ['src/**/*.ts'],
  coverageThresholds: { lines: 100, branches: 95, functions: 100 },
  restoreMocks: true,
}

export default config
```

Each [`TestEnvironment`](https://www.hyperfrontend.dev/docs/libraries/testing/runner/#api-TestEnvironment) is one run, with its own files and setup, and its name labels its output and its `lcov.<name>.info`. [`coverageInclude`](https://www.hyperfrontend.dev/docs/libraries/testing/runner/#api-TestConfig) names every file that must be measured. Spec files, declaration files and the configuration itself are always excluded ([`BASELINE_COVERAGE_EXCLUDE`](https://www.hyperfrontend.dev/docs/libraries/testing/runner/#api-BASELINE_COVERAGE_EXCLUDE)).

## What a run does

Each environment is its own `node --test` process. It preloads the hooks, then the DOM when asked for, then each setup module, so a setup module can resolve its imports and assume `document` exists. Node cannot exclude files from a `--test` glob, so an environment with [`testIgnore`](https://www.hyperfrontend.dev/docs/libraries/testing/runner/#api-TestEnvironment) has its globs expanded first; an expansion that matches nothing is an error.

The reports are then merged per file and judged: the thresholds against the merged totals, and every included file no environment loaded is named. The [`/coverage`](https://www.hyperfrontend.dev/docs/libraries/testing/coverage/) page explains both.

### Time limits

Node bounds a test but never a file, so a spec file whose process still holds a child, a listener or a timer after its tests end keeps the run waiting forever. With [`fileTimeout`](https://www.hyperfrontend.dev/docs/libraries/testing/runner/#api-TestConfig) set, such a file is ended with exit code 1, after writing to standard error the last test started and what the process still holds. A file blocked in a synchronous call is killed from a second thread shortly after. Only the file's own process is ended: a process it started that holds its output open still keeps the run waiting.

The run ends by naming what passed close to its limit, above [`nearLimitShare`](https://www.hyperfrontend.dev/docs/libraries/testing/runner/#api-TestConfig) of it. Nothing fails for coming close:

```text
passed above 80% of a time limit: 2
  src/server.spec.ts: 271.4 s of 300.0 s (90%)
  src/client.spec.ts > client > connects: 8.5 s of 10.0 s (85%)
```

A test is measured against the timeout it gives this package's [`it`](https://www.hyperfrontend.dev/docs/libraries/testing/#api-it), or else [`testTimeout`](https://www.hyperfrontend.dev/docs/libraries/testing/runner/#api-TestConfig); a timeout given to `node:test` directly is not seen. The full list is in the outcome's [`nearLimit`](https://www.hyperfrontend.dev/docs/libraries/testing/runner/#api-RunOutcome) and in `near-limit.json` beside the coverage.

## Usage

The runner has no command line. A driver script decides what to print and what the exit code is:

```typescript
import { runProjectTests } from '@hyperfrontend/testing/runner'
import config from './test.config.ts'

const outcome = runProjectTests(config, {
  workspaceRoot: import.meta.dirname,
  projectRoot: import.meta.dirname,
  coverageDir: `${import.meta.dirname}/coverage`,
})

for (const row of outcome.coverageTable) console.log(row)
for (const failure of outcome.failures) console.error(failure)
process.exitCode = outcome.success ? 0 : 1
```

A failure reads as it will be shown, such as `93.75% branch coverage does not meet threshold of 95%`. Set [`silent`](https://www.hyperfrontend.dev/docs/libraries/testing/runner/#api-RunContext) to keep the child processes' output off the terminal.

A driver that itself runs inside a `node --test` process, or inherits the `HF_TEST_*` variables of an outer run, must clear them first, or its children resolve against the outer run's settings.
