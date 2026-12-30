# publish

Publishes a library's build output to the npm registry, and skips a version the registry already has, so the same task can run again after a partial release.

```json
{
  "publish": {
    "executor": "@hyperfrontend/workspace:publish",
    "dependsOn": ["build"]
  }
}
```

Every option, with its default, is listed under [`PublishExecutorOptions`](https://www.hyperfrontend.dev/docs/libraries/workspace/executors/publish/#api-PublishExecutorOptions).

npm authenticates the publish itself: in CI through the package's trusted publisher and the job's identity token, elsewhere through a token in npm's configuration.

```bash
npx hf run my-utils:publish --dryRun
```
