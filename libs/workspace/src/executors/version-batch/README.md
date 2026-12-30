# version-batch

Versions every library a change between two refs makes due a release, in dependency order, and records the bumps in one commit.

It stands down on the base branch itself, so a step that runs before every push, such as a push step of `hooks.config.ts`, can run it on every branch.

```json
{
  "version:all": {
    "executor": "@hyperfrontend/workspace:version-batch",
    "options": { "base": "origin/main" }
  }
}
```

Every option, with its default, is listed under [`VersionBatchExecutorOptions`](https://www.hyperfrontend.dev/docs/libraries/workspace/executors/version-batch/#api-VersionBatchExecutorOptions).

The commit carries the bumps alone, and a failed run restores the working tree to what it was.
