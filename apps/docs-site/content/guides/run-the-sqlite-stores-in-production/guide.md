# How to run the SQLite stores in production

You will run a service that keeps its state in one SQLite file knowing what each call costs its event loop, take backups that hold everything in the file, run two processes on it through a deploy, and keep a schedule's memory and lease in it.

[`@hyperfrontend/server/store/sqlite`](/docs/libraries/server/store/sqlite) keeps a key-value store, an audit log, a JSON document store and a job queue in one file, on [`node:sqlite`](https://nodejs.org/api/sqlite.html), the engine that ships with Node.js 24. A service gets state that survives a restart with nothing to install and no database server to run. The engine is synchronous: every call runs to its end on the thread that serves your requests. That is what makes a take or a compare-and-set indivisible, and it leaves the decisions below to you.

The examples come from a small service that hands out invitation codes: a code is an entry of the key-value store that is taken when it is redeemed, and each redemption is a record in the audit log.

The links marked "example" lead to the statistics service of this project, which runs on these stores.

## 1. Open the stores first and close them last

Call [`openSqliteStores`](/docs/libraries/server/store/sqlite#api-openSqliteStores) at the top of the start function of [`defineService`](/docs/libraries/server#api-defineService). Close the stores when the listener fails to start, and otherwise after it, so that no request in flight meets a closed store:

```ts
// service.ts
import { randomBytes } from 'node:crypto'
import { defineService, health, httpError, jsonResponse, readiness, route, router, startService } from '@hyperfrontend/server'
import { asPort, asText, defineEnvironment, optional, required } from '@hyperfrontend/server/environment'
import { openSqliteStores } from '@hyperfrontend/server/store/sqlite'

const TENANT = 'invites'
const WEEK_MS = 604_800_000
const CODE = /^[A-Za-z0-9_-]{12}$/

const environment = defineEnvironment({
  http: { PORT: optional(asPort(), 8080) },
  data: { STORE_PATH: required(asText()) },
})

export const service = defineService({
  environment,
  async start(values, context) {
    const stores = openSqliteStores({ path: values.data.STORE_PATH, synchronous: 'full' }, { report: context.report })
    const table = router({
      'invites.create': route('POST', '/invites', async () => {
        const code = randomBytes(9).toString('base64url')
        const role = new TextEncoder().encode('reader')
        const lifetime = { ttlMs: WEEK_MS }
        await stores.keyValue.set(TENANT, `invite/${code}`, role, lifetime)
        return jsonResponse(201, { code })
      }),
      'invites.redeem': route('POST', '/invites/:code/redeem', async (request) => {
        const { code } = request.params
        const entry = CODE.test(code) ? await stores.keyValue.take(TENANT, `invite/${code}`) : null
        if (entry === null) throw httpError(404, 'invite-unknown')
        await stores.audit.append(TENANT, { action: 'invite.redeemed', actor: null })
        return jsonResponse(200, { role: new TextDecoder().decode(entry.value) })
      }),
    })

    const handle = await startService(
      {
        port: values.http.PORT,
        steps: [health(), readiness(), table],
      },
      { report: context.report }
    ).catch(async (error: unknown) => {
      await stores.close()
      throw error
    })

    return {
      port: handle.port,
      close: async () => {
        await handle.close()
        await stores.close()
      },
    }
  },
})
```

[(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/apps/statistics/src/statistics.ts#L169-L194)

The [`path`](/docs/libraries/server/store/sqlite#api-SqliteOptions-prop-path) is absolute and its directory exists, on a volume of the machine itself. The open is synchronous, so a file that cannot be opened stops the service ahead of its `started` line. With `STORE_PATH=/var/lib/invites/store.db` and no such directory, the output begins:

```text
fatal cause=start-failed name=Error code=ERR_STORE_SQLITE_OPEN_FAILED
The database file could not be opened: /var/lib/invites/store.db. (SQLite result 14)
```

[`synchronous`](/docs/libraries/server/store/sqlite#api-SqliteOptions-prop-synchronous) is `'full'` here because the file holds entries that are taken once. The [`report`](/docs/libraries/server/store/sqlite#api-SqliteDeps-prop-report) hands the service's log what goes wrong in the two schedules the stores run themselves, a sweep of expired entries and a reaper of jobs whose lease ran out.

While the stores are open the database is three files: `store.db`, `store.db-wal` and `store.db-shm`. Once [`close`](/docs/libraries/server/store/sqlite#api-SqliteStores) has resolved, it is `store.db` alone.

## 2. Count every call as time on the request thread

A store call has run to its end by the time it hands you its promise, so awaiting it gives nothing else a turn. In a run on a development machine, one loop of 20,000 awaited writes held the [event loop](https://nodejs.org/en/learn/asynchronous-work/dont-block-the-event-loop) for 731 milliseconds: no timer fired until the loop was through.

A handler that makes a few calls needs nothing. In work that makes thousands, such as an import or a clean-up, pause on a timer between batches:

```ts
import { setTimeout as pause } from 'node:timers/promises'

for (const [index, key] of keys.entries()) {
  await stores.keyValue.set(TENANT, key, value, { ttlMs: WEEK_MS })
  // a pause every 200 writes lets requests and timers in
  if (index % 200 === 199) await pause(0)
}
```

With the pause, the same 20,000 writes never held the event loop for longer than 22 milliseconds. The stores' own sweep works the same way: it deletes expired entries 500 rows at a time, with a timer of 0 milliseconds between two batches.

## 3. Bound the wait for another process's write

A write that finds the file's write lock held by another process waits for it with the event loop blocked, for at most [`busyTimeoutMs`](/docs/libraries/server/store/sqlite#api-SqliteOptions-prop-busyTimeoutMs): half a second unless you set it. Then it rejects with a [`StoreError`](/docs/libraries/server/store#api-StoreError) whose code is `store-busy`, which a handler that does not catch it answers as 503 with `Retry-After: 1`:

```text
request method=POST route=invites.create status=503 outcome=sent ms=503 failure=store-busy
```

A [`get`](/docs/libraries/server/store#api-KeyValueStore) does not wait: it is answered at once while another process holds the write lock. A `take` removes the entry, so it waits as a write does.

A call of the stores holds the lock for one statement or one short transaction. A wait that runs the whole busy timeout therefore points at something that holds it for longer, such as another program with the file open. Keep the default unless half a second in which the service answers nothing is too long for it, and keep the value at or below 2000 when a schedule keeps its memory or lease in the file, for the reason step 6 gives.

## 4. Keep every process on the file on one machine

Two processes may open one file: the old and the new process of a deploy, or two replicas on one volume. They can open a new file on the same instant. Each sees what the other committed at once, so a code created by one process is redeemed by the other, and a `take` gives an entry to one of them: of two processes that redeem one code at the same moment, one answers 200 and the other 404. [(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/.railway/railway.ts#L338-L343)

A file on a network share is refused when it is opened, with `ERR_STORE_SQLITE_WAL_UNAVAILABLE`. Replicas on more than one machine take an implementation of the same store interfaces over a database they share. What a newer release may change in the file while an older one still runs on it is under [one SQLite file](/docs/libraries/server/architecture#one-sqlite-file).

## 5. Take backups from a schedule

Add the directory and the interval to the `data` group of the environment:

```ts
BACKUP_DIR: required(asText()),
BACKUP_EVERY: optional(asDuration({ minMs: 3_600_000, maxMs: WEEK_MS }), 86_400_000),
```

Start a schedule after the listener with [`startSchedule`](/docs/libraries/server#api-startSchedule), imported from the root entry beside the [`asDuration`](/docs/libraries/server/environment#api-asDuration) of the environment entry. Its turn calls [`backup`](/docs/libraries/server/store/sqlite#api-SqliteStores) with a path nothing is at yet:

```ts
import type { Schedule } from '@hyperfrontend/server'
import { statSync } from 'node:fs'
import { join } from 'node:path'

const backups: Schedule = startSchedule(
  {
    name: 'backup',
    everyMs: values.data.BACKUP_EVERY,
    turn: async ({ annotate }) => {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      const target = join(values.data.BACKUP_DIR, `store-${stamp}.db`)
      await stores.backup(target)
      annotate('bytes', statSync(target).size)
    },
  },
  { report: context.report, signal: context.signal }
)

return {
  port: handle.port,
  close: async () => {
    await backups.close()
    await handle.close()
    await stores.close()
  },
}
```

Close the schedule first, then the listener, then the stores. A service that starts its schedule beside its listener and closes it ahead of the listener: e.g. [apps/statistics/src/statistics.ts#L134-L194](https://github.com/AndrewRedican/hyperfrontend/blob/main/apps/statistics/src/statistics.ts#L134-L194).

A backup is a complete copy of the database as of one moment, in one file: every entry, record, document and job of every tenant, the writes that are still in the [write-ahead log](https://www.sqlite.org/wal.html) included. The blobs of a [`directoryBlobStore`](/docs/libraries/server/store#api-directoryBlobStore) and the logs of a [`fileAuditLog`](/docs/libraries/server/store#api-fileAuditLog) are directories of their own, copied with a file tool.

Four things keep a backup safe:

- **Give it a new file every time.** The target is an absolute path in a directory that exists, at which no file is yet. A path that is taken or relative rejects with `store-argument-invalid`, and a directory that is not there with `store-failed`. The turn fails with that code on its line and the service goes on.
- **Run it when requests are few.** The copy blocks the event loop from start to end. On a development machine a file of 250 MiB took 772 milliseconds, and the `ms` of the turn's line is that time for yours.
- **Never copy the database file in its place.** While the service runs, part of the data is in the `-wal` file beside it. In a run of this example, a service started on a `cp` of `store.db` answered 404 for a code that was created before the copy, and one started on a backup answered 200.
- **Move the backup off the machine.** It holds every tenant, so treat it as you treat the database.

To restore, stop every process on the file, move the database and any `-wal` and `-shm` file beside it away, put a backup at the path, and start the service.

## 6. Give the schedule a deadline, a memory and a lease in the same file

As step 5 leaves it, the schedule takes a backup at every start, and each of two processes on the file takes its own. Add three options, with [`storeMemory`](/docs/libraries/server/store#api-storeMemory) and [`storeLease`](/docs/libraries/server/store#api-storeLease) imported from `@hyperfrontend/server/store`:

```ts
maxTurnMs: 600_000,
memory: storeMemory(stores.keyValue, TENANT),
lease: storeLease(stores.keyValue, TENANT),
```

The [`memory`](/docs/libraries/server#api-ScheduleOptions-prop-memory) is the entry `schedule/backup` of the tenant: the time the last completed turn started. A process that restarts inside the interval takes no backup at its start, and the next one is due one interval after the last one started, whatever restarts fall in between. The first backup therefore sets the hour of those that follow, so start the schedule for the first time at an hour with few requests.

The [`lease`](/docs/libraries/server#api-ScheduleOptions-prop-lease) is the entry `lease/backup`, held while a turn runs. Of two processes on the file, one takes each backup, and when that process stops, the other takes the next. A lease is refused without [`maxTurnMs`](/docs/libraries/server#api-ScheduleOptions-prop-maxTurnMs):

```text
TypeError: Invalid schedule options:
  - "lease" requires "maxTurnMs".
```

A backup is written before its own turn is recorded, so the record in it is that of the backup before. A service restored from one therefore takes a new backup when it starts.

A schedule that is stopped as a turn completes writes its record and releases its lease, and each of those two calls can wait the whole busy timeout, since no timer cuts a synchronous call short. With the write lock held by another process at that moment, the schedule closed in 1 second at a busy timeout of 500, in 4 seconds at 2000, and in more than 8 at 5000. Four seconds is what [closing a schedule](/docs/libraries/server/architecture#closing-a-schedule) budgets for a memory and a lease, which is why step 3 keeps the busy timeout at or below 2000.

## Check it worked

Start the service with `STORE_PATH` and `BACKUP_DIR` set. The first turn runs at once and its line gives the size of the copy:

```text
started port=8080
turn schedule=backup outcome=completed ms=8 failures=0 bytes=61440
```

Create a code, redeem it twice, and stop the service with a terminate signal:

```sh
curl -s -X POST localhost:8080/invites
curl -s -w ' %{http_code}\n' -X POST localhost:8080/invites/<the code>/redeem
curl -s -w ' %{http_code}\n' -X POST localhost:8080/invites/<the code>/redeem
```

```text
{"code":"sK4YCdSUTylG"}
{"role":"reader"} 200
Not Found 404
```

The directory of the database then holds `store.db` and no `-wal` or `-shm` file. Start the service again within the interval: no `turn` line follows `started`, because the memory is in the file.

Prove a backup by running on it. Copy the newest one to an empty directory, start a second copy of the service on another port with `STORE_PATH` at that copy and `BACKUP_DIR` at a directory of its own, and redeem a code that was created before the backup and not redeemed since:

```text
{"role":"reader"} 200
```

In production, two lines are worth an alert. A request line with `failure=store-busy` is a write that waited the whole busy timeout, and so is a failed turn of the stores' own sweep, which reaches the log through the `report` of step 1:

```text
turn schedule=store-sweep outcome=failed ms=503 failures=1 since=1001 failure=store-busy
```

Either one means something held the write lock for longer than the busy timeout. The codes a store rejects with are under [store failures and bounds](/docs/libraries/server/architecture#store-failures-and-bounds).
