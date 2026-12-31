# @hyperfrontend/function-utils

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/badge.svg?project=lib-function-utils" alt="Build">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/coverage.svg?project=lib-function-utils" alt="Coverage">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/function-utils">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/function-utils/version.svg" alt="npm version">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/sizes/function-utils/">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/function-utils/size.svg" alt="Size">
  </a>
</p>
<p align="center">
  <!-- ALL-CONTRIBUTORS-BADGE:START - Do not remove or modify this section -->
  <a href="#contributors">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/contributors.svg" alt="All Contributors">
  </a>
  <!-- ALL-CONTRIBUTORS-BADGE:END -->
  <a href="https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/function-utils/license.svg" alt="License">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/function-utils">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/function-utils/downloads.svg" alt="npm downloads">
  </a>
  <a href="https://github.com/AndrewRedican/hyperfrontend">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/stars.svg" alt="GitHub stars">
  </a>
  <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/function-utils/node.svg" alt="Node Version">
  <a href="https://www.hyperfrontend.dev/docs/sizes/function-utils/#exports">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/function-utils/tree-shaking.svg" alt="Tree Shakeable">
  </a>
</p>

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/libraries/utils/function/">
    <img width="640" height="360" src="https://www.hyperfrontend.dev/media/function-utils-lanes/hero.gif" alt="Four vertical lanes, each with a send box in the middle, and the same three numbered tokens dropped into all four at once while an online switch in the margin goes off for the second call: the bare lane throws and dies, the run-once lane sends its first token through and bypasses the rest with the cached 1, the conditional lane stops the second token at a shut gate and passes the third, and the error-ignoring lane absorbs the throw behind a shield and carries on">
  </a>
</p>

Wrap a function so it runs once, runs only while a condition holds, or swallows its errors, and keep the original's parameter types.

