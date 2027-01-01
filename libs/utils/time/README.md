# @hyperfrontend/time-utils

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/badge.svg?project=lib-time-utils" alt="Build">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/coverage.svg?project=lib-time-utils" alt="Coverage">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/time-utils">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/time-utils/version.svg" alt="npm version">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/sizes/time-utils/">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/time-utils/size.svg" alt="Size">
  </a>
</p>
<p align="center">
  <!-- ALL-CONTRIBUTORS-BADGE:START - Do not remove or modify this section -->
  <a href="#contributors">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/contributors.svg" alt="All Contributors">
  </a>
  <!-- ALL-CONTRIBUTORS-BADGE:END -->
  <a href="https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/time-utils/license.svg" alt="License">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/time-utils">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/time-utils/downloads.svg" alt="npm downloads">
  </a>
  <a href="https://github.com/AndrewRedican/hyperfrontend">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/stars.svg" alt="GitHub stars">
  </a>
  <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/time-utils/node.svg" alt="Node Version">
  <a href="https://www.hyperfrontend.dev/docs/sizes/time-utils/#exports">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/time-utils/tree-shaking.svg" alt="Tree Shakeable">
  </a>
</p>

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/libraries/utils/time/">
    <img width="640" height="360" src="https://www.hyperfrontend.dev/media/time-utils-countdown/hero.gif" alt="Two 30-second countdown rings behind a dialog asking Still there?: the setTimeout ring keeps draining under it, while the createTimer ring holds at 21.0s and continues from there once the dialog closes">
  </a>
</p>

Timers that pause and resume, one interval shared by many subscribers, and a sleep an abort signal can cut short.

