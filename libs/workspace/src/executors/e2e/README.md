# e2e

Packs a library's build, installs the tarball into the project that tests it, and runs that project's suites on Node's test runner.

Each suite is handed the tarball's path in the environment as HF_E2E_TARBALL, so it can install it into a consumer outside the workspace. The build output is only read, so a task that reads the same build can run beside this one.

```json
{
  "e2e": {
    "executor": "@hyperfrontend/workspace:e2e",
    "dependsOn": ["^build"],
    "options": {
      "formats": [
        "cjs",
        "esm",
        "browser",
        {
          "name": "consumer",
          "specs": ["src/consumer.spec.ts"],
          "timeoutMs": 300000
        }
      ]
    }
  }
}
```

Every option, with its default, is listed under [`E2eExecutorOptions`](https://www.hyperfrontend.dev/docs/libraries/workspace/executors/e2e/#api-E2eExecutorOptions).

The browser suite preloads a DOM for the IIFE and UMD bundles, which needs jsdom installed beside [`@hyperfrontend/testing`](https://www.hyperfrontend.dev/docs/libraries/testing/).
