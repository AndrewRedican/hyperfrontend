# store

Storage a service keeps its state in, as six small interfaces: key-value entries, an audit log, blobs, JSON documents, a job queue and lines of text.

Each is implemented in memory, the audit log and blobs also on plain files, and all but blobs in SQLite through [`/store/sqlite`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/). A service is written against an interface, so the same code runs on memory in a spec and on a file in production, or on an implementation of its own.

This entry runs on Node.js only. Every operation returns a promise. Except in the line store, and where a worker leases jobs and hands them back, it takes a tenant first, the name that keeps one customer's data apart from another's. A service with no customers passes one constant, and so does state that is the service's own, such as what the helpers below keep.

```ts
import { memoryKeyValueStore } from '@hyperfrontend/server/store'

const store = memoryKeyValueStore()
const code = new TextEncoder().encode('sealed payload')

await store.set('acme', 'code/41c2', code, { ttlMs: 300_000 })
const entry = await store.take('acme', 'code/41c2') // read and removed in one step
const again = await store.take('acme', 'code/41c2') // null: of two callers, one gets it
```

## Usage

| Interface                                                                                       | Holds                                                        | In memory                                                                                                   | On disk                                                                                                   |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| [`KeyValueStore`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-KeyValueStore) | Bytes under a key, with a lifetime and a compare-and-set     | [`memoryKeyValueStore`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-memoryKeyValueStore) | SQLite                                                                                                    |
| [`AuditLog`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-AuditLog)           | An append-only log per tenant, read newest first             | [`memoryAuditLog`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-memoryAuditLog)           | [`fileAuditLog`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-fileAuditLog), SQLite     |
| [`BlobStore`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-BlobStore)         | Immutable bytes under their SHA-256                          | [`memoryBlobStore`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-memoryBlobStore)         | [`directoryBlobStore`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-directoryBlobStore) |
| [`MetadataStore`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-MetadataStore) | JSON documents written against the version that was read     | [`memoryMetadataStore`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-memoryMetadataStore) | SQLite                                                                                                    |
| [`JobQueue`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-JobQueue)           | Jobs delivered at least once, leased to one worker at a time | [`memoryJobQueue`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-memoryJobQueue)           | SQLite                                                                                                    |
| [`LineStore`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-LineStore)         | Lines of text from many writers, trimmed by age and count    | [`memoryLineStore`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-memoryLineStore)         | SQLite, in a file of its own                                                                              |

The SQLite implementations are one file, and a second for the lines, opened through the [`/store/sqlite`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/) entry, which needs Node.js 24 or later. Everything on this page runs on every Node.js the package supports.

A memory store lives in one process and is bounded: past its bound a write rejects with `store-full`. The memory store of lines alone has no bound but its trim. The file and SQLite ones are for one machine, and none ships for a networked database: a service that needs one implements the interface. The memory and file implementations hold no timer and no handle between two operations, so they have nothing to close; the SQLite stores have one close per file. A file a store creates gets the mode the process's mask allows, so on a host shared with other users the service runs under a restrictive mask, such as 077.

Every audit log is append-only by its interface, which has no update and no delete, and none claims tamper evidence: whoever can write the volume or the database can rewrite a log unseen.

The file log is for a local volume and for a log of up to a few hundred thousand records per tenant. A read with a filter that matches little parses the tenant's whole log on the calling thread, and the first use of a tenant after a start reads its whole file: at that size each takes a second or more, and no other request is served meanwhile. A log that its users search belongs in SQLite, where a filter by action, target or actor is answered from an index.

A worker leases the jobs that are due, whatever their tenant, and ends each with a completion or a retry. A job is delivered at least once, so a handler is idempotent:

```ts
import { memoryJobQueue } from '@hyperfrontend/server/store'

declare function deliver(payload: unknown): Promise<void>

const jobs = memoryJobQueue()
await jobs.enqueue('acme', 'webhooks', { hook: 'deploy' })

const [job] = await jobs.lease('webhooks', { leaseMs: 30_000 })
if (job !== undefined) {
  const done = await deliver(job.payload).then(
    () => jobs.complete(job),
    () => jobs.retry(job)
  )
  console.log(done)
}
```

## Lines