👉 [**Documentation**](https://www.hyperfrontend.dev/docs/libraries/utils/time/) · [**API reference**](https://www.hyperfrontend.dev/docs/libraries/utils/time/#api-reference) · [**Guides**](https://www.hyperfrontend.dev/docs/guides/?package=%40hyperfrontend%2Ftime-utils)

## What is @hyperfrontend/time-utils?

[`@hyperfrontend/time-utils`](https://www.hyperfrontend.dev/docs/libraries/utils/time/) wraps `setTimeout` and `setInterval` in small functions that return something you can steer: a timer that pauses without losing its place, and a clock that drives many callbacks from one interval. It adds an awaitable [`sleep`](https://www.hyperfrontend.dev/docs/libraries/utils/time/#api-sleep) and a helper that floors a `Date` to a fixed time window.

### Key Features

- **[Timers that pause and resume](https://www.hyperfrontend.dev/docs/libraries/utils/time/#api-createTimer)**: resuming finishes the time left instead of starting over
- **[One clock for many subscribers](https://www.hyperfrontend.dev/docs/libraries/utils/time/#api-createClock)**: every callback runs on the same tick with the same `Date`
- **[A sleep a signal can cut short](https://www.hyperfrontend.dev/docs/libraries/utils/time/#api-sleep)**: resolves `false` when the signal aborts, and never rejects
- **[Time windows](https://www.hyperfrontend.dev/docs/libraries/utils/time/#api-normalizeToBaseTimeWindow)**: floor timestamps to fixed buckets, such as five minutes, for aggregation
- **Delays past 24.8 days**: waited in full, where a bare `setTimeout` fires at once

## Why Use @hyperfrontend/time-utils?

The usual alternative is the bare handle `setTimeout` or `setInterval` returns, which can only be cleared. Pausing a countdown means computing the remainder yourself and scheduling a new timeout. Five widgets on a one-second cadence mean five intervals drifting apart. These utilities keep that bookkeeping for you. They are not a scheduler: there is no cron syntax, no retry policy and no persistence across restarts.

## Installation

```bash
npm install @hyperfrontend/time-utils
```

## Quick Start

**Pause a timeout:**

```typescript
import { createTimer } from '@hyperfrontend/time-utils'

const timer = createTimer(() => console.log('Session expired'), 30_000)

timer.resume() // a new timer is idle: this starts the 30 seconds
timer.pause() // holds, keeping the time left
timer.resume() // finishes the remainder
timer.reset() // starts over from 30 seconds, and runs
```

**Share one interval:**

```typescript
import { createClock } from '@hyperfrontend/time-utils'

const clock = createClock(1000)
const render = (now: Date) => console.log(now.toISOString())

clock.subscribe(render) // as many subscribers as you need, all on one tick
clock.start()

clock.unsubscribe(render)
clock.stop()
```

**Stop a delay early:**

```typescript
import { sleep } from '@hyperfrontend/time-utils'

async function poll(signal: AbortSignal, refresh: () => Promise<void>) {
  // true after five seconds, false as soon as the signal aborts
  while (await sleep(5000, signal)) {
    await refresh()
  }
}
```

## API Overview

[`createTimer`](https://www.hyperfrontend.dev/docs/libraries/utils/time/#api-createTimer) and [`createClock`](https://www.hyperfrontend.dev/docs/libraries/utils/time/#api-createClock) return frozen objects, a [`Timer`](https://www.hyperfrontend.dev/docs/libraries/utils/time/#api-Timer) and a [`Clock`](https://www.hyperfrontend.dev/docs/libraries/utils/time/#api-Clock), instead of a handle to clear. A timer is idle until its first `resume()`. Its `reset()` starts it over from the full delay, or from one you pass, whatever state it was in.

The other three are plain functions. [`sleep`](https://www.hyperfrontend.dev/docs/libraries/utils/time/#api-sleep) is a delay to `await`, cut short when the `AbortSignal` you pass aborts. [`setIntervalCallback`](https://www.hyperfrontend.dev/docs/libraries/utils/time/#api-setIntervalCallback) starts a repeating callback and returns the function that stops it. [`normalizeToBaseTimeWindow`](https://www.hyperfrontend.dev/docs/libraries/utils/time/#api-normalizeToBaseTimeWindow) floors a `Date` to the start of its window, sized in minutes, so callers whose clocks disagree by milliseconds still derive the same bucket key.

Every signature, edge case and thrown error is in the [API reference](https://www.hyperfrontend.dev/docs/libraries/utils/time/#api-reference).

## Limitations

- **Fake timers installed after import do not reach these utilities.** They call `setTimeout`, `setInterval` and `Date` as [`@hyperfrontend/immutable-api-utils`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/) captured them when it first loaded. In a test, install the fake clock before that, or mock both [`@hyperfrontend/immutable-api-utils/built-in-copy/timers`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/built-in-copy/timers/) and [`@hyperfrontend/immutable-api-utils/built-in-copy/date`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/built-in-copy/date/).

## Compatibility

The type declarations name `AbortSignal`, so a TypeScript program that imports the package needs the DOM or the Node.js types, as any program that calls `fetch` does.

<!-- hf:media start id="runtimes" scene="runtimes-time-utils" asset="runtimes" docs="#compatibility" alt="Runs in Node.js 18 or later, evergreen browsers and web workers" -->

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
<script src="https://unpkg.com/@hyperfrontend/time-utils"></script>

<!-- jsDelivr -->
<script src="https://cdn.jsdelivr.net/npm/@hyperfrontend/time-utils"></script>

<script>
  const { createTimer, sleep } = HyperfrontendTimeUtils
</script>
```

**Global variable:** [`HyperfrontendTimeUtils`](https://www.hyperfrontend.dev/docs/libraries/utils/time/)

### Dependencies

One runtime dependency, [`@hyperfrontend/immutable-api-utils`](https://www.hyperfrontend.dev/docs/libraries/utils/immutable-api/); nothing from outside hyperfrontend.

## Part of hyperfrontend

This library is part of the [hyperfrontend](https://github.com/AndrewRedican/hyperfrontend) monorepo.

The documentation is also published as plain [Markdown](https://www.hyperfrontend.dev/docs/libraries/utils/time.md), indexed with the rest of the site in [llms.txt](https://www.hyperfrontend.dev/llms.txt).

- Used by [@hyperfrontend/cryptography](https://github.com/AndrewRedican/hyperfrontend/tree/main/libs/cryptography) for time-window password generation

## License

[MIT](https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md)
