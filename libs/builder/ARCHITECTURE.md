# Architecture

How [`@hyperfrontend/builder`](https://www.hyperfrontend.dev/docs/libraries/builder/) turns one config into a package: its phases, where each import ends up, the output layout and what stops a build. For installation and a first build, see the [package overview](./README.md) and the [publishing tutorial](https://www.hyperfrontend.dev/docs/guides/publish-a-typescript-library-to-npm/).

---

## System Overview

[`build`](https://www.hyperfrontend.dev/docs/libraries/builder/#api-build) resolves the config once into a [`BuildContext`](https://www.hyperfrontend.dev/docs/libraries/builder/models/#api-BuildContext): the paths with their defaults filled, the entries found under `src/`, and the dependencies to bundle. It empties the output directory, runs three phases against the context, and writes the manifest's files list last, from what the output directory then holds.

| Phase                                                                       | Writes                                                                  | Steps, each an entry of its own                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| --------------------------------------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [`/bundle`](https://www.hyperfrontend.dev/docs/libraries/builder/bundle/)   | Every entry in every format, its declarations, the bundled dependencies | [`/bundle/entries`](https://www.hyperfrontend.dev/docs/libraries/builder/bundle/entries/), [`/bundle/externals`](https://www.hyperfrontend.dev/docs/libraries/builder/bundle/externals/), [`/bundle/dependencies`](https://www.hyperfrontend.dev/docs/libraries/builder/bundle/dependencies/), [`/bundle/rollup`](https://www.hyperfrontend.dev/docs/libraries/builder/bundle/rollup/), [`/bundle/declarations`](https://www.hyperfrontend.dev/docs/libraries/builder/bundle/declarations/), [`/bundle/dedupe`](https://www.hyperfrontend.dev/docs/libraries/builder/bundle/dedupe/) |
| [`/package`](https://www.hyperfrontend.dev/docs/libraries/builder/package/) | The manifest, the assets, the third-party licences                      | [`/package/json`](https://www.hyperfrontend.dev/docs/libraries/builder/package/json/), [`/package/assets`](https://www.hyperfrontend.dev/docs/libraries/builder/package/assets/), [`/package/licenses`](https://www.hyperfrontend.dev/docs/libraries/builder/package/licenses/)                                                                                                                                                                                                                                                                                                      |
| [`/bin`](https://www.hyperfrontend.dev/docs/libraries/builder/bin/)         | Each bin, and a native binary where one is asked for                    | [`/bin/script`](https://www.hyperfrontend.dev/docs/libraries/builder/bin/script/), [`/bin/native`](https://www.hyperfrontend.dev/docs/libraries/builder/bin/native/)                                                                                                                                                                                                                                                                                                                                                                                                                 |

Each phase is exported from the package root, so a custom build can run, skip or replace one. The phases take the context you create once:

```typescript
import { createBuildContext, runBundlePhase, runPackagePhase } from '@hyperfrontend/builder'

const ctx = createBuildContext(config)
const outputs = await runBundlePhase(ctx, config)
await runPackagePhase(ctx, config, outputs)
```

Called this way, nothing empties the output directory or writes the files list: both belong to [`build`](https://www.hyperfrontend.dev/docs/libraries/builder/#api-build).

---

## Design Principles

### 1. Your workspace's conventions are passed in

Which packages are your own is a function you supply as [`isWorkspacePackage`](https://www.hyperfrontend.dev/docs/libraries/builder/models/#api-BuildConfig-prop-isWorkspacePackage), and [`byPrefix`](https://www.hyperfrontend.dev/docs/libraries/builder/presets/#api-byPrefix) and [`byNames`](https://www.hyperfrontend.dev/docs/libraries/builder/presets/#api-byNames) cover the usual cases. Whether an asset is copied is another function, its [`condition`](https://www.hyperfrontend.dev/docs/libraries/builder/models/#api-AssetSpec-prop-condition). Beyond the `src/<path>/index.ts` layout, nothing about names or folders is assumed, so the same config shape builds a standalone library and every package of a monorepo.

### 2. One process per entry

Each entry is bundled in a forked Node.js process, one at a time and one format at a time, and so is each bundled dependency. The process returns its memory when it exits. Peak memory therefore follows the largest single entry rather than the whole library, and a library with dozens of entries builds in a container with little memory.

The cost is a process start for every entry in every format, with nothing run in parallel. A small library builds more slowly than it would in a single Rollup run.

### 3. Sharing code never changes behaviour

Bundling each entry on its own inlines a module into every entry that imports it. After bundling, [`dedupeSharedInternals`](https://www.hyperfrontend.dev/docs/libraries/builder/models/#api-BuildConfig-prop-dedupeSharedInternals), on by default, moves each of the library's own modules that several ESM or CJS entries carry into `_shared/<srcPath>/`, and points the entries at it. A module moves only when its copies are identical and the move creates no import cycle. Anything else stays inlined, so the worst case is the output as it was bundled.

---

## Where each import ends up

Every import in an ESM or CJS entry falls into one of four kinds. Each kind has a default and a switch to change it.

| Import                                                                                                                                                       | By default                                                            | To change it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A peer dependency                                                                                                                                            | Left as an import, and kept as a peer dependency                      | Nothing changes it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| A third-party dependency                                                                                                                                     | Left as an import, and kept in the dependencies                       | [`bundleAllDeps`](https://www.hyperfrontend.dev/docs/libraries/builder/models/#api-EsmConfig-prop-bundleAllDeps) on the format bundles it once into `_dependencies/<name>/` and removes it from the dependencies                                                                                                                                                                                                                                                                                                                                                 |
| A workspace package, as [`isWorkspacePackage`](https://www.hyperfrontend.dev/docs/libraries/builder/models/#api-BuildConfig-prop-isWorkspacePackage) decides | Inlined into each entry that imports it, and kept in the dependencies | [`filterWorkspaceDepsFromOutput`](https://www.hyperfrontend.dev/docs/libraries/builder/models/#api-BuildConfig-prop-filterWorkspaceDepsFromOutput) removes it from the dependencies. [`bundleAllDeps`](https://www.hyperfrontend.dev/docs/libraries/builder/models/#api-EsmConfig-prop-bundleAllDeps) builds it from its source once into `_dependencies/<name>/` instead of inlining it, and [`bundleWorkspaceDeps`](https://www.hyperfrontend.dev/docs/libraries/builder/models/#api-EsmConfig-prop-bundleWorkspaceDeps) set to `false` leaves it as an import |
| One of the library's own modules                                                                                                                             | Inlined, and moved into `_shared/` when several entries carry it      | [`dedupeSharedInternals`](https://www.hyperfrontend.dev/docs/libraries/builder/models/#api-BuildConfig-prop-dedupeSharedInternals) set to `false` keeps every entry self-contained                                                                                                                                                                                                                                                                                                                                                                               |

Without [`isWorkspacePackage`](https://www.hyperfrontend.dev/docs/libraries/builder/models/#api-BuildConfig-prop-isWorkspacePackage), every package counts as third-party. TypeScript is never bundled.

An IIFE or UMD bundle is meant for a page without a bundler, so it inlines everything except the externals its config lists, and each of those needs the global name the bundle reads it from.

---

## Output layout

| Path                                          | Holds                                                                                                                                                                         |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `index.mjs`, `index.cjs`, `index.d.ts`        | The root entry                                                                                                                                                                |
| `<subpath>/index.*`                           | Every other entry, at the path it was found at under `src/`                                                                                                                   |
| `bundle/index.iife.js`, `bundle/index.umd.js` | The IIFE and UMD bundles, each with a minified `.min.js` twin; [`output`](https://www.hyperfrontend.dev/docs/libraries/builder/models/#api-IifeConfig-prop-output) moves them |
| `_dependencies/<name>/`                       | Each bundled dependency, once per format                                                                                                                                      |
| `_shared/<srcPath>/`                          | The library's own modules that several entries share                                                                                                                          |
| `bin/`                                        | Each bin as `<name>.mjs`, `<name>.cjs` or `<name>.js`, and a native binary as `<name>.<platform>-<arch>`                                                                      |
| `package.json`                                | The manifest, written from everything above                                                                                                                                   |
| `THIRD_PARTY_LICENSES.md`                     | The licences of the third-party code the build inlined                                                                                                                        |

---

## What stops a build

Each of these throws, and [`build`](https://www.hyperfrontend.dev/docs/libraries/builder/#api-build) removes any output it had already cleaned:

- The output directory overlaps `src/`, the source `package.json` or the tsconfig.
- The output directory holds something other than an earlier build of this package. Set [`clean`](https://www.hyperfrontend.dev/docs/libraries/builder/models/#api-BuildConfig-prop-clean) to `false` when several builds share one directory.
- `tsc` reports an error while writing declarations.
- An entry's declarations name a symbol that another entry does not export, or re-export a name around a cycle of entries ([`/bundle/declarations`](https://www.hyperfrontend.dev/docs/libraries/builder/bundle/declarations/)).
- A key in the source `exports` names a module that is not an entry, or an entry that no ESM or CJS build produced ([`/package/json`](https://www.hyperfrontend.dev/docs/libraries/builder/package/json/)).
- An IIFE or UMD config lists an external without a global name, or selects more than one entry.
- A bin that asks for a native binary does not build the CJS format.
