# client

A client for a run-state service, so that a pipeline writes a run's state as it goes and a page or a later run reads it back.

It implements [`RunStatus`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/#api-RunStatus) and [`RunRecords`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/#api-RunRecords) over the service's HTTP interface, on the global `fetch`. It imports no Node.js built-in and runs on Node.js and in a browser.

## Usage

### Read a run's state

Reads need no credential. A read of something the service does not hold resolves `null`; where a contract answers no `null`, it is the empty answer: no legs, no planned commit, an empty page, or a project's `unknown` status. Every other failure rejects with a [`ForgeError`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-ForgeError) whose [`kind`](https://www.hyperfrontend.dev/docs/libraries/forge/#api-ForgeError-prop-kind) says whether the service asked to wait, would not answer, or did not answer at all.

```typescript
import { runStateClient } from '@hyperfrontend/forge/runs/client'

const client = runStateClient({
  service: 'https://runs.example.com',
  tenant: 'acme-app',
  host: 'ci',
  audience: 'acme-run-state',
  ciHost: null,
})

const { runs } = await client.runs({ change: '218', limit: 5 })
const newest = runs[0] === undefined ? null : await client.attempt(runs[0].ref)
```

### Follow a run as it goes

Two reads belong to the client alone, beyond the contracts. `queued()` answers the runs the host has queued that have not opened an attempt yet, newest first, so a reader can show a run before its first write. `attemptSince(ref, tag)` reads an attempt only where it changed since the read that answered the tag: it sends the tag as `If-None-Match`, and a 304 answers `{ changed: false }`. Polling with it every five seconds, the age the service lets an answer be kept, costs one small answer per unchanged poll.

```typescript
import { runStateClient } from '@hyperfrontend/forge/runs/client'

const client = runStateClient({
  service: 'https://runs.example.com',
  tenant: 'acme-app',
  host: 'ci',
  audience: 'acme-run-state',
  ciHost: null,
})
const ref = { host: 'ci', run: '8127', attempt: 1 }

let tag: string | null = null
const read = await client.attemptSince(ref, tag)
if (read.changed) {
  tag = read.tag
  // read.state is the attempt as it is now, or null where the service holds none
}
```

### Write it from a CI job

[`write`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/client/#api-RunStateClient-prop-write) is `null` off a CI host, and on one that issues no workload token where no [`serviceKey`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/client/#api-RunStateClientOptions-prop-serviceKey) was given. Each write is queued and resolves at once, so reporting a task never holds the task up. [`settle`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/client/#api-RunStateWriter) waits for every write given, for fifteen minutes unless told otherwise, and answers each one it could not deliver.

```typescript
import type { CiHost } from '@hyperfrontend/forge'
import { runStateClient } from '@hyperfrontend/forge/runs/client'

declare const ciHost: CiHost

const client = runStateClient({
  service: 'https://runs.example.com',
  tenant: 'acme-app',
  host: 'ci',
  audience: 'acme-run-state',
  ciHost,
  notice: (message) => console.warn(message),
})
const ref = {
  host: client.host,
  run: ciHost.run.id,
  attempt: ciHost.run.attempt,
}
const started = {
  id: 'lib-app:test',
  state: 'running',
  startedAt: Date.now(),
} as const

if (client.write !== null) {
  await client.write.tasks(ref, 'linux', [started])
  for (const lost of await client.write.settle()) {
    console.warn(`${lost.write}: ${lost.why} (${lost.detail})`)
  }
}
```

## How the writer treats each answer

| Answer                                               | The writer                                                                                                               |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| 200, 201                                             | Goes on                                                                                                                  |
| 401, 403                                             | Stops writing the run, and says so once                                                                                  |
| 409 `attempt-unknown`, `plan-unknown`, `leg-unknown` | Sends the header, the plan and the report it kept of the leg's start, then the write once more                           |
| Any other refusal                                    | Loses the write, says so once per code, and goes on                                                                      |
| 429, 500 or above, or no answer                      | Sends again after 1, 2 and 3 seconds, then every 10, or as long as a 429 asks. A write that ends nothing has three tries |

A write that carries an end, and the end of an attempt, is never lost to waiting: it is sent until the service answers it or the patience of [`settle`](https://www.hyperfrontend.dev/docs/libraries/forge/runs/client/#api-RunStateWriter) runs out. The writer sends one request at a time for each leg, batches the task reports that wait by the service's size bound, sends a leg's reports only after the attempt's header and plan given before them, and an attempt's end only after everything of the attempt given before it. A workload token is asked for afresh a minute before the last one ends.
