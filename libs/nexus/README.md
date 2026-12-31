# @hyperfrontend/nexus

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/badge.svg?project=lib-nexus" alt="Build">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/coverage.svg?project=lib-nexus" alt="Coverage">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/nexus">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/nexus/version.svg" alt="npm version">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/sizes/nexus/">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/nexus/size.svg" alt="Size">
  </a>
</p>
<p align="center">
  <!-- ALL-CONTRIBUTORS-BADGE:START - Do not remove or modify this section -->
  <a href="#contributors">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/contributors.svg" alt="All Contributors">
  </a>
  <!-- ALL-CONTRIBUTORS-BADGE:END -->
  <a href="https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/nexus/license.svg" alt="License">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/nexus">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/nexus/downloads.svg" alt="npm downloads">
  </a>
  <a href="https://github.com/AndrewRedican/hyperfrontend">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/stars.svg" alt="GitHub stars">
  </a>
  <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/nexus/node.svg" alt="Node Version">
  <a href="https://www.hyperfrontend.dev/docs/sizes/nexus/#exports">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/nexus/tree-shaking.svg" alt="Tree Shakeable">
  </a>
</p>

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/libraries/nexus/">
    <img width="640" height="360" src="https://www.hyperfrontend.dev/media/nexus-handshake/hero.gif" alt="Two broker cards, host-app and cart-app, each with a shaped slot cut into its edge for the message type it accepts; three pulses cross a dashed wire and it turns solid; a triangle token slides into the cart's triangle slot, a circle token into the host's circle slot, and a diamond token for PRICE_SYNC finds no slot on the host, stops at its edge and dissolves">
  </a>
</p>

Contract-validated messaging for micro-frontends: each channel agrees the message types both sides accept in a handshake and drops the rest.

