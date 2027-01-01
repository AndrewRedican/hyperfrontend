# @hyperfrontend/immutable-api-utils

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/badge.svg?project=lib-immutable-api-utils" alt="Build">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/coverage.svg?project=lib-immutable-api-utils" alt="Coverage">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/immutable-api-utils">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/immutable-api-utils/version.svg" alt="npm version">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/sizes/immutable-api-utils/">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/immutable-api-utils/size.svg" alt="Size">
  </a>
</p>
<p align="center">
  <!-- ALL-CONTRIBUTORS-BADGE:START - Do not remove or modify this section -->
  <a href="#contributors">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/contributors.svg" alt="All Contributors">
  </a>
  <!-- ALL-CONTRIBUTORS-BADGE:END -->
  <a href="https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/immutable-api-utils/license.svg" alt="License">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/immutable-api-utils">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/immutable-api-utils/downloads.svg" alt="npm downloads">
  </a>
  <a href="https://github.com/AndrewRedican/hyperfrontend">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/stars.svg" alt="GitHub stars">
  </a>
  <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/immutable-api-utils/node.svg" alt="Node Version">
  <a href="https://www.hyperfrontend.dev/docs/sizes/immutable-api-utils/#exports">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/immutable-api-utils/tree-shaking.svg" alt="Tree Shakeable">
  </a>
</p>

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/">
    <img width="640" height="360" src="https://www.hyperfrontend.dev/media/immutable-api-capture/hero.gif" alt="A shelf of built-ins, Object.keys and JSON.parse, from which copies drop into a sealed vault at start-up; a third-party analytics.js card slides in and rewrites both shelf tiles; two questions are then asked of the shelf and of the vault, the shelf answering wrongly in red and the vault correctly in green">
  </a>
</p>

Capture built-ins at load so code that replaces them later cannot change what you call, and lock properties and class methods against reassignment.

