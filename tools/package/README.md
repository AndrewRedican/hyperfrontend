# @hyperfrontend/package

This repository's executors and generators on top of [`@hyperfrontend/workspace`](../../libs/workspace/README.md): the build with the README the registry shows, the version flow with the compatibility document, and the generators that register a library across the repository. The `typecheck`, `test`, `publish`, `e2e` and `version-check` executors are the workspace package's own.

## Executors

| Executor        | Description                                                                                                 | Docs                                                                 |
| --------------- | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `build`         | The workspace package's build, then the README the registry shows                                           | [README](../../libs/workspace/src/executors/build/README.md)         |
| `version`       | The workspace package's version run, then the compatibility document                                        | [README](../../libs/workspace/src/executors/version/README.md)       |
| `version-batch` | The workspace package's batch with the compatibility document as a follow-up; the root `version:all` target | [README](../../libs/workspace/src/executors/version-batch/README.md) |

## Quick Start

```json
{
  "targets": {
    "build": {
      "executor": "@hyperfrontend/package:build",
      "options": {
        "esm": {},
        "cjs": {},
        "iife": { "entry": ".", "globalName": "MyLib" },
        "umd": { "entry": ".", "globalName": "MyLib" }
      }
    },
    "typecheck": {},
    "version": {},
    "publish": {}
  }
}
```

---

## Executor Details

### build

Format-centric build executor. All output formats are opt-in: nothing is built unless configured.

- **ESM/CJS**: Auto-discovers entry points from package.json exports
- **IIFE/UMD**: Requires explicit `entry` and `globalName`; inlines all dependencies by default

After the build of a project with a `publish` target, the output README is rewritten for the registry: the title becomes the package banner and the marked regions become committed visuals.

**Full documentation of the options:** [libs/workspace/src/executors/build/README.md](../../libs/workspace/src/executors/build/README.md)

### version

The workspace package's `version` executor with one follow-up: after the bump, `LIBRARY_COMPATIBILITY.md` is brought in line with the manifests and committed with it. The executor itself is idempotent, using `@hyperfrontend/versioning`:

- **npm as source of truth**: uses the npm registry to determine the current version, not git tags
- **Idempotency**: skips if the version is already published to npm
- **Recursion prevention**: skips if HEAD is a version commit for this project
- **Documentation stays out of the bump**: `docs`, `chore` and `build` commits never release on their own; a forced bump lists them
- **Dependent updates**: pins every workspace project that depends on the package to the new version

**Full documentation:** [libs/workspace/src/executors/version/README.md](../../libs/workspace/src/executors/version/README.md)

### version-batch

The workspace package's `version-batch` executor with the same follow-up. It is the step `npx hf push` runs before it pushes.

- **Affected detection**: versions every library a change between the base and head refs makes due a release, in dependency order
- **Batch commit**: creates a single commit for all version updates
- **Rollback on failure**: a failed run restores the working tree to what it was
- **Signal handling**: cleans up on interruption (Ctrl+C)

**Options:** [libs/workspace/src/executors/version-batch/README.md](../../libs/workspace/src/executors/version-batch/README.md)

**Usage:**

```bash
# Preview batch version changes
npx hf run hyperfrontend:version:all --dryRun

# Run batch versioning (typically done by npx hf push)
npx hf run hyperfrontend:version:all

# Release a change to the package artifact that no commit type would release,
# such as a readme: a forced patch, calculated from each published version
npx hf run hyperfrontend:version:all \
  --releaseAs=patch --libraries=lib-logging,lib-nexus
```

A forced bump is for a change that lives in the package artifact rather than its code. The version identifies the artifact, and the readme is part of it, but a `docs` commit never bumps on its own; naming the libraries and the bump is what says the change is worth shipping. The changelog entry then lists every commit attributed to the package since its last release, `docs` and `chore` included, so it says what changed rather than that nothing did.

---

## Commit Types and Versioning

The version executor uses the conventional preset of `@hyperfrontend/versioning`:

| Commit                                                   | Version impact                         |
| -------------------------------------------------------- | -------------------------------------- |
| A breaking change (`!` or `BREAKING CHANGE`)             | MAJOR; MINOR for a package below 1.0.0 |
| `feat`                                                   | MINOR                                  |
| `fix`, `perf`, `security`, `revert`                      | PATCH                                  |
| `docs`, `build`, `refactor`, `chore` and the other types | None                                   |

A library is also released, by a patch, when a releasable commit changes code it ships or the toolchain that builds it. The toolchain is what the `build` target in `hf.json` names through its `projects` inputs: the build executor of `tool-package`, the modules of `lib-builder` that shape a tarball (its `toolchain` named input, which `workspace/named-input-coverage` holds to the builder's sources), the builder's own manifest (the `toolchainManifest` named input) and the build executor of `lib-workspace`, whose list of the workspace's own packages decides what a build bundles. The manifest is an input of its own because only a release reads it: a build inside the workspace takes the builder's dependencies from the root install, so the pipeline leaves it out when it chooses what to verify.

The rest of each package orchestrates tasks, finds tools, reads manifests, empties the output directory before a build or manages memory and shapes no output, so a change there releases no other library. In `hf.json` those parts sit under the `engine` and `executorShared` inputs, which the version flow leaves out by name; a file added to any other `projects` input of the `build` target becomes toolchain, and a `fix` to it releases every library. See [the version executor](../../libs/workspace/src/executors/version/README.md#what-the-flow-assumes).

## Generators

The generators wrap the packaged ones of `@hyperfrontend/workspace` with this repository's conventions: the `@hyperfrontend` scope, the `lib-<name>` project name, the `type:` and `scope:` tags, the lint template, the compatibility block, the README badges and the registrations a published package needs. A bare name resolves to the wrapper here; `@hyperfrontend/workspace:<name>` reaches the packaged one. Each takes `--dry-run`.

| Generator          | What it does                                                                                  |
| ------------------ | --------------------------------------------------------------------------------------------- |
| `library`          | Creates a library; with `--publishable` it also runs `make-publishable`                       |
| `make-publishable` | Turns an internal library into a published package: build targets, E2E project, registrations |
| `rename`           | Renames a project and updates every reference                                                 |
| `move`             | Moves a project to another directory and updates every reference                              |

```bash
npx hf generate library --name=my-utils --type=util --description="..." \
  --publishable --compatibility=isomorphic
```

The options are in each generator's `schema.json` under `src/generators/`; [`.claude/skills/library-generators/SKILL.md`](../../.claude/skills/library-generators/SKILL.md) lists what `make-publishable` registers.

## Development

```bash
# Check and test the plugin
npx hf run-many -t typecheck,test -p tool-package

# Try it on a library
npx hf run lib-logging:build
```
