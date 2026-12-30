# typecheck

Runs the TypeScript compiler over a project without emitting files: its library configuration and, when the project has one, its spec configuration.

Specs run with their types stripped, so this is the one step that type checks them.

```json
{
  "typecheck": {
    "executor": "@hyperfrontend/workspace:typecheck"
  }
}
```

Every option, with its default, is listed under [`TypecheckExecutorOptions`](https://www.hyperfrontend.dev/docs/libraries/workspace/executors/typecheck/#api-TypecheckExecutorOptions).

[Source overrides](https://www.hyperfrontend.dev/docs/libraries/workspace/hooks/#source-overrides) apply: the check reads the overridden packages from their sources.