👉 [**Documentation**](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/) · [**API reference**](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/#api-reference) · [**Guides**](https://www.hyperfrontend.dev/docs/guides/?package=%40hyperfrontend%2Fimmutable-api-utils)

## What is @hyperfrontend/immutable-api-utils?

@hyperfrontend/immutable-api-utils is for code that shares a page or process with scripts it does not control. Its `built-in-copy/*` entry points each read one global when they are first evaluated and export what they found, so a later write to `Object.keys` or `JSON.parse` changes the global but not your copy. Its locking helpers define properties and class methods that cannot be reassigned, deleted or redefined.

### Key Features

- **[Built-in copies](https://www.hyperfrontend.dev/docs/guides/harden-code-against-prototype-pollution/)** - `Object.keys`, `JSON.parse`, `setTimeout` and the rest, as they were when your entry module first imported them
- **[`@locked()` decorator](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/locked/)** - a class method that cannot be reassigned and stays bound to its instance when passed as a callback
- **[Selective locking](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/locked-props/)** - lock only the properties you name, where `Object.freeze` locks them all
- **[Locked descriptors](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/locked-prop-descriptors/)** - the same lock as a descriptor, to mix into your own `Object.defineProperties` map
- **No runtime dependencies** - property descriptors and captured references, nothing else

### Architecture Highlights

A copy is only as good as the moment it was taken. Each `built-in-copy` entry reads its global once, while it is evaluated, so its import must run before any code that tampers with that global. It mitigates pollution; it cannot undo it.

A locked property is non-writable and non-configurable. Assigning to it throws a `TypeError` in strict code, which includes every ES module, and is ignored in sloppy code. Assigning to a `@locked()` method throws in both.

## Why Use @hyperfrontend/immutable-api-utils?

Calling `Array.isArray` or `JSON.stringify` trusts that nothing else in your realm has replaced them, and any tag manager, plugin or dependency can. Saving the references yourself works for plain functions; this package does it once per family of globals, turns methods that need a receiver and constructors into plain functions, and keeps each family a separate import. It is not a sandbox: it guards the references you call, not the objects they return (see [Limitations](#limitations)).

For locking, `Object.freeze` is all or nothing and TypeScript's `readonly` disappears at runtime. [`lockedProps`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/locked-props/#api-lockedProps) locks only the properties you name, at runtime. `@locked()` replaces arrow-function class fields as callbacks: the method stays on the prototype, where `super` can reach it, and is bound once per instance on first read.

## Installation

```bash
npm install @hyperfrontend/immutable-api-utils
```

## Quick Start

### Capture built-ins first

Put the copies above every other import in your entry module. A copy taken after the tampering holds the tampered value.

```typescript
import { isArray } from '@hyperfrontend/immutable-api-utils/built-in-copy/array'
import { stringify } from '@hyperfrontend/immutable-api-utils/built-in-copy/json'

import './vendor/analytics.js' // suppose it replaces Array.isArray and JSON.stringify

isArray({}) // false, whatever Array.isArray now answers
stringify({ amount: 4200 }) // '{"amount":4200}'
```

[How to harden your code against prototype pollution](https://www.hyperfrontend.dev/docs/guides/harden-code-against-prototype-pollution/) shows which checks to move onto the copies.

### Lock what must not change

```typescript
import { locked, lockedProps } from '@hyperfrontend/immutable-api-utils'

class PluginHost {
  private names: string[] = []

  @locked() // needs "experimentalDecorators": true
  register(name: string) {
    this.names.push(name)
  }
}

const host = new PluginHost()
const { register } = host
register('analytics') // still bound to host
host.register = () => {} // TypeError: Cannot overwrite locked method register

const config: { apiUrl?: string } = {}
lockedProps(config, [['apiUrl', 'https://api.example.com']])
config.apiUrl = 'https://attacker.example' // TypeError in strict code
```

## API Overview

Each `built-in-copy/*` subpath is named after the global it copies: `built-in-copy/timers` holds `setTimeout` and `queueMicrotask`, and `built-in-copy/console` holds [`log`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/built-in-copy/console/#api-log) and [`warn`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/built-in-copy/console/#api-warn). Functions are copied as they are. A method that needs a receiver comes as a wrapper, as [`hasOwn`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/built-in-copy/object/#api-hasOwn) does for `Object.prototype.hasOwnProperty`, and a constructor comes as a factory such as [`createMap`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/built-in-copy/map/#api-createMap). The package root also exports a frozen namespace for most families, such as [`SafeObject`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/built-in-copy/object/#api-SafeObject), but a namespace brings its whole entry into your bundle; named imports from a subpath bring only what you use.

The locking entries stack. [`lockedPropertyDescriptors`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/locked-prop-descriptors/#api-lockedPropertyDescriptors) returns the descriptor `{ value, writable: false, configurable: false, enumerable }`. [`lockedProps`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/locked-props/#api-lockedProps) defines one for each `[key, value]` pair on the object you pass; those properties are not enumerable, so `Object.keys` and `JSON.stringify` skip them. [`locked`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/locked/#api-locked) is the decorator: an accessor that binds the method on first read, caches it per instance and throws on assignment.

Every export, on every subpath, is in the [API reference](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/#api-reference).

## Limitations

- **A copy guards the reference, not what it touches.** Objects a copy creates or returns still use the live prototypes: a map from [`createMap`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/built-in-copy/map/#api-createMap) calls whatever `Map.prototype.set` is when it runs, and [`parse`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/built-in-copy/json/#api-parse) builds objects that inherit from `Object.prototype`. Pair the copies with [`hasOwn`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/built-in-copy/object/#api-hasOwn) and null-prototype objects where an inherited value would lie.
- **`@locked()` needs `"experimentalDecorators": true`.** It uses TypeScript's legacy decorator signature, which the compiler rejects under standard decorators.
- **Members the runtime lacks are `undefined`, and factories for missing constructors throw.** [`requestAnimationFrame`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/built-in-copy/timers/#api-requestAnimationFrame) is `undefined` outside a browser, and [`createWebSocket`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/built-in-copy/websocket/#api-createWebSocket) throws a `TypeError` before Node.js 22. Each entry's page names its own.
- **Fake clocks installed after import do not reach the timer and date copies.** Install them first, or mock `built-in-copy/timers` and `built-in-copy/date`.
- **Locking is shallow.** A locked property holding an object still hands out an object you can change.

## Compatibility

<!-- hf:media start id="runtimes" scene="runtimes-immutable-api-utils" asset="runtimes" docs="#compatibility" alt="Runs in Node.js 18 or later, evergreen browsers and web workers" -->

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
<script src="https://unpkg.com/@hyperfrontend/immutable-api-utils"></script>

<!-- jsDelivr -->
<script src="https://cdn.jsdelivr.net/npm/@hyperfrontend/immutable-api-utils"></script>

<script>
  const { locked, lockedProps } = HyperfrontendImmutableApiUtils
</script>
```

**Global variable:** [`HyperfrontendImmutableApiUtils`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/)

## Part of hyperfrontend

This library is part of the [hyperfrontend](https://github.com/AndrewRedican/hyperfrontend) monorepo.

The documentation is also published as plain [Markdown](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api.md), indexed with the rest of the site in [llms.txt](https://www.hyperfrontend.dev/llms.txt).

## License

[MIT](https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md)
