# version-check

Compares a project's manifest and changelog with what its commits call for, so CI can confirm that a push carried the bump its commits earn.

It writes nothing: it is the read-only half of the release flow.

```json
{
  "version-check": {
    "executor": "@hyperfrontend/workspace:version-check"
  }
}
```

Every option, with its default, is listed under [`VersionCheckExecutorOptions`](https://www.hyperfrontend.dev/docs/libraries/workspace/executors/version-check/#api-VersionCheckExecutorOptions).

A failing check names the remedy: run the project's version target and push again. In a workspace whose push steps run the version batch, `hf push` does both.
