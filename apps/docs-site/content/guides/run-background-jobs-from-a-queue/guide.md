# How to run background jobs from a queue

You will answer a request at once and do its slow part afterwards: the work goes into a queue that survives a restart, a worker beside your service takes it from there, and a job that fails is tried again later.

The example is a shop that emails a receipt for every order. The customer should not wait for the mail provider, and no receipt may go missing because the provider was down for a minute. The queue is the [`JobQueue`](/docs/libraries/server/store#api-JobQueue) of [`@hyperfrontend/server`](/docs/libraries/server), kept in a SQLite file, so there is no broker to run.

Use a queue when each piece of work comes from a request or an event. For work that comes from the clock, [run scheduled work beside the service](/docs/guides/run-scheduled-work-beside-a-service) instead.

## 1. Write the work so that doing it twice is harmless

A queue hands every job out at least once. If a worker dies after the mail went out and before it said so, the job comes back. So make the work safe to repeat. Here an idempotency key, the same for every attempt of one order, lets the mail provider recognise a receipt it already sent:

```ts
// receipts.ts
import { httpError } from '@hyperfrontend/server'

export interface Receipt {
  readonly order: string
  readonly email: string
}

export async function sendReceipt(url: string, receipt: Receipt, signal: AbortSignal) {
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': `receipt-${receipt.order}`,
    },
    body: JSON.stringify(receipt),
    signal,
  })
  if (!response.ok) throw httpError(502, 'mail-refused')
}
```

Work that writes to your own database is safe to repeat when it writes under a fixed id instead of adding a new row each time.

## 2. Write the worker

The worker takes one job, does it, and says how it went: [`complete`](/docs/libraries/server/store#api-JobQueue) removes the job, [`retry`](/docs/libraries/server/store#api-JobQueue) puts it back for later. It goes on until the queue is empty or the service is stopping:

```ts
// worker.ts
import type { TurnContext } from '@hyperfrontend/server'
import type { JobQueue } from '@hyperfrontend/server/store'
import type { Receipt } from './receipts.js'
import { sendReceipt } from './receipts.js'

const LEASE_MS = 60_000
const JOB_MS = 20_000

export function receiptWorker(jobs: JobQueue, mailUrl: string) {
  return async ({ signal, annotate }: TurnContext): Promise<void> => {
    const count = { sent: 0, retrying: 0, dead: 0, lost: 0 }
    while (!signal.aborted) {
      const [job] = await jobs.lease('receipts', { leaseMs: LEASE_MS })
      if (job === undefined) return

      const deadline = AbortSignal.any([signal, AbortSignal.timeout(JOB_MS)])
      try {
        await sendReceipt(mailUrl, job.payload as unknown as Receipt, deadline)
      } catch {
        // stopped by a restart: the lease runs out and the job is handed out again
        if (signal.aborted) return
        const outcome = await jobs.retry(job)
        annotate(outcome, ++count[outcome])
        if (outcome === 'dead') annotate('last-dead', job.id)
        continue
      }
      await jobs.complete(job)
      annotate('sent', ++count.sent)
    }
  }
}
```

- **The lease** is how long the job is yours. If the worker disappears, the job is handed out again once the lease ends. Keep it well above the longest a job may take, here 60 seconds against 20.
- **One job at a time** means a crash delays one job, not a batch.
- **`retry` answers** `'retrying'`, or `'dead'` once the attempts are used up, or `'lost'` when the lease had already passed to another worker.

[`annotate`](/docs/libraries/server#api-TurnContext) puts the counts into the log line, so the log says how many receipts went out.

## 3. Put the queue and the worker into the service

The route adds a job and answers 202, "accepted". [`startSchedule`](/docs/libraries/server#api-startSchedule) runs the worker every second, never twice at once:

```ts
// service.ts
import { resolve } from 'node:path'
import { defineService, health, jsonResponse, route, router, startSchedule, startService } from '@hyperfrontend/server'
import { asPort, asText, asUrl, defineEnvironment, optional, required } from '@hyperfrontend/server/environment'
import { openSqliteStores } from '@hyperfrontend/server/store/sqlite'
import { receiptWorker } from './worker.js'

// Keeps one customer's jobs apart from another's. With no customers, one name does.
const TENANT = 'shop'

export const service = defineService({
  environment: defineEnvironment({
    http: { PORT: optional(asPort(), 8080) },
    data: { STORE_PATH: optional(asText(), 'shop.sqlite') },
    mail: { MAIL_URL: required(asUrl()) },
  }),
  async start(values, context) {
    const path = resolve(values.data.STORE_PATH)
    const stores = openSqliteStores({ path }, { report: context.report })

    const placeOrder = route('POST', '/orders', async (request) => {
      const sent = await request.body.json(4_096)
      const { order, email } = (sent ?? {}) as Record<string, unknown>
      if (typeof order !== 'string' || typeof email !== 'string') {
        return jsonResponse(422, { problem: 'order and email must be strings' })
      }
      const receipt = { order, email }
      const job = await stores.jobs.enqueue(TENANT, 'receipts', receipt)
      return jsonResponse(202, { order, job })
    })

    const steps = [health(), router({ placeOrder })]
    const handle = await startService({ port: values.http.PORT, steps }, { report: context.report })

    const worker = startSchedule(
      {
        name: 'receipts',
        everyMs: 1_000,
        turn: receiptWorker(stores.jobs, values.mail.MAIL_URL),
      },
      {
        signal: context.signal,
        report: (event) => {
          const done = event.type === 'turn' && event.outcome === 'completed'
          const idle = done && Object.keys(event.annotations).length === 0
          if (!idle) context.report(event)
        },
      }
    )

    return {
      port: handle.port,
      async close() {
        await worker.close()
        await handle.close()
        await stores.close()
      },
    }
  },
})
```

```ts
// main.ts
import { runService } from '@hyperfrontend/server'
import { service } from './service.js'

void runService(service)
```

The `report` function leaves out the turns that found nothing to do, so an idle worker does not fill the log. On a stop, the worker closes first, then the listener, and the stores last, because the other two use them.

Put in the job only what the worker needs to find the rest, such as an id. A job is for a small piece of JSON, not for a file.

## 4. Decide how long to keep trying

A job gets five attempts within about 15 seconds unless you say otherwise. That covers a hiccup. To outlast an outage, give the job a [`retry`](/docs/libraries/server#api-RetryPolicy) policy when you add it:

```ts
const retry = { attempts: 10, baseMs: 30_000, capMs: 3_600_000 }
const job = await stores.jobs.enqueue(TENANT, 'receipts', receipt, { retry })
```

The first wait is now up to 30 seconds, each one after it up to twice as long, and none longer than an hour: up to about three hours in all. To run a job later from the start, such as a reminder for tomorrow, pass `delayMs` beside it.

A job whose last attempt fails is dead and is not handed out again. The log shows `dead=1` and the job's id. Alert on that word: it is the one case that needs a person.

## 5. Add a second worker when one falls behind

Start the same service again on the same machine with the same `STORE_PATH`. Both processes take from one queue, and a job is leased to one of them at a time.

## Check it worked

Run a stand-in for the mail provider that refuses its first call:

```js
// mail.mjs
import { createServer } from 'node:http'

let calls = 0
createServer((request, response) => {
  const status = ++calls === 1 ? 500 : 202
  console.log(request.headers['idempotency-key'], status)
  response.writeHead(status).end()
}).listen(9025)
```

Start it with `node mail.mjs`, start the service beside it, and place an order:

```bash
MAIL_URL=http://localhost:9025/send node main.js
```

```bash
curl -s -w ' %{http_code}\n' -H 'content-type: application/json' \
  -d '{"order":"1001","email":"ada@example.com"}' localhost:8080/orders
```

The answer is immediate, and the log shows the receipt failing once and then going out:

```text
request method=POST route=placeOrder status=202 outcome=sent ms=7
turn schedule=receipts outcome=completed ms=29 failures=0 since=1002 retrying=1
turn schedule=receipts outcome=completed ms=4 failures=0 since=1029 sent=1
```

The mail stand-in printed the same key both times:

```text
receipt-1001 500
receipt-1001 202
```

Now place an order, stop the service right away, and start it again. The receipt goes out after the restart.
