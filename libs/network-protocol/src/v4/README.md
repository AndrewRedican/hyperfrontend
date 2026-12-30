# v4

The v4 protocol mixes a pre-shared key into the v3 key schedule, so without that key a party can neither read frames nor produce frames the peer accepts.

## What changes from v3

`createProtocol(logger, sharedKey)` returns a provider used exactly like the [`/v3`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/v3/) one: the same hello exchange, the same frames, the same replay rule. Only the key schedule differs. The shared key is stretched once per session with PBKDF2-SHA256 and mixed into the agreement before the keys are derived, so the session is bound to it: a side holding a different key derives different keys, every frame from it fails with `authentication-failed` in the peer's [`onDrop`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-ChannelOptions-prop-onDrop), and nothing is delivered. A key that leaks later does not open earlier sessions, whose ephemeral agreements are gone.

## The shared key

The key must be a string of at least [`MIN_SHARED_KEY_LENGTH`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-MIN_SHARED_KEY_LENGTH) (16) characters; [`isValidSharedKey`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-isValidSharedKey) checks exactly that, and [`createProtocol`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-createProtocol) throws for a shorter key. The guarantee holds for a generated key of 128 bits or more, for example 32 hex characters from a secure random source. A party that can run a hello exchange against one side can test key guesses offline afterwards, so a passphrase a person chose is not a substitute.

## Cost

The stretch is deliberately slow and runs once per session, when the keys are derived: the first frame of a session waits for it, and later frames cost one AES-GCM operation each. Keep sessions long-lived rather than opening one per exchange.

```typescript
import { logger } from '@hyperfrontend/logging'
import { createChannel } from '@hyperfrontend/network-protocol/browser/channel'
import { createProtocol, isValidSharedKey } from '@hyperfrontend/network-protocol/browser/v4'

if (!isValidSharedKey(sharedKey)) throw new Error('The shared key is too short for v4')

const channel = createChannel('app-to-widget', {
  send: (frame) => widget.postMessage(frame, widgetOrigin, [frame.buffer]),
  receive: (packet) => handle(packet.data.message),
  protocolProvider: createProtocol(logger, sharedKey),
  session: {
    protocol: 'v4',
    role: 'initiator',
    localId: appId,
    peerId: widgetId,
  },
})
```

[`createProtocolProviderStore`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-createProtocolProviderStore) keeps providers by name, for code that offers both protocols and picks one per session; adding a name or a provider twice, or removing one that is not there, throws. [`createV4ProtocolFactory`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-createV4ProtocolFactory) builds the same provider from a [`SessionCrypto`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-SessionCrypto) you supply. What each protocol claims, side by side, is in the [architecture guide](https://www.hyperfrontend.dev/docs/libraries/network-protocol/architecture/#what-each-protocol-claims).
