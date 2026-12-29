# graph

The workspace graph records what a workspace is made of and how its parts reach one another, finely enough to trace a change to exactly the tasks it affects. The graph is the workspace's own, and its edges are qualified more finely than a project-level graph can be.

[`workspaceGraph`](https://www.hyperfrontend.dev/docs/libraries/workspace/graph/#api-workspaceGraph) builds it once per process from the files git tracks or would track (less `.hfignore`), the `project.json` and `package.json` files among them, `tsconfig.base.json`, `hf.json` and `package-lock.json`, and for a project that installs for itself its own lock file and the TypeScript configurations at its root.

| Node kind | Identity                                     | Read from                                                    |
| --------- | -------------------------------------------- | ------------------------------------------------------------ |
| project   | the project name                             | `project.json`, or a lone `package.json`                     |
| file      | workspace-relative POSIX path, with its role | `git ls-files`                                               |
| entry     | `<package>` or `<package>/<subpath>`         | the manifest's exports, cross-checked with the aliases       |
| external  | `<name>@<version>`                           | `package-lock.json`                                          |
| tool      | the executor a target runs                   | `project.json` targets, `hf.json` defaults, `executors.json` |
| config    | a configuration file or glob a target reads  | target inputs after the named inputs expand                  |
| task      | `<project>:<target>`                         | targets after the defaults merge                             |

A path alias of `tsconfig.base.json` names a library's source to every file but those of a project that takes the package from a registry for itself. Such a project has a `package-lock.json` of its own that installs the package from a registry, no TypeScript configuration at its root that extends the base one, and no target running the engine's test or e2e executor, which load files through the aliases.

There the name is the installed package, in the project's imports and in its manifest, so a change to the library selects none of its tasks. Its lint configuration is the exception, since the lint command loads it under the aliases. All of this is read from tracked files, so the graph of a commit does not depend on what a checkout has installed.

## Two views of the same imports

The graph keeps the project edges a project-level tool would draw (static, dynamic, implicit) and, beside them, every qualified edge in one canonical order: from a file to the file, entry or installed package it imports, or from a project to the projects it declares, the packages its manifest depends on, the tools its targets run and the configuration its inputs name.

Each record carries its kind (value, type, side effect, re-export, dynamic, unresolved, manifest, declared, tool, config), the role of the file that drew it, what it resolved to and its evidence. The records between a project and each node outside it are grouped by kind and role, so an import from a spec is visible as such rather than collapsed into one project dependency.

A file's role (production, spec, test config, lint config, build config, script, docs, asset) derives from the exclusions of the production [named input](https://www.hyperfrontend.dev/docs/libraries/workspace/graph/#api-Role) in `hf.json` plus fixed patterns. Imports are parsed once and remembered under `node_modules/.cache/`: a file whose size and modification time are unchanged is not read again, and one whose content hash is unchanged is not parsed again.

## Affected analysis

[`selectAffected`](https://www.hyperfrontend.dev/docs/libraries/workspace/graph/#api-selectAffected) decides, for every task of a target, whether a change set selects it, and writes the reason either way. A task is selected by a changed file among its own inputs, by a changed file of another project its closure reaches, by a changed implementation of a tool it runs, by a changed manifest or configuration of a project it depends on, by a global configuration file, or because a task it runs after is selected.

A global configuration file is judged when its base content is given, and selects every task otherwise. `hf.json` selects a task only if it resolves differently (executor, inputs, dependencies) or names the file as an input. `tsconfig.base.json`, where only its path aliases differ, selects a task only if it reads a file importing through an alias that changed, or names the file as an input, which is how a target whose tool reads the alias table as a whole asks to run on any change to it. A change to anything else in that file selects every task.

The root `package-lock.json` is judged by what it installs. A package at the top level is installed differently when anything it reaches through its dependencies, optional and peer ones included, each resolved the way Node.js resolves it, differs in version or integrity, or in which package depends on which. A package that only moved between a nested and a hoisted place is installed the same.

A package installed differently selects the tasks reading a file that imports it and every task of a project whose manifest declares it. A package that holds code also selects every task of a project that imports it and every task using a project that imports or declares it: one that reads a file of that project, runs a tool that project implements or its implementation reaches, or names that project as an input. A project can load such a package where no import shows it, in a preload or a worker. A types package selects no task that way, and counts for the importers of the package it describes. A project that takes the package from its own install is left out.

Three kinds of package reach a task in a way no import shows, and select every task: one that ships a command, one a target runs as its executor, and one that is declared yet imported nowhere by name. A package nothing declares and nothing imports counts only through the packages that depend on it. Two lock files of different [`lockfileVersion`](https://www.hyperfrontend.dev/docs/libraries/workspace/graph/#api-LockFile-prop-lockfileVersion), or one that lists no packages, are not compared, and the change selects every task.

The root `package.json`, where only its dependency sections and its overrides differ, selects the tasks of the root project and the tasks naming it as an input, not the tasks depending on the root project, since what those sections ask for is what the lock file installs. A change to any other field selects every task.

The lock file is judged by what the imports and the manifests show. A task that loads a package no project it uses imports or declares, such as a plugin a configuration names, is outside it wherever another project does import the package; naming the lock file as an input is how its target asks to run on any change to it.

What the graph cannot follow precisely it counts whole, and says so: a dynamic load it cannot name, a file that does not parse, a dangling import, a project re-exported whole, every member of a cross-project cycle, every implicit dependency. A load of consumer code marked `import(/* hf-graph: opaque */ href)` draws no edge.

Three rules go beyond what the inputs say. A type-only import does not reach test or lint, which strip types before running. Build reaches its dependencies from production files alone, since its artifact derives from nothing else; every other target reaches them from every file it reads, less the project's lint configuration, which only lint loads: the configuration imports the rules it turns on, and following it from a test or typecheck closure would make every rule module an input of those targets.

A changed implementation of a tool reaches every task running the tool through the value imports of the implementation file, unless the task's inputs name the tool's project. Then the named files are the whole of what the task reads from it. A caller may also leave named inputs out of a selection by name, which is how the version flow asks the same graph which builds a change can alter without counting the inputs reserved for the engine's own code.

```bash
npx hf graph explain lib-logging
npx hf graph explain lib-logging:build --base main
npx hf graph affected --target test --base origin/main --explain
```

## Persisted state

[`buildState`](https://www.hyperfrontend.dev/docs/libraries/workspace/graph/#api-buildState) keeps the graph under `.hf/graph/` as canonical JSON envelopes: the files with the blob id git computes for each, the imports keyed by that hash, the graph, the files each entry can reach, and the metadata that decides whether a rebuild is cold. A build reparses only the files whose content changed and rewrites only the state files whose bytes differ; two checkouts of the same commit hold the same state, which the verify command checks in CI.

```bash
npx hf graph build
npx hf graph verify
npx hf graph status --json
```
