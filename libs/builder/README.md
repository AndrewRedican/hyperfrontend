# @hyperfrontend/builder

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/badge.svg?project=lib-builder" alt="Build">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/coverage.svg?project=lib-builder" alt="Coverage">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/builder">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/builder/version.svg" alt="npm version">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/sizes/builder/">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/builder/size.svg" alt="Size">
  </a>
</p>
<p align="center">
  <!-- ALL-CONTRIBUTORS-BADGE:START - Do not remove or modify this section -->
  <a href="#contributors">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/contributors.svg" alt="All Contributors">
  </a>
  <!-- ALL-CONTRIBUTORS-BADGE:END -->
  <a href="https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/builder/license.svg" alt="License">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/builder">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/builder/downloads.svg" alt="npm downloads">
  </a>
  <a href="https://github.com/AndrewRedican/hyperfrontend">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/stars.svg" alt="GitHub stars">
  </a>
  <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/builder/node.svg" alt="Node Version">
  <a href="https://www.hyperfrontend.dev/docs/sizes/builder/#exports">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/builder/tree-shaking.svg" alt="Tree Shakeable">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/sizes/builder/">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/builder/unpacked.svg" alt="Unpacked size">
  </a>
</p>

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/libraries/builder/">
    <img width="640" height="360" src="https://www.hyperfrontend.dev/media/builder-manifest/hero.gif" alt="Two source entries feed the builder one at a time; each fans out into its ESM, CJS and declaration files, the root entry also into the minified IIFE and UMD bundles; then a package.json sheet rises and wires connect every file that landed to the exports, main, types and files keys it produced">
  </a>
</p>

Composable, vendor-neutral build toolkit for TypeScript libraries, JS bins, and Node SEA native binaries.

