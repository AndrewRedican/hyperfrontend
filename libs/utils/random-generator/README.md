# @hyperfrontend/random-generator-utils

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/badge.svg?project=lib-random-generator-utils" alt="Build">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/coverage.svg?project=lib-random-generator-utils" alt="Coverage">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/random-generator-utils">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/random-generator-utils/version.svg" alt="npm version">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/sizes/random-generator-utils/">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/random-generator-utils/size.svg" alt="Size">
  </a>
</p>
<p align="center">
  <!-- ALL-CONTRIBUTORS-BADGE:START - Do not remove or modify this section -->
  <a href="#contributors">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/contributors.svg" alt="All Contributors">
  </a>
  <!-- ALL-CONTRIBUTORS-BADGE:END -->
  <a href="https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/random-generator-utils/license.svg" alt="License">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/random-generator-utils">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/random-generator-utils/downloads.svg" alt="npm downloads">
  </a>
  <a href="https://github.com/AndrewRedican/hyperfrontend">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/stars.svg" alt="GitHub stars">
  </a>
  <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/random-generator-utils/node.svg" alt="Node Version">
  <a href="https://www.hyperfrontend.dev/docs/sizes/random-generator-utils/#exports">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/random-generator-utils/tree-shaking.svg" alt="Tree Shakeable">
  </a>
</p>

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/libraries/utils/random-generator/">
    <img width="640" height="360" src="https://www.hyperfrontend.dev/media/random-generator-shapes/hero.gif" alt="Two boards side by side under a createRandomGenerator(2026) chip; grains fall one at a time from the top into columns, and as hundreds land the uniform board settles into a flat plateau while the gaussian board rises into a bell">
  </a>
</p>

Seeded random draws from Gaussian, exponential and power-law distributions, plus UUIDs, for tests, simulations and procedural content.

