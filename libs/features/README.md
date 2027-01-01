# @hyperfrontend/features

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/badge.svg?project=lib-features" alt="Build">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/coverage.svg?project=lib-features" alt="Coverage">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/features">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/features/version.svg" alt="npm version">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/sizes/features/">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/features/size.svg" alt="Size">
  </a>
</p>
<p align="center">
  <!-- ALL-CONTRIBUTORS-BADGE:START - Do not remove or modify this section -->
  <a href="#contributors">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/contributors.svg" alt="All Contributors">
  </a>
  <!-- ALL-CONTRIBUTORS-BADGE:END -->
  <a href="https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/features/license.svg" alt="License">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/features">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/features/downloads.svg" alt="npm downloads">
  </a>
  <a href="https://github.com/AndrewRedican/hyperfrontend">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/stars.svg" alt="GitHub stars">
  </a>
  <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/features/node.svg" alt="Node Version">
  <a href="https://www.hyperfrontend.dev/docs/sizes/features/#exports">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/features/tree-shaking.svg" alt="Tree Shakeable">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/sizes/features/">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/features/unpacked.svg" alt="Unpacked size">
  </a>
</p>

<p align="center">
  <a href="https://www.hyperfrontend.dev/demos/koi-pond/">
    <img width="560" height="315" src="https://www.hyperfrontend.dev/media/koi-pond/hero-clip.gif" alt="Eight koi swimming in a single pond, each one rendered by a different framework app">
  </a>
</p>

Embed another team's app in your page over a typed, supervised channel, with each app shipped as one package a host installs.

