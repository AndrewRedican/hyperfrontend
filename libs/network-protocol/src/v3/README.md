# v3

The v3 protocol keys each session from an ephemeral P-256 agreement alone, so a party that can only listen can neither read nor forge its frames.

## How a session is keyed

`createProtocol(logger)` returns a provider, and a channel binds it to one session. Each side offers a fresh nonce and an ephemeral public key in a hello, sent in the clear. Once both hellos are accepted, the two sides derive one AES-GCM key per direction, bound to the protocol and both identities. A live session is never rekeyed: a new session is a new channel.

Each frame is numbered. A frame whose number is not above the last one accepted is rejected before decryption, and a frame from any other session fails to authenticate.

## What v3 protects against

A party that can only listen to the hello exchange and the traffic cannot read or forge frames. A party that can send its own hello to one side before the real peer's arrives can complete the handshake in the peer's place, because nothing in v3 authenticates who said hello. When the counterpart must be authenticated, use [`/v4`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/v4/), which mixes a pre-shared key into the same schedule. Neither protocol hides the hello: nonces and public keys are public by design.

## Cost and failure

Keying costs one key agreement per session, and each frame one AES-GCM operation. A rejected frame reaches the channel's [`onDrop`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-ChannelOptions-prop-onDrop), and [`getProtocolErrorCode`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/security/#api-getProtocolErrorCode) names the reason.

```typescript
import { logger } from '@hyperfrontend/logging'
import { createChannel } from '@hyperfrontend/network-protocol/browser/channel'
import { createProtocol } from '@hyperfrontend/network-protocol/browser/v3'

const channel = createChannel('app-to-widget', {
  send: (frame) => widget.postMessage(frame, widgetOrigin, [frame.buffer]),
  receive: (packet) => handle(packet.data.message),
  protocolProvider: createProtocol(logger),
  session: {
    protocol: 'v3',
    role: 'initiator',
    localId: appId,
    peerId: widgetId,
  },
})
```

[`createProtocolProviderStore`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-createProtocolProviderStore) keeps providers by name, for code that offers both protocols and picks one per session; adding a name or a provider twice, or removing one that is not there, throws. [`createV3ProtocolFactory`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-createV3ProtocolFactory) builds the same provider from a [`SessionCrypto`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-SessionCrypto) you supply, for primitives other than the platform's. The hello format, the key schedule and the wire format are specified in the [architecture guide](https://www.hyperfrontend.dev/docs/libraries/network-protocol/architecture/#protocol).
