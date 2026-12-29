# @hyperfrontend/versioning

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/badge.svg?project=lib-versioning" alt="Build">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/coverage.svg?project=lib-versioning" alt="Coverage">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/versioning">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/versioning/version.svg" alt="npm version">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/sizes/versioning/">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/versioning/size.svg" alt="Size">
  </a>
</p>
<p align="center">
  <!-- ALL-CONTRIBUTORS-BADGE:START - Do not remove or modify this section -->
  <a href="#contributors">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/contributors.svg" alt="All Contributors">
  </a>
  <!-- ALL-CONTRIBUTORS-BADGE:END -->
  <a href="https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/versioning/license.svg" alt="License">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/versioning">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/versioning/downloads.svg" alt="npm downloads">
  </a>
  <a href="https://github.com/AndrewRedican/hyperfrontend">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/stars.svg" alt="GitHub stars">
  </a>
  <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/versioning/node.svg" alt="Node Version">
  <a href="https://www.hyperfrontend.dev/docs/sizes/versioning/#exports">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/versioning/tree-shaking.svg" alt="Tree Shakeable">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/sizes/versioning/">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/versioning/unpacked.svg" alt="Unpacked size">
  </a>
</p>

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/libraries/versioning/">
    <img width="640" height="360" src="https://www.hyperfrontend.dev/media/versioning-cascade/hero.gif" alt="One commit header, feat(api)!: drop v1, typed at the top of a cascade; its parts fall into type, scope, breaking and subject tiles, feat and true converge into a major bump, the version 2.4.1 rolls to 3.0.0, and the changelog line assembles from the tiles, with the package function that performs each step named beside the row it produces">
  </a>
</p>

Turns conventional commits into the next version and changelog entry, and ships the cz and cl commands that write and check those commits.

