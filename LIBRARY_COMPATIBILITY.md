# Library Compatibility Matrix

> Generated from each package's `project.json` and `package.json`. Regenerate it with `npx hf run hyperfrontend:lint:all` rather than editing it by hand.

## Platform Support

| Library | Node.js | Browser | Web Worker | Linux | macOS | Windows | CDN Bundle |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `@hyperfrontend/builder` | ✅ | ❌ | ❌ | ✅ | ✅ | ✅ | ❌ |
| `@hyperfrontend/cryptography` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `@hyperfrontend/data-utils` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `@hyperfrontend/features` | ✅ | ✅ | ⚠️ | ✅ | ✅ | ✅ | ✅ |
| `@hyperfrontend/forge` | ✅ | ⚠️ | ⚠️ | ✅ | ✅ | ✅ | ✅ |
| `@hyperfrontend/function-utils` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `@hyperfrontend/immutable-api-utils` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `@hyperfrontend/json-utils` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `@hyperfrontend/linter` | ✅ | ❌ | ❌ | ✅ | ✅ | ✅ | ❌ |
| `@hyperfrontend/list-utils` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `@hyperfrontend/logging` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `@hyperfrontend/network-protocol` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `@hyperfrontend/nexus` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `@hyperfrontend/project-scope` | ✅ | ❌ | ❌ | ✅ | ✅ | ✅ | ❌ |
| `@hyperfrontend/questions` | ✅ | ❌ | ❌ | ✅ | ✅ | ✅ | ❌ |
| `@hyperfrontend/random-generator-utils` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `@hyperfrontend/server` | ✅ | ⚠️ | ⚠️ | ✅ | ✅ | ✅ | ❌ |
| `@hyperfrontend/state-machine` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `@hyperfrontend/string-utils` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `@hyperfrontend/testing` | ✅ | ❌ | ❌ | ✅ | ✅ | ✅ | ❌ |
| `@hyperfrontend/time-utils` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `@hyperfrontend/ui-utils` | ⚠️ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `@hyperfrontend/versioning` | ✅ | ❌ | ❌ | ✅ | ✅ | ✅ | ❌ |
| `@hyperfrontend/workspace` | ✅ | ❌ | ❌ | ✅ | ✅ | ✅ | ❌ |

Legend: ✅ full support, ⚠️ partial support, ❌ no support, ❓ nothing declared. CDN Bundle marks the packages whose build produces an IIFE or UMD bundle.

Every library runs on Linux, macOS and Windows, and is typechecked, linted, tested, built and end-to-end tested on all three on every pull request.

**Notes**

- `@hyperfrontend/features`: Support is per entry point: `/host` and `/hostee` are browser runtimes, `/cli`, `/server`, and `/generators` are Node-only, and the root entry is DOM-free and runs anywhere. TypeScript `feature.config.*` and `*.contract.*` files are imported natively, with Node.js stripping their types, so they are limited to erasable syntax (no enums, namespaces or parameter properties).
- `@hyperfrontend/forge`: Support is per entry point: the root entry, `/address`, `/hosts`, `/github`, `/gitlab`, `/forgejo`, `/any-host`, `/runs` and `/runs/client` import no Node.js built-in and run on Node.js, in a browser and in a web worker; verifying a webhook needs `crypto.subtle`, which a browser gives only to a secure context; `/forge` is Node-only, since it checks a signature with `node:crypto`; and `/service` is Node-only: it loads from Node.js 22.24, and its default stores, which use `node:sqlite`, need Node.js 24.
- `@hyperfrontend/immutable-api-utils`: `built-in-copy/websocket` loads without a `WebSocket` global (Node.js before 22); only construction throws there.
- `@hyperfrontend/linter`: Needs Node.js 24.24 or later: configurations are TypeScript modules loaded through Node's own type stripping.
- `@hyperfrontend/server`: Support is per entry point, of which there are ten: the root entry (both request contracts and the service runner), `/forward`, `/identity`, `/lines`, `/manifest`, `/shield` and `/store` are Node-only; `/store/sqlite` is Node-only, from Node.js 24; and `/policy` and `/environment` import no Node.js built-in, so they also run in a browser or a web worker once a bundler includes them. The package publishes no browser bundle of its own.
- `@hyperfrontend/testing`: Needs Node.js 22.24 or later: the preload installs synchronous module hooks and loads TypeScript specs through Node's own type stripping.
- `@hyperfrontend/ui-utils`: Some utilities require browser APIs; check individual exports.

