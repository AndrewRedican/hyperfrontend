# runner

Runs a workspace's tasks (one, many in order, or those a change affects) through executors and generators resolved from the packages that provide them.

It also holds the contract an executor or generator is written against.

## Writing an executor

A target names an executor as `<package>:<name>`. The package is the workspace project whose manifest carries that name, else the installed package of that name. Its manifest names an `executors.json`, which names each module and schema. A module written in TypeScript loads from source.

```json
{
  "executors": {
    "hello": {
      "implementation": "./src/hello",
      "schema": "./src/hello.json",
      "description": "Says hello"
    }
  }
}
```

```ts
import type { Executor } from '@hyperfrontend/workspace'

interface Options {
  name: string
}

const hello: Executor<Options> = (options, context) => {
  process.stdout.write(`hello ${options.name} from ${context.projectName}\n`)
  return { success: true }
}

export default hello
```

The [`projects/options-schema`](https://www.hyperfrontend.dev/docs/libraries/workspace/lint/#options-schema) lint rule writes the schema from the options interface, and keeps the two in step.

The executor is called in the same process with the defaults of its schema and an [`ExecutorContext`](https://www.hyperfrontend.dev/docs/libraries/workspace/runner/#api-ExecutorContext): the root, the task, the target as configured, and every project of the workspace. A [`required`](https://www.hyperfrontend.dev/docs/libraries/workspace/runner/#api-ExecutorSchema-prop-required) option nobody gives is refused before the executor runs.

A generator is a function of a [`Tree`](https://www.hyperfrontend.dev/docs/libraries/workspace/runner/#api-Tree) and its options, listed in a `generators.json` the manifest names under [`generators`](https://www.hyperfrontend.dev/docs/libraries/workspace/runner/#api-GeneratorsManifest-prop-generators), each entry naming its module under [`factory`](https://www.hyperfrontend.dev/docs/libraries/workspace/runner/#api-GeneratorEntry-prop-factory) rather than [`implementation`](https://www.hyperfrontend.dev/docs/libraries/workspace/runner/#api-ExecutorEntry-prop-implementation):

```json
{
  "generators": {
    "note": {
      "factory": "./src/note/generator",
      "schema": "./src/note/schema.json",
      "description": "Writes a note"
    }
  }
}
```

The manifest's `package.json` points at both files: `"executors": "./executors.json"` and `"generators": "./generators.json"`. The tree writes nothing until the generator returns, and a dry run prints what it would write. A bare generator name goes to the one workspace project that lists it, then to this package; two projects offering the same name are refused until the package is named.

## Running tasks

[`runTask`](https://www.hyperfrontend.dev/docs/libraries/workspace/runner/#api-runTask) merges the target of the project's `project.json` with the defaults in `hf.json` and runs exactly that task; nothing it depends on runs first. A shell target (`@hyperfrontend/workspace:run-commands`, or a bare command) runs through the platform shell with `node_modules/.bin` on the path. A terminate signal ([`SIGTERM`](https://www.hyperfrontend.dev/docs/libraries/workspace/runner/#api-StopSignal)) sent to `hf` reaches the commands such a target started, on every platform but Windows.

[`planMany`](https://www.hyperfrontend.dev/docs/libraries/workspace/runner/#api-planMany) orders the tasks of a selection by their prerequisites, and [`runPlanned`](https://www.hyperfrontend.dev/docs/libraries/workspace/runner/#api-runPlanned) runs them in that order, each in a process of its own, skipping the dependents of a failure. The affected run selects its tasks through the graph, then runs them the same way. The stages and the view of the run are the [`/progress`](https://www.hyperfrontend.dev/docs/libraries/workspace/progress/) entry.
