# topic

A store of named topics, each with a generated UUID v4 id, for code that delivers messages by topic over its own channels.

`createTopicStore()` returns an empty store. `create(...names)` adds topics by name with generated ids; `add(...topics)` registers topic objects you already have, such as ones received from a peer; lookups, existence checks and removal work by name or by id, and [`list`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/topic/#api-TopicStore-prop-list) holds every topic. Names are unique within a store: creating or adding a name that is already there throws, so does an empty name, and so does removing a name or id the store does not hold.

[`add`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/topic/#api-TopicStore-prop-add) does not check the id of a topic you hand it, but [`/routing`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/routing/) creators require a UUID v4 topic id, so give topics you add one. A topic is a name and an id and nothing more: which channels receive a topic's messages is decided by the delivery code you write over [`/routing`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/routing/) types.

```typescript
import { createTopicStore } from '@hyperfrontend/network-protocol/topic'

const topics = createTopicStore()
topics.create('cart-updated', 'price-changed')

topics.getByName('cart-updated') // { name: 'cart-updated', id: '<generated uuid>' }
topics.existsByName('price-changed') // true
topics.list.length // 2
```