## Output Formats

| Library | ESM | CJS | IIFE | UMD | Global name |
| --- | --- | --- | --- | --- | --- |
| `@hyperfrontend/builder` | ✅ | ✅ | ❌ | ❌ | - |
| `@hyperfrontend/cryptography` | ✅ | ✅ | ✅ | ✅ | `HyperfrontendCryptography` |
| `@hyperfrontend/data-utils` | ✅ | ✅ | ✅ | ✅ | `HyperfrontendDataUtils` |
| `@hyperfrontend/features` | ✅ | ✅ | ✅ | ✅ | `HyperfrontendFeaturesHost`, `HyperfrontendFeaturesHostee`, `HyperfrontendFeaturesDebugUi` |
| `@hyperfrontend/forge` | ✅ | ✅ | ✅ | ✅ | `HyperfrontendForge` |
| `@hyperfrontend/function-utils` | ✅ | ✅ | ✅ | ✅ | `HyperfrontendFunctionUtils` |
| `@hyperfrontend/immutable-api-utils` | ✅ | ✅ | ✅ | ✅ | `HyperfrontendImmutableApiUtils` |
| `@hyperfrontend/json-utils` | ✅ | ✅ | ✅ | ✅ | `HyperfrontendJsonUtils` |
| `@hyperfrontend/linter` | ✅ | ✅ | ❌ | ❌ | - |
| `@hyperfrontend/list-utils` | ✅ | ✅ | ✅ | ✅ | `HyperfrontendListUtils` |
| `@hyperfrontend/logging` | ✅ | ✅ | ✅ | ✅ | `HyperfrontendLogging` |
| `@hyperfrontend/network-protocol` | ✅ | ✅ | ✅ | ✅ | `HyperfrontendNetworkProtocolV3`, `HyperfrontendNetworkProtocolV4` |
| `@hyperfrontend/nexus` | ✅ | ✅ | ✅ | ✅ | `HyperfrontendNexus` |
| `@hyperfrontend/project-scope` | ✅ | ✅ | ❌ | ❌ | - |
| `@hyperfrontend/questions` | ✅ | ✅ | ❌ | ❌ | - |
| `@hyperfrontend/random-generator-utils` | ✅ | ✅ | ✅ | ✅ | `HyperfrontendRandomGenerator` |
| `@hyperfrontend/server` | ✅ | ✅ | ❌ | ❌ | - |
| `@hyperfrontend/state-machine` | ✅ | ✅ | ✅ | ✅ | `HyperfrontendStateMachine` |
| `@hyperfrontend/string-utils` | ✅ | ✅ | ✅ | ✅ | `HyperfrontendStringUtils` |
| `@hyperfrontend/testing` | ✅ | ✅ | ❌ | ❌ | - |
| `@hyperfrontend/time-utils` | ✅ | ✅ | ✅ | ✅ | `HyperfrontendTimeUtils` |
| `@hyperfrontend/ui-utils` | ✅ | ✅ | ✅ | ✅ | `HyperfrontendUIUtils` |
| `@hyperfrontend/versioning` | ✅ | ✅ | ❌ | ❌ | - |
| `@hyperfrontend/workspace` | ✅ | ✅ | ❌ | ❌ | - |

## Engine Requirements

