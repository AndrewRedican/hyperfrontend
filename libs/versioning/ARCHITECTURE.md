# Architecture

How [`@hyperfrontend/versioning`](https://www.hyperfrontend.dev/docs/libraries/versioning/) is put together: pure parsers and arithmetic at the centre, git and npm at the edges, and a release flow that joins them.

## System Overview

```mermaid
---
config:
  theme: base
  themeVariables:
    fontSize: 12px
---
flowchart LR
    Person["A person committing<br/><i>npx cz, npx cl</i>"] --> Author["commits/author<br/>commits/validate"]
    Tool["A release tool<br/><i>executeFlow</i>"] --> Flow["flow<br/><i>steps run in order</i>"]
    Author --> Pure["commits, semver,<br/>changelog, repository<br/><i>pure: plain data in and out</i>"]
    Flow --> Pure
    Author --> Edges["git, registry, workspace<br/><i>edges: git, npm and the disk</i>"]
    Flow --> Edges
```

Two kinds of caller use the package. A person writing a commit runs `npx cz`, which drives the [author](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/author/) session, or has a `commit-msg` hook run `npx cl`. A release tool runs a [flow](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/), whose steps ask the edges what is published and what changed, compute the release from the pure entries, and write the result back through the edges.

## Design Principles

1. **Parsing and arithmetic are pure; commands live at the edges.** [`changelog`](https://www.hyperfrontend.dev/docs/libraries/versioning/changelog/), [`semver`](https://www.hyperfrontend.dev/docs/libraries/versioning/semver/), [`repository`](https://www.hyperfrontend.dev/docs/libraries/versioning/repository/) and the parsing, formatting and validation parts of [`commits`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/) take plain data and return new plain data. Only the edges, the author session and the flow steps touch the world outside the process, so the decisions a release makes can be tested without a repository.

2. **Parsers are bounded character scanners.** The commit, changelog and version parsers read their input one character at a time rather than through regular expressions, so no input can make them backtrack, and each rejects input over a fixed length before it starts. The limits are listed under [Input limits](#input-limits).

3. **No input can become a command.** git runs through `child_process.execFileSync` with an argument array and no shell. Refs, tag patterns, author strings, package names and versions are checked against an allowlist and a length limit before a command is built, and a value outside the allowlist throws rather than being escaped into place. Paths go after `--` and are read as literal pathspecs, and a message is the value of `-m`, so both pass as written apart from control characters. On Windows npm is a batch file that only a shell can start, so its allowlisted arguments are also quoted for that shell. The [git page](https://www.hyperfrontend.dev/docs/libraries/versioning/git/#injection-safety) lists each guard.

4. **A release never rests on an answer that was not given.** The registry client returns `null`, `false` or an empty list for a package or version that does not exist, and throws [`RegistryUnavailableError`](https://www.hyperfrontend.dev/docs/libraries/versioning/registry/models/#api-RegistryUnavailableError) when npm could not answer. The flow stops on the error instead of treating an unreachable registry as an unpublished package.

5. **A release writes to a virtual tree first.** Flow steps write through the [`@hyperfrontend/project-scope`](https://www.hyperfrontend.dev/docs/libraries/project-scope/) virtual file tree. The tree reaches disk when the flow finishes, or just before a step that needs the files on disk (the commit step); a failure discards the pending changes, and a dry run writes nothing and can report the diff.

## Module Composition

| Entry                                                                               | Owns                                                                                       | Uses                                                                                    |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| [`semver`](https://www.hyperfrontend.dev/docs/libraries/versioning/semver/)         | Version and range parsing, comparison, increments, formatting                              | Nothing in the package                                                                  |
| [`changelog`](https://www.hyperfrontend.dev/docs/libraries/versioning/changelog/)   | CHANGELOG.md tokenizing and parsing, the entry model, operations, comparison, serializing  | semver, repository (compare links)                                                      |
| [`commits`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/)       | Conventional commit parsing, validation, formatting, classification and the author session | git (author's commit, classifier's changed files)                                       |
| [`repository`](https://www.hyperfrontend.dev/docs/libraries/versioning/repository/) | Remote URL parsing and platform-specific compare, commit and issue links                   | [`@hyperfrontend/forge`](https://www.hyperfrontend.dev/docs/libraries/forge/) host data |
| [`git`](https://www.hyperfrontend.dev/docs/libraries/versioning/git/)               | The git client and the operations under it: log, tags, status, stage, commit, set-aside    | git, through execFileSync                                                               |
| [`registry`](https://www.hyperfrontend.dev/docs/libraries/versioning/registry/)     | The registry interface and the npm client with its cache                                   | npm view, through execFileSync                                                          |
| [`workspace`](https://www.hyperfrontend.dev/docs/libraries/versioning/workspace/)   | Package discovery, the dependency graph, cascade bumps, writing bumps to package.json      | semver, project-scope file tree                                                         |
| [`flow`](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/)             | Flow and step models, the built-in steps, presets, the executor                            | Every entry above                                                                       |
| [bin](https://www.hyperfrontend.dev/docs/libraries/versioning/bin/)                 | The cz and cl commands                                                                     | commits/author, commits/validate                                                        |

The root entry re-exports every entry; each entry also publishes its sub-entries as their own import paths, listed on its documentation page.

## Data Flow

[`createConventionalFlow`](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/#api-createConventionalFlow) produces the step list this sequence follows. Every step receives the same context (configuration, git client, registry, tree, logger) and the state earlier steps returned.

```mermaid
---
config:
  theme: base
  themeVariables:
    fontSize: 12px
---
sequenceDiagram
    participant Caller
    participant Executor as executeFlow
    participant Registry as registry
    participant Git as git
    participant Pure as commits, semver, changelog
    participant Tree as virtual tree

    Caller->>Executor: executeFlow(flow, projectName, workspaceRoot)
    Executor->>Tree: find the project and its package.json
    Executor->>Registry: fetch-registry: latest version and its gitHead
    Executor->>Git: resolve-repository: package.json or remote URL (when configured)
    Executor->>Git: analyze-commits: commits since gitHead
    Executor->>Pure: parse and classify each commit
    Executor->>Pure: calculate-bump: bump level, next version
    Executor->>Registry: check-idempotency: is the next version published?
    Executor->>Pure: generate-changelog: build the entry
    Executor->>Tree: update-packages, write-changelog
    Executor->>Tree: write pending files to disk
    Executor->>Git: create-commit: stage and commit only those files
    Executor->>Git: create-tag (skipped by the conventional preset)
    Executor-->>Caller: FlowResult (status, steps, state, changed files)
```

The [flow page](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/) explains where the commit range starts, what a failed or skipped step does, and how a dry run differs; the [steps page](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/steps/) says what each step reads and writes.

## Core Interfaces

A flow is a list of steps, and a step is a function from the shared context to a result. A step stops the flow by returning failed, and a thrown error counts as a failure too. Abbreviated from [`FlowStep`](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/models/#api-FlowStep) and [`FlowStepResult`](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/models/#api-FlowStepResult):

```typescript
import type { FlowContext, FlowState } from '@hyperfrontend/versioning/flow'

interface FlowStep {
  readonly id: string
  readonly name: string
  readonly execute: (context: FlowContext) => Promise<FlowStepResult>
  readonly skipIf?: (context: FlowContext) => boolean
  readonly continueOnError?: boolean
  readonly dependsOn?: readonly string[]
}

interface FlowStepResult {
  readonly status: 'success' | 'skipped' | 'failed'
  readonly stateUpdates?: Partial<FlowState>
  readonly message?: string
  readonly error?: Error
}
```

The executor's collaborators (the registry, the git client, the file tree and the logger) are interfaces, so a test or another tool can pass its own through [`ExecuteOptions`](https://www.hyperfrontend.dev/docs/libraries/versioning/flow/executor/#api-ExecuteOptions). The registry is the smallest. Abbreviated from [`Registry`](https://www.hyperfrontend.dev/docs/libraries/versioning/registry/models/#api-Registry):

```typescript
import type { VersionInfo } from '@hyperfrontend/versioning/registry'

interface Registry {
  getLatestVersion(packageName: string): Promise<string | null>
  isVersionPublished(packageName: string, version: string): Promise<boolean>
  getVersionInfo(packageName: string, version: string): Promise<VersionInfo | null>
}
```

## Input limits

| Input                      | Limit                | Over the limit                                                                                                                   |
| -------------------------- | -------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Commit message, parsed     | 10,240 characters    | [`parseConventionalCommit`](https://www.hyperfrontend.dev/docs/libraries/versioning/commits/#api-parseConventionalCommit) throws |
| Changelog file             | 1,048,576 characters | [`parseChangelog`](https://www.hyperfrontend.dev/docs/libraries/versioning/changelog/#api-parseChangelog) throws                 |
| Version string             | 256 characters       | [`parseVersion`](https://www.hyperfrontend.dev/docs/libraries/versioning/semver/#api-parseVersion) returns a failed result       |
| Version range              | 1,024 characters     | [`parseRange`](https://www.hyperfrontend.dev/docs/libraries/versioning/semver/#api-parseRange) returns a failed result           |
| Package name, registry     | 214 characters       | The npm client throws                                                                                                            |
| Commit or tag message, git | 10,000 characters    | The git operation throws                                                                                                         |
| Ref, path, author, pattern | See the git page     | The git operation throws                                                                                                         |

## Links

- [Package overview](https://www.hyperfrontend.dev/docs/libraries/versioning/)
- [CLIs: cz and cl](https://www.hyperfrontend.dev/docs/libraries/versioning/bin/)
- [How to release libraries from their commits](https://www.hyperfrontend.dev/docs/guides/release-libraries-from-their-commits/)
- [Contributing](https://github.com/AndrewRedican/hyperfrontend/blob/main/CONTRIBUTING.md)
- [Security policy](https://github.com/AndrewRedican/hyperfrontend/blob/main/SECURITY.md)
