# build

Build a hyperfrontend feature's shell package from an Nx target with the build
executor, which runs the SDK's headless `hf build` in the project's root
directory.

When the build fails, it checks whether rollup's native binding for
the current platform is installed and, when it is missing, prints the exact
install command for the workspace's package manager on stderr.

## Usage

```json
{
  "targets": {
    "build": {
      "executor": "@hyperfrontend/features:build",
      "options": { "config": "./feature.config.json" }
    }
  }
}
```
