# packet

A packet is a message in one of two states: a plaintext packet with an origin, a target and a data envelope, or the sealed frame that carries it.

The plaintext packet is what you hand a channel and what its [`receive`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-ChannelOptions-prop-receive) callback gets back; the sealed frame, a `Uint8Array`, is what crosses your transport. A protocol from [`/v3`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/v3/) or [`/v4`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/v4/) converts between them, and the origin and target travel inside the sealed payload, so they are authenticated with the message rather than read from the outside of the frame.

Origins and targets are UUID v4 strings. [`createUnencryptedPacket`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-createUnencryptedPacket) throws, in your call, for an origin, a target or a data envelope that does not pass its check, and returns a frozen packet; a channel's [`send`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-Channel-prop-send) calls it for you. The validators answer the same questions without throwing, for a guard in front of your own code.

This entry also holds the types a protocol and a channel share: the seal and open operations, and the [`PacketDrop`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-PacketDrop) report a channel's [`onDrop`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-ChannelOptions-prop-onDrop) receives when a stage discards a packet. The layout of a sealed frame is in the [architecture guide](https://www.hyperfrontend.dev/docs/libraries/network-protocol/architecture/#wire-format).
