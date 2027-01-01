# @hyperfrontend/workspace

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/badge.svg?project=lib-workspace" alt="Build">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/coverage.svg?project=lib-workspace" alt="Coverage">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/workspace">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/workspace/version.svg" alt="npm version">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/sizes/workspace/">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/workspace/size.svg" alt="Size">
  </a>
</p>
<p align="center">
  <!-- ALL-CONTRIBUTORS-BADGE:START - Do not remove or modify this section -->
  <a href="#contributors">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/contributors.svg" alt="All Contributors">
  </a>
  <!-- ALL-CONTRIBUTORS-BADGE:END -->
  <a href="https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/workspace/license.svg" alt="License">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/workspace">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/workspace/downloads.svg" alt="npm downloads">
  </a>
  <a href="https://github.com/AndrewRedican/hyperfrontend">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/stars.svg" alt="GitHub stars">
  </a>
  <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/workspace/node.svg" alt="Node Version">
  <a href="https://www.hyperfrontend.dev/docs/sizes/workspace/#exports">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/workspace/tree-shaking.svg" alt="Tree Shakeable">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/sizes/workspace/">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/workspace/unpacked.svg" alt="Unpacked size">
  </a>
</p>

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/libraries/workspace/">
    <img width="640" height="360" src="https://www.hyperfrontend.dev/media/workspace-reach/hero.gif" alt="Five project tiles joined by the edges of their imports, each with its test task, under the command hf affected -t test. A file in core changes and the change travels every import that leaves core: it arrives at api through a value import and at cli through an import a spec makes, and both tasks light; it fades along the dashed type-only import to types, whose task stays dark; it carries on from api to web. A caption under the graph names the rule at each step, and the count beside selectAffected ends at 3 of 5">
  </a>
</p>

Runs the tasks of a TypeScript monorepo and releases its packages from a graph of what reaches what.

