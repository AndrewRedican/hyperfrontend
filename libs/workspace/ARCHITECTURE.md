# Architecture

How [`@hyperfrontend/workspace`](https://www.hyperfrontend.dev/docs/libraries/workspace/) decides what a change affects and runs it: a graph of what reaches what, a runner, and executors and generators loaded by name.

## System Overview

```mermaid
---
config:
  theme: base
  themeVariables:
    fontSize: 12px
---
flowchart TD
    Cli["hf"] -->|affected| Graph["graph<br/><i>what reaches what</i>"]
    Graph --> Affected["affected analysis<br/><i>selected and skipped, with reasons</i>"]
    Affected --> Runner["runner"]
    Cli -->|run| Runner
    Runner --> Modules["executors and generators<br/><i>loaded by name</i>"]
```

The command line finds the workspace root, then takes one of two paths:

- It runs one task in place through the runner, with no graph.
- It builds the graph once, selects tasks through the affected analysis, and runs each one as a child process of itself.

An executor or generator is a module that a manifest names. It is resolved from the workspace's own projects first, then from the installed packages, and called in the same process. The lint rules read the same graph.

## Design Principles

1. **Every edge is qualified, and what cannot be followed is counted whole.** An import is recorded with its kind (value, type, dynamic and so on) and the role of the file that drew it (production, spec, configuration). So a spec's import reaches the test target and not the build, and a type-only import reaches neither test nor lint. Where the graph cannot name what a file loads, it reaches the whole project and says so. A selection can be wider than the change, never narrower, and every decision names the rule and the file behind it.

2. **A task runs exactly as configured.** The project's target merges with the defaults of `hf.json` and runs. `hf run` runs nothing first; only `hf run-many` and `hf affected` order prerequisites. Nothing is cached, so a laptop and CI run the same commands.

3. **Resolution by name, local first.** An executor is named `<package>:<name>` and a generator by its bare name. A workspace project whose manifest carries the package name wins over the installed package of that name. When two local projects offer the same bare name, the run is refused rather than guessed.

4. **The graph is a function of the checkout.** Its persisted state under `.hf/graph/` is canonical JSON keyed by Git blob ids, never by modification times or platform paths. Two checkouts of one commit write the same bytes, so CI can verify a cold rebuild byte for byte. A clone's [source overrides](https://www.hyperfrontend.dev/docs/libraries/workspace/hooks/#source-overrides) change what a task runs on, never what the graph selects.

5. **The command line is a function.** The `hf` bin is a thin caller of [`runWorkspaceCli`](https://www.hyperfrontend.dev/docs/libraries/workspace/cli/#api-runWorkspaceCli). [`@hyperfrontend/features`](https://www.hyperfrontend.dev/docs/libraries/features/) calls the same function when it hands a command over.

## Data Flow

This is the affected run; every other command takes part of its path.

```mermaid
---
config:
  theme: base
  themeVariables:
    fontSize: 12px
---
sequenceDiagram
    participant U as npx hf affected -t test
    participant C as cli
    participant G as graph
    participant A as affected
    participant R as runner
    participant X as child hf run
    U->>C: argv, cwd
    C->>G: workspaceGraph(root)
    G-->>C: graph, imports parsed only where content changed
    C->>G: changeSet(base, head)
    G-->>C: changed, renamed and deleted files
    C->>A: selectAffected(graph, changes, targets)
    A-->>C: selected and skipped tasks, each with reasons
    C->>R: planMany(tasks), prerequisites first
    loop each task in order
        R->>X: run project:target
        X-->>R: exit code
        R->>R: skip the dependents of a failure
    end
    C-->>U: exit 0 or 1
```

A single task takes the shorter path. The command line merges the target with the defaults, resolves the executor through its manifest, and calls it in the same process. A generator run works the same way with a tree in place of the task's context. The tree records every change and writes them once the generator returns, or prints them under a dry run.

## Core Interfaces

| Contract                                                                                       | What it carries                                                                                                                                                                 |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`Executor`](https://www.hyperfrontend.dev/docs/libraries/workspace/runner/#api-Executor)      | A function of its options and an [`ExecutorContext`](https://www.hyperfrontend.dev/docs/libraries/workspace/runner/#api-ExecutorContext): the root, the task, and every project |
| [`Generator`](https://www.hyperfrontend.dev/docs/libraries/workspace/runner/#api-Generator)    | A function of a [`Tree`](https://www.hyperfrontend.dev/docs/libraries/workspace/runner/#api-Tree) and its options                                                               |
| [`AffectedSet`](https://www.hyperfrontend.dev/docs/libraries/workspace/graph/#api-AffectedSet) | The selected and skipped tasks of one target, each a [`TaskDecision`](https://www.hyperfrontend.dev/docs/libraries/workspace/graph/#api-TaskDecision) with its reasons          |
| [`Reason`](https://www.hyperfrontend.dev/docs/libraries/workspace/graph/#api-Reason)           | The rule that fired, the changed file, and the edges followed from it                                                                                                           |

## Links

- [Package overview](./README.md): what the package is for, installation and the entries.
- [Set up a monorepo and test only what changed](https://www.hyperfrontend.dev/docs/guides/set-up-a-monorepo-and-test-only-what-changed/): the affected run in practice.
- [Add your own executor and generator](https://www.hyperfrontend.dev/docs/guides/add-your-own-executor-and-generator/): resolution by name in practice.
