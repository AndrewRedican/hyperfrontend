# How to seal messages between a page and an embedded frame

You will open an encrypted, replay-proof link between a page and a frame it embeds from another origin. Only a party holding your shared key can read the messages or send one the other side accepts.

`postMessage` delivers whatever any script posts, in the clear. [`@hyperfrontend/network-protocol`](/docs/libraries/network-protocol) seals each message under a per-session key derived from a hello exchange and a pre-shared key. You keep `postMessage` as the transport. The page below is the host, the frame is the guest, and the two run on different origins.

## 1. Install the package

```bash
npm install @hyperfrontend/network-protocol @hyperfrontend/logging
```

Both sides import from the [browser entries](/docs/libraries/network-protocol/browser).

## 2. Generate the shared key and give it to both builds

Generate the key once, from a secure random source:

```bash
node -e "console.log(require('node:crypto').randomBytes(16).toString('hex'))"
```

Put it in the configuration of both builds, the same way you supply any other secret. Never send it over `postMessage`. [`isValidSharedKey`](/docs/libraries/network-protocol#api-isValidSharedKey) checks the minimum length, and [`createProtocol`](/docs/libraries/network-protocol#api-createProtocol) throws for a shorter key. The guarantee rests on the key being random: a party that completes a hello exchange can test guesses offline, so a passphrase a person chose will not do.

## 3. Create the host's channel

The host picks the two identities. They are public, and both are bound into the session keys. The host is the [`initiator`](/docs/libraries/network-protocol#api-SessionRole), and its listener accepts messages from the guest's origin only:

```ts
import { logger } from '@hyperfrontend/logging'
import { createChannel } from '@hyperfrontend/network-protocol/browser/channel'
import { createProtocol } from '@hyperfrontend/network-protocol/browser/v4'
import { getProtocolErrorCode } from '@hyperfrontend/network-protocol/security'

const guestOrigin = 'https://widget.example.com'
const frame = document.createElement('iframe')
const hostId = crypto.randomUUID()
const guestId = crypto.randomUUID()

const channel = createChannel('host-to-guest', {
  send: (sealed) => frame.contentWindow!.postMessage(sealed, guestOrigin, [sealed.buffer]),
  receive: (packet) => console.log('from guest', packet.data.message),
  protocolProvider: createProtocol(logger, sharedKey),
  session: {
    protocol: 'v4',
    role: 'initiator',
    localId: hostId,
    peerId: guestId,
  },
  onDrop: (drop) => console.warn('dropped', getProtocolErrorCode(drop.cause) ?? drop.reason),
})

window.addEventListener('message', ({ origin, data }) => {
  if (origin !== guestOrigin) return
  if (channel.isHello(data)) channel.acceptHello(data)
  else channel.receive(data)
})
```

[`isHello`](/docs/libraries/network-protocol#api-HelloExchange) tells the guest's hello from a sealed frame. The first hello keys the session; [`acceptHello`](/docs/libraries/network-protocol#api-HelloExchange) refuses any other hello after it.

## 4. Load the frame, then send the identities and the host's hello

Attach the listener before the frame starts loading, so its load event cannot slip past:

```ts
frame.addEventListener(
  'load',
  async () => {
    const guest = frame.contentWindow!
    guest.postMessage({ hostId, guestId }, guestOrigin)
    guest.postMessage(await channel.hello(), guestOrigin)
  },
  { once: true }
)
frame.src = `${guestOrigin}/guest.html`
document.body.append(frame)
```

Both messages travel in the clear by design: identities and hellos are public material. A session is keyed once, so if the frame reloads, create a new channel on the host and repeat this step.

## 5. Create the guest's channel from the first message

The guest waits for the identities, then builds the mirror image of the host's channel as the [`responder`](/docs/libraries/network-protocol#api-SessionRole) and answers with its own hello:

```ts
import type { Channel } from '@hyperfrontend/network-protocol/browser/channel'
import { logger } from '@hyperfrontend/logging'
import { createChannel } from '@hyperfrontend/network-protocol/browser/channel'
import { createProtocol } from '@hyperfrontend/network-protocol/browser/v4'
import { getProtocolErrorCode } from '@hyperfrontend/network-protocol/security'

const hostOrigin = 'https://app.example.com'
let channel: Channel | null = null

window.addEventListener('message', ({ origin, data }) => {
  if (origin !== hostOrigin) return
  if (channel === null) {
    const { hostId, guestId } = data
    channel = createChannel('host-to-guest', {
      send: (sealed) => window.parent.postMessage(sealed, hostOrigin, [sealed.buffer]),
      receive: (packet) => console.log('from host', packet.data.message),
      protocolProvider: createProtocol(logger, sharedKey),
      session: {
        protocol: 'v4',
        role: 'responder',
        localId: guestId,
        peerId: hostId,
      },
      onDrop: (drop) => console.warn('dropped', getProtocolErrorCode(drop.cause) ?? drop.reason),
    })
    channel.hello().then((hello) => window.parent.postMessage(hello, hostOrigin))
    return
  }
  if (channel.isHello(data)) channel.acceptHello(data)
  else channel.receive(data)
})
```

## 6. Send messages

Wrap each message in a data envelope with [`createData`](/docs/libraries/network-protocol#api-createData), turn it into the form a channel sends with [`deserializeData`](/docs/libraries/network-protocol#api-deserializeData), and send it from one identity to the other:

```ts
import { createData, deserializeData } from '@hyperfrontend/network-protocol/browser/data'

const envelope = await createData(crypto.randomUUID(), 1, { type: 'PING' })
channel.send(hostId, guestId, deserializeData(envelope))
```

The first argument names a conversation and the second is the step within it. To answer, send from the other side with the received packet's [`pid`](/docs/libraries/network-protocol#api-Data-prop-pid) and the next [`sequence`](/docs/libraries/network-protocol#api-Data-prop-sequence). You can send before the guest's hello arrives: the frame waits in the channel and leaves once the session is keyed.

If the two sides cannot share a key, import [`/v3`](/docs/libraries/network-protocol/v3) instead, call `createProtocol(logger)` and declare `protocol: 'v3'`. Messages stay unreadable to anything that only listens, but the counterpart is no longer authenticated, so the origin checks are all that keep a third script from joining.

## Check it worked

Load the host page. The guest logs `from host { type: 'PING' }`, and an answer from the guest shows up in the host's `receive` callback.

Then give the guest a different key and reload. Nothing is delivered, and the guest's [`onDrop`](/docs/libraries/network-protocol#api-ChannelOptions-prop-onDrop) reports `authentication-failed` for every frame the host sends. That proves the link depends on the key and not only on the origin checks.
