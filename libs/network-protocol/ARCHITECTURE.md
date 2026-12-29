# Network Protocol Architecture Guide

How @hyperfrontend/network-protocol keys a session, frames and seals each message, and carries frames through two ordered pipelines. It specifies the hello exchange, the key schedule and the wire format, and states what each protocol claims.

---

## System Overview

A platform entry supplies the cryptographic primitives as a [`SessionCrypto`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-SessionCrypto); everything else is shared. A protocol factory turns those primitives into a provider, and a channel binds the provider to one session and runs the resulting protocol in two pipelines, one per direction. Your code supplies the transport on both sides.

```mermaid
---
config:
  theme: base
  themeVariables:
    fontSize: 12px
---
flowchart LR
    subgraph Platform["Platform entry (browser or node)"]
        Crypto["SessionCrypto<br/>agreement, HKDF, PBKDF2,<br/>AES-GCM, random bytes, UTF-8"]
        Factory["createV3ProtocolFactory<br/>createV4ProtocolFactory"]
        Crypto --> Factory
    end
    Factory --> Provider["ProtocolProvider<br/>createProtocol(logger[, sharedKey])"]
    Provider -->|"bound to one session"| Protocol["Protocol<br/>hello exchange, seal, open"]
    subgraph Channel["Channel"]
        Sender["Sender<br/>seal stage"]
        Receiver["Receiver<br/>open stage"]
    end
    Protocol --> Sender
    Protocol --> Receiver
    App["Your code"] -->|"send(origin, target, data)"| Sender
    Sender -->|"sealed frame"| Transport["Your transport<br/>postMessage, worker port, IPC"]
    Transport -->|"frame"| Receiver
    Receiver -->|"opened packet"| App
```

Because the shared logic never touches a platform crypto API, a browser side and a Node.js side derive the same keys from the same bytes and interoperate. For the same reason [`createV3ProtocolFactory`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-createV3ProtocolFactory) and [`createV4ProtocolFactory`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-createV4ProtocolFactory) are exported: a [`SessionCrypto`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-SessionCrypto) of your own composes the same protocols.

---

## Design Principles

1. **One session, one protocol instance, one channel.** A live session is never rekeyed, so a second hello is rejected; a new session means a new channel.
2. **Replay is refused before decryption.** The counter sits in the plaintext header, so a replayed frame is rejected without a key operation.
3. **Pipelines report, they do not throw.** A channel's [`send`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-Channel-prop-send) and [`receive`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-Channel-prop-receive) return before any crypto runs. A packet a stage rejects goes to [`onDrop`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-ChannelOptions-prop-onDrop), and the next packet proceeds.
4. **Order comes from the pipeline.** Each direction is one queue that finishes a frame before it takes the next. That is what lets the sealer number frames and keeps the opener's replay counter exact.
5. **Public material is public.** The hello carries a nonce and a public key in the clear, and nothing depends on hiding them, so the transport may post it as often as it needs.

---

## Protocol

### Hello exchange

At construction each instance mints a 32-byte random nonce and an ephemeral P-256 key pair; the private key never leaves the agreement object. `hello()` encodes the version byte, the hello type byte, the nonce and the 65-byte uncompressed public key into a 99-byte frame, the same bytes on every call, so the transport can post it until the peer answers. The peer's hello goes to `acceptHello(frame)`:

- `'accepted'`: the first hello of the right version; the peer's material is known and the session can be keyed.
- `'duplicate'`: byte for byte the hello already accepted; a retry, ignored.
- `'rejected'`: not a hello of this version, a public key not tagged as an uncompressed point, or a different hello after one was accepted.

Whether the peer's public key lies on the curve is decided by the key agreement when the keys are derived.

```mermaid
---
config:
  theme: base
  themeVariables:
    fontSize: 12px
---
sequenceDiagram
    participant I as Initiator
    participant R as Responder

    Note over I: mint nonce (32 bytes)<br/>and ephemeral P-256 key pair
    Note over R: mint nonce (32 bytes)<br/>and ephemeral P-256 key pair
    I->>R: hello: version, type 1, nonce, public key (99 bytes, plaintext)
    Note over R: acceptHello => 'accepted'
    R->>I: hello: version, type 1, nonce, public key (99 bytes, plaintext)
    Note over I: acceptHello => 'accepted'
    Note over I,R: salt = initiator nonce then responder nonce<br/>ikm = ECDH secret (v3) or ECDH secret then PBKDF2(sharedKey, salt) (v4)<br/>i2r key = HKDF-SHA256(ikm, salt, info i2r)<br/>r2i key = HKDF-SHA256(ikm, salt, info r2i)
    I->>R: data frame, counter 1, sealed under i2r
    Note over R: counter 1 > 0, open under i2r, deliver
    R->>I: data frame, counter 1, sealed under r2i
    Note over I: counter 1 > 0, open under r2i, deliver
```

