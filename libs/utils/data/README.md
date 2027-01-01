# @hyperfrontend/data-utils

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/badge.svg?project=lib-data-utils" alt="Build">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/coverage.svg?project=lib-data-utils" alt="Coverage">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/data-utils">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/data-utils/version.svg" alt="npm version">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/sizes/data-utils/">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/data-utils/size.svg" alt="Size">
  </a>
</p>
<p align="center">
  <!-- ALL-CONTRIBUTORS-BADGE:START - Do not remove or modify this section -->
  <a href="#contributors">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/contributors.svg" alt="All Contributors">
  </a>
  <!-- ALL-CONTRIBUTORS-BADGE:END -->
  <a href="https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/data-utils/license.svg" alt="License">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/data-utils">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/data-utils/downloads.svg" alt="npm downloads">
  </a>
  <a href="https://github.com/AndrewRedican/hyperfrontend">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/stars.svg" alt="GitHub stars">
  </a>
  <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/data-utils/node.svg" alt="Node Version">
  <a href="https://www.hyperfrontend.dev/docs/sizes/data-utils/#exports">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/data-utils/tree-shaking.svg" alt="Tree Shakeable">
  </a>
</p>

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/libraries/utils/data/">
    <img width="640" height="360" src="https://www.hyperfrontend.dev/media/data-utils-circular/hero.gif" alt="Four objects drawn in a row, state, user, cart and line, joined by their forward references, with three back references drawn as arcs; a cursor walks the graph depth first, and each arc that lands on an object already visited lights up and is numbered, until all three are lit and the count beside locateCircularReference reads three">
  </a>
</p>

Walk, compare, clone and search nested data, following circular references and classes you register, such as Map or your own models.

