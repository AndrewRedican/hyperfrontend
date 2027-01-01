# @hyperfrontend/string-utils

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/badge.svg?project=lib-string-utils" alt="Build">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/coverage.svg?project=lib-string-utils" alt="Coverage">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/string-utils">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/string-utils/version.svg" alt="npm version">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/sizes/string-utils/">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/string-utils/size.svg" alt="Size">
  </a>
</p>
<p align="center">
  <!-- ALL-CONTRIBUTORS-BADGE:START - Do not remove or modify this section -->
  <a href="#contributors">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/contributors.svg" alt="All Contributors">
  </a>
  <!-- ALL-CONTRIBUTORS-BADGE:END -->
  <a href="https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/string-utils/license.svg" alt="License">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/string-utils">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/string-utils/downloads.svg" alt="npm downloads">
  </a>
  <a href="https://github.com/AndrewRedican/hyperfrontend">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/stars.svg" alt="GitHub stars">
  </a>
  <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/string-utils/node.svg" alt="Node Version">
  <a href="https://www.hyperfrontend.dev/docs/sizes/string-utils/#exports">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/string-utils/tree-shaking.svg" alt="Tree Shakeable">
  </a>
  <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/string-utils/isomorphic.svg" alt="Isomorphic">
</p>

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/libraries/utils/string/">
    <img width="640" height="360" src="https://www.hyperfrontend.dev/media/string-utils-base64/hero.gif" alt="The word café as four character tiles; each drops its UTF-8 bytes beneath it, é dropping two; the bytes regroup in threes and rise into the eight Base64 tiles Y2Fmw6k=; then btoa's reading collapses é into a single wrong byte and a struck-through wrong tail 6Q== appears under the correct row; finally fromBase64 folds everything back into café">
  </a>
</p>

Base64 that encodes text as UTF-8 first, plus text-to-bytes conversions, with the same functions in the browser and Node.js.

