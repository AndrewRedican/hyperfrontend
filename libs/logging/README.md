# @hyperfrontend/logging

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/badge.svg?project=lib-logging" alt="Build">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/coverage.svg?project=lib-logging" alt="Coverage">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/logging">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/logging/version.svg" alt="npm version">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/sizes/logging/">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/logging/size.svg" alt="Size">
  </a>
</p>
<p align="center">
  <!-- ALL-CONTRIBUTORS-BADGE:START - Do not remove or modify this section -->
  <a href="#contributors">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/contributors.svg" alt="All Contributors">
  </a>
  <!-- ALL-CONTRIBUTORS-BADGE:END -->
  <a href="https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/logging/license.svg" alt="License">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/logging">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/logging/downloads.svg" alt="npm downloads">
  </a>
  <a href="https://github.com/AndrewRedican/hyperfrontend">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/stars.svg" alt="GitHub stars">
  </a>
  <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/logging/node.svg" alt="Node Version">
  <a href="https://www.hyperfrontend.dev/docs/sizes/logging/#exports">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/logging/tree-shaking.svg" alt="Tree Shakeable">
  </a>
</p>

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/libraries/logging/">
    <img width="640" height="360" src="https://www.hyperfrontend.dev/media/logging-levels/hero.gif" alt="A terminal window with a level scale across the top, error to debug, and a knob that slides between the stops; beneath it the same five channel-prefixed lines stay in place, and as the knob moves the lines below the chosen level ghost out and return, with a setLogLevel chip naming the level">
  </a>
</p>

Levelled logging over any console-like sink, with a level you can change while the process runs.

