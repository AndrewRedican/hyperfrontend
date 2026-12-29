# hooks

Preloading this entry lets Node's test runner load a Jest-style spec, applying its path aliases and [`jest.mock`](https://www.hyperfrontend.dev/docs/libraries/testing/#api-JestApi) replacements before the spec's imports link. It also resolves extensionless TypeScript specifiers and applies specifier redirects.

## Overview

The entry registers its hooks the moment it is imported, so it is handed to Node as a preload:

```bash
node --import @hyperfrontend/testing/hooks --test 'src/**/*.spec.ts'
```

[`runProjectTests`](https://www.hyperfrontend.dev/docs/libraries/testing/runner/#api-runProjectTests) preloads the same entry, so a hand-run `node --test` and a configured run resolve modules identically.

### Resolution

Every specifier Node cannot resolve on its own is tried in this order. Anything that falls through is left to Node, so `node:` built-ins and installed packages behave as usual:

```mermaid
---
config:
  theme: base
  themeVariables:
    fontSize: 12px
---
flowchart TD
    spec["specifier as written"] --> map{"matches a<br/>moduleNameMapper pattern?"}
    map -->|yes| mapped["replacement path,<br/>&lt;rootDir&gt; substituted"]
    map -->|no| rel{"relative or<br/>absolute path?"}
    rel -->|yes| probe["probe suffixes against disk"]
    rel -->|no| alias{"matches a<br/>tsconfig path alias?"}
    alias -->|exact| probe
    alias -->|wildcard, longest prefix| probe
    alias -->|no| node["Node's own resolution"]
    mapped --> probe
    probe --> url["file: URL, plus the<br/>generation query when one is in effect"]
```

The suffixes are probed in a fixed order: the specifier as written, then `.ts`, `.tsx`, `.mts`, `.cts`, `/index.ts`, `/index.tsx` and last `.js`, so a compiled sibling never wins over the TypeScript source beside it. Aliases are the [`paths`](https://www.typescriptlang.org/tsconfig/#paths) of the `tsconfig.base.json` at the workspace root. A `.json` import gets the `type: 'json'` attribute that native ES modules require.

### Environment

The hooks take their settings from the environment, which is how the runner reaches them in its child processes. [`runProjectTests`](https://www.hyperfrontend.dev/docs/libraries/testing/runner/#api-runProjectTests) sets them from the project's [`TestConfig`](https://www.hyperfrontend.dev/docs/libraries/testing/runner/#api-TestConfig); a hand run sets whichever it needs.

| Variable                | Value                                                                                                                                                                                | Default                          |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------- |
| HF_TEST_WORKSPACE_ROOT  | Absolute path of the directory holding `tsconfig.base.json`, which alias targets are resolved against.                                                                               | The current working directory    |
| HF_TEST_MODULE_MAP      | JSON array of `[pattern, replacement]` pairs, the equivalent of [`moduleNameMapper`](https://www.hyperfrontend.dev/docs/libraries/testing/runner/#api-TestConfig).                   | No redirects                     |
| HF_TEST_SETUP_FILES     | JSON array of absolute paths naming the environment's setup modules, whose [`jest.mock`](https://www.hyperfrontend.dev/docs/libraries/testing/#api-JestApi) calls are read.          | No setup modules                 |
| HF_TEST_MOCK_LIFECYCLE  | Steps run before each test, such as `clear,restore`, the equivalent of [`clearMocks`](https://www.hyperfrontend.dev/docs/libraries/testing/runner/#api-TestConfig) and its siblings. | None                             |
| HF_TEST_FILE_TIMEOUT_MS | Longest a spec file's process may live, in milliseconds, the equivalent of [`fileTimeout`](https://www.hyperfrontend.dev/docs/libraries/testing/runner/#api-TestConfig).             | No limit                         |
| HF_TEST_ALIASES         | JSON object in [`paths`](https://www.typescriptlang.org/tsconfig/#paths) form that replaces the aliases read from disk, such as to resolve against an installed copy of a package.   | The `tsconfig.base.json` aliases |

## Module replacements

Jest hoists [`jest.mock`](https://www.hyperfrontend.dev/docs/libraries/testing/#api-JestApi) above a spec's imports. ES modules cannot, so this entry reads the declarations out of the spec's source as it loads, as [How a Spec Is Loaded](https://www.hyperfrontend.dev/docs/libraries/testing/architecture/#how-a-spec-is-loaded) describes. A spec can rely on the following:

- Declarations are read from spec files and setup modules only, never from a helper module a spec imports.
- A setup module's declarations apply to every spec in the environment. A spec's own declaration for the same module wins, and [`jest.unmock`](https://www.hyperfrontend.dev/docs/libraries/testing/#api-JestApi) in a spec drops the setup module's for that spec.
- A [`jest.mock`](https://www.hyperfrontend.dev/docs/libraries/testing/#api-JestApi) naming a path alias registers against the module the spec will import.

Partial mocks, automocks and [`jest.doMock`](https://www.hyperfrontend.dev/docs/libraries/testing/#api-JestApi) after a reset each differ from Jest, as [Where Behaviour Differs from Jest](https://www.hyperfrontend.dev/docs/libraries/testing/architecture/#where-behaviour-differs-from-jest) lists.
