# test

Runs a project's suites on Node's built-in test runner through [`@hyperfrontend/testing`](https://www.hyperfrontend.dev/docs/libraries/testing/), and prints the coverage table and the reasons a run failed. It starts a Node process with the runtime's preload and loads the project's test configuration.

```json
{
  "test": {
    "executor": "@hyperfrontend/workspace:test"
  }
}
```

| Option                | What it does                                                                    |
| --------------------- | ------------------------------------------------------------------------------- |
| `--testConfig`        | The test configuration; defaults to `test.config.ts` in the project             |
| `--coverageDirectory` | Where coverage is written; defaults to `coverage/<project root>` under the root |

The runtime is resolved from the workspace that runs the task.

Where the clone overrides packages in `hf.local.json`, the test processes preload the resolution hook of this package, so the suites run on those sources; see the [hooks](../../hooks/README.md) entry for the file.
