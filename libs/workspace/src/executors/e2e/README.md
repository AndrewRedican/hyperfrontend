# e2e

Packs a library's build, installs the tarball into the project that tests it, and runs that project's suites on Node's test runner. Each suite is handed the tarball's path in the environment as HF_E2E_TARBALL, so it can install it into a consumer outside the workspace. The tarball is written to `tmp/e2e-packs` at the workspace root and the build output is only read, so a task that reads the same build can run beside this one.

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

| Option             | What it does                                                                                                                                                                                                                                                                                                     |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--packageDir`     | The built package; defaults to the build output of the library this project implicitly depends on                                                                                                                                                                                                                |
| `--testDir`        | The e2e project; defaults to the project the task runs in                                                                                                                                                                                                                                                        |
| `--formats`        | What to run: the built-in [formats](https://www.hyperfrontend.dev/docs/libraries/workspace/executors/e2e/#api-E2eFormat) cjs, esm and browser run the conventional spec files, and an object names a suite of the project's own with its specs, a timeout, whether it needs the DOM and what it runs serially on |
| `--fileTimeout`    | Longest a spec file's process may live, in milliseconds; a file still alive then is ended and the run fails, naming the file, its last test and what it still held. Unset, a file is never bounded                                                                                                               |
| `--skipInstall`    | Reuses an install already in place                                                                                                                                                                                                                                                                               |
| `--cleanupTarball` | Removes the tarball afterwards; defaults to true                                                                                                                                                                                                                                                                 |

The browser suite preloads a DOM for the IIFE and UMD bundles, which needs jsdom installed beside [`@hyperfrontend/testing`](https://www.hyperfrontend.dev/docs/libraries/testing/). Where the workspace has not installed it, the run fails with the command that does.