👉 [**Documentation**](https://www.hyperfrontend.dev/docs/libraries/utils/random-generator/) · [**API reference**](https://www.hyperfrontend.dev/docs/libraries/utils/random-generator/#api-reference) · [**Guides**](https://www.hyperfrontend.dev/docs/guides/?package=%40hyperfrontend%2Frandom-generator-utils)

## What is @hyperfrontend/random-generator-utils?

@hyperfrontend/random-generator-utils draws random numbers in the shapes real quantities take: bell curves, waiting times, long tails. Any of them, and UUIDs too, replays exactly from one seed, so a failing test or a generated scene comes back draw for draw.

It is built for reproducibility and realistic shape, not secrecy: no output is cryptographically secure, UUIDs included.

### Key Features

- **[Seeded streams](https://www.hyperfrontend.dev/docs/libraries/utils/random-generator/#api-createRandomGenerator)**: one number replays every distribution and UUID, in order
- **[Bounded shapes](https://www.hyperfrontend.dev/docs/guides/generate-values-that-look-natural/)**: Gaussian and power-law draws never leave the range you pass, so they feed a layout without clamping
- **[Pluggable source](https://www.hyperfrontend.dev/docs/libraries/utils/random-generator/#api-RandomSource)**: every distribution takes an optional `() => number`, so any generator can drive it
- **[Reproducible UUIDs](https://www.hyperfrontend.dev/docs/libraries/utils/random-generator/#api-uuidV4)**: v4 ids drawn from a seed give snapshot fixtures stable ids, with `isUuidV4()` to check one
- **[Stateless seeded hash](https://www.hyperfrontend.dev/docs/libraries/utils/random-generator/#api-randomPseudo)** maps one number, or a date, to one fixed value
- **No third-party dependencies**: at runtime it imports only JavaScript built-ins and `@hyperfrontend` utilities

### Architecture Highlights

A generator's methods share one mulberry32 stream: 32 bits of state and a period of 2³² (about four billion) draws. The same seed replays the same values in the same order, so call order is part of what a seed reproduces. Add a new draw after the existing ones, not between them.

## Why Use @hyperfrontend/random-generator-utils?

[`Math.random()`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Math/random) is uniform and cannot be seeded. Real quantities are rarely uniform, and a run you cannot seed is a failure you cannot replay. Seedable generators fix the second problem and leave the shapes to you. This package covers both, and because every distribution accepts any `() => number`, it also puts shapes on a generator you already use. For ordinary ids, [`crypto.randomUUID()`](https://developer.mozilla.org/en-US/docs/Web/API/Crypto/randomUUID) is enough; [`uuidV4`](https://www.hyperfrontend.dev/docs/libraries/utils/random-generator/#api-uuidV4) is for ids that must replay from a seed.

## Installation

```bash
npm install @hyperfrontend/random-generator-utils
```

## Quick Start

```typescript
import { createRandomGenerator, randomExponential, randomGaussian } from '@hyperfrontend/random-generator-utils'

// Most values land near 60, none outside 24 to 96
const size = randomGaussian(24, 96)

// Gaps between independent events, averaging 1 / 0.5 = 2 seconds
const gap = randomExponential(0.5)

// One seed: the same 40 trees, ids included, on every run
const stream = createRandomGenerator(2026)
const trees = Array.from({ length: 40 }, () => ({
  id: stream.uuidV4(),
  x: stream.uniform(0, 800),
  height: stream.gaussian(60, 140),
}))

// Any distribution can draw from the stream
const wait = randomExponential(0.5, stream.next)
```

## API Overview

Every distribution takes the parameters that set its shape, then an optional source that defaults to `Math.random`.

- [`randomUniform(min, max)`](https://www.hyperfrontend.dev/docs/libraries/utils/random-generator/#api-randomUniform): every value equally likely, for positions and angles
- [`randomGaussian(min, max)`](https://www.hyperfrontend.dev/docs/libraries/utils/random-generator/#api-randomGaussian): a bell around the midpoint, for sizes, jitter and latency
- [`randomExponential(lambda)`](https://www.hyperfrontend.dev/docs/libraries/utils/random-generator/#api-randomExponential): waits averaging `1 / lambda`, for gaps between arrivals
- [`randomPowerLaw(alpha, min, max)`](https://www.hyperfrontend.dev/docs/libraries/utils/random-generator/#api-randomPowerLaw): mostly near the minimum with a long tail, for popularity and file sizes
- [`randomLogarithmic(scale)`](https://www.hyperfrontend.dev/docs/libraries/utils/random-generator/#api-randomLogarithmic): spread evenly across orders of magnitude, from 1 to `e ** scale`

[`createRandomGenerator(seed)`](https://www.hyperfrontend.dev/docs/libraries/utils/random-generator/#api-createRandomGenerator) returns a frozen stream: the seed it was opened with, a [`next`](https://www.hyperfrontend.dev/docs/libraries/utils/random-generator/#api-RandomGenerator-prop-next) source to hand to any distribution, and one method per distribution plus UUIDs. [`randomPseudo(seed)`](https://www.hyperfrontend.dev/docs/libraries/utils/random-generator/#api-randomPseudo) and [`randomPseudoTimeBased(date)`](https://www.hyperfrontend.dev/docs/libraries/utils/random-generator/#api-randomPseudoTimeBased) hash a number or a date to one fixed value: use them for a single reproducible number, not a sequence. [`uuidV4()`](https://www.hyperfrontend.dev/docs/libraries/utils/random-generator/#api-uuidV4) and [`isUuidV4()`](https://www.hyperfrontend.dev/docs/libraries/utils/random-generator/#api-isUuidV4) generate and check version 4 ids.

Every parameter, bound and thrown error is in the [API reference](https://www.hyperfrontend.dev/docs/libraries/utils/random-generator/#api-reference). Worked scenarios, from jitter to replaying a layout, are in [How to generate values that look natural instead of random](https://www.hyperfrontend.dev/docs/guides/generate-values-that-look-natural/).

## Compatibility

<!-- hf:media start id="runtimes" scene="runtimes-random-generator-utils" asset="runtimes" docs="#compatibility" alt="Runs in Node.js 18 or later, evergreen browsers and web workers" -->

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
<script src="https://unpkg.com/@hyperfrontend/random-generator-utils"></script>

<!-- jsDelivr -->
<script src="https://cdn.jsdelivr.net/npm/@hyperfrontend/random-generator-utils"></script>

<script>
  const { randomGaussian, randomUniform, uuidV4 } = HyperfrontendRandomGenerator
</script>
```

**Global variable:** [`HyperfrontendRandomGenerator`](https://www.hyperfrontend.dev/docs/libraries/utils/random-generator/)

## Part of hyperfrontend

This library is part of the [hyperfrontend](https://github.com/AndrewRedican/hyperfrontend) monorepo.

The documentation is also published as plain [Markdown](https://www.hyperfrontend.dev/docs/libraries/utils/random-generator.md), indexed with the rest of the site in [llms.txt](https://www.hyperfrontend.dev/llms.txt).

- Used by [@hyperfrontend/cryptography](https://github.com/AndrewRedican/hyperfrontend/tree/main/libs/cryptography) for time-window password derivation

## License

[MIT](https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md)
