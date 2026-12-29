# channel

A channel binds one protocol instance to one session, seals what you send and opens what arrives, one frame at a time, over a transport you supply.

## Creating one

[`createChannel`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-createChannel) takes a label and [`ChannelOptions`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-ChannelOptions): your transport's [`send`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-ChannelOptions-prop-send), a [`receive`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-ChannelOptions-prop-receive) callback for opened packets, a provider from [`/v3`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/v3/) or [`/v4`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/v4/), the [`session`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-ChannelOptions-prop-session) both ends agreed on, and an optional [`onDrop`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-ChannelOptions-prop-onDrop). An invalid option, or a session negotiated for another protocol, throws before any channel exists.

## Keying the session

The session is keyed over the same transport that carries the frames. `hello()` returns this side's public material, the same bytes on every call, so you can post it again until the peer answers. Feed the peer's hello to [`acceptHello`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-HelloExchange): the first one keys the session and returns `'accepted'`, the same bytes again return `'duplicate'`, and anything else returns `'rejected'`, so a live session is never rekeyed. [`isHello`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-HelloExchange) tells a hello from a sealed frame. A hello given to [`receive`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-Channel-prop-receive) fails to open and is dropped, not delivered.

You need not wait for the handshake: frames sent before the peer's hello arrives wait in the seal stage and leave once the session is keyed.

## What throws and what is reported

`send(origin, target, data)` checks the packet in your call and throws for an origin or target that is not a UUID v4 or a data envelope that is not valid. Everything after that runs inside the pipeline: a packet that will not seal, or a frame that will not open (replayed, forged, malformed, from another session), is logged through the protocol's logger, handed to [`onDrop`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-ChannelOptions-prop-onDrop) as a [`PacketDrop`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-PacketDrop), and the next one proceeds. A drop names its direction, its stage (`'seal'` or `'open'`), a reason, the packet as the stage received it, and the error behind it as [`cause`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-PacketDrop-prop-cause); `getProtocolErrorCode(drop.cause)` from [`/security`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/security/) reads the protocol's code off it.

## Ordering and flow control

Each direction is one stage that finishes a frame before it takes the next, so your sends leave in the order you made them and the replay counter stays exact. `stop()` and `resume()` pause and drain both directions; [`outbound`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-Channel-prop-outbound) and [`inbound`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-Channel-prop-inbound) hold the same controls for one direction and its [`queue.size`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-OutboundQueue-prop-size). A stopped channel still accepts [`send`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-Channel-prop-send) and [`receive`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-Channel-prop-receive); their frames wait in order until it resumes.

For many channels, [`createChannelStore`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-createChannelStore) keeps them by label and by generated id. Labels are unique within a store, [`create`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-ChannelStore-prop-create) makes and registers a channel in one call, and removing a label or id that is not there throws.

```typescript
import { logger } from '@hyperfrontend/logging'
import { createChannel } from '@hyperfrontend/network-protocol/browser/channel'
import { createProtocol } from '@hyperfrontend/network-protocol/browser/v3'
import { getProtocolErrorCode } from '@hyperfrontend/network-protocol/security'

const channel = createChannel('page-to-worker', {
  send: (frame) => worker.postMessage(frame, [frame.buffer]),
  receive: (packet) => render(packet.data.message),
  protocolProvider: createProtocol(logger),
  session: {
    protocol: 'v3',
    role: 'initiator',
    localId: pageId,
    peerId: workerId,
  },
  onDrop: (drop) => console.warn(drop.direction, getProtocolErrorCode(drop.cause) ?? drop.reason),
})

// hold back while the worker falls behind
if (channel.outbound.queue.size > 100) channel.outbound.stop()
```

How the pipelines are built, and what each stage checks, is in the [architecture guide](https://www.hyperfrontend.dev/docs/libraries/network-protocol/architecture/).
