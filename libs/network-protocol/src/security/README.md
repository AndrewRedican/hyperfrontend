# security

The types a session protocol implements and the error it raises: the session description, the hello outcome, and six machine-readable rejection codes.

## Reading a rejection

A protocol rejects a frame or a session by throwing a [`ProtocolError`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/security/#api-ProtocolError), an `Error` named `'ProtocolError'` with a [`code`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/security/#api-ProtocolError-prop-code). Inside a channel that error never reaches your call stack: it arrives as the [`cause`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-PacketDrop-prop-cause) of a drop report in [`onDrop`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-ChannelOptions-prop-onDrop). `getProtocolErrorCode(error)` returns its code, or `null` for anything that is not a protocol error, so you can branch on the code without knowing where the error came from.

| Code                                                                                                         | Raised when                                                                                |
| ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| `unsupported-version`                                                                                        | a frame's version byte is not this protocol's                                              |
| [`replayed`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/security/#api-ProtocolErrorCode)  | a frame's counter is not above the last one accepted                                       |
| `authentication-failed`                                                                                      | a frame's tag does not verify under the session's keys: forged, foreign, or a key mismatch |
| [`malformed`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/security/#api-ProtocolErrorCode) | a frame is too short, or authenticated but does not carry a valid packet                   |
| `counter-exhausted`                                                                                          | the session has sealed every frame it can number; start a new session                      |
| `invalid-session`                                                                                            | the keys could not be derived, or the session was negotiated for another protocol          |

```typescript
import { getProtocolErrorCode } from '@hyperfrontend/network-protocol/security'
import type { PacketDrop } from '@hyperfrontend/network-protocol/browser/packet'

function onDrop(drop: PacketDrop) {
  const code = getProtocolErrorCode(drop.cause)
  if (code === 'authentication-failed' || code === 'replayed') alarm(drop)
}
```

## Implementing a protocol

[`SecuritySuite`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/security/#api-SecuritySuite) is the pair of operations a protocol performs for one session, sealing a plaintext packet into a frame and opening a frame back into a packet. [`ProtocolSession`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-ProtocolSession) is what both ends agree before keying: the protocol id, this side's [`role`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-ProtocolSession-prop-role) (`'initiator'` or `'responder'`), and the two identities. [`HelloOutcome`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-HelloOutcome) is what accepting a peer's hello returns: `'accepted'` for the first, `'duplicate'` for the same bytes again, `'rejected'` for anything else. [`createProtocolError`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/security/#api-createProtocolError) and [`ProtocolErrorCode`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/security/#api-ProtocolErrorCode) let your own implementation raise errors that [`getProtocolErrorCode`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/security/#api-getProtocolErrorCode) and every drop handler already understand.
