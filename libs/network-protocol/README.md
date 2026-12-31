# @hyperfrontend/network-protocol

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/badge.svg?project=lib-network-protocol" alt="Build">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/contributing/pipeline/">
    <img src="https://runs.hyperfrontend.dev/v1/hyperfrontend/coverage.svg?project=lib-network-protocol" alt="Coverage">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/network-protocol">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/network-protocol/version.svg" alt="npm version">
  </a>
  <a href="https://www.hyperfrontend.dev/docs/sizes/network-protocol/">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/network-protocol/size.svg" alt="Size">
  </a>
</p>
<p align="center">
  <!-- ALL-CONTRIBUTORS-BADGE:START - Do not remove or modify this section -->
  <a href="#contributors">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/contributors.svg" alt="All Contributors">
  </a>
  <!-- ALL-CONTRIBUTORS-BADGE:END -->
  <a href="https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/network-protocol/license.svg" alt="License">
  </a>
  <a href="https://www.npmjs.com/package/@hyperfrontend/network-protocol">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/network-protocol/downloads.svg" alt="npm downloads">
  </a>
  <a href="https://github.com/AndrewRedican/hyperfrontend">
    <img src="https://stats.hyperfrontend.dev/v1/repository/badges/stars.svg" alt="GitHub stars">
  </a>
  <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/network-protocol/node.svg" alt="Node Version">
  <a href="https://www.hyperfrontend.dev/docs/sizes/network-protocol/#exports">
    <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/network-protocol/tree-shaking.svg" alt="Tree Shakeable">
  </a>
  <img src="https://stats.hyperfrontend.dev/v1/badges/@hyperfrontend/network-protocol/isomorphic.svg" alt="Isomorphic">
</p>

<p align="center">
  <a href="https://www.hyperfrontend.dev/docs/libraries/network-protocol/">
    <img width="640" height="360" src="https://www.hyperfrontend.dev/media/network-protocol-frame/hero.gif" alt="A page and a worker at the two ends of a pipe: a hello crosses each way and both ends light the same key; a message card is wrapped into a numbered sealed frame, carried through the pipe and unwrapped on the far side; a listener under the pipe copies the second frame and pushes it back in, and the receiver reads its number, refuses it and drops it into the onDrop tray marked replayed">
  </a>
</p>

A session-keyed, replay-proof envelope that seals cross-window and cross-process messages on a transport you already have.

