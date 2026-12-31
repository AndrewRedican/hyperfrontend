# @hyperfrontend/list-utils

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/badge.svg?project=lib-list-utils" alt="Build">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/coverage.svg?project=lib-list-utils" alt="Coverage">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/list-utils">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/list-utils/version.svg" alt="npm version">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/sizes/list-utils/">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/list-utils/size.svg" alt="Size">
  </a>
</p>
<p align="center">
  <!-- ALL-CONTRIBUTORS-BADGE:START - Do not remove or modify this section -->
  <a href="#contributors">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/contributors.svg" alt="All Contributors">
  </a>
  <!-- ALL-CONTRIBUTORS-BADGE:END -->
  <a href="https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/list-utils/license.svg" alt="License">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/list-utils">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/list-utils/downloads.svg" alt="npm downloads">
  </a>
  <a href="https://github.com/AndrewRedican/hyperfrontend">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/stars.svg" alt="GitHub stars">
  </a>
  <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/list-utils/node.svg" alt="Node Version">
  <a href="https://www.hyperfrontend.dev/docs/sizes/list-utils/#exports">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/list-utils/tree-shaking.svg" alt="Tree Shakeable">
  </a>
</p>

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/libraries/utils/list/">
    <img width="640" height="360" src="https://www.hyperfrontend.dev/media/list-utils-order/hero.gif" alt="A tube open at both ends and a cup open only at the top, with the same three numbered discs dropped into each; three pulls take the discs out, the tube from its bottom and the cup from its top, and the exit rows read 1 2 3 under the tube and 3 2 1 beside the cup">
  </a>
</p>

FIFO queues and LIFO stacks of objects, each held once by reference, with a few small array helpers alongside.

👉 [**Documentation**](https://www.hyperfrontend.dev/docs/libraries/utils/list/) · [**API reference**](https://www.hyperfrontend.dev/docs/libraries/utils/list/#api-reference) · [**Guides**](https://www.hyperfrontend.dev/docs/guides/?package=%40hyperfrontend%2Flist-utils)

## What is @hyperfrontend/list-utils?

Reach for it when work must leave in order and the same object must never be waiting twice: an outbox, pending uploads, an undo history. The rest of the package is four small helpers for string arrays, ranges, round-robin values and `Map` keys.

### Key Features

- **[Queues that refuse duplicates](https://www.hyperfrontend.dev/docs/libraries/utils/list/#api-createFifoList)**: pushing an object a FIFO list already holds throws, so a job cannot quietly run twice
- **[Stacks that ignore repeat pushes](https://www.hyperfrontend.dev/docs/libraries/utils/list/#api-createLifoList)**: a LIFO list keeps each object once, where it was first pushed
- **[Round-robin picker](https://www.hyperfrontend.dev/docs/libraries/utils/list/#api-createValuePicker)**: cycles through a list of strings, one `next()` at a time
- **[String array cleanup](https://www.hyperfrontend.dev/docs/libraries/utils/list/#api-nonEmptyStrings)**: drop blank entries, then duplicates, in two calls
- **No dependencies**: the published package bundles everything it uses

## Why Use @hyperfrontend/list-utils?

The usual alternative is an array or a `Set`. An array will queue the same handler or job twice without complaint. A `Set` holds each object once, but taking the oldest or newest item is left to you. These lists give you both. It is not a general collection library: the lists hold objects only and have no sorting, priority or capacity limit.

## Installation

```bash
npm install @hyperfrontend/list-utils
```

## Quick Start

```typescript
import { createFifoList, createLifoList } from '@hyperfrontend/list-utils'

interface Job {
  id: string
}

const first: Job = { id: 'first' }
const second: Job = { id: 'second' }

const stack = createLifoList<Job>()
stack.push(first)
stack.push(second)
stack.push(first) // ignored: already held
stack.pull() // second: last in, first out

const queue = createFifoList<Job>()
queue.push(first)
queue.push(second)
queue.pull() // first: first in, first out
queue.push(second) // throws: second is still queued
```

To build an async queue that runs one job at a time and keeps going when a job fails, follow [How to run async jobs one at a time, in order](https://www.hyperfrontend.dev/docs/guides/run-async-jobs-one-at-a-time/).

## API Overview

[`createFifoList`](https://www.hyperfrontend.dev/docs/libraries/utils/list/#api-createFifoList) and [`createLifoList`](https://www.hyperfrontend.dev/docs/libraries/utils/list/#api-createLifoList) return lists with the same methods; the factory only decides which end `pull()` takes from. The list object is frozen, but its contents change in place as you push and pull.

Both lists hold object references:

- Pushing a primitive throws at runtime, not only at compile time.
- Membership is by reference. Two objects with the same fields are two entries, and `has()` and `remove()` need the reference you pushed.
- A repeat push to a LIFO list leaves the object where it was, so it does not move to the top.

The helpers stand alone. [`createValuePicker`](https://www.hyperfrontend.dev/docs/libraries/utils/list/#api-createValuePicker) cycles through a non-empty array of strings. [`createRange`](https://www.hyperfrontend.dev/docs/libraries/utils/list/#api-createRange) returns the numbers from start to end, inclusive. [`getLastKeyInMap`](https://www.hyperfrontend.dev/docs/libraries/utils/list/#api-getLastKeyInMap) returns the key a `Map` received last. [`nonEmptyStrings`](https://www.hyperfrontend.dev/docs/libraries/utils/list/#api-nonEmptyStrings) drops null, undefined and blank entries but does not trim the ones it keeps, so [`uniqueStrings`](https://www.hyperfrontend.dev/docs/libraries/utils/list/#api-uniqueStrings) afterwards treats `'  hello  '` and `'hello'` as different strings.

Every signature, type parameter and thrown error is in the [API reference](https://www.hyperfrontend.dev/docs/libraries/utils/list/#api-reference).

## Compatibility

<!-- hf:media start id="runtimes" scene="runtimes-list-utils" asset="runtimes" docs="#compatibility" alt="Runs in Node.js 18 or later, evergreen browsers and web workers" -->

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
<script src="https://unpkg.com/@hyperfrontend/list-utils"></script>

<!-- jsDelivr -->
<script src="https://cdn.jsdelivr.net/npm/@hyperfrontend/list-utils"></script>

<script>
  const { createFifoList, createRange } = HyperfrontendListUtils
</script>
```

**Global variable:** [`HyperfrontendListUtils`](https://www.hyperfrontend.dev/docs/libraries/utils/list/)

## Part of hyperfrontend

This library is part of the [hyperfrontend](https://github.com/AndrewRedican/hyperfrontend) monorepo.

The documentation is also published as plain [Markdown](https://www.hyperfrontend.dev/docs/libraries/utils/list.md), indexed with the rest of the site in [llms.txt](https://www.hyperfrontend.dev/llms.txt).

## License

[MIT](https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md)