👉 [**Documentation**](https://www.hyperfrontend.dev/docs/libraries/nexus/) · [**API reference**](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-reference) · [**Guides**](https://www.hyperfrontend.dev/docs/guides/?package=%40hyperfrontend%2Fnexus) · [**Architecture**](https://www.hyperfrontend.dev/docs/libraries/nexus/architecture/)

## What is @hyperfrontend/nexus?

Two windows talking over `postMessage` share a string and nothing else: no agreement on which message types exist, no way to tell whether anyone is listening, no signal when the other side goes away. Nexus gives each window a broker, and the broker opens a channel to each counterpart window or frame. Every channel starts with a handshake: the two sides exchange contracts, which list the message types each one sends and accepts, and pin each other's origin. From then on, a type outside the contract fails at `send()` or is dropped on arrival, and the state of the connection is an event you subscribe to.

Nexus checks each message's type and passes its payload through. A contract entry can carry a JSON Schema for the layer above to apply: [@hyperfrontend/features](https://www.hyperfrontend.dev/docs/libraries/features/), which is built on nexus, validates payloads against it and adds the frames, display modes and sizing needed to embed whole applications.

### Key Features

- **[Contracts agreed in a handshake](https://www.hyperfrontend.dev/docs/libraries/nexus/architecture/#contracts)**: a send outside your contract throws, and an inbound type outside it is dropped
- **[Origins pinned per channel](https://www.hyperfrontend.dev/docs/libraries/nexus/architecture/#what-reaches-your-handler)**: origin lists and a policy function vet each handshake, and afterwards only the pinned origin is heard
- **[Every attempt ends in one event](https://www.hyperfrontend.dev/docs/libraries/nexus/architecture/#how-connections-end)**: [`open`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-ChannelEvent), [`deny`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-ChannelEvent), [`cancel`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-ChannelEvent) or `connect-timeout`, and a refusal names its reason
- **[Optional encryption](https://www.hyperfrontend.dev/docs/libraries/nexus/architecture/#encryption)**: a channel can negotiate a sealed envelope from @hyperfrontend/network-protocol, with or without a pre-shared key
- **[Reloads detected](https://www.hyperfrontend.dev/docs/libraries/nexus/architecture/#reloads)**: when a frame reloads, its session ends with a reason and the channel connects to the new document
- **Sends queued until open**: messages sent before the handshake completes leave in order once it does

## Why Use @hyperfrontend/nexus?

The alternative is a [`message`](https://developer.mozilla.org/en-US/docs/Web/API/Window/message_event) listener with a `switch` over whatever arrives, and an origin check every handler has to remember. Nexus replaces that convention with an agreement both sides exchange and the runtime enforces.

**Contracts can change one side at a time.** An unknown type is dropped, not fatal. Only an accepted type marked [`required`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-IActionDescription-prop-required) blocks the handshake, when the counterpart does not emit it. Either team can add types before the other upgrades.

**Failures are events you can branch on.** Raw `postMessage` cannot tell a refusal from a frame that never loaded. A channel can: a refusal is [`deny`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-ChannelEvent) with a [`reason`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-DenyEventData-prop-reason), an unanswered handshake is `connect-timeout`, and a reload is [`close`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-ChannelEvent) with `reason: 'peer-reload'`.

**One broker serves many frames.** Each channel runs its own handshake, so a frame that never answers cannot hold up the others.

**You choose how strict encryption is.** A channel can ask for a sealed envelope from [@hyperfrontend/network-protocol](https://www.hyperfrontend.dev/docs/libraries/network-protocol/). [`v3`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-SecurityProtocolVersion) keeps out scripts that can only listen, without authenticating the peer; [`v4`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-SecurityProtocolVersion) binds the session to a pre-shared key. By default, a counterpart that cannot provide the protocol still connects, in plaintext and with a warning, so the two sides can upgrade one at a time. Set `mode: 'fail-closed'` to refuse it instead.

What the origin checks are worth, and which controls belong outside the protocol (`frame-ancestors`, backend authorisation, the pre-shared key), is set out in the [Security Model](https://www.hyperfrontend.dev/docs/core-concepts/security).

## Installation

```bash
npm install @hyperfrontend/nexus
```

## Quick Start

The host page declares what it sends and accepts, and opens a channel to its frame:

```typescript
import { byType, createBroker } from '@hyperfrontend/nexus'

const broker = createBroker({
  name: 'host-app',
  contract: { emitted: [{ type: 'THEME_CHANGED' }], accepted: [{ type: 'CART_UPDATED' }] },
  settings: { whitelist: ['https://cart.example.com'] },
})

const frame = document.querySelector('iframe')
if (!frame?.contentWindow) throw new Error('No frame to talk to')

const cart = broker.addChannel('cart', frame.contentWindow)
cart.onMessage(byType('CART_UPDATED')(({ data }) => console.log('cart', data)))
cart.send('THEME_CHANGED', { theme: 'dark' }) // queued until the channel opens
cart.connect()
```

The frame mirrors the contract and opens a channel to its parent:

```typescript
import { byType, createBroker } from '@hyperfrontend/nexus'

const broker = createBroker({
  name: 'cart-app',
  contract: { emitted: [{ type: 'CART_UPDATED' }], accepted: [{ type: 'THEME_CHANGED' }] },
  settings: { whitelist: ['https://host.example.com'] },
})

const host = broker.addChannel('host', window.parent)
host.onMessage(byType('THEME_CHANGED')(({ data }) => console.log('theme', data)))
host.on('open', () => host.send('CART_UPDATED', { items: 3 }))
host.connect()
```

Both sides call `connect()`, in either order, and queued messages leave once [`open`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-ChannelEvent) fires. The [first cross-window connection](https://www.hyperfrontend.dev/docs/guides/first-cross-window-connection/) tutorial builds this up step by step, through to a polite close.

## API Overview

[`createBroker`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-createBroker) makes the one broker a window needs. It holds the contract its channels inherit and the [`BrokerSettings`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-BrokerSettings) they share: origin lists, the security policy, logging and encryption providers. `addChannel(name, targetWindow, settings?)` returns a [`ChannelHandle`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-ChannelHandle) for one counterpart. Its [`IChannelSettings`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-IChannelSettings) can pin an origin, change the timeouts, add a compatibility rule or ask for encryption.

A channel is used through `connect()`, `send(type, data)`, `onMessage(handler)`, `on(event, handler)` and `disconnect()`. Each subscription returns a function that ends it. [`onMessage`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-ChannelHandle-method-onMessage) receives the accepted types the counterpart sends, and your own messages as they leave. [`byType`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-byType) narrows a handler to one type, and [`compose`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-compose) combines filters.

[`mergeContracts`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-mergeContracts) folds several contracts into one. [`defaultBroker`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-defaultBroker) is a ready-made broker with a generic contract, for prototypes. [`createSecurityTransport`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-createSecurityTransport) and the [`SecurityProvider`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-SecurityProvider) type are the seam an encryption package implements.

Every setting, event payload and reason is in the [API reference](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-reference). How the handshake, refusals, reloads and encryption behave is explained in the [architecture guide](https://www.hyperfrontend.dev/docs/libraries/nexus/architecture/).

## Compatibility

Nexus connects windows and frames, so it runs wherever there is a `Window`. In Node.js, pass one to [`createBroker`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-createBroker), such as a DOM emulator's in tests. Between a page and a worker, put [@hyperfrontend/network-protocol](https://www.hyperfrontend.dev/docs/libraries/network-protocol/) on the worker's own `postMessage`.

<!-- hf:media start id="runtimes" scene="runtimes-nexus" asset="runtimes" docs="#compatibility" alt="Runs in evergreen browsers, with partial support in Node.js 22 or later; not a target for web workers" -->

| Environment     | Supported |
| --------------- | :-------: |
| Node.js >= 22   |    ⚠️     |
| Modern Browsers |    ✅     |
| Web Workers     |    ❌     |

<!-- hf:media end -->

| Operating System | Supported |
| ---------------- | :-------: |
| Linux            |    ✅     |
| macOS            |    ✅     |
| Windows          |    ✅     |

The Node.js floor follows the [Node.js support policy](https://www.hyperfrontend.dev/docs/node-support/).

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
<script src="https://unpkg.com/@hyperfrontend/nexus"></script>

<!-- jsDelivr -->
<script src="https://cdn.jsdelivr.net/npm/@hyperfrontend/nexus"></script>

<script>
  const { createBroker, createChannel } = HyperfrontendNexus
</script>
```

**Global variable:** [`HyperfrontendNexus`](https://www.hyperfrontend.dev/docs/libraries/nexus/)

### Peer Dependencies

| Package                         | Type     |
| ------------------------------- | -------- |
| @hyperfrontend/network-protocol | Optional |

## Part of hyperfrontend

This library is part of the [hyperfrontend](https://github.com/AndrewRedican/hyperfrontend) monorepo.

The documentation is also published as plain [Markdown](https://www.hyperfrontend.dev/docs/libraries/nexus.md), indexed with the rest of the site in [llms.txt](https://www.hyperfrontend.dev/llms.txt).

- Optionally uses [@hyperfrontend/network-protocol](https://github.com/AndrewRedican/hyperfrontend/tree/main/libs/network-protocol) for the sealed session envelope

## License

[MIT](https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md)
