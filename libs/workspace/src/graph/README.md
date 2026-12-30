# graph

The workspace graph records what a workspace is made of and how its parts reach one another, finely enough to trace a change to exactly the tasks it affects.

[`workspaceGraph`](https://www.hyperfrontend.dev/docs/libraries/workspace/graph/#api-workspaceGraph) builds it once per process from the files Git tracks or would track, less those `.hfignore` excludes, so nothing installed changes the graph of a commit.

| Node kind | Identity                                     | Read from                                                    |
| --------- | -------------------------------------------- | ------------------------------------------------------------ |
| project   | the project name                             | `project.json`, or a lone `package.json`                     |
| file      | workspace-relative POSIX path, with its role | `git ls-files`                                               |
| entry     | `<package>` or `<package>/<subpath>`         | the manifest's exports, cross-checked with the aliases       |
| external  | `<name>@<version>`                           | `package-lock.json`                                          |
| tool      | the executor a target runs                   | `project.json` targets, `hf.json` defaults, `executors.json` |
| config    | a configuration file or glob a target reads  | target inputs after the named inputs expand                  |
| task      | `<project>:<target>`                         | targets after the defaults merge                             |

Every import is a qualified edge: its kind (value, type, dynamic and so on), the [role](https://www.hyperfrontend.dev/docs/libraries/workspace/graph/#api-Role) of the file that drew it (production, spec, configuration) and what it resolved to. A project with a `package-lock.json` of its own that installs a workspace package from a registry depends on the installed package, not on the library.

## Affected analysis

[`selectAffected`](https://www.hyperfrontend.dev/docs/libraries/workspace/graph/#api-selectAffected) decides, for every task of a target, whether a change set selects it, and records the reason either way:

```text
$ npx hf graph explain api:test --base main
api:test is selected
    reachable-from-entry libs/core/src/parse.ts: libs/core/src/parse.ts reaches api:test: it is in the closure of the files the task reads
      via file:libs/api/src/index.ts → entry:@acme/core → file:libs/core/src/index.ts → file:libs/core/src/parse.ts

$ npx hf graph explain types:test --base main
types:test is skipped
    kind-irrelevant libs/core/src/parse.ts: libs/core/src/parse.ts does not reach types:test: reachable only through type-only imports, which test does not follow
```

A task is selected by a changed file it reads, directly or through imports, by a changed tool it runs, or by a changed manifest or configuration of a project it depends on. Three rules narrow what a task reads:

- A type-only import does not reach test or lint, which strip types before running.
- Build reaches its dependencies from production files alone.
- Only lint follows a project's lint configuration and the rules it imports.

What the graph cannot follow precisely it counts whole, and says so: a dynamic load it cannot name, a file that does not parse, a dangling import, a project re-exported whole, a cross-project cycle, an implicit dependency. A load of consumer code marked `import(/* hf-graph: opaque */ href)` draws no edge.

Shared files are judged by what their change does:

- **`hf.json`** selects a task only when the task resolves differently, or names the file as an input.
- **`tsconfig.base.json`** selects the readers of a changed alias. Any other change selects every task.
- **The root `package-lock.json`** selects the tasks of projects that import or declare a package installed differently. A package that ships a command or runs as an executor selects every task. A target that loads a package no import shows, such as a plugin, should name the lock file as an input.
- **The root `package.json`** acts through the lock file for its dependencies, and selects every task for any other change.

```bash
npx hf graph explain lib-logging:build --base main
npx hf graph affected --target test --base origin/main --explain
```

## Persisted state

[`buildState`](https://www.hyperfrontend.dev/docs/libraries/workspace/graph/#api-buildState) keeps the graph under `.hf/graph/`, keyed by each file's Git blob id, and reparses only files whose content changed. Two checkouts of one commit hold the same state, which `hf graph verify` checks in CI.

```bash
npx hf graph build
npx hf graph verify
npx hf graph status --json
```