• 👉 See [**documentation**](https://www.hyperfrontend.dev/docs/libraries/versioning/)
• 👉 See [**guides & tutorials**](https://www.hyperfrontend.dev/docs/guides/?package=%40hyperfrontend%2Fversioning)

## What is @hyperfrontend/versioning?

[`@hyperfrontend/versioning`](https://www.hyperfrontend.dev/docs/libraries/versioning/) releases a package from its commit history: it reads the conventional commits since the last release, works out the next version, writes it to package.json with a new changelog entry, and commits the result. Two commands, [`cz`](https://www.hyperfrontend.dev/docs/libraries/versioning/bin/) and [`cl`](https://www.hyperfrontend.dev/docs/libraries/versioning/bin/), write and check those commits in the first place. It prepares a release; publishing it is left to you.

### Key Features

- **[Commits written and checked by one rule set](https://www.hyperfrontend.dev/docs/libraries/versioning/bin/)** - `npx cz` builds a message from prompts, with scope choices taken from the staged files, and `npx cl` enforces the same rules in a `commit-msg` hook
- **[A release in one call](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/)** - read the published version, collect the commits since, bump, write the changelog and commit, with a dry run that writes nothing
- **[No tags needed](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/#the-default-release)** - the commits since a release start at the commit npm recorded when it was published
- **[Monorepo attribution](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/classify/)** - each project's changelog lists the commits that concern it, by scope, touched files or a dependency's changes
- **[Changelogs as data](https://www.hyperfrontend.dev/docs/libraries/versioning/changelog/)** - parse CHANGELOG.md into entries, sections and items, edit them, and write them back in a stable layout
- **[Links for any Git host](https://www.hyperfrontend.dev/docs/libraries/versioning/repository/)** - compare, commit, issue and file links for GitHub, GitLab, Bitbucket, Azure DevOps, Forgejo and self-hosted instances
- **[Semver the way npm reads it](https://www.hyperfrontend.dev/docs/libraries/versioning/semver/)** - parse, compare and bump versions, and test them against npm ranges
- **No third-party dependencies** - every runtime dependency is another hyperfrontend package

### Architecture Highlights

The parsers read their input one character at a time instead of through regular expressions, so no input can make them backtrack, and each rejects oversized input before it starts. Git and npm only ever receive arguments that passed an allowlist. A release that cannot reach the registry stops rather than treat the package as unpublished.

👉 See the [architecture guide](https://www.hyperfrontend.dev/docs/libraries/versioning/architecture/) for the design principles, the release sequence and the input limits.

## Why Use @hyperfrontend/versioning?

A JavaScript project usually assembles this from several tools: [commitizen](https://github.com/commitizen/cz-cli) and [cz-conventional-changelog](https://github.com/commitizen/cz-conventional-changelog) to write commits, [commitlint](https://github.com/conventional-changelog/commitlint) to check them, and a release tool to turn them into versions and changelogs. Each brings its own configuration, and the writer and the checker have to be kept agreeing. Here one `commit.config.{js,mjs,cjs}` file configures both commands, and the [migration guide](https://www.hyperfrontend.dev/docs/guides/replace-commitizen-and-commitlint/) replaces the commit tools with this one.

The release is not a pipeline you accept whole, either. The commit parser, the bump rule, the changelog model and the registry client work on their own, and a flow's steps can be reordered, replaced or added to.

It does not publish to npm or create a release on your Git host. For a monorepo that wants versioning and publishing as commands, [`@hyperfrontend/workspace`](https://www.hyperfrontend.dev/docs/libraries/workspace/) runs this package's flow as its version target.

## Installation

```bash
npm install --save-dev @hyperfrontend/versioning
```

## Quick Start

### Write and check commits

```bash
git add src/
npx cz
```

`npx cz` prompts for each part of the message, previews it and commits it. A `commit-msg` hook that runs `npx cl "$1"` refuses messages that break the rules. The [CLIs page](https://www.hyperfrontend.dev/docs/libraries/versioning/bin/) has both commands' flags and exit codes.

### Work out a release

```typescript
import { createConventionalFlow, executeFlow } from '@hyperfrontend/versioning'

const flow = createConventionalFlow({ dryRun: true })
const result = await executeFlow(flow, 'lib-utils', process.cwd(), {
  projectRoot: 'libs/utils',
})

console.log(result.state.nextVersion ?? 'no release needed')
```

Without [`dryRun`](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/models/#api-FlowConfig-prop-dryRun), the same call writes package.json and CHANGELOG.md and commits them. The [flow page](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/) lists the steps and how a run fails.

### Use the parts

```typescript
import { getSemverBump, parseConventionalCommit } from '@hyperfrontend/versioning/commits'
import { format, increment, parseVersionStrict } from '@hyperfrontend/versioning/semver'

const commit = parseConventionalCommit('feat(api)!: drop v1')
const bump = getSemverBump(commit.type, commit.breaking) // 'major'

format(increment(parseVersionStrict('2.4.1'), bump)) // '3.0.0'
```

## API Overview

Each concern is its own import path, such as [`@hyperfrontend/versioning/semver`](https://www.hyperfrontend.dev/docs/libraries/versioning/semver/), and the root entry re-exports them all.

| Entry                                                                               | For                                                                                         |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| [`commits`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/)       | Parsing, validating, formatting and attributing commits, and the interactive commit session |
| [`changelog`](https://www.hyperfrontend.dev/docs/libraries/versioning/changelog/)   | Reading, editing and writing CHANGELOG.md                                                   |
| [`semver`](https://www.hyperfrontend.dev/docs/libraries/versioning/semver/)         | Parsing, comparing and bumping versions, and npm ranges                                     |
| [`flow`](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/)             | Releases: the presets, the steps and the executor that runs them                            |
| [`git`](https://www.hyperfrontend.dev/docs/libraries/versioning/git/)               | History, tags and status; staging, committing and tagging                                   |
| [`registry`](https://www.hyperfrontend.dev/docs/libraries/versioning/registry/)     | What npm has published                                                                      |
| [`workspace`](https://www.hyperfrontend.dev/docs/libraries/versioning/workspace/)   | A monorepo's packages, their dependency graph and cascading bumps                           |
| [`repository`](https://www.hyperfrontend.dev/docs/libraries/versioning/repository/) | Compare, commit, issue and file links from a remote URL                                     |

Every model, option, step and result type is in the [API reference](https://www.hyperfrontend.dev/docs/libraries/versioning/#api-reference).

## Limitations

- **Commit and tag messages are ASCII.** Accented letters, emoji and any other character outside printable ASCII are dropped before git sees the message, and a `"` or `\` is recorded with a backslash before it. This applies to `npx cz` and to the release commit.
- **Paths are restricted.** A path holding anything but letters, digits, `/ \ - _ .` and spaces makes the git operations throw, so a project kept in a folder such as `packages/@acme/app` cannot be released.

## Compatibility

<!-- hf:media start id="runtimes" scene="runtimes-versioning" asset="runtimes" docs="#compatibility" alt="Runs in Node.js 22 or later; not a target for evergreen browsers and web workers" -->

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

**📖 [Full documentation](https://www.hyperfrontend.dev/docs/libraries/versioning)**

- Uses [@hyperfrontend/questions](https://github.com/AndrewRedican/hyperfrontend/tree/main/libs/questions) to power the interactive [`cz`](https://www.hyperfrontend.dev/docs/libraries/versioning/bin/) authoring session
- Uses [@hyperfrontend/project-scope](https://github.com/AndrewRedican/hyperfrontend/tree/main/libs/project-scope) for its virtual file system

## License

[MIT](https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md)
