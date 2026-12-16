# reporter

Node's own spec reporter with the per-evaluation coverage summary held back, so the merged table the runner prints is the only coverage verdict a run shows.

## Usage

Name the entry with `--test-reporter`, the way any custom reporter is named. The runner behind [`runProjectTests`](https://www.hyperfrontend.dev/docs/libraries/testing/runner/#api-runProjectTests) passes it by file URL and sends it to stdout, with Node's lcov reporter writing the raw report to a file beside it:

```bash
node --import @hyperfrontend/testing/hooks --test \
  --experimental-test-coverage \
  --test-reporter=@hyperfrontend/testing/reporter \
  --test-reporter-destination=stdout \
  'src/**/*.spec.ts'
```

The output is exactly what Node's [`spec`](https://nodejs.org/api/test.html#test-reporters) reporter prints, test by test and suite by suite, minus the coverage report that would otherwise follow the summary. One line says more than Node's does: when a spec file's process ends badly after its tests have passed, Node fails the file with the words "test failed" alone, and this reporter adds the exit code or the signal, so a crash at exit reads as `test failed: its process exited with code 3221225477 (0xC0000005)`.

Under [`runProjectTests`](https://www.hyperfrontend.dev/docs/libraries/testing/runner/#api-runProjectTests) the output ends with the tests and spec files that passed close to their time limit, and says nothing when there are none:

```text
passed above 80% of a time limit: 2
  src/server.spec.ts: 271.4 s of 300.0 s (90%)
  src/client.spec.ts > client > connects: 8.5 s of 10.0 s (85%)
```

A hand run has no limits to measure against and prints no such lines.

## Design

Node reports each evaluation of a module as a file of its own. A suite that calls [`jest.resetModules`](https://www.hyperfrontend.dev/docs/libraries/testing/#api-JestApi) therefore produces one coverage entry per generation, and a summary that counts every line of the module once per evaluation while crediting only the evaluation that ran it. The runner prints a merged table instead, built from the lcov report by [`mergeLcov`](https://www.hyperfrontend.dev/docs/libraries/testing/coverage/#api-mergeLcov) and [`renderCoverageTable`](https://www.hyperfrontend.dev/docs/libraries/testing/coverage/#api-renderCoverageTable), and printing both would show two different answers for the same run.

The reporter is an async generator that wraps an instance of Node's spec reporter: every event from the runner's stream is forwarded to it except `test:coverage`, and whatever the spec reporter renders is yielded as it comes. Nothing about pass, skip, todo or diagnostic output is changed, and a failure is changed only where it is a spec file's process ending, never where it is a test failing.
