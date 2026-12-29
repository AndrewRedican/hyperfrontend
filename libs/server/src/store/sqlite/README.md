# sqlite

Keep the key-value store, the audit log, the JSON document store and the job queue in one SQLite file, so a service's state survives a restart.

The four share a backup and one close. Blobs stay in the directory store of the [`/store`](https://www.hyperfrontend.dev/docs/libraries/server/store/) entry. It is for one machine: every call blocks the event loop while it runs.

The store of lines has a file and an opener of its own, [below](#lines).

This entry needs Node.js 24 or later, where the engine `node:sqlite` ships with the runtime. On an earlier version the entry still loads, and opening the stores throws one readable sentence. The store entry and the root entry never import it, so they run on every Node.js the package supports.

```ts
import { openSqliteStores } from '@hyperfrontend/server/store/sqlite'

const stores = openSqliteStores({ path: '/var/lib/app/store.db' })
const code = new TextEncoder().encode('sealed payload')

await stores.keyValue.set('acme', 'code/41c2', code, { ttlMs: 300_000 })
const entry = await stores.keyValue.take('acme', 'code/41c2') // of two processes on the file, one gets it
await stores.audit.append('acme', { action: 'handoff.redeemed', actor: null })
await stores.close()
```

## Usage

[`openSqliteStores`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/#api-openSqliteStores) is synchronous, so a start function can call it and fail readably ahead of the started line. It brings the file's schema up to date and starts two maintenance schedules: a sweep that removes expired key-value entries and a reaper that returns jobs whose lease ran out. A service closes its schedules, then its listener, and its stores last, so that no request in flight meets a closed store.

The four stores pass the same conformance cases as the memory built-ins of the store entry, so code written against an interface runs on either. Where they differ, no interface can see it:

- Entries, documents, records and jobs survive a restart, with their expiries, versions, ids, leases and deliveries.
- Nothing bounds the number of entries, documents, records or jobs but the volume. Past it a write rejects with `store-full`.

Only the path is required: [`SqliteOptions`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/#api-SqliteOptions) has every other option with its default and its bounds. A database in memory is refused: the memory built-ins are what a spec without a disk uses.

## What opening fails with

Each failure is an error with an upper-case code and a sentence written to be read:

```text
ERR_STORE_SQLITE_UNAVAILABLE      the runtime is older than Node.js 24, or has no engine
ERR_STORE_SQLITE_FOREIGN_FILE     the file is a database another application created
ERR_STORE_SQLITE_WAL_UNAVAILABLE  the volume has no write-ahead logging, as a network share
ERR_STORE_SQLITE_SCHEMA_NEWER     a newer release changed the file beyond what this one reads
ERR_STORE_SQLITE_OPEN_FAILED      anything else, with the result code of the engine
```

## The event loop is blocked while a statement runs

The engine is synchronous: every operation runs to its end on the calling thread before its promise exists. That is what makes a take or a compare-and-set indivisible, and it has a cost.

The busy timeout is time the event loop is blocked. A write that meets another process's write lock waits for it, for at most [`busyTimeoutMs`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/#api-SqliteOptions-prop-busyTimeoutMs), and no request is served meanwhile. Then it rejects with `store-busy`, which answers 503. The default is half a second, and every write of the stores is a handful of statements. Raise it only knowing the cost.

## Two processes, one machine

Two processes on one machine may open one file, as at a deploy or as two replicas on one volume, and a take, a write from absent, a document's version and a job's lease are exclusive across them.

A file on a network share is refused at open, and two machines never share a file. Expiry follows each process's wall clock, which on one machine is one clock.

## Upgrades and rollbacks

The file records its schema number and the oldest schema number a release must understand to use it. Opening runs any new migration in one transaction, so two processes opening a new file together run each script once.

- **A migration only adds** a table, an index, or a column that may be null. So the previous release keeps working on the new schema, beside the new process and after a rollback.
- **Removing or renaming takes two releases.** The first stops using the thing. The second drops it and raises the oldest readable schema to its own number. Every older release then refuses to open the file, and rolling back past it needs the backup taken before the deploy.
- **A migration holds the write lock while it runs**, so deploy a slow one on a production file with the old process stopped.

## Durability

Under the default, `synchronous: 'normal'`, the last transactions can be lost to a power loss, never to a crash of the process. **A store that holds single-use entries or revocations runs with `synchronous: 'full'`**, which flushes at every commit: otherwise a take, a revocation marker or a single-use mark committed just before a power loss can come back. The price is one flush of the volume at every write.

## Lines

[`openSqliteLineStore`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/#api-openSqliteLineStore) keeps the lines of many writers in a second file, away from the four stores: lines come by the tens of thousands and are forgotten, so they share neither a write lock nor a backup with records that are kept. Neither opener accepts the other's file.

```ts
import { openSqliteLineStore } from '@hyperfrontend/server/store/sqlite'

const lines = openSqliteLineStore({ path: '/var/lib/logs/lines.db' })
await lines.append('gateway', [{ at: Date.now(), line: 'started port=8080' }])
await lines.trim({
  olderThan: Date.now() - 604_800_000,
  most: 400_000,
  share: 80_000,
})
await lines.close()
```

Everything above holds for it, but it runs no schedule: the service calls the trim. A trim deletes 500 lines at a time and lets requests through between two batches. The file does not shrink, its freed pages are used again. A query by time or by writer reads an index; one that looks for text reads every line of its window until it has found as many as it may answer, so give it a window.

## Backup

[`backup`](https://www.hyperfrontend.dev/docs/libraries/server/store/sqlite/#api-SqliteStores) writes a complete, compacted copy of the database, consistent as of one moment, to a new file. It holds every tenant, which is every customer whose data the stores keep apart, so it is an operator's operation. Blobs and audit files are not in it: those directories are copied by a file tool. It blocks the event loop for as long as the copy takes, so call it from a scheduled turn at a quiet hour.

The database and a backup get the mode the process's mask allows, so on a host shared with other users the service runs under a restrictive mask, such as 077.
