# @hyperfrontend/project-scope

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/badge.svg?project=lib-project-scope" alt="Build">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/coverage.svg?project=lib-project-scope" alt="Coverage">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/project-scope">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/project-scope/version.svg" alt="npm version">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/sizes/project-scope/">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/project-scope/size.svg" alt="Size">
  </a>
</p>
<p align="center">
  <!-- ALL-CONTRIBUTORS-BADGE:START - Do not remove or modify this section -->
  <a href="#contributors">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/contributors.svg" alt="All Contributors">
  </a>
  <!-- ALL-CONTRIBUTORS-BADGE:END -->
  <a href="https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/project-scope/license.svg" alt="License">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/project-scope">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/project-scope/downloads.svg" alt="npm downloads">
  </a>
  <a href="https://github.com/AndrewRedican/hyperfrontend">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/stars.svg" alt="GitHub stars">
  </a>
  <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/project-scope/node.svg" alt="Node Version">
  <a href="https://www.hyperfrontend.dev/docs/sizes/project-scope/#exports">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/project-scope/tree-shaking.svg" alt="Tree Shakeable">
  </a>
</p>

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/libraries/project-scope/">
    <img width="640" height="360" src="https://www.hyperfrontend.dev/media/project-scope-detect/hero.gif" alt="Two chapters. First, confidence bars fill as three checkouts the package was never configured for are read: React, Vue and Svelte settle between 70 and 90 percent, SvelteKit stops at 20, Vite and the Nx workspace reach 100, and the test runner bar stays at zero. Then a script stages two writes and a delete into a virtual tree, a write outside the root is refused, listChanges reports three pending with nothing on disk, and one commitChanges lands them together">
  </a>
</p>

Reads a JavaScript or TypeScript project from disk: its type, frameworks and tools with confidence scores, and a file tree that buffers edits.