👉 [**Documentation**](https://www.hyperfrontend.dev/docs/libraries/utils/string/) · [**API reference**](https://www.hyperfrontend.dev/docs/libraries/utils/string/#api-reference) · [**Guides**](https://www.hyperfrontend.dev/docs/guides/?package=%40hyperfrontend%2Fstring-utils)

## What is @hyperfrontend/string-utils?

[`@hyperfrontend/string-utils`](https://www.hyperfrontend.dev/docs/libraries/utils/string/) converts between UTF-8 text, bytes and base64 with the same seven functions in the browser and in Node.js. Despite the name, it is about encoding only: it has no helpers for case, padding or formatting.

### Key Features

- **UTF-8 before base64** - `toBase64('café')` round-trips, and characters past U+00FF encode instead of throwing
- **One API for both runtimes** - The same names and signatures from either entry point, and the same output for valid input
- **[URL-safe base64](https://www.hyperfrontend.dev/docs/guides/base64-for-unicode-and-urls/)** - One flag swaps `+` and `/` for `-` and `_` and drops the padding; decoders accept either alphabet
- **[Bytes as well as text](#api-overview)** - Conversions between strings, `Uint8Array`, `ArrayBuffer` and base64

## Why Use @hyperfrontend/string-utils?

Without it, this is `btoa` and `TextEncoder` in the browser and `Buffer` in Node.js. `btoa` reads its input as Latin-1: `btoa('café')` returns `Y2Fm6Q==`, which decodes as `caf�`, and `btoa('こんにちは')` throws. The workarounds differ per runtime, and URL-safe base64 adds character replacement on both sides. This package does the UTF-8 step, the base64 step and the URL-safe mapping in one call that reads the same everywhere.

Newer engines ship [`Uint8Array.prototype.toBase64`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Uint8Array/toBase64) for the bytes-to-base64 step. If every runtime you target has it, you may need only `TextEncoder` beside it.

## Installation

```bash
npm install @hyperfrontend/string-utils
```

## Quick Start

```typescript
import { toBase64, fromBase64, utf8StringToUint8Array } from '@hyperfrontend/string-utils/browser'
// in Node.js, import the same names from '@hyperfrontend/string-utils/node'

toBase64('Hello, World!') // 'SGVsbG8sIFdvcmxkIQ=='

// URL-safe, without padding
const token = toBase64('Hello, World!', true) // 'SGVsbG8sIFdvcmxkIQ'

// decoding accepts standard and URL-safe base64 alike
fromBase64(token) // 'Hello, World!'

// text to bytes, for example for a crypto API
utf8StringToUint8Array('こんにちは') // Uint8Array [227, 129, 147, ...]
```

## API Overview

Import from [`/browser`](https://www.hyperfrontend.dev/docs/libraries/utils/string/browser/) in a page or a worker, and from [`/node`](https://www.hyperfrontend.dev/docs/libraries/utils/string/node/) in Node.js. Separate entries let a bundler ship one implementation, with no runtime detection. Every function is a plain synchronous call; pick it by what you have and what you need:

| From          | To text                                                                                                             | To `Uint8Array`                                                                                                   | To base64                                                                                                 |
| ------------- | ------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Text          |                                                                                                                     | [`utf8StringToUint8Array`](https://www.hyperfrontend.dev/docs/libraries/utils/string/#api-utf8StringToUint8Array) | [`toBase64`](https://www.hyperfrontend.dev/docs/libraries/utils/string/#api-toBase64)                     |
| `Uint8Array`  | [`uint8ArrayToUtf8String`](https://www.hyperfrontend.dev/docs/libraries/utils/string/#api-uint8ArrayToUtf8String)   |                                                                                                                   | [`uint8ArrayToBase64`](https://www.hyperfrontend.dev/docs/libraries/utils/string/#api-uint8ArrayToBase64) |
| `ArrayBuffer` | [`arrayBufferToUtf8String`](https://www.hyperfrontend.dev/docs/libraries/utils/string/#api-arrayBufferToUtf8String) |                                                                                                                   |                                                                                                           |
| Base64        | [`fromBase64`](https://www.hyperfrontend.dev/docs/libraries/utils/string/#api-fromBase64)                           | [`base64ToUint8Array`](https://www.hyperfrontend.dev/docs/libraries/utils/string/#api-base64ToUint8Array)         |                                                                                                           |

Every signature, parameter and default is in the [API reference](https://www.hyperfrontend.dev/docs/libraries/utils/string/#api-reference).

## Compatibility

<!-- hf:media start id="runtimes" scene="runtimes-string-utils" asset="runtimes" docs="#compatibility" alt="Runs in Node.js 18 or later, evergreen browsers and web workers" -->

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

| Format | File                                             | Tree-Shakeable |
| ------ | ------------------------------------------------ | :------------: |
| ESM    | `browser/index.mjs`, `node/index.mjs`            |       ✅       |
| CJS    | `browser/index.cjs`, `node/index.cjs`            |       ❌       |
| IIFE   | `bundle/index.iife.min.js` (the browser binding) |       ❌       |
| UMD    | `bundle/index.umd.min.js` (the browser binding)  |       ❌       |

### CDN Usage

```html
<!-- unpkg -->
<script src="https://unpkg.com/@hyperfrontend/string-utils"></script>

<!-- jsDelivr -->
<script src="https://cdn.jsdelivr.net/npm/@hyperfrontend/string-utils"></script>

<script>
  const { utf8StringToUint8Array, uint8ArrayToBase64 } = HyperfrontendStringUtils
</script>
```

**Global variable:** [`HyperfrontendStringUtils`](https://www.hyperfrontend.dev/docs/libraries/utils/string/browser/)

## Part of hyperfrontend

This library is part of the [hyperfrontend](https://github.com/AndrewRedican/hyperfrontend) monorepo.

The documentation is also published as plain [Markdown](https://www.hyperfrontend.dev/docs/libraries/utils/string.md), indexed with the rest of the site in [llms.txt](https://www.hyperfrontend.dev/llms.txt).

- Used by [@hyperfrontend/cryptography](https://github.com/AndrewRedican/hyperfrontend/tree/main/libs/cryptography) for UTF-8/binary conversions

## License

[MIT](https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md)