👉 [**Documentation**](https://www.hyperfrontend.dev/docs/libraries/workspace/) · [**API reference**](https://www.hyperfrontend.dev/docs/libraries/workspace/#api-reference) · [**Guides**](https://www.hyperfrontend.dev/docs/guides/?package=%40hyperfrontend%2Fworkspace) · [**Architecture**](https://www.hyperfrontend.dev/docs/libraries/workspace/architecture/)

## What is @hyperfrontend/workspace?

[`@hyperfrontend/workspace`](https://www.hyperfrontend.dev/docs/libraries/workspace/) is the `hf` command line for a TypeScript monorepo. It runs a project's tasks, runs only the tasks a change affects, scaffolds libraries, and versions and publishes them from their commits.

### Key Features

- **Affected analysis that explains itself** - every task a change selects or skips carries the rule and the file behind the decision
- **Releases from commits** - the version flow reads conventional commits, pins dependents, writes the changelog and commits the bump
- **The package lifecycle as targets** - typecheck, test, build, e2e, publish, version-check and version, named once in `hf.json`
- **Generators that compose** - scaffold, make publishable, rename and move, callable by name from a generator of your own
- **Git hooks as typed steps** - one `hooks.config.ts` for commit and push checks, with skips that are never silent
- **Lint rules on the graph** - module boundaries, dependency checks and portable shell lines, for [`@hyperfrontend/linter`](https://www.hyperfrontend.dev/docs/libraries/linter/)
- **Your own executors and generators** - a TypeScript function and a schema, loaded from source with no build step

### Architecture Highlights

The graph records each import with its kind and the role of the file that drew it. So a spec's import reaches the test target and not the build, a type-only import reaches neither test nor lint, and what cannot be followed precisely is counted whole and reported as such. The [architecture guide](https://www.hyperfrontend.dev/docs/libraries/workspace/architecture/) covers the graph, the runner and how executors are loaded by name.

## Why Use @hyperfrontend/workspace?

Nx and Turborepo decide what a change affects project by project, and use a task cache to avoid repeating work. `hf` follows imports file by file instead, so a CI run that skipped a task can say why, and a wrong selection names the rule to revisit.

It also covers what those tools leave to other packages: scaffolding, the e2e check of a packed tarball, Git hooks, and releases from conventional commits, all through targets named once in `hf.json`.

In exchange it keeps no cache and loads no plugins: a workspace extends it with its own executors and generators instead.

## Installation

```bash
npm install --save-dev @hyperfrontend/workspace
```

Requires Node.js 24.24 or later. The peers are optional, so install the ones the workspace uses:

- [`@hyperfrontend/testing`](https://www.hyperfrontend.dev/docs/libraries/testing/) for the test and e2e executors, and jsdom beside it for a browser e2e suite;
- [`@hyperfrontend/linter`](https://www.hyperfrontend.dev/docs/libraries/linter/) for the inferred lint target;
- prettier for the format command and the generators.

The type check and the build run on the TypeScript the package itself depends on, so the root may carry whatever TypeScript the editor wants, or none.

## Quick Start

In a repository with a root `package.json`:

```bash
npx hf generate workspace
npm install
npx hf generate library my-utils --publishable
npx hf run my-utils:test
npx hf affected -t test
```

The first command writes `hf.json` and the base configurations. The affected run compares with `origin/main` unless `--base` names another revision. See [the commands](https://www.hyperfrontend.dev/docs/libraries/workspace/cli/), and [writing an executor or generator](https://www.hyperfrontend.dev/docs/libraries/workspace/runner/).

## API Overview

| Entry                                                                                                      | What it is                                                                                        |
| ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| [`@hyperfrontend/workspace`](https://www.hyperfrontend.dev/docs/libraries/workspace/)                      | The contract: the types an executor or generator of your own is written against                   |
| [`/cli`](https://www.hyperfrontend.dev/docs/libraries/workspace/cli/)                                      | The command line as a function                                                                    |
| [`/runner`](https://www.hyperfrontend.dev/docs/libraries/workspace/runner/)                                | Executors and generators by name; one task, many in order, the affected run                       |
| [`/progress`](https://www.hyperfrontend.dev/docs/libraries/workspace/progress/)                            | The stages of a run and the view of it: the stop, the task lines, the matrix                      |
| [`/git-hooks`](https://www.hyperfrontend.dev/docs/libraries/workspace/git-hooks/)                          | Git hooks as typed steps: the configuration, the runner behind the hooks and the push, the stubs  |
| [`/graph`](https://www.hyperfrontend.dev/docs/libraries/workspace/graph/)                                  | The workspace graph, its persisted state and the affected analysis                                |
| [`/hooks`](https://www.hyperfrontend.dev/docs/libraries/workspace/hooks/)                                  | Loads a workspace's TypeScript from source, for scripts of your own                               |
| [`/lint`](https://www.hyperfrontend.dev/docs/libraries/workspace/lint/)                                    | The projects rule family and the readers a rule of your own shares with it                        |
| [`/generators`](https://www.hyperfrontend.dev/docs/libraries/workspace/generators/)                        | The helpers a local generator composes the packaged ones with; one entry per generator beneath it |
| [`/executors/build`](https://www.hyperfrontend.dev/docs/libraries/workspace/executors/build/) and siblings | One entry per executor, each with its schema                                                      |
| `hf`                                                                                                       | The command line                                                                                  |

## Limitations

- No task cache, local or remote: a task runs every time it is asked for.
- Target configurations (`--configuration`) are refused; a target has one shape.
- The graph reads TypeScript and JavaScript imports; a dependency carried only through another language is counted whole, as a fallback, and reported as such.
- Installed packages are read from npm's `package-lock.json` alone.
- The affected analysis of a historical range is exact only when the working tree is that range's head.

## Compatibility

Requires Node.js 24.24 or later. There is no browser build.

<!-- hf:media start id="runtimes" scene="runtimes-workspace" asset="runtimes" docs="#compatibility" alt="Runs in Node.js 24 or later; not a target for evergreen browsers and web workers" -->

| Environment     | Supported |
| --------------- | :-------: |
| Node.js >= 24   |    ✅     |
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

| Format | File         | Tree-Shakeable |
| ------ | ------------ | :------------: |
| ESM    | `index.mjs`  |       ✅       |
| CJS    | `index.cjs`  |       ❌       |
| Bin    | `bin/hf.mjs` |       ❌       |

## Part of hyperfrontend

This library is part of the [hyperfrontend](https://github.com/AndrewRedican/hyperfrontend) monorepo.

The documentation is also published as plain [Markdown](https://www.hyperfrontend.dev/docs/libraries/workspace.md), indexed with the rest of the site in [llms.txt](https://www.hyperfrontend.dev/llms.txt).

## License

[MIT](https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md)
