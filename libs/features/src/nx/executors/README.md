# executors

Build a hyperfrontend feature's shell package and run its dev server from Nx targets with the [`build`](https://www.hyperfrontend.dev/docs/libraries/features/nx/executors/build/) and [`serve`](https://www.hyperfrontend.dev/docs/libraries/features/nx/executors/serve/) executors.

Both delegate to the SDK's headless CLI, `hf build` and `hf dev`.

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