👉 [**Documentation**](https://www.hyperfrontend.dev/docs/libraries/features/) · [**API reference**](https://www.hyperfrontend.dev/docs/libraries/features/#api-reference) · [**Guides**](https://www.hyperfrontend.dev/docs/guides/?package=%40hyperfrontend%2Ffeatures) · [**Architecture**](https://www.hyperfrontend.dev/docs/libraries/features/architecture/)

## What is @hyperfrontend/features?

Embedding another team's app inside your page usually means an iframe, a pile of `postMessage` conventions nobody wrote down, and a frame that never quite fits the space you gave it. [`@hyperfrontend/features`](https://www.hyperfrontend.dev/docs/libraries/features/) replaces the conventions with a contract. The feature app declares the messages it sends and accepts, and the display modes it supports. The host picks a mode and gets back a handle to send, listen and close through.

The messaging underneath is [`@hyperfrontend/nexus`](https://www.hyperfrontend.dev/docs/libraries/nexus/). This package adds the frame around it: mounting it, sizing it, checking that it is alive, and closing it without losing work. Its CLI turns a feature app into a shell package, which a host installs like any other dependency.

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/libraries/features/architecture/">
    <img width="640" height="360" src="https://www.hyperfrontend.dev/media/feature-session/hero.gif" alt="A feature window docks into a slot on a host page; three dots cross the wire between them and it turns solid; the host measures the slot as 720 by 540 and the feature fills it; small beats pulse from the feature to the host once a second; then one order-placed message crosses and a receipt appears on the host">
  </a>
</p>

### Key Features

- **[A contract both sides enforce](https://www.hyperfrontend.dev/docs/libraries/features/architecture/#opening-a-session)**: a send outside it throws, a payload that fails its schema is dropped, and a missing required action or an incompatible version refuses the connection
- **[The host owns the frame](https://www.hyperfrontend.dev/docs/libraries/features/architecture/#display-modes)**: four display modes sized by the host in exact pixels, and a mode the feature never declared is a type error and absent from the bundle
- **[One package per feature](https://www.hyperfrontend.dev/docs/libraries/features/architecture/#shell-generation)**: `hf build` bundles the runtime, the contract and the feature's URL into a shell package that installs nothing else
- **[Liveness you can act on](https://www.hyperfrontend.dev/docs/libraries/features/architecture/#liveness)**: a heartbeat judged in four states, and a policy that reopens a frame whose renderer crashed
- **[Closing without losing work](https://www.hyperfrontend.dev/docs/libraries/features/architecture/#closing)**: the feature declares unsaved work, and a polite close gives it a last chance to send it
- **[Sealed channels](#security)**: a [`v3`](https://www.hyperfrontend.dev/docs/libraries/features/#api-SecurityProtocol) or [`v4`](https://www.hyperfrontend.dev/docs/libraries/features/#api-SecurityProtocol) envelope agreed in the handshake, refused rather than downgraded when the other side cannot run it
- **[A dev server with a debug UI](https://www.hyperfrontend.dev/docs/libraries/features/server/)**: every app on its own origin, with the display mode, the size, the message log and the security settings under your control

### Architecture Highlights

A host never depends on this package directly: it installs the feature's generated shell, which carries the runtime and the contract inside it. The contract is all the two teams share. The [architecture guide](https://www.hyperfrontend.dev/docs/libraries/features/architecture/) follows a session from mount to close.

## Why Use @hyperfrontend/features?

Module Federation and tools like it load another team's code into your page, where it runs in one runtime with yours. When every team shares a framework, a design system and a trust boundary, that is usually the better fit. This package composes applications instead of code: each feature stays a web page of its own, in its own browser context.

- **The teams agree on messages, nothing else.** Framework, bundler, dependency versions and release schedule stay each team's own.
- **A failure stays on its side of the frame.** An exception, a global or a stray stylesheet stays in the feature's own document, and the host can see a feature fall silent and reopen it.
- **The host decides what a feature may do.** The browser's frame boundary, the sandbox and permissions the host grants, and the envelope you choose set the limits.

The cost is the boundary itself: every feature is a separate document with its own load, and an embedded feature cannot draw outside its frame. [HyperFrontend vs. Module Federation](https://www.hyperfrontend.dev/articles/hyperfrontend-vs-module-federation) weighs the two, and the [fit assessment](https://www.hyperfrontend.dev/docs/is-hyperfrontend-right-for-you) asks the questions that decide it.

## Installation

```bash
npm install @hyperfrontend/features
```

## Quick Start

**In a feature app** (the hostee), declare a contract and connect to whatever host embeds it:

```typescript
import { createFeature } from '@hyperfrontend/features/hostee'

const feature = createFeature({
  name: 'clock',
  contract: { emitted: [{ type: 'tick' }], accepted: [{ type: 'set-timezone' }] },
})

await feature.ready()
feature.on('set-timezone', ({ tz }) => render(tz))
setInterval(() => feature.send('tick', Date.now()), 1000)
```

**In a host app**, build a shell and surface the feature in any display mode:

```typescript
import { builtInDisplayModes, createShell, DisplayMode } from '@hyperfrontend/features/host'

const shell = createShell({
  modes: builtInDisplayModes,
  url: 'https://features.example.com/clock',
  container: '#clock-slot',
  displayMode: DisplayMode.Embedded,
})

shell.on('tick', (time) => console.log('feature said', time))
shell.open()
shell.send('set-timezone', { tz: 'UTC' })
```

**From the command line**, scaffold, build, and serve features with the bundled `hf` CLI:

```bash
# scaffold the hostee glue into an app
npx @hyperfrontend/features init
# generate and bundle a publishable shell package
npx @hyperfrontend/features build --protocol v4
# serve apps with the debug UI
npx @hyperfrontend/features dev
# serve a built site for production
npx @hyperfrontend/features serve --root dist
```

A host that installs the built shell package opens the feature through that package instead of [`createShell`](https://www.hyperfrontend.dev/docs/libraries/features/host/#api-createShell), as [embedding a shipped feature](https://www.hyperfrontend.dev/docs/guides/embed-a-shipped-feature/) shows.

## Security

[`build`](https://www.hyperfrontend.dev/docs/libraries/features/cli/#api-runBuild) asks you to choose an envelope for the messages. The generated shell carries it for the host, and the feature passes the same [`protocol`](https://www.hyperfrontend.dev/docs/libraries/features/hostee/#api-FeatureOptions-prop-protocol) to [`createFeature`](https://www.hyperfrontend.dev/docs/libraries/features/hostee/#api-createFeature):

| [`protocol`](https://www.hyperfrontend.dev/docs/libraries/features/host/#api-ShellOptions-prop-protocol) | Session keys                                          | [`sharedKey`](https://www.hyperfrontend.dev/docs/libraries/features/host/#api-ShellOptions-prop-sharedKey)                                        | Defeats                                                              |
| -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `'none'` (default)                                                                                       | None: product messages cross in plaintext             | Rejected: passing one throws                                                                                                                      | Nothing                                                              |
| `'v3'`                                                                                                   | Agreed fresh over the wire, once per session          | Rejected: passing one throws                                                                                                                      | Scripts that listen                                                  |
| `'v4'`                                                                                                   | Agreed fresh per session, bound to the pre-shared key | Required, 16 characters or more: selecting [`v4`](https://www.hyperfrontend.dev/docs/libraries/features/#api-SecurityProtocol) without one throws | Scripts that listen, and scripts that could speak to the counterpart |

The two sides agree on the envelope during the handshake. A side that cannot run the chosen protocol is refused rather than downgraded to plaintext. An explicit `--protocol none` builds an open, unauthenticated shell, and only together with `--allow-open`.

The envelope protects messages, not the frame. Which sites may embed a feature is decided by the server that serves it, through a `frame-ancestors` policy that [`hf serve`](https://www.hyperfrontend.dev/docs/libraries/features/server/#production-serving) builds from its config. What each control is worth, and what stays the operator's job, is set out in the [Security Model](https://www.hyperfrontend.dev/docs/core-concepts/security).

## API Overview

Each side of the frame imports one runtime. The other entry points are tooling for Node.js.

| Entry                                                                                                                                                                            | What it gives you                                                                                                                                                                                                                                       |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`/host`](https://www.hyperfrontend.dev/docs/libraries/features/host/)                                                                                                           | [`createShell`](https://www.hyperfrontend.dev/docs/libraries/features/host/#api-createShell), for a host page to mount a feature and talk to it                                                                                                         |
| [`/hostee`](https://www.hyperfrontend.dev/docs/libraries/features/hostee/)                                                                                                       | [`createFeature`](https://www.hyperfrontend.dev/docs/libraries/features/hostee/#api-createFeature), for a feature app to connect to its host                                                                                                            |
| [`@hyperfrontend/features`](https://www.hyperfrontend.dev/docs/libraries/features/)                                                                                              | The contract and config types, [`defineConfig`](https://www.hyperfrontend.dev/docs/libraries/features/#api-defineConfig) and [`validateContract`](https://www.hyperfrontend.dev/docs/libraries/features/#api-validateContract), safe to import anywhere |
| [`/cli`](https://www.hyperfrontend.dev/docs/libraries/features/cli/)                                                                                                             | The `hf` commands, callable as functions                                                                                                                                                                                                                |
| [`/server`](https://www.hyperfrontend.dev/docs/libraries/features/server/)                                                                                                       | The dev server and its debug UI, and the production static server                                                                                                                                                                                       |
| [`/generators`](https://www.hyperfrontend.dev/docs/libraries/features/generators/)                                                                                               | The code generators behind `hf init` and `hf build`                                                                                                                                                                                                     |
| [`/nx/generators`](https://www.hyperfrontend.dev/docs/libraries/features/nx/generators/), [`/nx/executors`](https://www.hyperfrontend.dev/docs/libraries/features/nx/executors/) | The same tooling as an Nx plugin, which `nx add @hyperfrontend/features` sets up                                                                                                                                                                        |

Every option, handle, contract and payload type is in the [API reference](https://www.hyperfrontend.dev/docs/libraries/features/#api-reference).

## Compatibility

<!-- hf:media start id="runtimes" scene="runtimes-features" asset="runtimes" docs="#compatibility" alt="Runs in Node.js 22 or later and evergreen browsers, with partial support in web workers" -->

| Environment     | Supported |
| --------------- | :-------: |
| Node.js >= 22   |    ✅     |
| Modern Browsers |    ✅     |
| Web Workers     |    ⚠️     |

<!-- hf:media end -->

| Operating System | Supported |
| ---------------- | :-------: |
| Linux            |    ✅     |
| macOS            |    ✅     |
| Windows          |    ✅     |

Support is per entry point, as the API Overview shows. A `feature.config.ts` or `*.contract.ts` file is imported natively, with Node.js stripping its types, so it is limited to erasable syntax (no enums, namespaces or parameter properties).

The Node.js floor follows the [Node.js support policy](https://www.hyperfrontend.dev/docs/node-support/).

### Output Formats

| Format | File                              | Tree-Shakeable |
| ------ | --------------------------------- | :------------: |
| ESM    | `index.mjs`                       |       ✅       |
| CJS    | `index.cjs`                       |       ❌       |
| IIFE   | `bundle/host/index.iife.min.js`   |       ❌       |
| UMD    | `bundle/host/index.umd.min.js`    |       ❌       |
| IIFE   | `bundle/hostee/index.iife.min.js` |       ❌       |
| UMD    | `bundle/hostee/index.umd.min.js`  |       ❌       |

**Global variables:** [`HyperfrontendFeaturesHost`](https://www.hyperfrontend.dev/docs/libraries/features/host/), [`HyperfrontendFeaturesHostee`](https://www.hyperfrontend.dev/docs/libraries/features/hostee/)

The package also installs the `hf` command.

## Part of hyperfrontend

This library is part of the [hyperfrontend](https://github.com/AndrewRedican/hyperfrontend) monorepo.

The documentation is also published as plain [Markdown](https://www.hyperfrontend.dev/docs/libraries/features.md), indexed with the rest of the site in [llms.txt](https://www.hyperfrontend.dev/llms.txt).

## License

[MIT](https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md)
