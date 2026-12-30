# routing

Types for topic-based delivery and two creators that pair a packet with a topic id; deciding which channels get a message is left to your code.

## What this entry does and does not do

`createRoutedWirePacket(topicId, frame)` pairs a sealed frame with a topic id, and `createRoutedUnencryptedPacket(topicId, origin, target, data)` builds a plaintext packet and pairs it with one. Both return frozen objects and throw for a topic id that is not a UUID v4; the second also throws the packet creator's errors for a bad origin, target or data envelope, and the first for an empty frame.

The rest is types: [`Subscriptions`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/routing/#api-Subscriptions), a `WeakMap` from a channel to the topics it subscribes to; [`RoutingOptions`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/routing/#api-RoutingOptions), that map with an [`isDynamic`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/routing/#api-RoutingOptions-prop-isDynamic) flag; and [`Router`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/routing/#api-Router), the shape of a function that produces them from the available channels and topics. No function in the package calls a router, reads [`isDynamic`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/routing/#api-RoutingOptions-prop-isDynamic), or sends anything by topic. They are a vocabulary for the delivery loop you write: call your router, look up each channel's topics, and send through the channels that match. [`isDynamic`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/routing/#api-RoutingOptions-prop-isDynamic) is a hint to that loop, saying whether the router must be called again for each message or its result can be reused.

```typescript
import type { Channel } from '@hyperfrontend/network-protocol/browser/channel'
import type { Router } from '@hyperfrontend/network-protocol/routing'
import type { Topic } from '@hyperfrontend/network-protocol/topic'
import type { Data } from '@hyperfrontend/network-protocol/browser/data'

const router: Router = (channels, topics) => {
  const subscriptions = new WeakMap<Channel, Topic[]>()
  for (const channel of channels)
    subscriptions.set(
      channel,
      topics.filter((topic) => wants(channel, topic))
    )
  return { isDynamic: false, subscriptions }
}

// the delivery loop is yours
function publish(topic: Topic, data: Data, channels: Channel[], topics: Topic[]) {
  const { subscriptions } = router(channels, topics)
  for (const channel of channels) {
    if (subscriptions.get(channel)?.some((subscribed) => subscribed.id === topic.id)) channel.send(localId, peerOf(channel), data)
  }
}
```

Topics themselves, and the store that names them, come from [`/topic`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/topic/).