👉 [**Documentation**](https://www.hyperfrontend.dev/docs/libraries/project-scope/) · [**API reference**](https://www.hyperfrontend.dev/docs/libraries/project-scope/#api-reference) · [**Guides**](https://www.hyperfrontend.dev/docs/guides/?package=%40hyperfrontend%2Fproject-scope) · [**Architecture**](https://www.hyperfrontend.dev/docs/libraries/project-scope/architecture/)

## What is @hyperfrontend/project-scope?

It gives a code generator, codemod or editor extension the awareness it needs before touching a repository it did not create. Point it at a directory and it reports what is there: the kind of project, its frameworks, bundlers, test runners and monorepo tools. Each answer carries a confidence from 0 to 100 and the files and fields it rests on. Nothing is installed, built or run to find out.

```typescript
import { detectAll } from '@hyperfrontend/project-scope'

const { frontendFrameworks } = detectAll('./shop')
const react = frontendFrameworks.find((framework) => framework.id === 'react')
// { name: 'React', version: '18.2.0', confidence: 90, detectedFrom: [
//     { type: 'package.json', field: 'dependencies.react' },
//     { type: 'package.json', field: 'dependencies.react-dom' },
//     { type: 'directory', path: 'src/*.tsx or src/*.jsx' } ], ... }

const askTheUser = react === undefined || react.confidence < 70
```

Then it stages the tool's edits. A [`Tree`](https://www.hyperfrontend.dev/docs/libraries/project-scope/vfs/#api-Tree) holds writes, renames and deletes in memory and reads back as though they had landed, so the whole change set can be diffed and reviewed before any of it reaches the disk.

### Key Features

- **[Confidence and evidence](https://www.hyperfrontend.dev/docs/libraries/project-scope/heuristics/)** - Every verdict is scored from several signals and names the files behind it
- **[Staged file edits](https://www.hyperfrontend.dev/docs/libraries/project-scope/vfs/)** - Buffer writes, renames and deletes, diff them, then commit or discard the batch
- **[Technology detection](https://www.hyperfrontend.dev/docs/libraries/project-scope/tech/)** - Frontend, backend and legacy frameworks, bundlers, test runners, linters, type systems and monorepo tools
- **[Project classification](https://www.hyperfrontend.dev/docs/libraries/project-scope/heuristics/project-type/)** - Application, library, e2e suite, CLI tool or plugin
- **[Nx workspaces without Nx](https://www.hyperfrontend.dev/docs/libraries/project-scope/nx/)** - Reads `nx.json` and each `project.json` with no dependency on Nx
- **[Entry points and import graph](https://www.hyperfrontend.dev/docs/libraries/project-scope/heuristics/entry-points/)** - Where a project starts and how its files import each other
- **[Commands for your own CLI](https://www.hyperfrontend.dev/docs/libraries/project-scope/cli/)** - analyze, config, deps and tree behind one `run(argv)`
- **Zero runtime dependencies** - What it needs is bundled into the package

### Architecture Highlights

Analysis reads files and never runs them: a JavaScript or TypeScript config comes back as text. Detection results are cached per path, so a tool that changes the files and analyses them again calls [`clearAllCaches`](https://www.hyperfrontend.dev/docs/libraries/project-scope/core/#api-clearAllCaches) first. The tree confines every path to its root: one that climbs out, or passes through a symlink that resolves outside, throws before the change is buffered.

The [architecture guide](https://www.hyperfrontend.dev/docs/libraries/project-scope/architecture/) shows how the layers compose and what each one caches.

## Why Use @hyperfrontend/project-scope?

### A package.json does not say what a project is

A [`next`](https://www.npmjs.com/package/next) dependency might mean a Next.js application or a library of Next.js components. Checks written by hand start from the manifest and grow one special case at a time. Here dependencies, config files and directory layout are scored together, and the score tells your tool when to ask rather than assume: a plain Svelte project, whose `svelte.config.js` is SvelteKit's only sign, scores SvelteKit at 20.

### Generated changes you can review before they land

A generator that writes as it goes leaves half a scaffold behind when it fails. Through the tree, every change is staged, later reads see the staged state, and [`listChanges`](https://www.hyperfrontend.dev/docs/libraries/project-scope/vfs/#api-Tree-method-listChanges) and the diff helpers show the batch before [`commitChanges`](https://www.hyperfrontend.dev/docs/libraries/project-scope/vfs/#api-commitChanges) writes it. The interface follows the tree Nx generators receive, without depending on Nx.

### One answer for every kind of repository

The same calls read a standalone package, an Nx workspace, a Turborepo or a pnpm workspace. A tool handed one nested file can walk up to the project and the workspace it belongs to, then adapt to what it finds instead of asking its user to configure it.

## Installation

```bash
npm install @hyperfrontend/project-scope
```

## Quick Start

### Stage, review and commit

```typescript
import { commitChanges, createTree, formatUnifiedDiff, generateAllDiffs, rollbackChanges } from '@hyperfrontend/project-scope'

const tree = createTree('./my-project')
tree.write('src/version.ts', "export const version = '2.0.0'\n")
tree.rename('src/old.ts', 'src/renamed.ts')
tree.delete('src/deprecated.ts')

for (const diff of generateAllDiffs(tree)) console.log(formatUnifiedDiff(diff))

if (process.argv.includes('--dry-run')) rollbackChanges(tree)
else commitChanges(tree)
```

### Give your own binary the commands

The package installs no executable. Call [`run`](https://www.hyperfrontend.dev/docs/libraries/project-scope/cli/#api-run) from a bin file of your own:

```typescript
import { run } from '@hyperfrontend/project-scope/cli'

process.exitCode = run(process.argv.slice(2)).exitCode
// my-tool analyze ./my-project --format json
```

## API Overview

Import from the root or from a subpath; both tree-shake. The root re-exports every subpath's names except three: [`isWithinRoot`](https://www.hyperfrontend.dev/docs/libraries/project-scope/core/path/#api-isWithinRoot) and [`workspaceRelativePath`](https://www.hyperfrontend.dev/docs/libraries/project-scope/core/path/#api-workspaceRelativePath) come from [`/core/path`](https://www.hyperfrontend.dev/docs/libraries/project-scope/core/path/), and [`clearTechDetectionCache`](https://www.hyperfrontend.dev/docs/libraries/project-scope/tech/#api-clearTechDetectionCache) from [`/tech`](https://www.hyperfrontend.dev/docs/libraries/project-scope/tech/).

- [`analyzeProject`](https://www.hyperfrontend.dev/docs/libraries/project-scope/#api-analyzeProject): the whole report in one call, as an [`AnalysisResult`](https://www.hyperfrontend.dev/docs/libraries/project-scope/models/#api-AnalysisResult)
- [`/heuristics`](https://www.hyperfrontend.dev/docs/libraries/project-scope/heuristics/): project type with its evidence, frameworks, entry points and the import graph
- [`/tech`](https://www.hyperfrontend.dev/docs/libraries/project-scope/tech/): every detector, with a sub-entry per category such as [`/tech/frontend`](https://www.hyperfrontend.dev/docs/libraries/project-scope/tech/frontend/) or [`/tech/testing`](https://www.hyperfrontend.dev/docs/libraries/project-scope/tech/testing/)
- [`/project`](https://www.hyperfrontend.dev/docs/libraries/project-scope/project/) and [`/nx`](https://www.hyperfrontend.dev/docs/libraries/project-scope/nx/): manifests, config files, roots, directory walks and Nx workspace files
- [`/vfs`](https://www.hyperfrontend.dev/docs/libraries/project-scope/vfs/): the staged tree, diffs, commit and rollback, and in-memory trees for tests
- [`/cli`](https://www.hyperfrontend.dev/docs/libraries/project-scope/cli/): the commands behind [`run`](https://www.hyperfrontend.dev/docs/libraries/project-scope/cli/#api-run)
- [`/core`](https://www.hyperfrontend.dev/docs/libraries/project-scope/core/) and [`/models`](https://www.hyperfrontend.dev/docs/libraries/project-scope/models/): the file system, path, platform and process primitives, and the shared result types

Every export, option and return type is in the [API reference](https://www.hyperfrontend.dev/docs/libraries/project-scope/#api-reference).

## Limitations

- **A commit is not atomic.** It stops at the first change that fails and leaves the ones before it on disk, so validate before committing. See [a commit can stop part-way](https://www.hyperfrontend.dev/docs/libraries/project-scope/vfs/#a-commit-can-stop-part-way).
- **Versions are the declared ranges.** `^18.2.0` reads as `18.2.0`; the version installed in `node_modules/` is not consulted.
- **Configs that are code are not evaluated.** A value a JavaScript or TypeScript config computes when it loads is not available; load the file yourself when you need it.
- **The detectors are a fixed set.** A framework outside them is not reported, and a detector of your own cannot be registered.

## Compatibility

Runs in Node.js 22.24.0 or later and not in a browser; every file system operation uses the synchronous Node.js APIs.

<!-- hf:media start id="runtimes" scene="runtimes-project-scope" asset="runtimes" docs="#compatibility" alt="Runs in Node.js 22 or later; not a target for evergreen browsers and web workers" -->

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

## Part of hyperfrontend

This library is part of the [hyperfrontend](https://github.com/AndrewRedican/hyperfrontend) monorepo.

The documentation is also published as plain [Markdown](https://www.hyperfrontend.dev/docs/libraries/project-scope.md), indexed with the rest of the site in [llms.txt](https://www.hyperfrontend.dev/llms.txt).

## License

[MIT](https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md)
