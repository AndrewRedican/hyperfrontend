# queue

A FIFO queue that runs one message to completion before it starts the next, and the seal and open stages a channel's two pipelines are built from.

## Why one at a time

`createQueue(processMessage, autoStart?)` hands each message to your handler and waits for its promise to settle before it pulls the next, so asynchronous work cannot finish out of order. That is what lets a protocol give each frame it seals the next counter, and accept each frame it opens only above the last counter: two overlapping crypto calls would break both. A handler that rejects does not stop the queue; the next message runs.

`stop()` lets the message in flight finish and holds the rest; messages added while stopped wait, and `resume()` processes them in order. `size()` counts the messages waiting, `currentMessage()` returns the one in flight or `null`, and `isRunning()` says whether the loop is active. Created with `false` as its second argument, a queue runs nothing until the first `resume()`.

[`createQueue`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/queue/#api-createQueue) throws for a handler that is not a function or a second argument that is not a boolean, and [`addMessage`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/queue/#api-Queue-prop-addMessage) throws a `TypeError` for anything that is not a non-null object.

## The seal and open stages

[`createSealQueue`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/queue/#api-createSealQueue) and [`createOpenQueue`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/queue/#api-createOpenQueue) wrap a session's [`seal`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-Protocol-prop-seal) or [`open`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-Protocol-prop-open) in a queue that checks each input, runs the operation, checks the result, and passes it to [`onSuccess`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/queue/#api-QueueCreatorArguments-prop-onSuccess). A rejected input never blocks the stage: it is logged, handed to [`onFail`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/queue/#api-QueueCreatorArguments-prop-onFail) with a reason and, when the operation threw, the error itself, and the stage moves on. A throw from your failure callback is logged and does not stop the stage either. Both creators check their arguments when called and throw for a missing label, operation, logger or callback.

| Stage | Takes        | Reason before the operation runs | Reason after it                                                            |
| ----- | ------------ | -------------------------------- | -------------------------------------------------------------------------- |
| seal  | plain packet | `Invalid packet ignored`         | the message of the error the sealer threw, or `Sealed packet is not valid` |
| open  | wire frame   | `Invalid frame ignored`          | the message of the error the opener threw, or `Opened packet is not valid` |

A channel's [sender](https://www.hyperfrontend.dev/docs/libraries/network-protocol/sender/) and [receiver](https://www.hyperfrontend.dev/docs/libraries/network-protocol/receiver/) turn each failure into a drop report for [`onDrop`](https://www.hyperfrontend.dev/docs/libraries/network-protocol/#api-ChannelOptions-prop-onDrop). Reach for these stages directly only when you build a pipeline of your own around a protocol instance.

```typescript
import { createQueue } from '@hyperfrontend/network-protocol/queue'

const queue = createQueue<{ id: string }>(async (message) => {
  await save(message)
})

queue.stop()
queue.addMessage({ id: 'a' })
queue.addMessage({ id: 'b' })
queue.size() // 2
queue.resume() // saves a, then b
```