| Library | Node.js | npm |
| --- | --- | --- |
| `@hyperfrontend/builder` | `>=22.24.0` | `>=8.0.0` |
| `@hyperfrontend/cryptography` | `>=22.24.0` | `>=8.0.0` |
| `@hyperfrontend/data-utils` | `>=18.0.0` | `>=8.0.0` |
| `@hyperfrontend/features` | `>=22.24.0` | `>=8.0.0` |
| `@hyperfrontend/forge` | `>=22.24.0` | `>=8.0.0` |
| `@hyperfrontend/function-utils` | `>=18.0.0` | `>=8.0.0` |
| `@hyperfrontend/immutable-api-utils` | `>=18.0.0` | `>=8.0.0` |
| `@hyperfrontend/json-utils` | `>=18.0.0` | `>=8.0.0` |
| `@hyperfrontend/linter` | `>=24.24.0` | `>=8.0.0` |
| `@hyperfrontend/list-utils` | `>=18.0.0` | `>=8.0.0` |
| `@hyperfrontend/logging` | `>=18.0.0` | `>=8.0.0` |
| `@hyperfrontend/network-protocol` | `>=22.24.0` | `>=8.0.0` |
| `@hyperfrontend/nexus` | `>=22.24.0` | `>=8.0.0` |
| `@hyperfrontend/project-scope` | `>=22.24.0` | `>=8.0.0` |
| `@hyperfrontend/questions` | `>=22.24.0` | `>=8.0.0` |
| `@hyperfrontend/random-generator-utils` | `>=18.0.0` | `>=8.0.0` |
| `@hyperfrontend/server` | `>=22.24.0` | `>=8.0.0` |
| `@hyperfrontend/state-machine` | `>=18.0.0` | `>=8.0.0` |
| `@hyperfrontend/string-utils` | `>=18.0.0` | `>=8.0.0` |
| `@hyperfrontend/testing` | `>=22.24.0` | `>=8.0.0` |
| `@hyperfrontend/time-utils` | `>=18.0.0` | `>=8.0.0` |
| `@hyperfrontend/ui-utils` | `>=18.0.0` | `>=8.0.0` |
| `@hyperfrontend/versioning` | `>=22.24.0` | `>=8.0.0` |
| `@hyperfrontend/workspace` | `>=24.24.0` | `>=8.0.0` |

A library that runs on Node.js declares its floor by the [Node.js support policy](NODE_SUPPORT.md); one that imports nothing of Node.js keeps the floor it was first published with.

## Dependency Graph