The line store keeps what services log, such as the lines the [`/lines`](https://www.hyperfrontend.dev/docs/libraries/server/lines/) entry ships, and answers one question across all of them. It is asked by time, by writer and by text, and it forgets:

```ts
import { memoryLineStore } from '@hyperfrontend/server/store'

const lines = memoryLineStore()
const now = Date.now()
const line = 'request method=GET route=runs status=502 outcome=sent ms=31'
await lines.append('gateway', [{ at: now, line }])

// the newest 200 of the last hour, oldest first
const failed = await lines.query({
  since: now - 3_600_000,
  contains: 'status=5',
  limit: 200,
})

const removed = await lines.trim({
  olderThan: now - 604_800_000,
  most: 400_000,
  share: 80_000,
})
```

A trim removes every line past the age. Then, only if more lines than the count are left, it takes each writer's oldest lines down to its share, so a writer that floods the store loses its own history and no other writer's. Make the share the count divided by the number of writers: writers all within their share lose nothing, even above the count. Both numbers count lines and not bytes, so size the disk for that many of your longest lines.

A line is kept as it is given, half a character that stands alone excepted, which becomes U+FFFD. One given twice is kept twice. Nothing trims by itself: call it from a schedule.

## Failures

Every rejection of a store is a [`StoreError`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-StoreError), which is also an [`HttpError`](https://www.hyperfrontend.dev/docs/libraries/server/#api-HttpError): a handler that does not catch it answers 500, 503 or 507. [`isStoreError`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-isStoreError) recognises one, [`storeError`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-storeError) builds one for an implementation of your own, and the list of codes may grow in a minor release.

| Code                     | Status | Rejected when                                                                                |
| ------------------------ | ------ | -------------------------------------------------------------------------------------------- |
| `store-argument-invalid` | 500    | An argument is outside its rule, or a combination is refused                                 |
| `store-cursor-invalid`   | 500    | A cursor is not one this store gave for this kind of read                                    |
| `store-value-too-large`  | 500    | A value, a document, a payload or a blob is over a bound                                     |
| `store-value-invalid`    | 500    | What is stored cannot be read back as what was asked for, such as a document a guard refuses |
| `store-digest-mismatch`  | 500    | The bytes given to a blob store do not have the digest given                                 |
| `store-busy`             | 503    | The store is held by other writers and did not come free; `Retry-After: 1`                   |
| `store-unavailable`      | 503    | The store could not be reached. Only a store of your own rejects with it; `Retry-After: 1`   |
| `store-closed`           | 503    | The store was closed                                                                         |
| `store-full`             | 507    | The volume is full, or a memory store is at its bound                                        |
| `store-corrupt`          | 500    | What is on disk is not what the store wrote                                                  |
| `store-failed`           | 500    | Any other failure of the file system                                                         |

A cursor or a digest that came from a request is the service's to catch: uncaught, it answers 500. An argument outside its rule rejects with `store-argument-invalid` before anything is read or written, and so does an options or a query object with a member its operation does not know: a write given `{ ttl: 300_000 }` in place of `{ ttlMs: 300_000 }` is refused, where it would have written an entry that never expires.

A store error that escapes a handler shows on the request's log line as its status and code. It produces no failure event, because a thrown [`HttpError`](https://www.hyperfrontend.dev/docs/libraries/server/#api-HttpError) counts as a deliberate answer. **So a corrupt file shows up only as 500s on request lines.** A store error that fails a scheduled turn becomes the turn's failure annotation, and one that fails the start function is printed by the runner.

An audit append that rejects after its line was written has still written it, so retrying it writes the record twice.

### Arguments

The message of a refused argument never includes the value.

| Argument                         | Rule                                                                                                                                    |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| A tenant                         | 1 to 128 characters from `!` to `~`, the wide range an identity provider may issue                                                      |
| A key, the id of a document      | 1 to 256 characters of `A-Z a-z 0-9 . _ : / @ + = ~ -`, compared exactly                                                                |
| A collection, a queue            | A lower-case letter, then up to 62 of `a-z 0-9 -`                                                                                       |
| A digest                         | The SHA-256 of the bytes, as 64 lower-case hexadecimal characters                                                                       |
| A prefix                         | Up to 256 characters of the key alphabet, or up to 64 hexadecimal characters for digests                                                |
| A lifetime or a delay            | At most ten years                                                                                                                       |
| A document, the payload of a job | Anything whose JSON text fits the store's bound; it reads back as that text parsed, so `undefined` members are gone and `NaN` is `null` |
| The writer of a line             | A letter or a digit, then up to 63 of `A-Z a-z 0-9 . _ : -`                                                                             |

A factory or a helper checks what it is built with before it returns, and throws one `TypeError` that names every problem on a line of its own. A member of an options object that is no option is one of those problems, so a mistyped option is never left at its default without a word.

## Rate limit

A step that admits a number of requests per period from one subject, with bursts. The subject is whoever the service says a request is counted against, such as a client address or a caller. A refused request answers 429 `rate-limited` with `Retry-After`, and its log line carries `limit=<name>`. A store that cannot be reached refuses with 503 `rate-limit-unavailable` unless the limit was built to let requests through; a request let through is annotated `limit-skipped=<name>`. A store that is full refuses with 503 either way, so a client that fills it cannot switch the limit off.

```ts
import { health, startService } from '@hyperfrontend/server'
import { memoryKeyValueStore, rateLimit } from '@hyperfrontend/server/store'

const perAddress = rateLimit({
  name: 'anonymous',
  store: memoryKeyValueStore(), // a store of its own, never the one identity uses
  limit: 600,
  perMs: 60_000,
  burst: 20,
  subject: (_request, { client }) => {
    const key = client.address === '' ? 'unknown' : client.address
    return { tenant: 'my-service', key }
  },
})

const service = await startService({ port: 8080, steps: [health(), perAddress] })
```

Put [`health`](https://www.hyperfrontend.dev/docs/libraries/server/#api-health) and [`readiness`](https://www.hyperfrontend.dev/docs/libraries/server/#api-readiness) ahead of it, as above: behind it a store outage fails the liveness probe.

- **A limit is per store, not per service.** Two processes that each hold a memory store each admit the limit. Replicas that share a store share the limit. A bucket's time never moves back: a replica whose clock is behind refills nothing until its clock passes the stored time, and the difference between two clocks is counted as time passed at most once.
- **A limit's store holds more entries than the distinct subjects expected while one bucket fills.** Every subject keeps an entry for that long and a full store refuses each new subject with 503, so a subject a client can mint, such as a username it types or a key it guesses, goes behind a coarser limit first, such as one by address.
- **A limit by address gets a key-value store of its own, never the one identity uses.** A flood of addresses that fills a shared store refuses every sign-in with 503.

## Schedules on a key-value store

A schedule started with [`startSchedule`](https://www.hyperfrontend.dev/docs/libraries/server/#api-startSchedule) can keep a record of its last completed turn, so that its interval survives a restart, and a lease of its own, so that a turn runs in one of several replicas. [`storeMemory`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-storeMemory) and [`storeLease`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-storeLease) build the two on a key-value store the replicas share:

```ts
import type { KeyValueStore } from '@hyperfrontend/server/store'
import { startSchedule } from '@hyperfrontend/server'
import { storeLease, storeMemory } from '@hyperfrontend/server/store'

declare const store: KeyValueStore // one every replica opens, such as the SQLite one
declare function backUp(signal: AbortSignal): Promise<void>

export const schedule = startSchedule({
  name: 'backup',
  everyMs: 3_600_000,
  maxTurnMs: 600_000,
  memory: storeMemory(store, 'my-service'),
  lease: storeLease(store, 'my-service'),
  turn: ({ signal }) => backUp(signal),
})
```

A memory store is one process's and forgets at a restart, so replicas need a store they all open. A lease names its holder by a random id, and a holder a service gives instead must differ in every replica: two replicas under one holder, such as a host name their containers share, both hold the lease.

## Identity on a key-value store

By itself the identity entry keeps nothing between requests. Handed a store, it can revoke a session and accept a forwarded caller only once. What it takes is a key-value store bound to one tenant, the service's own constant, which [`tenantTextStore`](https://www.hyperfrontend.dev/docs/libraries/server/store/#api-tenantTextStore) builds:

```ts
import type { KeyRing } from '@hyperfrontend/server/identity'
import type { KeyValueStore } from '@hyperfrontend/server/store'
import { createSessions } from '@hyperfrontend/server/identity'
import { tenantTextStore } from '@hyperfrontend/server/store'

declare const keys: KeyRing
declare const store: KeyValueStore

export const sessions = createSessions({ keys, store: tenantTextStore(store, 'my-service') })
```

Size that store for identity alone. A revocation lives thirty days and a forwarded caller's single-use mark about a hundred seconds, so a memory store at its default bound fills at a few thousand revocations a day, or about a thousand forwarded requests a second.

On the SQLite store the default, `synchronous: 'normal'`, can lose the last commits to a power loss, so a single-use mark or a revocation written just before one can come back. A store that holds them is opened with [`synchronous: 'full'`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/#api-SqliteOptions-prop-synchronous), which flushes at every commit and costs one flush per write.
