# Nexus Architecture

How [`@hyperfrontend/nexus`](https://www.hyperfrontend.dev/docs/libraries/nexus/) connects windows: a broker per window, a channel per counterpart, and a handshake that settles contracts, origins and encryption.

A broker owns its window's [`message`](https://developer.mozilla.org/en-US/docs/Web/API/Window/message_event) listener and holds the contract, origin lists and security policy its channels share. A channel is the broker's line to one other window or frame, which runs a broker of its own. The two ends are peers: either may connect first, and either may close. A broker needs a `Window`, so a worker, a service worker or another process is out of its reach.

---

## The handshake

```mermaid
---
config:
  theme: base
  themeVariables:
    fontSize: 12px
---
sequenceDiagram
    participant A as Initiator
    participant B as Responder

    A->>B: REQUEST, with A's contract
    Note over B: checks A's origin and contract
    B->>A: ACCEPT, with B's contract
    Note over A: checks B's origin and contract
    A->>B: OPEN
    Note over A,B: open fires on both sides
```

Both sides call `connect()`, and whichever gets there first waits for the other. When both send a request at the same moment, the broker with the lower id yields and answers. Unanswered frames are re-sent every [`requestRetryMs`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-IChannelSettings-prop-requestRetryMs), and a repeated frame is harmless.

Each side checks the other's origin and contract before it answers, then pins that origin: from then on it sends only to that origin and ignores frames from any other. The [`origin`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-IChannelSettings-prop-origin) channel setting pins it before the first frame leaves.

A handshake left unanswered for [`connectTimeoutMs`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-IChannelSettings-prop-connectTimeoutMs) fires `connect-timeout`. The channel stays usable: call `connect()` again later. Messages sent in the meantime wait in a queue and leave in order once the channel opens.

---

## Contracts

A contract ([`IChannelContract`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-IChannelContract)) lists the message types a side sends ([`emitted`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-IChannelContract-prop-emitted)) and the types it accepts ([`accepted`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-IChannelContract-prop-accepted)). `send()` throws for a type outside your own [`emitted`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-IChannelContract-prop-emitted) list, so a typo never travels. An inbound type outside your [`accepted`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-IChannelContract-prop-accepted) list is dropped.

Two contracts may differ without blocking a connection. Only an accepted entry marked [`required`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-IActionDescription-prop-required) can: the counterpart must emit that type, or the handshake is refused. Either side can therefore add types before the other upgrades.

| Situation                                        | Result                   |
| ------------------------------------------------ | ------------------------ |
| The counterpart sends a type you do not accept   | Dropped on arrival       |
| You accept a type the counterpart never sends    | Nothing happens          |
| You require a type the counterpart does not emit | The handshake is refused |

A contract's optional [`version`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-IChannelContract-prop-version) means nothing to nexus. To refuse a counterpart by version, or by anything else in its contract, give the channel a [`contractCompat`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-IChannelSettings-prop-contractCompat) rule:

```typescript
import type { ContractCompat } from '@hyperfrontend/nexus'

const contractCompat: ContractCompat = (own, peer) =>
  own.version === peer.version ? { compatible: true } : { compatible: false, reason: `${own.version} does not match ${peer.version}` }

const channel = broker.addChannel('partner', partnerWindow, { contractCompat })
```

An entry may also carry a JSON Schema ([`schema`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-IActionDescription-prop-schema)). Nexus passes schemas along with the contract but never checks a payload against them. [`@hyperfrontend/features`](https://www.hyperfrontend.dev/docs/libraries/features/) does, on both ends.

---

## How connections end

Every `connect()` ends in one of four events, and an open session ends in a fifth:

| Event                                                                            | What happened                                                                                                                                | Typical reaction                |
| -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| [`open`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-ChannelEvent)   | The handshake completed                                                                                                                      | Start the conversation          |
| [`deny`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-ChannelEvent)   | A check refused the connection, and [`reason`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-DenyEventData-prop-reason) says which | Fix the integration             |
| [`cancel`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-ChannelEvent) | Either side abandoned the attempt                                                                                                            | Nothing to fix                  |
| `connect-timeout`                                                                | Nothing answered in time                                                                                                                     | Show a fallback and retry later |
| [`close`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-ChannelEvent)  | The open session ended                                                                                                                       | Drop state tied to the session  |

### Refusals

A side refuses a connection when:

- the counterpart's contract is malformed;
- the counterpart does not emit a type this side requires;
- a [`contractCompat`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-IChannelSettings-prop-contractCompat) rule rejects the pair;
- the broker's [`securityPolicy`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-BrokerSettings-prop-securityPolicy) rejects the request;
- a channel that must be encrypted cannot agree on [encryption](#encryption).

Each check has its own [`DenyReason`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-DenyReason).

When the responder refuses, both sides fire [`deny`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-ChannelEvent). A requester turned away by the security policy is told only that it was not accepted, without the reason, so it learns nothing about how it was judged. When the initiator refuses the answer it received, it fires [`deny`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-ChannelEvent) itself and cancels, so the counterpart sees [`cancel`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-ChannelEvent).

An origin outside the broker's [`whitelist`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-BrokerSettings-prop-whitelist), or inside its [`blacklist`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-BrokerSettings-prop-blacklist), is never refused. Its frames are ignored, so the other side sees `connect-timeout`.

### Closing

`disconnect()` closes politely. Both sides first fire [`closing`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-ChannelEvent) while the channel still delivers, so the counterpart can send final messages from that handler. Then both fire [`close`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-ChannelEvent). If no acknowledgement arrives within [`closeTimeoutMs`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-IChannelSettings-prop-closeTimeoutMs), the closing side fires [`close`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-ChannelEvent) anyway. Messages sent after a close has begun wait for the next connection. `destroy()` ends the channel at once, without waiting for anything.

A [`close`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-ChannelEvent) carries a [`reason`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-CloseEventData-prop-reason) only when neither side asked for it: the counterpart [reloaded](#reloads), or a [sealed session](#once-open) was never confirmed.

---

## Reloads

A window outlives the documents loaded into it, so nexus tells documents apart. Every broker draws a random id when it starts and stamps it on each frame it sends ([`senderId`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-IAction)). A channel records its counterpart's id during the handshake ([`peerId`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-ChannelJSON-prop-peerId)). While a session is open, frames stamped with any other id are dropped, so traffic left over from a replaced document never enters the new session.

A new request from the same window with a new id means the counterpart reloaded or navigated. The old session ends with [`close`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-ChannelEvent) and `reason: 'peer-reload'`, and the same channel completes a fresh handshake with the new document. Contracts and encryption are negotiated again; only the origin pin carries over.

The id is not a credential: any script that can post to the window can claim one. The pinned origin remains the boundary. Inside a sealed session the id is authenticated, because producing a frame takes the session keys.

---

## What reaches your handler

Every inbound frame passes these checks in order, and the first one it fails decides what you see:

| Check                           | A frame that fails it                                                                                                                                                      |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The broker's origin lists       | Ignored, and logged at the info level                                                                                                                                      |
| The channel's pinned origin     | Dropped; a handshake frame or a sealed frame also fires [`invalid`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-ChannelEvent)                                  |
| The counterpart's id            | Dropped, and logged at the info level                                                                                                                                      |
| Encryption, on a sealed channel | Plaintext outside the handshake fires [`invalid`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-ChannelEvent); a frame that fails to open fires `security-error` |
| The types your contract accepts | Dropped, and logged at the info level                                                                                                                                      |

The default [`logLevel`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-BrokerSettings-prop-logLevel) is `'error'`, so the drops logged at the info level stay silent until you lower it.

What these checks are worth, and which controls must come from elsewhere (`frame-ancestors`, backend authorisation, the pre-shared key), is set out in the [Security Model](https://www.hyperfrontend.dev/docs/core-concepts/security).

---

## Encryption

A channel can seal its traffic in an envelope from [`@hyperfrontend/network-protocol`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/), which offers two protocols:

| Protocol                                                                                | What it defeats                                                                                                                                                       |
| --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`v3`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-SecurityProtocolVersion) | Scripts that can only listen: they can neither read nor forge frames. It authenticates nobody, so a script that can post into a window as the peer can take its place |
| [`v4`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-SecurityProtocolVersion) | Any script without the pre-shared key: it can read no frame, and produce none the other side accepts                                                                  |

Neither protocol hides the hello, which is public by design. The [network-protocol architecture](https://www.hyperfrontend.dev/docs/libraries/network-protocol/architecture/#what-each-protocol-claims) sets out the key schedule and every claim. Keying costs one key agreement per session, plus a deliberately slow stretch of the key for v4. After that, each message costs one AES-GCM operation in each direction.

### Turning it on

Register a provider on the broker, then name the protocol on each channel that wants it:

```typescript
import { createChannel as createWireChannel } from '@hyperfrontend/network-protocol/browser/channel'
import { createProtocol as createV4Protocol } from '@hyperfrontend/network-protocol/browser/v4'

broker.registerProtocol('v4', {
  createChannel: createWireChannel,
  protocolProvider: createV4Protocol(broker.logger, 'a-pre-shared-key-of-sixteen-or-more'),
})

const channel = broker.addChannel('secure', targetWindow, {
  security: { protocol: 'v4', mode: 'fail-closed' },
})
```

The [`security`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-BrokerSettings-prop-security) broker setting registers providers at creation instead. The [`createChannel`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-createChannel) and [`createProtocol`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-createProtocol) exports of network-protocol satisfy the [`SecurityProvider`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-SecurityProvider) shape directly. The v4 [`createProtocol`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-createProtocol) throws for a key shorter than 16 characters. Another implementation plugs in through [`createSecurityTransport`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-createSecurityTransport).

A channel that names a protocol accepts that protocol or plaintext, and nothing else. **It fails open by default**: when the counterpart cannot provide the protocol, the channel opens in plaintext and logs a warning. With `mode: 'fail-closed'`, the connection is refused instead, with `reason: 'security-unavailable'`.

### Once open

The handshake frames always travel in plaintext. After them, each side sends a hello, and every other frame leaves sealed, including messages sent before the session was keyed. A plaintext frame of any other kind is dropped with [`invalid`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-ChannelEvent).

`security-ready` fires once on each side, when the first sealed frame from the counterpart opens. If none opens within [`connectTimeoutMs`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-IChannelSettings-prop-connectTimeoutMs), the channel fires `security-error` with the code `security-unconfirmed` and closes with `reason: 'security-unconfirmed'`. No close frame is sent, because it could not be sealed under confirmed keys. This happens in both modes.

Every other dropped frame, replays and forgeries included, is reported through `security-error` with a [`SecurityErrorCode`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-SecurityErrorCode). A session is keyed once and never rekeyed.

---

## Logging

All output goes through a [`Logger`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-Logger) from [`@hyperfrontend/logging`](https://www.hyperfrontend.dev/docs/libraries/logging/). The broker creates one at [`logLevel`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-BrokerSettings-prop-logLevel), or adopts [`logger`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-BrokerSettings-prop-logger) as it is; set the level on an adopted logger yourself. Channels share the broker's logger, which is exposed as [`broker.logger`](https://www.hyperfrontend.dev/docs/libraries/nexus/#api-BrokerHandle-prop-logger). Protocol frames and channel events are logged at the debug level.

To send the output to a sink of your own, build the logger with [`createLogger`](https://www.hyperfrontend.dev/docs/libraries/logging/#api-createLogger) from [`@hyperfrontend/logging`](https://www.hyperfrontend.dev/docs/libraries/logging/).

---

## Links

- [Microfrontends from first principles](https://www.hyperfrontend.dev/articles/microfrontends-from-first-principles): why this protocol exists and what each of its agreements is for.
- [Security Model](https://www.hyperfrontend.dev/docs/core-concepts/security): the trust model these checks operate under, and which controls belong to the operator.
- [How to make your first cross-window connection](https://www.hyperfrontend.dev/docs/guides/first-cross-window-connection/): a host page and a frame, from install to a polite close.
- [Troubleshooting a secured channel](https://www.hyperfrontend.dev/docs/guides/troubleshoot-a-secured-channel/): what each encryption failure looks like and how to fix it.
- [Package overview](./README.md): installation and quick start.