| Library | Depends on |
| --- | --- |
| `@hyperfrontend/builder` | `@hyperfrontend/immutable-api-utils`, `@hyperfrontend/logging`, `@hyperfrontend/project-scope`, `@hyperfrontend/versioning` |
| `@hyperfrontend/cryptography` | `@hyperfrontend/data-utils`, `@hyperfrontend/immutable-api-utils`, `@hyperfrontend/random-generator-utils`, `@hyperfrontend/string-utils`, `@hyperfrontend/time-utils` |
| `@hyperfrontend/data-utils` | `@hyperfrontend/immutable-api-utils` |
| `@hyperfrontend/features` | `@hyperfrontend/builder`, `@hyperfrontend/immutable-api-utils`, `@hyperfrontend/json-utils`, `@hyperfrontend/network-protocol`, `@hyperfrontend/nexus`, `@hyperfrontend/project-scope`, `@hyperfrontend/questions`, `@hyperfrontend/server`, `@hyperfrontend/ui-utils`, `@hyperfrontend/versioning` |
| `@hyperfrontend/forge` | `@hyperfrontend/immutable-api-utils`, `@hyperfrontend/server` |
| `@hyperfrontend/function-utils` | - |
| `@hyperfrontend/immutable-api-utils` | - |
| `@hyperfrontend/json-utils` | `@hyperfrontend/immutable-api-utils` |
| `@hyperfrontend/linter` | `@hyperfrontend/immutable-api-utils`, `@hyperfrontend/json-utils`, `@hyperfrontend/versioning` |
| `@hyperfrontend/list-utils` | `@hyperfrontend/immutable-api-utils` |
| `@hyperfrontend/logging` | `@hyperfrontend/data-utils`, `@hyperfrontend/function-utils`, `@hyperfrontend/immutable-api-utils` |
| `@hyperfrontend/network-protocol` | `@hyperfrontend/cryptography`, `@hyperfrontend/data-utils`, `@hyperfrontend/immutable-api-utils`, `@hyperfrontend/json-utils`, `@hyperfrontend/logging`, `@hyperfrontend/random-generator-utils`, `@hyperfrontend/string-utils` |
| `@hyperfrontend/nexus` | `@hyperfrontend/data-utils`, `@hyperfrontend/immutable-api-utils`, `@hyperfrontend/json-utils`, `@hyperfrontend/logging`, `@hyperfrontend/network-protocol` (peer), `@hyperfrontend/random-generator-utils` |
| `@hyperfrontend/project-scope` | `@hyperfrontend/immutable-api-utils`, `@hyperfrontend/logging` |
| `@hyperfrontend/questions` | `@hyperfrontend/immutable-api-utils` |
| `@hyperfrontend/random-generator-utils` | `@hyperfrontend/data-utils`, `@hyperfrontend/immutable-api-utils` |
| `@hyperfrontend/server` | `@hyperfrontend/cryptography`, `@hyperfrontend/immutable-api-utils`, `@hyperfrontend/project-scope` |
| `@hyperfrontend/state-machine` | `@hyperfrontend/data-utils`, `@hyperfrontend/immutable-api-utils` |
| `@hyperfrontend/string-utils` | `@hyperfrontend/immutable-api-utils` |
| `@hyperfrontend/testing` | - |
| `@hyperfrontend/time-utils` | `@hyperfrontend/immutable-api-utils` |
| `@hyperfrontend/ui-utils` | `@hyperfrontend/data-utils`, `@hyperfrontend/function-utils`, `@hyperfrontend/immutable-api-utils`, `@hyperfrontend/list-utils`, `@hyperfrontend/logging`, `@hyperfrontend/random-generator-utils` |
| `@hyperfrontend/versioning` | `@hyperfrontend/forge`, `@hyperfrontend/immutable-api-utils`, `@hyperfrontend/json-utils`, `@hyperfrontend/logging`, `@hyperfrontend/project-scope`, `@hyperfrontend/questions` |
| `@hyperfrontend/workspace` | `@hyperfrontend/builder`, `@hyperfrontend/forge`, `@hyperfrontend/immutable-api-utils`, `@hyperfrontend/json-utils`, `@hyperfrontend/linter`, `@hyperfrontend/logging`, `@hyperfrontend/project-scope`, `@hyperfrontend/testing` (peer), `@hyperfrontend/versioning` |

Solid edges are runtime dependencies; dotted edges are peer dependencies.

