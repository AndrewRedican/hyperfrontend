# How to seal messages between Node.js processes and worker threads

You will encrypt the messages a Node.js main thread exchanges with a worker thread or a child process, number them against replay, and see a frame that failed to open reported instead of lost.

A worker port or an IPC pipe carries whatever you hand it. [`@hyperfrontend/network-protocol`](/docs/libraries/network-protocol) puts a sealed envelope on that transport: the two sides exchange a hello, derive a key per direction, and every message after that is sealed, ordered and checked. The worked example is a main thread that sends `PING` to a worker thread and waits for `PONG`; the child-process variant follows the same steps.

## 1. Install the package

```bash
npm install @hyperfrontend/network-protocol @hyperfrontend/logging
```

Import from the `/node/*` entries. Their code is the same as the browser entries', so a Node.js side can also share a session with a browser side.

## 2. Pick the identities and start the other side

Each side needs both identities before it creates its channel. They are public, so pass them however the transport allows. For a worker thread, use [`workerData`](https://nodejs.org/api/worker_threads.html#workerworkerdata):

```ts
import { randomUUID } from 'node:crypto'
import { Worker } from 'node:worker_threads'

const mainId = randomUUID()
const workerId = randomUUID()
const worker = new Worker(new URL('./worker.mjs', import.meta.url), {
  workerData: { mainId, workerId },
})
```

For a child process, fork it with `serialization: 'advanced'` and pass the identities as arguments:

```ts
import { fork } from 'node:child_process'

const childId = randomUUID()
const child = fork(new URL('./child.mjs', import.meta.url), [mainId, childId], {
  serialization: 'advanced',
})
```

The [advanced serialization](https://nodejs.org/api/child_process.html#advanced-serialization) is required. The default JSON serialization turns each frame into a plain object, which neither side can open.

## 3. Create the main thread's channel

The main thread is the [`initiator`](/docs/libraries/network-protocol#api-SessionRole). Use [`/v3`](/docs/libraries/network-protocol/v3) between processes you control, or [`/v4`](/docs/libraries/network-protocol/v4) with a pre-shared key when the other side must prove it holds it:

```ts
import { logger } from '@hyperfrontend/logging'
import { createChannel } from '@hyperfrontend/network-protocol/node/channel'
import { createProtocol } from '@hyperfrontend/network-protocol/node/v3'
import { getProtocolErrorCode } from '@hyperfrontend/network-protocol/security'

const channel = createChannel('main-to-worker', {
  send: (frame) => worker.postMessage(frame, [frame.buffer]),
  receive: (packet) => console.log('main received', packet.data.message),
  protocolProvider: createProtocol(logger),
  session: {
    protocol: 'v3',
    role: 'initiator',
    localId: mainId,
    peerId: workerId,
  },
  onDrop: (drop) => console.warn('dropped', getProtocolErrorCode(drop.cause) ?? drop.reason),
})
```

For a child process, the transport callback is `(frame) => child.send(frame)`.

## 4. Route incoming messages and send the hello

```ts
worker.on('message', (frame) => {
  if (channel.isHello(frame)) channel.acceptHello(frame)
  else channel.receive(frame)
})
worker.postMessage(await channel.hello())
```

[`isHello`](/docs/libraries/network-protocol#api-HelloExchange) tells the other side's hello from a sealed frame, and [`acceptHello`](/docs/libraries/network-protocol#api-HelloExchange) keys the session with the first one. For a child process, listen with `child.on('message', ...)` and post with `child.send(...)`.

## 5. Create the other side's channel

The worker builds the mirror image as the [`responder`](/docs/libraries/network-protocol#api-SessionRole), with the identities swapped. This one answers each message in the same conversation:

```ts
import { parentPort, workerData } from 'node:worker_threads'
import { logger } from '@hyperfrontend/logging'
import { createChannel } from '@hyperfrontend/network-protocol/node/channel'
import { createData, deserializeData } from '@hyperfrontend/network-protocol/node/data'
import { createProtocol } from '@hyperfrontend/network-protocol/node/v3'

const { mainId, workerId } = workerData
const port = parentPort!

const channel = createChannel('main-to-worker', {
  send: (frame) => port.postMessage(frame, [frame.buffer]),
  receive: async (packet) => {
    const { pid, sequence } = packet.data
    const reply = await createData(pid, sequence + 1, { type: 'PONG' })
    channel.send(workerId, mainId, deserializeData(reply))
  },
  protocolProvider: createProtocol(logger),
  session: {
    protocol: 'v3',
    role: 'responder',
    localId: workerId,
    peerId: mainId,
  },
})

port.on('message', (frame) => {
  if (channel.isHello(frame)) channel.acceptHello(frame)
  else channel.receive(frame)
})
port.postMessage(await channel.hello())
```

In a child process, read the identities from `process.argv.slice(2)`, send with `process.send(frame)` and listen with `process.on('message', ...)`.

## 6. Send a message

Wrap the message with [`createData`](/docs/libraries/network-protocol#api-createData), convert it with [`deserializeData`](/docs/libraries/network-protocol#api-deserializeData), and send it from the main thread:

```ts
import { createData, deserializeData } from '@hyperfrontend/network-protocol/node/data'

const envelope = await createData(randomUUID(), 1, { type: 'PING' })
channel.send(mainId, workerId, deserializeData(envelope))
```

The first argument of [`createData`](/docs/libraries/network-protocol#api-createData) names a conversation and the second is the step within it. You can send before the other side's hello arrives: the frame waits in the channel and leaves once the session is keyed.

## Check it worked

Run the main script with `node`. It prints `main received { type: 'PONG' }`.

If nothing arrives and both sides log `Invalid frame ignored` through their logger and [`onDrop`](/docs/libraries/network-protocol#api-ChannelOptions-prop-onDrop), the transport is not delivering a `Uint8Array`. For a child process, check that it was forked with `serialization: 'advanced'`.
