# Architecture

How [`@hyperfrontend/workspace`](https://www.hyperfrontend.dev/docs/libraries/workspace/) is put together: a graph of what reaches what, an engine that runs tasks, and executors, generators and lint rules loaded by name. The graph is built once and persisted deterministically, the engine runs a task exactly as configured, and of the manifests that name executors, generators and rules, a workspace's own are read before the packaged ones.

## System Overview

```mermaid
---
config:
  theme: base
  themeVariables:
    fontSize: 12px
---
flowchart LR
    Bin["bin/hf.mjs<br/><i>installs the hook, calls the command line</i>"] --> Cli["cli/<br/><i>run, run-many, affected, format, generate, show, graph</i>"]
    Cli --> Runner["runner/<br/><i>contract, resolution, one task, many in order</i>"]
    Cli --> Graph["graph/<br/><i>projects, files, entries, packages; qualified edges</i>"]
    Graph --> Affected["graph/affected/<br/><i>closure, rules, selection, reasons</i>"]
    Graph --> Store["graph/store/<br/><i>.hf/graph/ envelopes, lock, incremental update</i>"]
    Runner --> Executors["executors/<br/><i>build, service, typecheck, test, e2e, publish, version*</i>"]
    Runner --> Generators["generators/<br/><i>workspace, library, application, service, make-publishable, rename, move</i>"]
    Hooks["hooks/<br/><i>aliases and extensionless imports from source</i>"] -.-> Runner
    Lint["lint/<br/><i>projects rule family and the shared readers</i>"] --> Graph
    Features["@hyperfrontend/features cli"] <-. handover .-> Cli
```

The bin installs the resolution hook and calls the command line. The command line finds the workspace root, builds the graph once per process, and either runs one task in place through the runner or selects tasks through the affected analysis and runs them as children of itself. An executor or generator is a module a manifest names, resolved from the workspace's own projects first and from the installed packages second, and called in the same process. The lint entry reads the same graph for its rules.

## Design Principles

1. **Every edge is qualified, and what cannot be followed is counted whole.** A record carries its kind, the role of the file that drew it, what it resolved to and its evidence, so the analysis can say that a spec's import reaches the test target and not the build. Where the graph cannot name what a file loads, the whole project is reached, and the reason says so.

   ```ts
   // ✅ a decision that names its rule and its evidence
   const decision: TaskDecision = {
     task: 'lib-a:test',
     reasons: [
       {
         rule: 'reachable-from-entry',
         file: 'libs/b/src/index.ts',
         path: ['lib-b', 'lib-a'],
         message: 'lib-a reaches libs/b/src/index.ts through @acme/b',
       },
     ],
   }
   // ❌ a verdict with nothing behind it
   const verdict = { task: 'lib-a:test', selected: true }
   ```

2. **A task runs exactly as configured.** The target of the project merges with the defaults of `hf.json` and runs; nothing it depends on runs first unless the many-task plan was asked for, and nothing is cached, so a laptop and CI see the same run.

   ```ts
   // ✅ the one task, in place
   await runTask({ root, projectName: 'lib-a', targetName: 'test', overrides })
   // ❌ a run that consults a cache before deciding to run
   if (cache.has(hash)) return cache.restore(hash)
   ```

3. **Resolution by name, local first.** An executor id is `<package>:<name>`; a generator name is bare. The workspace project whose manifest carries the package name wins over the installed package, and two local offers of one bare name are refused rather than guessed between.

   ```ts
   // ✅ the manifest decides where the module is
   const { implementation } = readJson(manifestFile).executors[name]
   // ❌ a registry the package has to be told about
   registerExecutor('@acme/local:hello', hello)
   ```

4. **Persisted state is a pure function of the checkout.** The graph store writes canonical JSON envelopes whose digests depend on the files' git blob ids, never on modification times or platform paths, so two checkouts of the same commit write the same bytes and CI can verify a cold rebuild byte for byte.

   ```ts
   // ✅ identity from content
   const digest = sha256(canonicalJson(body))
   // ❌ identity from the clock
   const stamp = statSync(file).mtimeMs
   ```

5. **The command line is a function.** The bin is a thin caller; the features package calls the same function when it hands a command over, and the package's e2e suite runs it as an installed process.

## Module Composition

| Module                | Responsibility                                                                                                                                                                                                         |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/bin/hf.ts`       | The executable the build bundles: parses nothing, calls the command line                                                                                                                                               |
| `src/cli/`            | The commands, their arguments and usage; the handover to the features command line; the graph commands                                                                                                                 |
| `src/runner/`         | The contract types; resolution of executors, generators and the packages that provide them; one task; many tasks in order; the affected run                                                                            |
| `src/progress/`       | The stages of a run and the view of it: stage assignment, the stop, the lines, the matrix; an entry of its own                                                                                                         |
| `src/git-hooks/`      | Git hooks as typed steps: the configuration and the local skips, the step runner, re-staging of fixed files, what a push carries and the refusal of one the working tree does not hold, the stubs; an entry of its own |
| `src/graph/`          | Discovery of projects and files; imports and their cache; entries; the lock file's packages; roles; the graph and its canonical order                                                                                  |
| `src/graph/affected/` | The closure of a task, the rules that select it, the selection and its explanation                                                                                                                                     |
| `src/graph/store/`    | The persisted state: files, imports, graph, entries, meta; the lock; the incremental update plan; verification                                                                                                         |
| `src/hooks/`          | The resolution hook: aliases from `tsconfig.base.json`, extensionless relative imports, a clone's source overrides, installed on import                                                                                |
| `src/executors/`      | Build, service, typecheck, test, e2e, publish, version, version-batch and version-check, each an entry with its schema                                                                                                 |
| `src/generators/`     | The eight generators, each an entry with its schema and templates, and the tree helpers a local generator composes                                                                                                     |
| `src/lint/`           | The projects rule family and the readers a workspace's own rules share with it                                                                                                                                         |

## Data Flow

The affected run, which every other command is a subset of:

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
    C->>C: find the root above cwd, install the hook
    C->>G: workspaceGraph(root)
    G->>G: files, manifests, imports (cached by hash), entries, lock file
    G-->>C: graph
    C->>G: changeSet(base, head)
    G-->>C: changed, renamed and deleted files
    C->>A: selectAffected(graph, changes, targets)
    A->>A: closure of each task, rules, reasons
    A-->>C: selected tasks with reasons
    C->>R: planMany(tasks), prerequisites first
    loop each task in order
        R->>X: selfCommand() run project:target
        X-->>R: exit code
        R->>R: skip the dependents of a failure
    end
    R-->>C: summary
    C-->>U: exit 0 or 1
```

A single task takes the shorter path: the command line builds the executor context from the discovered projects, merges the target with the defaults, resolves the executor through its manifest, and calls it in the same process. A generator run is the same with a tree in place of the context; the tree records every change and writes them once the generator returns, or prints them under a dry run.

### Source overrides

A clone that keeps `hf.local.json` at the workspace root takes packages it installs from the sources of a repository checked out beside it. The graph never reads the file: its answers are a function of the checkout, so an overridden package stays the installed one to the affected analysis, the lint rules and the build. The file changes what three readers resolve:

| Reader                 | What it resolves from the sources                                                                    |
| ---------------------- | ---------------------------------------------------------------------------------------------------- |
| The resolution hook    | An overridden package wherever the workspace imports it, in every process that loads the hook        |
| The typecheck executor | The same, by running the compiler in its own process with a resolution per directory                 |
| The test executor      | The same, by preloading the hook into the test runtime's processes, ahead of the runtime's own hooks |

Two rules hold in all three. The aliases of the other repository apply only to files inside it, so a package of that repository the clone did not override stays the installed one everywhere else. And nothing is overridden where the CI variable is set: a run in continuous integration never depends on a checkout beside it.

## Core Interfaces

```ts
type Executor<Options> = (options: Options, context: ExecutorContext) => Promise<ExecutorResult> | ExecutorResult

interface ExecutorContext {
  root: string
  cwd: string
  projectName: string
  targetName: string
  target: TargetConfiguration
  projects: Record<string, ProjectConfiguration>
  configuration: WorkspaceConfiguration
}

type Generator<Options> = (tree: Tree, options: Options) => unknown

interface Tree {
  readonly root: string
  read(path: string, encoding: 'utf-8'): string | null
  write(path: string, content: Buffer | string): void
  exists(path: string): boolean
  delete(path: string): void
  children(path: string): string[]
  listChanges(): TreeChange[]
}

interface Reason {
  readonly rule: ReasonRule
  readonly file: string | null
  readonly path: readonly string[]
  readonly message: string
}

interface AffectedSet {
  readonly target: string
  readonly selected: readonly TaskDecision[]
  readonly skipped: readonly TaskDecision[]
  readonly fallbacks: readonly Reason[]
}
```

The contract types are exported from the package root and from the runner entry; the graph's own types ([`WorkspaceGraph`](https://www.hyperfrontend.dev/docs/libraries/workspace/graph/#api-WorkspaceGraph), [`AffectedSet`](https://www.hyperfrontend.dev/docs/libraries/workspace/graph/#api-AffectedSet), [`Reason`](https://www.hyperfrontend.dev/docs/libraries/workspace/graph/#api-Reason)) from the graph entry.

## Links

- [README](./README.md): what the package is for, installation, the commands and the entries.
- [cli](./src/cli/README.md), [runner](./src/runner/README.md), [graph](./src/graph/README.md), [hooks](./src/hooks/README.md), [lint](./src/lint/README.md), [generators](./src/generators/README.md): one page per entry.