```mermaid
---
config:
  theme: base
  themeVariables:
    fontSize: 12px
---
flowchart TB
    builder["builder"]
    cryptography["cryptography"]
    data_utils["data-utils"]
    features["features"]
    forge["forge"]
    function_utils["function-utils"]
    immutable_api_utils["immutable-api-utils"]
    json_utils["json-utils"]
    linter["linter"]
    list_utils["list-utils"]
    logging["logging"]
    network_protocol["network-protocol"]
    nexus["nexus"]
    project_scope["project-scope"]
    questions["questions"]
    random_generator_utils["random-generator-utils"]
    server["server"]
    state_machine["state-machine"]
    string_utils["string-utils"]
    testing["testing"]
    time_utils["time-utils"]
    ui_utils["ui-utils"]
    versioning["versioning"]
    workspace["workspace"]
    builder --> immutable_api_utils
    builder --> logging
    builder --> project_scope
    builder --> versioning
    cryptography --> data_utils
    cryptography --> immutable_api_utils
    cryptography --> random_generator_utils
    cryptography --> string_utils
    cryptography --> time_utils
    data_utils --> immutable_api_utils
    features --> builder
    features --> immutable_api_utils
    features --> json_utils
    features --> network_protocol
    features --> nexus
    features --> project_scope
    features --> questions
    features --> server
    features --> ui_utils
    features --> versioning
    forge --> immutable_api_utils
    forge --> server
    json_utils --> immutable_api_utils
    linter --> immutable_api_utils
    linter --> json_utils
    linter --> versioning
    list_utils --> immutable_api_utils
    logging --> data_utils
    logging --> function_utils
    logging --> immutable_api_utils
    network_protocol --> cryptography
    network_protocol --> data_utils
    network_protocol --> immutable_api_utils
    network_protocol --> json_utils
    network_protocol --> logging
    network_protocol --> random_generator_utils
    network_protocol --> string_utils
    nexus --> data_utils
    nexus --> immutable_api_utils
    nexus --> json_utils
    nexus --> logging
    nexus -.-> network_protocol
    nexus --> random_generator_utils
    project_scope --> immutable_api_utils
    project_scope --> logging
    questions --> immutable_api_utils
    random_generator_utils --> data_utils
    random_generator_utils --> immutable_api_utils
    server --> cryptography
    server --> immutable_api_utils
    server --> project_scope
    state_machine --> data_utils
    state_machine --> immutable_api_utils
    string_utils --> immutable_api_utils
    time_utils --> immutable_api_utils
    ui_utils --> data_utils
    ui_utils --> function_utils
    ui_utils --> immutable_api_utils
    ui_utils --> list_utils
    ui_utils --> logging
    ui_utils --> random_generator_utils
    versioning --> forge
    versioning --> immutable_api_utils
    versioning --> json_utils
    versioning --> logging
    versioning --> project_scope
    versioning --> questions
    workspace --> builder
    workspace --> forge
    workspace --> immutable_api_utils
    workspace --> json_utils
    workspace --> linter
    workspace --> logging
    workspace --> project_scope
    workspace -.-> testing
    workspace --> versioning
```

## Published Versions

| Library | Version |
| --- | --- |
| `@hyperfrontend/builder` | `0.8.4` |
| `@hyperfrontend/cryptography` | `2.0.3` |
| `@hyperfrontend/data-utils` | `1.0.8` |
| `@hyperfrontend/features` | `0.15.5` |
| `@hyperfrontend/forge` | `0.13.2` |
| `@hyperfrontend/function-utils` | `1.0.8` |
| `@hyperfrontend/immutable-api-utils` | `1.0.10` |
| `@hyperfrontend/json-utils` | `1.1.9` |
| `@hyperfrontend/linter` | `0.5.0` |
| `@hyperfrontend/list-utils` | `0.1.8` |
| `@hyperfrontend/logging` | `1.0.8` |
| `@hyperfrontend/network-protocol` | `3.0.3` |
| `@hyperfrontend/nexus` | `4.0.4` |
| `@hyperfrontend/project-scope` | `0.7.3` |
| `@hyperfrontend/questions` | `0.4.3` |
| `@hyperfrontend/random-generator-utils` | `0.2.8` |
| `@hyperfrontend/server` | `0.9.2` |
| `@hyperfrontend/state-machine` | `0.2.8` |
| `@hyperfrontend/string-utils` | `1.0.9` |
| `@hyperfrontend/testing` | `0.8.2` |
| `@hyperfrontend/time-utils` | `1.1.5` |
| `@hyperfrontend/ui-utils` | `0.0.17` |
| `@hyperfrontend/versioning` | `0.14.2` |
| `@hyperfrontend/workspace` | `0.13.8` |
