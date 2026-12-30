# build

Builds a workspace library into a publishable package with [`@hyperfrontend/builder`](https://www.hyperfrontend.dev/docs/libraries/builder/), by rules that hold for every workspace.

The packages the workspace's own projects carry are first-party: inlined where a format asks, and left out of the published dependencies. The package's repository, bugs, homepage and author fields come from the root manifest wherever the root states them, with the package's directory added to the repository. Third-party licences are collected, and the project's README and changelog travel with the package.

```json
{
  "build": {
    "executor": "@hyperfrontend/workspace:build",
    "options": {
      "esm": { "bundleWorkspaceDeps": false },
      "cjs": { "bundleWorkspaceDeps": false },
      "iife": { "entry": ".", "globalName": "AcmeMyUtils" },
      "rootAssets": ["LICENSE.md"]
    }
  }
}
```

Every option, with its default, is listed under [`BuildExecutorOptions`](https://www.hyperfrontend.dev/docs/libraries/workspace/executors/build/#api-BuildExecutorOptions).

Each format is omitted to skip it. The options of a format are [the builder's own](https://www.hyperfrontend.dev/docs/libraries/builder/).