👉 [**Documentation**](https://www.hyperfrontend.dev/docs/libraries/utils/function/) · [**API reference**](https://www.hyperfrontend.dev/docs/libraries/utils/function/#api-reference) · [**Guides**](https://www.hyperfrontend.dev/docs/guides/?package=%40hyperfrontend%2Ffunction-utils)

## What is @hyperfrontend/function-utils?

[`@hyperfrontend/function-utils`](https://www.hyperfrontend.dev/docs/libraries/utils/function/) is three wrappers and a no-op. Each wrapper changes when, or whether, a call happens. Callers keep calling the function the way they did before.

### Key Features

- **[Run once](https://www.hyperfrontend.dev/docs/libraries/utils/function/#api-createRunOnceFunction)** - The first call runs, and every later caller gets its result
- **[Run while a condition holds](https://www.hyperfrontend.dev/docs/libraries/utils/function/#api-createConditionalExecutionFunction)** - A predicate read on every call decides whether the call goes through
- **[Swallow failures](https://www.hyperfrontend.dev/docs/libraries/utils/function/#api-createErrorIgnoringFunction)** - Neither a throw nor a rejected promise reaches the caller
- **Wrapped methods keep `this`** - Wrap a method in place and it still finds its own object
- **[Typed no-op](https://www.hyperfrontend.dev/docs/libraries/utils/function/#api-noop)** - A default for optional callbacks that accepts any arguments
- **No dependencies** - Nothing is installed beside the package

## Why Use @hyperfrontend/function-utils?

Without it, each of these patterns is written inline: a run flag and a cached value beside every lazy setup, an environment check at every call site, a `try` with an empty `catch` around every analytics beacon. lodash's once and noop cover two of them, as part of a much larger library. Here each pattern is one wrapper, applied where the function is defined. Call sites stay plain calls, and the intent (this may be skipped, this may fail silently) is named once. It is not a functional-programming toolkit: there is no debounce, throttle, memoize-by-argument or compose.

## Installation

```bash
npm install @hyperfrontend/function-utils
```

## Quick Start

```typescript
import { createConditionalExecutionFunction, createErrorIgnoringFunction, createRunOnceFunction } from '@hyperfrontend/function-utils'

const loadConfig = createRunOnceFunction(() => fetch('/config.json'))
loadConfig() === loadConfig() // true: one request, one shared promise

let verbose = false
const trace = createConditionalExecutionFunction(console.debug, () => verbose)
trace('cache miss') // skipped, returns undefined
verbose = true
trace('cache miss') // logged

const save = createErrorIgnoringFunction((text: string) => localStorage.setItem('draft', text))
save('Dear team') // full or blocked storage throws inside, and the caller carries on
```

## API Overview

| Wrapper                                                                                                                                     | Calls the original                                   | Returns                                     |
| ------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- | ------------------------------------------- |
| [`createRunOnceFunction`](https://www.hyperfrontend.dev/docs/libraries/utils/function/#api-createRunOnceFunction)                           | On the first call only, ignoring later arguments     | The first call's result, every time         |
| [`createConditionalExecutionFunction`](https://www.hyperfrontend.dev/docs/libraries/utils/function/#api-createConditionalExecutionFunction) | Only while the predicate returns true                | The original's result, or `undefined`       |
| [`createErrorIgnoringFunction`](https://www.hyperfrontend.dev/docs/libraries/utils/function/#api-createErrorIgnoringFunction)               | Every time, swallowing a throw or a rejected promise | Nothing: the original's result is discarded |

A first call that throws still counts as the one run. The error reaches that caller, and every later call returns `undefined` without trying again.

Wrappers nest, and the order matters. `createConditionalExecutionFunction(createRunOnceFunction(setup), isReady)` runs the setup the first time the predicate holds. The other way round, run-once stores the `undefined` of a skipped first call and never calls through.

[`noop`](https://www.hyperfrontend.dev/docs/libraries/utils/function/#api-noop) takes any arguments and does nothing, as a typed default for an optional callback.

Signatures and further examples are in the [API reference](https://www.hyperfrontend.dev/docs/libraries/utils/function/#api-reference).

## Compatibility

<!-- hf:media start id="runtimes" scene="runtimes-function-utils" asset="runtimes" docs="#compatibility" alt="Runs in Node.js 18 or later, evergreen browsers and web workers" -->

| Environment     | Supported |
| --------------- | :-------: |
| Node.js >= 18   |    ✅     |
| Modern Browsers |    ✅     |
| Web Workers     |    ✅     |

<!-- hf:media end -->

| Operating System | Supported |
| ---------------- | :-------: |
| Linux            |    ✅     |
| macOS            |    ✅     |
| Windows          |    ✅     |

### Output Formats

| Format | File                       | Tree-Shakeable |
| ------ | -------------------------- | :------------: |
| ESM    | `index.mjs`                |       ✅       |
| CJS    | `index.cjs`                |       ❌       |
| IIFE   | `bundle/index.iife.min.js` |       ❌       |
| UMD    | `bundle/index.umd.min.js`  |       ❌       |

### CDN Usage

```html
<!-- unpkg -->
<script src="https://unpkg.com/@hyperfrontend/function-utils"></script>

<!-- jsDelivr -->
<script src="https://cdn.jsdelivr.net/npm/@hyperfrontend/function-utils"></script>

<script>
  const { createRunOnceFunction, noop } = HyperfrontendFunctionUtils
</script>
```

**Global variable:** [`HyperfrontendFunctionUtils`](https://www.hyperfrontend.dev/docs/libraries/utils/function/)

## Part of hyperfrontend

This library is part of the [hyperfrontend](https://github.com/AndrewRedican/hyperfrontend) monorepo.

The documentation is also published as plain [Markdown](https://www.hyperfrontend.dev/docs/libraries/utils/function.md), indexed with the rest of the site in [llms.txt](https://www.hyperfrontend.dev/llms.txt).

- Used by [@hyperfrontend/logging](https://github.com/AndrewRedican/hyperfrontend/tree/main/libs/logging) for error suppression and conditional execution

## License

[MIT](https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md)
