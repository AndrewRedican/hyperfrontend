# Architecture

How [`@hyperfrontend/testing`](https://www.hyperfrontend.dev/docs/libraries/testing/) makes a Jest-style spec run on Node's built-in test runner, and where its pieces sit. To start using it, see the [package overview](./README.md); to move a suite over, see [Migrate a Jest suite to Node's test runner](https://www.hyperfrontend.dev/docs/guides/migrate-from-jest-to-node-test/).

---

## System Overview

The package is a layer over `node:test`, not a runner of its own. It reimplements only what Node lacks: a [`describe`](https://www.hyperfrontend.dev/docs/libraries/testing/#api-describe) and [`it`](https://www.hyperfrontend.dev/docs/libraries/testing/#api-it) with Jest's modifiers, an [`expect`](https://www.hyperfrontend.dev/docs/libraries/testing/#api-expect) with Jest's matcher names, a [`jest`](https://www.hyperfrontend.dev/docs/libraries/testing/#api-jest) namespace for mock functions, spies and fake timers, and a loader that honours [`jest.mock`](https://www.hyperfrontend.dev/docs/libraries/testing/#api-JestApi) under native ES modules. Lifecycle hooks come from `node:test`, a failed matcher throws Node's own [`AssertionError`](https://nodejs.org/api/assert.html#class-assertassertionerror), and the fake clock is Node's [`mock.timers`](https://nodejs.org/api/test.html#class-mocktimers).

- **Spec surface** (the root entry): the Jest-shaped API, plus helpers suites otherwise write for themselves, such as typed object mocks and waiting on a condition.
- **Fixtures and stand-ins** ([`/browser`](https://www.hyperfrontend.dev/docs/libraries/testing/browser/), [`/fs`](https://www.hyperfrontend.dev/docs/libraries/testing/fs/), [`/process`](https://www.hyperfrontend.dev/docs/libraries/testing/process/) and [`/consumer`](https://www.hyperfrontend.dev/docs/libraries/testing/consumer/)): what a spec builds and drives itself. None of them acts on import.
- **Preloads** ([`/hooks`](https://www.hyperfrontend.dev/docs/libraries/testing/hooks/) and [`/dom`](https://www.hyperfrontend.dev/docs/libraries/testing/dom/)): modules handed to `node --import` that prepare the process before any spec loads. They act the moment they are imported, which is why the root entry never re-exports them.
- **Runner, coverage and reporter** ([`/runner`](https://www.hyperfrontend.dev/docs/libraries/testing/runner/), [`/coverage`](https://www.hyperfrontend.dev/docs/libraries/testing/coverage/) and [`/reporter`](https://www.hyperfrontend.dev/docs/libraries/testing/reporter/)): one `node --test` process per configured environment, then one coverage verdict on the merged reports.

```mermaid
---
config:
  theme: base
  themeVariables:
    fontSize: 12px
---
flowchart TB
    driver["driver script"] --> runner["runProjectTests()"]
    runner -->|"one process per environment"| node["node --test"]
    preloads["--import /hooks, /dom, setup modules"] --> node
    node --> spec["spec: describe / it / expect / jest"]
    spec --> primitives["node:test, node:assert, mock.timers"]
    node --> reporter["/reporter on stdout"]
    node --> lcov["lcov.&lt;environment&gt;.info"]
    lcov --> coverage["merge, gate, completeness"]
    coverage --> outcome["RunOutcome"]
    outcome --> driver
```

The entries find each other by their directories in the published package, so the package must stay installed as one unit, with no entry copied out of it.

---

## How a Spec Is Loaded

ES modules link their imports before any statement runs, so [`jest.mock`](https://www.hyperfrontend.dev/docs/libraries/testing/#api-JestApi) cannot be hoisted the way Jest hoists it. Instead, the [`/hooks`](https://www.hyperfrontend.dev/docs/libraries/testing/hooks/) preload reads the declarations out of a spec's source as it loads, before its imports link. String literals and comments are blanked first, so a [`jest.mock`](https://www.hyperfrontend.dev/docs/libraries/testing/#api-JestApi) inside a string or a comment registers nothing.

```mermaid
---
config:
  theme: base
  themeVariables:
    fontSize: 12px
---
sequenceDiagram
    participant Node as node:test
    participant Hooks as /hooks preload
    participant Registry as registry
    participant Replacement as hf-mock: module

    Node->>Hooks: load spec.ts
    Hooks->>Registry: register each jest.mock declaration
    Hooks-->>Node: spec source
    Node->>Hooks: resolve './dep' from spec.ts
    Hooks->>Registry: is dep.ts replaced?
    Hooks-->>Node: hf-mock:…dep.ts
    Node->>Replacement: evaluate
    Replacement->>Node: import the real dep.ts
    Replacement->>Registry: publish the real module and the factory's product
```

A replaced import resolves to a generated module under the package's own `hf-mock:` scheme. That module imports the real one, re-exports every name the factory did not define, and publishes both for [`jest.requireActual`](https://www.hyperfrontend.dev/docs/libraries/testing/#api-JestApi) and [`jest.requireMock`](https://www.hyperfrontend.dev/docs/libraries/testing/#api-JestApi). Nothing else is loaded at registration, so a barrel that re-exports a mocked module cannot bind the real one first.

### Module generations

Node's module registry cannot evict a module, so [`jest.resetModules`](https://www.hyperfrontend.dev/docs/libraries/testing/#api-JestApi) advances a generation counter instead. From then on, every file URL the resolve hook returns carries a generation query. Node treats it as a new module and evaluates it again on the next dynamic import. A replacement's URL carries the generation too, so a [`jest.doMock`](https://www.hyperfrontend.dev/docs/libraries/testing/#api-JestApi) declared after a reset is served. The order to keep is reset, then declare, then import dynamically.

### Shared state

The registry, the generation counter and the sets of mock functions, spies and replaced properties live on `globalThis` under registered symbols, not in module scope. That lets the preload and the root entry share them without importing each other, even when a build gives each entry its own copy of a module. It is also how the [`clearMocks`](https://www.hyperfrontend.dev/docs/libraries/testing/runner/#api-TestConfig), [`resetMocks`](https://www.hyperfrontend.dev/docs/libraries/testing/runner/#api-TestConfig) and [`restoreMocks`](https://www.hyperfrontend.dev/docs/libraries/testing/runner/#api-TestConfig) options work: the preload registers a [`beforeEach`](https://nodejs.org/api/test.html#beforeeachfn-options) outside any suite, which runs ahead of every test in every file.

---

## A Configured Run

[`runProjectTests`](https://www.hyperfrontend.dev/docs/libraries/testing/runner/#api-runProjectTests) starts one `node --test` process per environment and judges the results together. Each environment needs a process of its own because the preloads act on the process they load into: a DOM installed for one environment would leak into the next, and the resolution hooks cannot be unregistered.

Coverage is judged on the merged lcov report, never on Node's own summary, because Node counts each evaluation of a module as a separate file and leaves out files no test loaded. The [`/coverage`](https://www.hyperfrontend.dev/docs/libraries/testing/coverage/#why-reports-are-merged) page explains the merge.

The runner prints no verdict of its own. A driver script prints the outcome and sets the exit code, so how a project finds its configuration and where it reports stay the project's decisions.

---

## Where Behaviour Differs from Jest

Everything not listed here keeps Jest's semantics. Anything Jest provides that is not on the [`jest`](https://www.hyperfrontend.dev/docs/libraries/testing/#api-jest) object or in [`Assertions`](https://www.hyperfrontend.dev/docs/libraries/testing/#api-Assertions) is not provided.

| Concern                                                                                                                                                                       | What this package does                                                                                                                                                                                                                                                              |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Coverage provider                                                                                                                                                             | V8 through Node's collector. Write `/* node:coverage ignore next N */`; `/* istanbul ignore */` has no effect. Branch percentages read lower, because V8 counts default parameters and optional chaining.                                                                           |
| statements                                                                                                                                                                    | Node has no such metric. Carry a statements threshold as [`lines`](https://www.hyperfrontend.dev/docs/libraries/testing/runner/#api-CoverageThresholds).                                                                                                                            |
| Files no test loaded                                                                                                                                                          | The run fails and names each one, whatever the thresholds.                                                                                                                                                                                                                          |
| HTML report                                                                                                                                                                   | None. A run writes the per-file table, a merged lcov.info and each environment's raw `lcov.<environment>.info`.                                                                                                                                                                     |
| [`it.only`](https://www.hyperfrontend.dev/docs/libraries/testing/#api-ItApi)                                                                                                  | Honoured only under `node --test-only`, which [`runProjectTests`](https://www.hyperfrontend.dev/docs/libraries/testing/runner/#api-runProjectTests) never passes.                                                                                                                   |
| [`expect.assertions`](https://www.hyperfrontend.dev/docs/libraries/testing/#api-expect)                                                                                       | Checked when the body returns or its promise settles. A body that takes the [`done`](https://www.hyperfrontend.dev/docs/libraries/testing/#api-TestBody) callback is not checked.                                                                                                   |
| Fake timers                                                                                                                                                                   | Only `setTimeout`, `setInterval`, [`setImmediate`](https://nodejs.org/api/timers.html#setimmediatecallback-args) and `Date` are faked. `process.nextTick`, `queueMicrotask`, `requestAnimationFrame` and `performance` stay real.                                                   |
| [`runOnlyPendingTimers`](https://www.hyperfrontend.dev/docs/libraries/testing/#api-JestApi)                                                                                   | The same drain as [`runAllTimers`](https://www.hyperfrontend.dev/docs/libraries/testing/#api-JestApi): timers that the pending ones schedule run too.                                                                                                                               |
| [`advanceTimersByTimeAsync`](https://www.hyperfrontend.dev/docs/libraries/testing/#api-JestApi)                                                                               | Advances the clock, then yields one microtask turn so promise callbacks the timers scheduled settle before the caller asserts.                                                                                                                                                      |
| Timer delays                                                                                                                                                                  | A delay below one millisecond is raised to one, as the real schedulers do. A spy on the scheduler still records what the caller passed.                                                                                                                                             |
| [`jest.replaceProperty`](https://www.hyperfrontend.dev/docs/libraries/testing/#api-JestApi)                                                                                   | Also accepts an accessor, an inherited property or a function, which Jest refuses. The property must exist: [`jest.stubGlobal`](https://www.hyperfrontend.dev/docs/libraries/testing/#api-JestApi) covers a name that may not.                                                      |
| [`mockReset`](https://www.hyperfrontend.dev/docs/libraries/testing/#api-MockFn) and [`jest.resetAllMocks`](https://www.hyperfrontend.dev/docs/libraries/testing/#api-JestApi) | Return a mock to the implementation it was created with, as Vitest does; Jest empties it. Stand-ins built on mocks, such as linked windows, therefore survive the [`resetMocks`](https://www.hyperfrontend.dev/docs/libraries/testing/runner/#api-TestConfig) option.               |
| Partial mocks                                                                                                                                                                 | A factory naming only some exports leaves the rest real. Jest left them undefined, which under ES modules is a link error that stops the whole file.                                                                                                                                |
| Automocks                                                                                                                                                                     | A [`jest.mock`](https://www.hyperfrontend.dev/docs/libraries/testing/#api-JestApi) with no factory loads the module once, then replaces every export, constants and objects included, with a fresh [`jest.fn`](https://www.hyperfrontend.dev/docs/libraries/testing/#api-JestApi).  |
| Namespace spies                                                                                                                                                               | [`jest.spyOn`](https://www.hyperfrontend.dev/docs/libraries/testing/#api-JestApi) cannot replace a function on an ES module namespace, which is sealed. Mock the module with a factory that wraps the function.                                                                     |
| [`jest.doMock`](https://www.hyperfrontend.dev/docs/libraries/testing/#api-JestApi)                                                                                            | Reaches only modules imported after it. Reset, declare, then import dynamically.                                                                                                                                                                                                    |
| Where [`jest.mock`](https://www.hyperfrontend.dev/docs/libraries/testing/#api-JestApi) is read                                                                                | Spec files, named `.spec` or `.test` before a JavaScript or TypeScript extension, and declared setup files. A helper module a spec imports is not read.                                                                                                                             |
| [`each`](https://www.hyperfrontend.dev/docs/libraries/testing/#api-ItApi) tables                                                                                              | The array form only, not the tagged template.                                                                                                                                                                                                                                       |
| Decorators                                                                                                                                                                    | Node's type stripping does not parse them. A spec applies a decorator explicitly, the way the compiler would.                                                                                                                                                                       |
| Test counting                                                                                                                                                                 | A spec file reports its results on its own stdout, so a hand-rolled stub of `process.stdout.write` held across an `await` drops tests from the counts. [`captureStdio`](https://www.hyperfrontend.dev/docs/libraries/testing/process/#api-captureStdio) lets those reports through. |
