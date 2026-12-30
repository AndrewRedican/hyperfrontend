# init

Declare [`@hyperfrontend/features`](https://www.hyperfrontend.dev/docs/libraries/features/) in an Nx workspace's root `package.json`
with the [`init`](https://www.hyperfrontend.dev/docs/libraries/features/nx/generators/init/#api-initGenerator) generator, which `nx add` runs after
installing the package.

A declaration in any dependency section satisfies it and is never moved, so the [`devDependencies`](https://docs.npmjs.com/cli/v11/configuring-npm/package-json#devdependencies) entry `nx add` writes stays where it is. An undeclared package is added to [`dependencies`](https://docs.npmjs.com/cli/v11/configuring-npm/package-json#dependencies), pinned to a caret range on the plugin's own version. Repeat runs change nothing.

After installing, its callback checks that rollup's native binding for the current platform is present, and prints the command that installs it when it is not: `hf build` and the [`build`](https://www.hyperfrontend.dev/docs/libraries/features/nx/executors/build/) executor need it to bundle.

The root `package.json` is the only file it touches. The package resolves like any installed dependency, so no tsconfig path mapping is needed, and its generators and executors resolve by name without an `nx.json` plugin entry.

## Usage

```bash
nx add @hyperfrontend/features
# or directly
nx g @hyperfrontend/features:init
```
