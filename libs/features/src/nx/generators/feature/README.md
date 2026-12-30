# feature

Turn an existing application into a hyperfrontend feature from Nx with the
[`feature`](https://www.hyperfrontend.dev/docs/libraries/features/nx/generators/feature/#api-featureGenerator) generator, which runs the SDK's headless `hf init` through the Nx
tree.

It resolves the config, loads the contract and wires the entry as `hf init` does, after declaring [`@hyperfrontend/features`](https://www.hyperfrontend.dev/docs/libraries/features/) in the root `package.json` if it is missing.

## Usage

```bash
nx generate @hyperfrontend/features:feature \
  --name=clock --contract=./clock.contract.json --entry=./src/main.ts --directory=apps/clock
```