### Key schedule

Keys are derived once, on the first seal or open after both materials exist. Both sides order the material by role and compute the same two keys:

| Value                      | Derivation                                                                                                            |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| salt                       | the initiator's nonce followed by the responder's nonce                                                               |
| shared secret              | ECDH(own private key, peer public key), 32 bytes; a peer public key that is not a point on the curve rejects here     |
| input keying material      | the shared secret (v3), or the shared secret followed by PBKDF2-SHA256(shared key, salt, 600,000 iterations) (v4)     |
| initiator-to-responder key | HKDF-SHA256(input keying material, salt, `hyperfrontend/network-protocol/<protocol>/<initiatorId>/<responderId>/i2r`) |
| responder-to-initiator key | the same with `.../r2i`                                                                                               |

Each key is a non-extractable AES-GCM-256 `CryptoKey` with a single usage: the initiator's initiator-to-responder key can only encrypt and its responder-to-initiator key can only decrypt, and the responder holds the mirror image. The protocol id and both identities are bound into the info, so the keys belong to one negotiated session; both public keys are bound in through the agreement. The shared secret, the stretched key and the input keying material are zeroed once the keys exist. A derivation that fails rejects every later seal and open with `invalid-session`.

### Sealing and opening

`seal(packet)` takes the next counter, starting at 1, and encodes the ten-byte header: the version, type 0, and the counter as an unsigned 64-bit big-endian integer. It seals the UTF-8 JSON of `{ origin, target, data }` with AES-GCM under the sending key, as laid out under [Wire format](#wire-format). The frame has a buffer of its own, which the transport may transfer. A session whose counter has passed the largest safe integer rejects the next seal with `counter-exhausted`.

`open(frame)` checks, in order and before any key operation, that the frame is at least 27 bytes ([`malformed`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/security/#api-ProtocolErrorCode)), that its version byte is this protocol's (`unsupported-version`), and that its counter is above the last accepted one ([`replayed`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/security/#api-ProtocolErrorCode)). It then opens the ciphertext under the receiving key with the same nonce and additional data (`authentication-failed` when the tag does not verify), parses the packet and checks its fields ([`malformed`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/security/#api-ProtocolErrorCode) when the frame authenticated but carries no valid packet), and only then records the counter as accepted. Counters must increase but need not be consecutive.

Until the peer's hello is accepted, every seal and open waits for the keys. The pipelines hold their frames meanwhile, so traffic sent before the session is keyed leaves as soon as it is.

### Wire format

Every frame starts with a version byte (`3` for v3, `4` for v4) and a type byte.

| Frame | Layout                                                                              | Length                                  |
| ----- | ----------------------------------------------------------------------------------- | --------------------------------------- |
| Hello | `[version][type=1][nonce 32][public key 65]`                                        | 99 bytes, plaintext                     |
| Data  | `[version][type=0][counter u64 big-endian]` then AES-GCM ciphertext and 16-byte tag | at least 27 bytes; shorter is malformed |

The ten-byte data header is the additional authenticated data of the seal. The AES-GCM nonce is four zero bytes followed by the counter's eight header bytes, so it is unique under a direction's key by construction. The plaintext is the UTF-8 JSON of `{ origin, target, data }`, where [`data`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-UnencryptedPacket-prop-data) is the serialised envelope with its message as a JSON string. Origin and target travel inside the sealed payload, so they are authenticated along with the message.

### Errors

Every rejection is a [`ProtocolError`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/security/#api-ProtocolError) carrying one of six codes. Inside a channel it reaches your code as the [`cause`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-PacketDrop-prop-cause) of a drop report. The codes and when each is raised are listed on the [security](https://www.hyperfrontend.dev/docs/libraries/network-protocol/security/) page.

### What Each Protocol Claims

| Claim                                                          | v3  | v4  |
| -------------------------------------------------------------- | :-: | :-: |
| A script that can only listen cannot read frames               | ✅  | ✅  |
| A script that can only listen cannot forge frames              | ✅  | ✅  |
| A replayed frame, or a frame from another session, is rejected | ✅  | ✅  |
| The counterpart is authenticated                               | ❌  | ✅  |
| A key mismatch is detected                                     | n/a | ✅  |
| A key that leaks later does not expose earlier sessions        | n/a | ✅  |
| The hello is hidden                                            | ❌  | ❌  |

v3 defeats parties that can only listen. A passive observer of the hello exchange and the traffic, such as a script reading [`message`](https://developer.mozilla.org/en-US/docs/Web/API/Window/message_event) events, cannot read or forge frames. It does not authenticate the counterpart: a party that can deliver its own hello to one side in the peer's place, such as a script that can post to the peer's window, completes the handshake as that peer.

v4 binds the session to the pre-shared key. Without the key a party can neither read frames nor produce frames the counterpart accepts, and a key mismatch shows because no frame ever authenticates. A party that runs a hello exchange against a v4 side can test key guesses offline afterwards, so the key must be generated (128 bits or more), never chosen by a person.

### Cost

| Cost        | v3                                             | v4                                      |
| ----------- | ---------------------------------------------- | --------------------------------------- |
| Per session | one ECDH agreement plus one HKDF per direction | the same plus one PBKDF2-SHA256 stretch |
| Per message | one AES-GCM operation per direction            | one AES-GCM operation per direction     |

The stretch is the only expensive step and it runs once, when the session is keyed, so it lands on the handshake and not on traffic.

### Core Interfaces

The design hinges on three contracts; the API reference holds each in full.

- [`SessionCrypto`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-SessionCrypto): random bytes, an ephemeral key agreement, password stretching, HKDF expansion, AES-GCM seal and open, and the UTF-8 codec. Each platform entry fills it from [`@hyperfrontend/cryptography`](https://www.hyperfrontend.dev/docs/libraries/cryptography/) and [`@hyperfrontend/string-utils`](https://www.hyperfrontend.dev/docs/libraries/utils/string/).
- [`ProtocolProvider`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-ProtocolProvider): `(send, receive, session) => Protocol`, called once per session.
- [`Protocol`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-Protocol): the hello exchange, [`seal`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-Protocol-prop-seal) and [`open`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-Protocol-prop-open) for that session, and the transport callbacks it was given.

---

## Pipelines

Once both hellos are accepted, a message travels like this:

```mermaid
---
config:
  theme: base
  themeVariables:
    fontSize: 12px
---
flowchart TB
    Send["channel.send(origin, target, data)<br/>builds the packet, throws on a bad one"] --> Seal["Seal stage<br/>next counter, AES-GCM under the sending key"]
    Seal -->|"Uint8Array frame"| Wire["Your transport"]
    Wire --> Open["Open stage<br/>length, version and counter checks,<br/>AES-GCM, packet checks"]
    Open --> Deliver["your receive callback<br/>gets the opened packet"]
    Seal -.->|rejected| DropOut["onDrop<br/>outbound, seal"]
    Open -.->|rejected| DropIn["onDrop<br/>inbound, open"]
```

Only building the packet runs in the caller's frame, so only a malformed packet throws from [`send`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-Channel-prop-send). Each stage checks its input, runs the operation and checks the result. A failure is logged, reported to [`onDrop`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-ChannelOptions-prop-onDrop) as a [`PacketDrop`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-PacketDrop), and does not stop the stage. Stopping a channel pauses both stages without discarding anything; the [channel](https://www.hyperfrontend.dev/docs/libraries/network-protocol/channel/) page covers the controls.

---

## Links

- [Package overview](https://www.hyperfrontend.dev/docs/libraries/network-protocol/): what the package is for, installation and a first channel
- [channel](https://www.hyperfrontend.dev/docs/libraries/network-protocol/channel/): creating a channel, the hello exchange, drops and flow control
- [v3](https://www.hyperfrontend.dev/docs/libraries/network-protocol/v3/) and [v4](https://www.hyperfrontend.dev/docs/libraries/network-protocol/v4/): choosing a protocol and handling the shared key
- [security](https://www.hyperfrontend.dev/docs/libraries/network-protocol/security/): the error codes and the session types
