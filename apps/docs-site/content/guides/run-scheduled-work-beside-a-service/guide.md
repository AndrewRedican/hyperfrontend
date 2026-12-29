# How to run scheduled work beside a service

You will run a piece of background work on an interval inside a service's own process: one run at a time, stopped cleanly when the service stops, one log line per run, and the service reporting not ready until the work has run once. Then, if the service runs as more than one process, you will keep the work to one of them and remember across restarts when it last ran.

[`startSchedule`](/docs/libraries/server#api-startSchedule) from [`@hyperfrontend/server`](/docs/libraries/server) runs one function, called a turn, on an interval beside the listener. It does not need a cron daemon, a separate worker process or a timer you manage yourself, and it fits the service's stop: the runner ends the schedule, lets the turn in flight unwind, and only then closes the listener.

The examples come from a small service that refreshes a table of currency rates from an upstream API every fifteen minutes and serves the latest table at `/rates`. Put your own work in the turn.

The links marked "example" lead to the statistics service of this project, which collects from npm on schedules beside its listener.

## 1. Write the turn so that a signal can stop it

A turn receives a [`TurnContext`](/docs/libraries/server#api-TurnContext). Hand its [`signal`](/docs/libraries/server#api-TurnContext-prop-signal) to everything the turn waits on: the schedule aborts it when the service stops, when the turn runs past its deadline, and when a lease is lost. A turn is never stopped by force, so one that ignores the signal keeps the service from stopping until its deadline. [(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/apps/statistics/src/schedules.ts#L102-L114)

```ts
// rates.ts
import { httpError } from '@hyperfrontend/server'
import { sleep } from '@hyperfrontend/time-utils'

export interface Rates {
  readonly base: string
  readonly rates: Readonly<Record<string, number>>
}

export async function fetchRates(url: string, currencies: readonly string[], signal: AbortSignal): Promise<Rates> {
  const rates: Record<string, number> = {}
  for (const currency of currencies) {
    const response = await fetch(`${url}/${currency}`, { signal })
    if (!response.ok) throw httpError(502, 'rates-upstream')
    rates[currency] = ((await response.json()) as { rate: number }).rate
    // a pause between requests that the signal cuts short
    if (!(await sleep(250, signal))) break
  }
  signal.throwIfAborted()
  return { base: 'EUR', rates }
}
```

[`fetch`](https://developer.mozilla.org/en-US/docs/Web/API/Window/fetch) takes the signal directly. A pause goes through [`sleep`](/docs/libraries/utils/time#api-sleep) from [`@hyperfrontend/time-utils`](/docs/libraries/utils/time), which resolves `false` as soon as the signal aborts instead of holding the turn for the rest of the wait. A turn fails by throwing. Throw an [`httpError`](/docs/libraries/server#api-httpError) with a code of your own, and that code is what the turn's log line shows, never the error's message.

## 2. Read the interval from the environment

Declare the interval with [`asDuration`](/docs/libraries/server/environment#api-asDuration), bounded so that a typo cannot make the work run every millisecond, and any list the work needs with [`asList`](/docs/libraries/server/environment#api-asList):

```ts
// service.ts
import type { Schedule } from '@hyperfrontend/server'
import type { Rates } from './rates.js'
import { defineService, health, jsonResponse, readiness, route, router, startSchedule, startService } from '@hyperfrontend/server'
import { asDuration, asList, asPort, asText, asUrl, defineEnvironment, optional, required } from '@hyperfrontend/server/environment'
import { fetchRates } from './rates.js'

const environment = defineEnvironment({
  http: { PORT: optional(asPort(), 8080) },
  rates: {
    RATES_URL: required(asUrl()),
    RATES_CURRENCIES: required(asList(asText())),
    RATES_EVERY: optional(asDuration({ minMs: 60_000, maxMs: 86_400_000 }), 900_000),
  },
})
```

[(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/apps/statistics/src/environment.ts#L127-L133)

`RATES_EVERY` is then written as `15m` or `1h`, and `RATES_CURRENCIES` as `USD, GBP, JPY`. A value outside the bounds stops the service before it starts, with every problem listed:

```text
fatal cause=environment
  - RATES_CURRENCIES (rates) is malformed; expected a comma-separated list, each entry non-empty text.
  - RATES_EVERY (rates) is malformed; expected a duration from 1m to 24h such as 250ms, 30s, 5m or 1h.
```

## 3. Start the listener with a readiness check that reads the schedule

In the start function of [`defineService`](/docs/libraries/server#api-defineService), start the listener first, so that the platform's liveness probe is answered while the first turn runs. Give [`readiness`](/docs/libraries/server#api-readiness) a check that reads the schedule's [`completed`](/docs/libraries/server#api-Schedule):

```ts
export const service = defineService({
  environment,
  async start(values, context) {
    let latest: Rates | null = null
    let refreshing: Schedule | null = null

    const handle = await startService(
      {
        port: values.http.PORT,
        steps: [
          health(),
          readiness({ checks: { rates: () => refreshing !== null && refreshing.completed() } }),
          router({
            rates: route('GET', '/rates', () => jsonResponse(200, latest)),
          }),
        ],
      },
      { report: context.report }
    )
    // the schedule of step 4 and the close of step 5
  },
})
```

`completed()` turns `true` with the first turn that completes and stays `true`, so the service is taken into rotation once there are rates to serve and stays there when a later turn fails.

## 4. Start the schedule

Call [`startSchedule`](/docs/libraries/server#api-startSchedule) with a name, the interval and the turn, and hand it the runner's [`report`](/docs/libraries/server#api-RunContext-prop-report) and [`signal`](/docs/libraries/server#api-RunContext-prop-signal):

```ts
refreshing = startSchedule(
  {
    name: 'refresh-rates',
    everyMs: values.rates.RATES_EVERY,
    maxTurnMs: 60_000,
    turn: async ({ signal, annotate }) => {
      const { RATES_URL, RATES_CURRENCIES } = values.rates
      latest = await fetchRates(RATES_URL, RATES_CURRENCIES, signal)
      annotate('currencies', Object.keys(latest.rates).length)
    },
  },
  { report: context.report, signal: context.signal }
)
```

[(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/apps/statistics/src/schedules.ts#L213-L229)

The first turn starts at once and the next one interval after the last one ends, so a slow turn never piles up behind itself. [`maxTurnMs`](/docs/libraries/server#api-ScheduleOptions-prop-maxTurnMs) is the turn's deadline: past it the signal aborts and the turn is logged as `timed-out`. [`annotate`](/docs/libraries/server#api-TurnContext) adds a field to the turn's log line; use it for counts and outcomes, never for data you would not want in a log.

## 5. Close the schedule before the listener

Return a close function that ends the schedule first and the listener after it:

```ts
const schedule = refreshing
return {
  port: handle.port,
  close: async () => {
    await schedule.close()
    await handle.close()
  },
}
```

[(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/apps/statistics/src/statistics.ts#L186-L194)

[`close`](/docs/libraries/server#api-Schedule) cuts the wait between turns, aborts the turn in flight and resolves once that turn has unwound. The whole stop has to fit under the service's [`stopTimeoutMs`](/docs/libraries/server#api-ServiceDefinition-prop-stopTimeoutMs), 15 seconds by default, together with the listener's grace of 10 seconds, so a turn has about 5 seconds to unwind after its signal aborts. Raise `stopTimeoutMs` if yours needs longer; [closing a schedule](/docs/libraries/server/architecture#closing-a-schedule) has the full budget.

## 6. Retry a failed turn sooner, if waiting a whole interval is too long

A turn that fails is run again one interval later. To try again sooner, add a [`retry`](/docs/libraries/server#api-ScheduleOptions-prop-retry) policy:

```ts
retry: { attempts: 3, baseMs: 10_000 },
```

A failed turn is then run again within 10 seconds and, if that fails too, within 20; the waits are shortened at random so that replicas do not retry in step. After the third failure the schedule waits for the interval. A turn that was stopped is never retried.

## 7. Keep the work to one replica and remember when it ran

Skip this step if the service runs as one process and running the work once more after a restart does no harm.

Otherwise give the schedule a [`memory`](/docs/libraries/server#api-ScheduleOptions-prop-memory), which records when the last turn completed so that a restart waits out the rest of the interval, and a [`lease`](/docs/libraries/server#api-ScheduleOptions-prop-lease), which lets only the process that holds it run a turn. [`storeMemory`](/docs/libraries/server/store#api-storeMemory) and [`storeLease`](/docs/libraries/server/store#api-storeLease) build both on a [`KeyValueStore`](/docs/libraries/server/store#api-KeyValueStore) that every replica opens. For replicas on one machine, that is the SQLite store of [`openSqliteStores`](/docs/libraries/server/store/sqlite#api-openSqliteStores), on Node.js 24 or later; for replicas on several machines, an implementation of the interface over a database they share.

Open the store at the top of the start function. Add `data: { STORE_PATH: required(asText()) }` to the environment, import `openSqliteStores` from `@hyperfrontend/server/store/sqlite`, and close the stores when the listener fails to start:

```ts
const stores = openSqliteStores({ path: values.data.STORE_PATH })
let refreshing: Schedule | null = null

const handle = await startService(/* the options of step 3 */).catch(async (error: unknown) => {
  await stores.close()
  throw error
})
```

Give the schedule of step 4 its memory and its lease, imported from `@hyperfrontend/server/store`, and have the turn write its result into the same store. With a memory, `completed()` is `true` in a process that read the record of a turn another process ran, and that process holds nothing in its own variables:

```ts
refreshing = startSchedule(
  {
    name: 'refresh-rates',
    everyMs: values.rates.RATES_EVERY,
    maxTurnMs: 60_000,
    memory: storeMemory(stores.keyValue, 'rates'),
    lease: storeLease(stores.keyValue, 'rates'),
    turn: async ({ signal, annotate }) => {
      const { RATES_URL, RATES_CURRENCIES } = values.rates
      const rates = await fetchRates(RATES_URL, RATES_CURRENCIES, signal)
      const bytes = new TextEncoder().encode(JSON.stringify(rates))
      await stores.keyValue.set('rates', 'latest', bytes)
      annotate('currencies', Object.keys(rates.rates).length)
    },
  },
  { report: context.report, signal: context.signal }
)
```

Read the result from the store in the router of step 3:

```ts
router({
  rates: route('GET', '/rates', async () => {
    const entry = await stores.keyValue.get('rates', 'latest')
    if (entry === null) throw httpError(503, 'rates-not-collected')
    const text = new TextDecoder().decode(entry.value)
    return jsonResponse(200, JSON.parse(text))
  }),
})
```

Close the stores last, after the listener:

```ts
const schedule = refreshing
return {
  port: handle.port,
  close: async () => {
    await schedule.close()
    await handle.close()
    await stores.close()
  },
}
```

A lease requires `maxTurnMs`, so that a turn that hangs cannot hold every replica out. A replica that did not run the first turn becomes ready once it reads the record, within the lease time of 30 seconds. The lease keeps turns apart in the ordinary case and is not a guarantee: a process paused for longer than the lease time can overlap the next turn, so work that must never run twice belongs on a [`JobQueue`](/docs/libraries/server/store#api-JobQueue), which [a guide of its own](/docs/guides/run-background-jobs-from-a-queue) sets up.

## Check it worked

Start the service and ask for its readiness while the first turn runs, then again once it has completed:

```sh
curl -s -w ' %{http_code}\n' localhost:8080/readyz
curl -s -w ' %{http_code}\n' localhost:8080/readyz
curl -s -w ' %{http_code}\n' localhost:8080/rates
```

```text
{"ready":false,"checks":{"rates":false}} 503
{"ready":true,"checks":{"rates":true}} 200
{"base":"EUR","rates":{"USD":1.1,"GBP":1.1,"JPY":1.1}} 200
```

Every turn writes one line to the service's output, with the schedule's name, its outcome, how long it took and what it annotated. Stop the service with a terminate signal:

```text
started port=8080
request method=GET path=/readyz status=503 outcome=sent ms=4
turn schedule=refresh-rates outcome=completed ms=932 failures=0 currencies=3
request method=GET path=/readyz status=200 outcome=sent ms=1
request method=GET route=rates status=200 outcome=sent ms=1
stopping cause=signal signal=SIGTERM
stopped
```

A turn that fails shows its code, and with a retry policy the next attempt follows within seconds:

```text
turn schedule=refresh-rates outcome=failed ms=21 failures=1 failure=rates-upstream
turn schedule=refresh-rates outcome=completed ms=610 failures=0 currencies=2
```

Stop the service while a turn is in flight. The turn's line comes after `stopping` and before `stopped`, with the outcome `stopped`: the turn honoured its signal and the service waited for it.

```text
stopping cause=signal signal=SIGTERM
turn schedule=refresh-rates outcome=stopped ms=884 failures=0
stopped
```

If instead the service is killed by its supervisor after `stopping`, or the turn's line says `timed-out`, something the turn waits on is not given its signal.
