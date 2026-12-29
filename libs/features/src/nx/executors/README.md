# executors

Build a hyperfrontend feature's shell package and run its dev server from Nx targets with the [`build`](https://www.hyperfrontend.dev/docs/libraries/features/nx/executors/build/) and [`serve`](https://www.hyperfrontend.dev/docs/libraries/features/nx/executors/serve/) executors. Both delegate to the SDK's headless CLI, `hf build` and `hf dev`, and the dev server runs as a long-lived target.

```ts
import { runBuildExecutor, serveExecutor } from '@hyperfrontend/features/nx/executors'

const result = await runBuildExecutor({ config: './feature.config.json' }, context)
```

## Executors

| Executor                                                                             | Purpose                                                                                                        |
| ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| [`build`](https://www.hyperfrontend.dev/docs/libraries/features/nx/executors/build/) | Builds the feature's shell package against the executing project's root; explains a missing rollup binding.    |
| [`serve`](https://www.hyperfrontend.dev/docs/libraries/features/nx/executors/serve/) | Starts the dev server, yields the startup result, and keeps the servers alive until a shutdown signal arrives. |

When a build fails, the executor checks whether rollup's native binding for
the current platform is installed and, when it is missing, prints the exact
install command for the workspace's package manager on stderr.

## Usage

```json
{
  "targets": {
    "build": {
      "executor": "@hyperfrontend/features:build",
      "options": { "config": "./feature.config.json" }
    },
    "serve": {
      "executor": "@hyperfrontend/features:serve",
      "options": { "port": "4600" }
    }
  }
}
```

See the [`build`](./build/README.md) and [`serve`](./serve/README.md) docs for the full option tables.
