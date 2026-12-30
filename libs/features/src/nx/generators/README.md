# generators

Set up hyperfrontend in an Nx workspace with generators: [`init`](https://www.hyperfrontend.dev/docs/libraries/features/nx/generators/init/) declares the SDK dependency, and [`feature`](https://www.hyperfrontend.dev/docs/libraries/features/nx/generators/feature/) scaffolds a feature through the SDK's headless `hf init`.

Both generators stage every write in the Nx tree, so `nx g ... --dry-run` previews the change without touching the disk. When the workspace has `@nx/devkit`, staged files are formatted with it and installs run through its [`installPackagesTask`](https://nx.dev/reference/core-api/devkit/documents/installPackagesTask); otherwise built-in equivalents take over. Each generator returns a callback that Nx runs after writing, which installs dependencies only when the root manifest changed.

## Usage

```bash
nx g @hyperfrontend/features:init
nx g @hyperfrontend/features:feature \
  --name=clock --contract=./clock.contract.json --entry=./src/main.ts --directory=apps/clock
```