👉 [**Documentation**](https://www.hyperfrontend.dev/docs/libraries/utils/data/) · [**API reference**](https://www.hyperfrontend.dev/docs/libraries/utils/data/#api-reference) · [**Guides**](https://www.hyperfrontend.dev/docs/guides/?package=%40hyperfrontend%2Fdata-utils)

## What is @hyperfrontend/data-utils?

@hyperfrontend/data-utils walks, compares, clones and edits nested JavaScript data. It can follow self-referential structures without overflowing the stack, and it can be taught to look inside classes, such as a `Map` or your own domain model, so they are walked, compared and cloned like plain objects.

### Key Features

- **[Custom class registration](https://www.hyperfrontend.dev/docs/libraries/utils/data/#api-registerIterableClass)** - register a class once and every function walks, compares and clones inside its instances
- **[Cycle location](https://www.hyperfrontend.dev/docs/libraries/utils/data/#api-locateCircularReference)** - the path of every back reference, not only a yes or no
- **[Deep equality across cycles](https://www.hyperfrontend.dev/docs/libraries/utils/data/#api-isIdentical)** - two self-referential graphs are equal when their loops point back to the same places
- **[Selective cloning](https://www.hyperfrontend.dev/docs/libraries/utils/data/#api-selectiveCopy)** - drop values by predicate, get a list of what was left out, and keep the loops; `__proto__` keys are never copied
- **[Path search and in-place edits](https://www.hyperfrontend.dev/docs/libraries/utils/data/#api-locateKey)** - find keys or text by string or regex, then rename, remove or replace them
- **[Type detection](https://www.hyperfrontend.dev/docs/libraries/utils/data/#api-getType)** - tells `null`, arrays and registered classes apart where `typeof` says `'object'`

### Architecture Highlights

A cycle is a value that contains itself. It is found by tracking the references on the current path, not by capping depth, so a deep structure is never mistaken for a loop, and an object shared by two branches is not a cycle.

## Why Use @hyperfrontend/data-utils?

`JSON.stringify` throws on a cycle. Lodash's isEqual and cloneDeep, and `structuredClone`, cope with cycles, but they answer only yes, no or a copy. This package also tells you where: [`locateCircularReference`](https://www.hyperfrontend.dev/docs/libraries/utils/data/#api-locateCircularReference) returns the path of each back reference, and the searches and edits return the paths they matched or changed. It also sees inside any class you register, through operators you supply, so a model that keeps its data behind methods is compared and cloned by its contents. In return, an object it was not taught, such as a `Date`, is handled as a plain object (see [Limitations](#limitations)).

## Installation

```bash
npm install @hyperfrontend/data-utils
```

## Quick Start

### Cyclic data

```typescript
import { isIdentical, locateCircularReference, selectiveCopy, setConfig } from '@hyperfrontend/data-utils'

const user: Record<string, unknown> = { name: 'Ada' }
user['cart'] = { owner: user }

// One back reference, from ['cart', 'owner'] to the root
locateCircularReference(user, '*')

// Comparing or cloning cyclic data needs tracking on, or the stack overflows
setConfig({ detectCircularReferences: true })

const { clone } = selectiveCopy(user) // a copy with its own loop
isIdentical(user, clone) // true
```

### Cloning without some fields

```typescript
import { selectiveCopy } from '@hyperfrontend/data-utils'

const data = {
  user: { id: 1, name: 'Alice', password: 'secret' },
  settings: { theme: 'dark' },
}

const { clone, skipped } = selectiveCopy(data, {
  include: (value, path, key) => key !== 'password',
})
// clone: { user: { id: 1, name: 'Alice' }, settings: { theme: 'dark' } }
// skipped: the password, with its path ['user', 'password']
```

### Your own classes

```typescript
import { isIdentical, registerIterableClass, selectiveCopy } from '@hyperfrontend/data-utils'

class Graph {
  nodes = new Map<string, unknown>()
}

registerIterableClass(
  Graph,
  (graph) => Array.from(graph.nodes.keys()), // getKeys
  (graph, key) => graph.nodes.get(String(key)), // read
  (graph, value, key) => graph.nodes.set(String(key), value), // write
  (graph, key) => graph.nodes.delete(String(key)) // remove
)

const g1 = new Graph()
g1.nodes.set('a', { x: 1 })

const { clone: g2 } = selectiveCopy(g1) // a Graph, with its node copied
isIdentical(g1, g2) // true
```

## API Overview

Everything is built on one walker. [`traverse`](https://www.hyperfrontend.dev/docs/libraries/utils/data/#api-traverse) calls your callback at every value with its key, the value and its path from the root, and returns the state object you pass in. [`locateKey`](https://www.hyperfrontend.dev/docs/libraries/utils/data/#api-locateKey), [`locateText`](https://www.hyperfrontend.dev/docs/libraries/utils/data/#api-locateText), [`renameKey`](https://www.hyperfrontend.dev/docs/libraries/utils/data/#api-renameKey), [`removeKey`](https://www.hyperfrontend.dev/docs/libraries/utils/data/#api-removeKey) and [`replaceText`](https://www.hyperfrontend.dev/docs/libraries/utils/data/#api-replaceText) are callbacks over it, and each returns the paths it matched or changed. [`createTraversal`](https://www.hyperfrontend.dev/docs/libraries/utils/data/#api-createTraversal) builds a walker that calls back only where your condition holds.

Cycle tracking is off by default, because it costs. Turn it on with [`setConfig`](https://www.hyperfrontend.dev/docs/libraries/utils/data/#api-setConfig) before [`isIdentical`](https://www.hyperfrontend.dev/docs/libraries/utils/data/#api-isIdentical), [`selectiveCopy`](https://www.hyperfrontend.dev/docs/libraries/utils/data/#api-selectiveCopy) or a walk meets cyclic data; without it, a cycle overflows the stack. [`hasCircularReference`](https://www.hyperfrontend.dev/docs/libraries/utils/data/#api-hasCircularReference) and [`locateCircularReference`](https://www.hyperfrontend.dev/docs/libraries/utils/data/#api-locateCircularReference) turn it on for their own call, so they are safe on any value.

Out of the box the package knows arrays and plain objects. [`registerIterableClass`](https://www.hyperfrontend.dev/docs/libraries/utils/data/#api-registerIterableClass) adds a class with four operators and an optional factory for new instances. From then on [`getType`](https://www.hyperfrontend.dev/docs/libraries/utils/data/#api-getType) reports the class name, searches and edits reach inside it, and [`selectiveCopy`](https://www.hyperfrontend.dev/docs/libraries/utils/data/#api-selectiveCopy) returns a real instance. [`registerClassTypes`](https://www.hyperfrontend.dev/docs/libraries/utils/data/#api-registerClassTypes) names a class for [`getType`](https://www.hyperfrontend.dev/docs/libraries/utils/data/#api-getType) alone: its instances are compared and copied by reference.

Every option, callback signature and result type is in the [API reference](https://www.hyperfrontend.dev/docs/libraries/utils/data/#api-reference).

## Limitations

- **Objects it was not taught are plain objects.** Any object that is not an array, a plain object or a registered class is read by its own enumerable keys. [`isIdentical`](https://www.hyperfrontend.dev/docs/libraries/utils/data/#api-isIdentical) therefore finds two different dates, or a filled `Map` and `{}`, equal, and [`selectiveCopy`](https://www.hyperfrontend.dev/docs/libraries/utils/data/#api-selectiveCopy) clones a `Date` as `{}` and a class instance as an object literal. Register the class with [`registerIterableClass`](https://www.hyperfrontend.dev/docs/libraries/utils/data/#api-registerIterableClass) to compare and clone its contents, or with [`registerClassTypes`](https://www.hyperfrontend.dev/docs/libraries/utils/data/#api-registerClassTypes) to keep its instances by reference.
- **Configuration and registrations are module-wide.** [`setConfig`](https://www.hyperfrontend.dev/docs/libraries/utils/data/#api-setConfig) and the register functions change behaviour for every caller of the package in the same runtime.

## Compatibility

<!-- hf:media start id="runtimes" scene="runtimes-data-utils" asset="runtimes" docs="#compatibility" alt="Runs in Node.js 18 or later, evergreen browsers and web workers" -->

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
<script src="https://unpkg.com/@hyperfrontend/data-utils"></script>

<!-- jsDelivr -->
<script src="https://cdn.jsdelivr.net/npm/@hyperfrontend/data-utils"></script>

<script>
  const { isIdentical, selectiveCopy, getType } = HyperfrontendDataUtils
</script>
```

**Global variable:** [`HyperfrontendDataUtils`](https://www.hyperfrontend.dev/docs/libraries/utils/data/)

### Dependencies

One runtime dependency, [`@hyperfrontend/immutable-api-utils`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/); nothing from outside hyperfrontend.

## Part of hyperfrontend

This library is part of the [hyperfrontend](https://github.com/AndrewRedican/hyperfrontend) monorepo.

The documentation is also published as plain [Markdown](https://www.hyperfrontend.dev/docs/libraries/utils/data.md), indexed with the rest of the site in [llms.txt](https://www.hyperfrontend.dev/llms.txt).

## License

[MIT](https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md)