👉 [**Documentation**](https://www.hyperfrontend.dev/docs/libraries/logging/) · [**API reference**](https://www.hyperfrontend.dev/docs/libraries/logging/#api-reference) · [**Guides**](https://www.hyperfrontend.dev/docs/guides/?package=%40hyperfrontend%2Flogging)

## What is @hyperfrontend/logging?

@hyperfrontend/logging is a small logger that sits between your code and whatever writes the lines. You give it one function per level, and it decides at run time which calls reach them.

It suits a library whose consumers bring their own backend, and a service whose verbosity has to change without a redeploy.

### Key Features

- **[Level set at run time](https://www.hyperfrontend.dev/docs/libraries/logging/#api-Logger-prop-setLogLevel)** - Turn verbosity up on a running process from a flag, an admin endpoint or a signal handler
- **[Any function is a sink](https://www.hyperfrontend.dev/docs/libraries/logging/#api-createLogger)** - Console, Winston, Bunyan, a file writer or a test mock; call sites stay the same
- **Sinks cannot crash the caller** - A sink that throws or rejects is silenced, so a dead transport never fails the code that logged
- **[Channels](https://www.hyperfrontend.dev/docs/libraries/logging/#api-Logger-prop-channel)** - Sub-loggers that tag each line with a nestable prefix such as `[build:rollup]`
- **[Timed calls](https://www.hyperfrontend.dev/docs/libraries/logging/#api-Logger-prop-timed)** - Log a call's duration, or its failure, without changing what it returns or throws

## Why Use @hyperfrontend/logging?

Calling `console` directly leaves no level to turn down, and calling Winston or Bunyan everywhere ties every module to that backend. This package puts one small logger between the two: the sinks are plain functions you swap without touching a call site, and a test passes mock functions instead of patching globals. It formats nothing beyond channel prefixes and has no transports or persistence; those stay with the backend you wrap.

## Installation

```bash
npm install @hyperfrontend/logging
```

## Quick Start

```typescript
import { createLogger } from '@hyperfrontend/logging'

const { error, warn, log, info, debug } = console
const logger = createLogger(error, warn, log, info, debug)

logger.info('cache warmed') // dropped: a new logger starts at 'error'

logger.setLogLevel('debug')
const db = logger.channel('db')
db.info('cache warmed') // [db] cache warmed

const rows = await db.timedAsync('query', () => fetchRows())
// [db] query completed in 12ms
// a rejection logs "[db] query failed after 12ms: <message>" at error, then rethrows
```

Any function that takes console-style arguments is a sink: bind a Winston or Bunyan logger's methods, or pass mock functions in a test. Only the error sink is required; a level you leave out is a no-op.

For plain console output, import the ready-made [`logger`](https://www.hyperfrontend.dev/docs/libraries/logging/#api-logger). It holds the console methods captured when it loads, so a spy set on `console` afterwards never sees its output: give a test a logger of its own.

[Build a CLI with a --verbose mode](https://www.hyperfrontend.dev/docs/guides/instrument-a-cli-with-logging/) puts levels, channels and timing to work in a real command.

## API Overview

[`createLogger`](https://www.hyperfrontend.dev/docs/libraries/logging/#api-createLogger) builds a logger from your sinks, and [`logger`](https://www.hyperfrontend.dev/docs/libraries/logging/#api-logger) is one already built on the console.

A [`LogLevel`](https://www.hyperfrontend.dev/docs/libraries/logging/#api-LogLevel) admits itself and every level more severe, from error through warn, log and info to debug; `'none'` silences everything. Note that `'log'` sits above `'info'`, so a logger at `'log'` keeps warnings and summaries and drops the play-by-play. Channels share their root's level, so one [`setLogLevel`](https://www.hyperfrontend.dev/docs/libraries/logging/#api-Logger-prop-setLogLevel) governs them all.

[`timed`](https://www.hyperfrontend.dev/docs/libraries/logging/#api-Logger-prop-timed) and [`timedAsync`](https://www.hyperfrontend.dev/docs/libraries/logging/#api-Logger-prop-timedAsync) report success at debug and failure at error, and [`timedAsync`](https://www.hyperfrontend.dev/docs/libraries/logging/#api-Logger-prop-timedAsync) adds the stack trace at debug.

[`isValidLogLevel`](https://www.hyperfrontend.dev/docs/libraries/logging/#api-isValidLogLevel) and [`isValidLogger`](https://www.hyperfrontend.dev/docs/libraries/logging/#api-isValidLogger) guard values that arrive from configuration or a request body. [`createLogLevelConfig`](https://www.hyperfrontend.dev/docs/libraries/logging/#api-createLogLevelConfig) is the level logic without any sinks.

Every type and signature is in the [API reference](https://www.hyperfrontend.dev/docs/libraries/logging/#api-reference).

## Compatibility

<!-- hf:media start id="runtimes" scene="runtimes-logging" asset="runtimes" docs="#compatibility" alt="Runs in Node.js 18 or later, evergreen browsers and web workers" -->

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
<script src="https://unpkg.com/@hyperfrontend/logging"></script>

<!-- jsDelivr -->
<script src="https://cdn.jsdelivr.net/npm/@hyperfrontend/logging"></script>

<script>
  const { createLogger } = HyperfrontendLogging
</script>
```

**Global variable:** [`HyperfrontendLogging`](https://www.hyperfrontend.dev/docs/libraries/logging/)

## Part of hyperfrontend

This library is part of the [hyperfrontend](https://github.com/AndrewRedican/hyperfrontend) monorepo.

The documentation is also published as plain [Markdown](https://www.hyperfrontend.dev/docs/libraries/logging.md), indexed with the rest of the site in [llms.txt](https://www.hyperfrontend.dev/llms.txt).

- [@hyperfrontend/nexus](https://www.hyperfrontend.dev/docs/libraries/nexus/) and [@hyperfrontend/network-protocol](https://www.hyperfrontend.dev/docs/libraries/network-protocol/) take a [`Logger`](https://www.hyperfrontend.dev/docs/libraries/logging/#api-Logger) for their diagnostics

## License

[MIT](https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md)