👉 [**Documentation**](https://www.hyperfrontend.dev/docs/libraries/network-protocol/) · [**API reference**](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-reference) · [**Guides**](https://www.hyperfrontend.dev/docs/guides/?package=%40hyperfrontend%2Fnetwork-protocol) · [**Architecture**](https://www.hyperfrontend.dev/docs/libraries/network-protocol/architecture/)

## What is @hyperfrontend/network-protocol?

You already have a transport: `postMessage` to a window or a worker, a Node.js worker port, an IPC pipe. This library is the envelope you put on it. The two ends exchange a hello and derive one key per direction. From then on every message is sealed, numbered against replay, and opened on the far side as a typed packet whose fields have already been checked.

Most projects should not start here. For typed, contract-checked messages between windows, use [@hyperfrontend/nexus](https://www.hyperfrontend.dev/docs/libraries/nexus/), which builds on this library and owns the handshake, the origin policy and the connection lifecycle. To compose whole applications into a host page, use [@hyperfrontend/features](https://www.hyperfrontend.dev/docs/libraries/features/). Come here when you own the transport and want the envelope on your own terms.

### Key Features

- **[Session-keyed sealing](https://www.hyperfrontend.dev/docs/libraries/network-protocol/architecture/#protocol)** - One ephemeral P-256 agreement per session, expanded into an AES-GCM key per direction, with origin and target sealed inside each frame
- **[Two protocols, one wire format](https://www.hyperfrontend.dev/docs/libraries/network-protocol/architecture/#what-each-protocol-claims)** - [`v3`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/v3/) defeats anything that can only listen; [`v4`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/v4/) mixes in a pre-shared key, so the counterpart is authenticated
- **[Replay rejection before decryption](https://www.hyperfrontend.dev/docs/libraries/network-protocol/architecture/#wire-format)** - A frame whose counter is not above the last one accepted is refused before any key is touched
- **[Ordered pipelines](https://www.hyperfrontend.dev/docs/libraries/network-protocol/channel/#ordering-and-flow-control)** - Async crypto cannot reorder your sends, and each direction can be paused, drained and measured
- **[Drops reported, never thrown](https://www.hyperfrontend.dev/docs/libraries/network-protocol/security/)** - A replayed, forged or malformed frame reaches [`onDrop`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-ChannelOptions-prop-onDrop) with a machine-readable code, and the channel keeps running
- **[Same code in browsers and Node.js](#platforms)** - The browser and Node.js entries export the same API, and the two sides of one session may run on different platforms
- **[Schema fingerprint](https://www.hyperfrontend.dev/docs/libraries/network-protocol/data/)** - Each message carries the hash of a JSON Schema inferred from it, so a receiver can notice a change of shape

### Architecture Highlights

The key schedule binds both nonces, both public keys, the protocol and both identities into the keys, so a frame from any other session fails to authenticate. Keying costs one handshake per session; after that, each message costs one AES-GCM operation in each direction. The [architecture guide](https://www.hyperfrontend.dev/docs/libraries/network-protocol/architecture/) specifies the hello exchange, the wire format and what each protocol claims.

## Why Use @hyperfrontend/network-protocol?

### You own the transport and do not want to invent the envelope

Raw `postMessage` and IPC give you bytes. Everything above them is yours to build: a key exchange, a framing format, replay protection, ordering across async crypto calls, and a shape check before a payload reaches a handler. That layer is small and easy to get subtly wrong. This library ships it and nothing else. Your socket, window or pipe stays yours, and so does carrying the hellos and the two identities to the other side.

### You choose the guarantee

[`v3`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/v3/) stops eavesdroppers: a script that can only listen can neither read nor forge frames. It does not authenticate the peer, so a script that can post its own hello in the peer's place can complete the handshake. [`v4`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/v4/) closes that gap with a pre-shared key: without it, nobody can read frames or produce frames your side accepts. The key must be generated, 128 bits or more, never chosen by a person. Neither protocol hides the hello, which is public by design. The [architecture guide](https://www.hyperfrontend.dev/docs/libraries/network-protocol/architecture/#what-each-protocol-claims) lists every claim side by side.

## Installation

```bash
npm install @hyperfrontend/network-protocol
```

## Quick Start

The two ends of a session agree on two things before it starts: which side is the [`initiator`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-SessionRole) and which the [`responder`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-SessionRole), and the two identities. One side's [`localId`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-ProtocolSession-prop-localId) is the other's [`peerId`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-ProtocolSession-prop-peerId). Both are bound into the keys. Identities are public, so here the page picks them and passes them to the worker in its URL.

The page:

```typescript
import { logger } from '@hyperfrontend/logging'
import { createChannel } from '@hyperfrontend/network-protocol/browser/channel'
import { createData, deserializeData } from '@hyperfrontend/network-protocol/browser/data'
import { createProtocol } from '@hyperfrontend/network-protocol/browser/v3'

const pageId = crypto.randomUUID()
const workerId = crypto.randomUUID()
const worker = new Worker(`./peer.js?page=${pageId}&worker=${workerId}`, { type: 'module' })

const channel = createChannel('worker-bridge', {
  send: (frame) => worker.postMessage(frame, [frame.buffer]), // your transport, outbound
  receive: (packet) => console.log(packet.data.message), // opened, checked, in order
  protocolProvider: createProtocol(logger),
  session: {
    protocol: 'v3',
    role: 'initiator',
    localId: pageId,
    peerId: workerId,
  },
})

worker.addEventListener('message', ({ data }) => {
  if (channel.isHello(data))
    channel.acceptHello(data) // the worker's public material keys the session
  else channel.receive(data) // everything else is a sealed frame
})
worker.postMessage(await channel.hello()) // public material, in the clear by design

// a conversation id, the step within it, and the message
const envelope = await createData(crypto.randomUUID(), 1, { type: 'PING' })
const data = deserializeData(envelope)
channel.send(pageId, workerId, data) // waits in the seal stage until the worker's hello arrives
```

The worker, `peer.js`, is the mirror image:

```typescript
import { logger } from '@hyperfrontend/logging'
import { createChannel } from '@hyperfrontend/network-protocol/browser/channel'
import { createProtocol } from '@hyperfrontend/network-protocol/browser/v3'

const params = new URL(self.location.href).searchParams
const pageId = params.get('page')!
const workerId = params.get('worker')!

const channel = createChannel('worker-bridge', {
  send: (frame) => self.postMessage(frame, { transfer: [frame.buffer] }),
  receive: (packet) => console.log(packet.data.message),
  protocolProvider: createProtocol(logger),
  session: {
    protocol: 'v3',
    role: 'responder',
    localId: workerId,
    peerId: pageId,
  },
})

self.addEventListener('message', ({ data }) => {
  if (channel.isHello(data)) channel.acceptHello(data)
  else channel.receive(data)
})
self.postMessage(await channel.hello())
```

For [`v4`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/v4/), both sides import from [`/browser/v4`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/browser/v4/), call `createProtocol(logger, sharedKey)` with the same generated key, and declare `protocol: 'v4'`. A side holding a different key has every frame refused with `authentication-failed` in its peer's [`onDrop`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-ChannelOptions-prop-onDrop), and nothing is delivered. Between windows, also name the target origin when you post, and check the message event's origin before you hand its data to the channel; the [cross-window guide](https://www.hyperfrontend.dev/docs/guides/seal-messages-between-a-page-and-an-embedded-frame/) walks through the whole setup.

In Node.js the same code runs over a `worker_threads` port, with the imports taken from the `/node/*` entries ([Node.js guide](https://www.hyperfrontend.dev/docs/guides/seal-messages-between-node-processes-and-worker-threads/)).

## API Overview

Nothing is exported from the package root: every import names an entry. A link needs three of them, a protocol, a channel and the data envelope.

| Entry                                                                                                                                                                      | What it holds                                                                     |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| [`/v3`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/v3/), [`/v4`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/v4/)                     | The protocol provider that keys a session, and the pre-shared key check for v4    |
| [`/channel`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/channel/)                                                                                       | The channel: the hello exchange, sending, delivery, drop reports and flow control |
| [`/data`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/data/)                                                                                             | The message envelope: a conversation id, a step number and the schema hash        |
| [`/packet`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/packet/)                                                                                         | Packet and frame types, their builders and validators, and the drop report        |
| [`/sender`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/sender/), [`/receiver`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/receiver/) | One pipeline half each, for assembling your own around a protocol                 |
| [`/security`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/security/)                                                                                     | The session types and the six error codes a drop can carry                        |
| [`/queue`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/queue/)                                                                                           | The one-at-a-time queue both pipelines are built from                             |
| [`/topic`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/topic/), [`/routing`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/routing/)     | Building blocks for delivering by topic over channels you manage                  |

The first five rows are imported per platform, from `/browser/*` or `/node/*`. The last three hold no crypto and name no platform. Every option, type and validator is in the [API reference](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-reference).

## Platforms

The browser and Node.js entries export the same names with the same signatures. Only the protocol and data entries contain platform code, and a browser side and a Node.js side derive the same keys, so they can share a session.

- **[Browser](https://www.hyperfrontend.dev/docs/libraries/network-protocol/browser/)**: Web Crypto, which exists only in a secure context (HTTPS or localhost). On a page served over plain HTTP, `hello()` rejects.
- **[Node.js](https://www.hyperfrontend.dev/docs/libraries/network-protocol/node/)**: `node:crypto`. A `worker_threads` port carries frames intact; fork a child process with `serialization: 'advanced'`, because the default JSON serialization turns a frame into an object.

## Compatibility

<!-- hf:media start id="runtimes" scene="runtimes-network-protocol" asset="runtimes" docs="#compatibility" alt="Runs in Node.js 22 or later, evergreen browsers and web workers" -->

| Environment     | Supported |
| --------------- | :-------: |
| Node.js >= 22   |    ✅     |
| Modern Browsers |    ✅     |
| Web Workers     |    ✅     |

<!-- hf:media end -->

| Operating System | Supported |
| ---------------- | :-------: |
| Linux            |    ✅     |
| macOS            |    ✅     |
| Windows          |    ✅     |

The Node.js floor follows the [Node.js support policy](https://www.hyperfrontend.dev/docs/node-support/).

### Output Formats

| Format | File                                                         | Tree-Shakeable |
| ------ | ------------------------------------------------------------ | :------------: |
| ESM    | `index.mjs` under each entry                                 |       ✅       |
| CJS    | `index.cjs` under each entry                                 |       ❌       |
| IIFE   | `bundle/v3/index.iife.min.js`, `bundle/v4/index.iife.min.js` |       ❌       |
| UMD    | `bundle/v3/index.umd.min.js`, `bundle/v4/index.umd.min.js`   |       ❌       |

### CDN Usage

Each protocol has its own bundle. The package's default CDN file is the v4 UMD bundle:

```html
<script src="https://unpkg.com/@hyperfrontend/network-protocol/bundle/v4/index.umd.min.js"></script>
<script>
  const { createProtocol } = HyperfrontendNetworkProtocolV4
</script>
```

**Global variables:** [`HyperfrontendNetworkProtocolV3`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/browser/v3/) for `bundle/v3`, [`HyperfrontendNetworkProtocolV4`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/browser/v4/) for `bundle/v4`

## Part of hyperfrontend

This library is part of the [hyperfrontend](https://github.com/AndrewRedican/hyperfrontend) monorepo.

The documentation is also published as plain [Markdown](https://www.hyperfrontend.dev/docs/libraries/network-protocol.md), indexed with the rest of the site in [llms.txt](https://www.hyperfrontend.dev/llms.txt).

- Uses [@hyperfrontend/cryptography](https://github.com/AndrewRedican/hyperfrontend/tree/main/libs/cryptography) for the key agreement, key derivation, password stretching, and AES-GCM sealing
- For simpler cross-window messaging with contracts, see [@hyperfrontend/nexus](https://github.com/AndrewRedican/hyperfrontend/tree/main/libs/nexus)

## License

[MIT](https://github.com/AndrewRedican/hyperfrontend/blob/main/LICENSE.md)
