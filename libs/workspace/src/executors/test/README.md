# test

Runs a project's suites on Node's built-in test runner through [`@hyperfrontend/testing`](https://www.hyperfrontend.dev/docs/libraries/testing/), and prints the coverage table and the reasons a run failed.

```json
{
  "test": {
    "executor": "@hyperfrontend/workspace:test"
  }
}
```

Every option, with its default, is listed under [`TestExecutorOptions`](https://www.hyperfrontend.dev/docs/libraries/workspace/executors/test/#api-TestExecutorOptions).

The runtime is resolved from the workspace that runs the task. [Source overrides](https://www.hyperfrontend.dev/docs/libraries/workspace/hooks/#source-overrides) apply: the suites run on the overridden sources.
