# reporter

Node's own spec reporter with the per-evaluation coverage summary held back, so the merged table the runner prints is the only coverage verdict a run shows.

## Usage

Name the entry with `--test-reporter`, the way any custom reporter is named. [`runProjectTests`](https://www.hyperfrontend.dev/docs/libraries/testing/runner/#api-runProjectTests) does this for you, with Node's lcov reporter writing the raw report to a file beside it:

```bash
node --import @hyperfrontend/testing/hooks --test \
  --experimental-test-coverage \
  --test-reporter=@hyperfrontend/testing/reporter \
  --test-reporter-destination=stdout \
  'src/**/*.spec.ts'
```

The output is what Node's [`spec`](https://nodejs.org/api/test.html#test-reporters) reporter prints, minus the coverage report that would follow the summary. Pass, skip, todo and diagnostic output are unchanged. Two things are added:

- When a spec file's process ends badly after its tests passed, Node says only "test failed". This reporter adds the exit code or signal: `test failed: its process exited with code 3221225477 (0xC0000005)`.
- Under the runner, the output ends with the tests and files that [passed close to their time limit](https://www.hyperfrontend.dev/docs/libraries/testing/runner/#time-limits).

## Design

Node reports each evaluation of a module as a file of its own, so its summary undercounts a suite that calls [`jest.resetModules`](https://www.hyperfrontend.dev/docs/libraries/testing/#api-JestApi). The runner prints a table [merged per file](https://www.hyperfrontend.dev/docs/libraries/testing/coverage/#why-reports-are-merged) instead, and showing both would give two answers for one run.