👉 [**Documentation**](https://www.hyperfrontend.dev/docs/libraries/builder/) · [**API reference**](https://www.hyperfrontend.dev/docs/libraries/builder/#api-reference) · [**Guides**](https://www.hyperfrontend.dev/docs/guides/?package=%40hyperfrontend%2Fbuilder) · [**Architecture**](https://www.hyperfrontend.dev/docs/libraries/builder/architecture/)

## What is @hyperfrontend/builder?

[`@hyperfrontend/builder`](https://www.hyperfrontend.dev/docs/libraries/builder/) turns a TypeScript library's source folder into the folder you publish. Every `index.ts` under `src/` is an entry point. Each entry is bundled into the formats you ask for, with its declarations. Then the published `package.json` is written from the files that landed, so every path in it names a file that was built.

You call it as a function or run it as the `hf-build` command. A monorepo's own conventions, such as which packages belong to it, are passed in as functions instead of being assumed.

### Key Features

- **[A manifest written from the output](https://www.hyperfrontend.dev/docs/libraries/builder/package/json/)**: the exports map, the entry fields and the files list name what the build emitted, and a declared export that was not built fails the build
- **[Every entry, every format](https://www.hyperfrontend.dev/docs/libraries/builder/bundle/entries/)**: entry points come from the `src/` layout, and each is built as ESM, CJS, IIFE or UMD with declarations, from one config
- **[Self-contained packages](https://www.hyperfrontend.dev/docs/libraries/builder/architecture/#where-each-import-ends-up)**: bundle workspace and third-party dependencies into the package and drop them from its published dependencies; code that several entries share is written once
- **[Command-line tools](https://www.hyperfrontend.dev/docs/libraries/builder/bin/)**: an executable script from `src/bin/<name>.ts`, and optionally a Node single-executable binary for the platform the build runs on
- **[Bounded memory](https://www.hyperfrontend.dev/docs/libraries/builder/architecture/#2-one-process-per-entry)**: each entry is bundled in a child process of its own, so a library with many entries builds in a small container

### Architecture Highlights

- **[Phases you can call yourself](https://www.hyperfrontend.dev/docs/libraries/builder/architecture/#system-overview)**: [`build`](https://www.hyperfrontend.dev/docs/libraries/builder/#api-build) runs the bundle, package and bin phases in order; each is exported, so a custom build can run, skip or replace one.
- **[Sharing code never changes behaviour](https://www.hyperfrontend.dev/docs/libraries/builder/bundle/dedupe/)**: a module moves into a shared chunk only when its copies are identical and the move creates no import cycle; otherwise it stays where it was bundled.
- **A failed build leaves no output**: [`build`](https://www.hyperfrontend.dev/docs/libraries/builder/#api-build) removes the directory it cleaned before it rethrows.

The [architecture guide](https://www.hyperfrontend.dev/docs/libraries/builder/architecture/) covers the phases, where each kind of import ends up, the output layout and what stops a build.

## Why Use @hyperfrontend/builder?

Rollup and tsup turn entry files into bundles. The `package.json` that publishes those bundles stays yours to keep in step by hand: the exports map, the files list and the dependencies that were inlined, edited again with every new entry point or format. Here the build writes them.

In exchange the build is fixed. Sources are TypeScript and JSON through one plugin chain, with no plugin hook and no watch mode, so it suits libraries and command-line tools rather than applications.

## Installation

```bash
npm install --save-dev @hyperfrontend/builder
```

Rollup, its plugins and the TypeScript compiler that writes the declarations come with it.

## Quick Start

Beside your `package.json`, `tsconfig.json` and `src/index.ts`, describe the build in `builder.config.json`. Naming a format asks for it:

```json
{
  "projectRoot": ".",
  "workspaceRoot": ".",
  "tsConfig": "tsconfig.json",
  "outputPath": "dist",
  "esm": {},
  "cjs": {}
}
```

```bash
npx hf-build
```

```text
dist/
  index.cjs
  index.d.ts
  index.d.ts.map
  index.mjs
  package.json
```

`dist/package.json` is your manifest, with an exports map, entry fields and a files list added that point at those files. Publish that directory, not the project: `npm publish ./dist`.

To add an entry, create `src/node/index.ts` and list it beside the root in your source `exports` (`".": "./src/index.ts"` and `"./node": "./src/node/index.ts"`); the next build points each key at its built files. In a monorepo, call [`build`](https://www.hyperfrontend.dev/docs/libraries/builder/#api-build) and say which packages are your own:

```typescript
import { build, byPrefix } from '@hyperfrontend/builder'

await build({
  projectRoot: '/repo/libs/my-lib',
  workspaceRoot: '/repo',
  isWorkspacePackage: byPrefix('@my-scope/'), // inlined; the rest stay external
  filterWorkspaceDepsFromOutput: true, // not listed as dependencies
  esm: {},
  cjs: {},
})
```

The [publishing tutorial](https://www.hyperfrontend.dev/docs/guides/publish-a-typescript-library-to-npm/) takes one library from an empty folder to npm.

## API Overview

Import the root for the whole pipeline, and a subpath to run or replace one step of it.

| Entry                                                                             | What it is                                                                                                                               |
| --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| [`@hyperfrontend/builder`](https://www.hyperfrontend.dev/docs/libraries/builder/) | The pipeline: [`build`](https://www.hyperfrontend.dev/docs/libraries/builder/#api-build), the context it resolves, the result it returns |
| [`/bundle`](https://www.hyperfrontend.dev/docs/libraries/builder/bundle/)         | Entry discovery, externals, per-entry Rollup dispatch, declarations and the shared-internals dedupe, each an entry of its own beneath it |
| [`/package`](https://www.hyperfrontend.dev/docs/libraries/builder/package/)       | The output manifest, assets and third-party licences, each an entry of its own beneath it                                                |
| [`/bin`](https://www.hyperfrontend.dev/docs/libraries/builder/bin/)               | JavaScript bins and Node SEA native binaries                                                                                             |
| [`/memory`](https://www.hyperfrontend.dev/docs/libraries/builder/memory/)         | The opt-in memory monitor and the between-phases recovery primitive                                                                      |
| [`/presets`](https://www.hyperfrontend.dev/docs/libraries/builder/presets/)       | The predicate factories for classifying workspace packages                                                                               |
| [`/models`](https://www.hyperfrontend.dev/docs/libraries/builder/models/)         | The types every phase speaks: the config, the context, the result                                                                        |
| `hf-build`                                                                        | The command line, driving the pipeline from a JSON config                                                                                |

Every config field, phase signature and result type is in the [API reference](https://www.hyperfrontend.dev/docs/libraries/builder/#api-reference).

## Compatibility

[`@hyperfrontend/builder`](https://www.hyperfrontend.dev/docs/libraries/builder/) is a build-time tool for Node.js 22.24 or later and npm 8 or later.

<!-- hf:media start id="runtimes" scene="runtimes-builder" asset="runtimes" docs="#compatibility" alt="Runs in Node.js 22 or later; not a target for evergreen browsers and web workers" -->

| Environment     | Supported |
| --------------- | :-------: |
| Node.js >= 22   |    ✅     |
| Modern Browsers |    ❌     |
| Web Workers     |    ❌     |

<!-- hf:media end -->

| Operating System | Supported |
| ---------------- | :-------: |
| Linux            |    ✅     |
| macOS            |    ✅     |
| Windows          |    ✅     |

The Node.js floor follows the [Node.js support policy](https://www.hyperfrontend.dev/docs/node-support/).

### Output Formats

| Format | File        | Tree-Shakeable |
| ------ | ----------- | :------------: |
| ESM    | `index.mjs` |       ✅       |
| CJS    | `index.cjs` |       ❌       |

The `hf-build` command is a JavaScript bin and runs wherever Node.js does. Most of the package's unpacked size is a Linux x64 single-executable build of the same command, which no command points at.

## Part of hyperfrontend

This library is part of the [hyperfrontend](https://github.com/AndrewRedican/hyperfrontend) monorepo.

The documentation is also published as plain [Markdown](https://www.hyperfrontend.dev/docs/libraries/builder.md), indexed with the rest of the site in [llms.txt](https://www.hyperfrontend.dev/llms.txt).

## License

[MIT](https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md)
