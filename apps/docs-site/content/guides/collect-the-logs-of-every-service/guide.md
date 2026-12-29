# How to collect the logs of every service

You will run one small service that keeps the log lines of all your others for a week, so that a question such as "what failed in the last ten minutes, anywhere?" takes one request instead of a visit to each service.

Both halves come with [`@hyperfrontend/server`](/docs/libraries/server): your services send their lines with the [`/lines`](/docs/libraries/server/lines) entry, and the collector keeps them in a [line store](/docs/libraries/server/store/sqlite#api-openSqliteLineStore), a SQLite file that needs Node.js 24. Every service still writes to standard output as before. If the collector is down, your services carry on, and only lines they could not deliver are missing from it.

The links marked "example" lead to the log service this project runs for its own services.

## 1. Make a key for each service

Each service gets its own key, and the collector files lines under the name of the key they came with. A service can therefore never write under another's name. Make one more for yourself, to read with:

```bash
openssl rand -base64 48
```

[(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/apps/logs/service.config.ts#L10-L22)

Run it once per key and keep the results where you keep your other secrets.

## 2. Write the collector

It has one route that takes lines, one that answers questions, and a schedule that forgets:

```ts
// service.ts
import type { LineToStore } from '@hyperfrontend/server/store'
import { resolve } from 'node:path'
import {
  chain,
  defineService,
  guard,
  health,
  httpError,
  jsonResponse,
  route,
  router,
  startSchedule,
  startService,
} from '@hyperfrontend/server'
import { asPort, asSecret, asText, defineEnvironment, optional, required } from '@hyperfrontend/server/environment'
import { requireIdentity, requireRole, serviceKey } from '@hyperfrontend/server/identity'
import { openSqliteLineStore } from '@hyperfrontend/server/store/sqlite'

const WEEK_MS = 7 * 86_400_000
const MOST_LINES = 400_000
const key = () => required(asSecret({ minLength: 32 }))

function readLines(body: unknown): LineToStore[] {
  const { schema, lines } = (body ?? {}) as { schema?: unknown; lines?: unknown }
  if (schema !== 1 || !Array.isArray(lines) || lines.length > 500) {
    throw httpError(400, 'lines-invalid')
  }
  return lines.map((entry: Partial<LineToStore> | null) => {
    const { at, line } = entry ?? {}
    if (!Number.isSafeInteger(at) || typeof line !== 'string') {
      throw httpError(400, 'lines-invalid')
    }
    // a clock that runs ahead must not keep a line past its time
    return { at: Math.min(at as number, Date.now()), line }
  })
}

export const service = defineService({
  environment: defineEnvironment({
    http: { PORT: optional(asPort(), 8080) },
    data: { LINES_PATH: optional(asText(), 'lines.sqlite') },
    keys: { KEY_SHOP: key(), KEY_BILLING: key(), KEY_OPERATOR: key() },
  }),
  async start(values, context) {
    const store = openSqliteLineStore({ path: resolve(values.data.LINES_PATH) })

    const caller = (secret: typeof values.keys.KEY_SHOP, role: string) => ({
      secret,
      tenant: 'logs',
      roles: [role],
      scopes: null,
    })
    const writers = {
      shop: caller(values.keys.KEY_SHOP, 'write'),
      billing: caller(values.keys.KEY_BILLING, 'write'),
    }
    const operator = caller(values.keys.KEY_OPERATOR, 'read')
    const keys = serviceKey({ realm: 'logs', keys: { ...writers, operator } })
    const callers = requireIdentity([keys], { challenge: null })

    const write = route(
      'POST',
      '/v1/lines',
      guard(chain(callers.step, requireRole('write')), async (request, { principal }) => {
        const lines = readLines(await request.body.json(262_144))
        await store.append(principal.subject, lines)
        return { status: 204, headers: {}, body: null }
      })
    )

    const search = route(
      'GET',
      '/v1/lines',
      guard(chain(callers.step, requireRole('read')), async ({ query }) => {
        const minutes = Number(query.get('minutes') ?? 60)
        if (!(minutes > 0)) throw httpError(400, 'minutes-invalid')
        const source = query.get('source')
        const contains = query.get('contains')
        const lines = await store.query({
          since: Math.round(Date.now() - minutes * 60_000),
          ...(source === null ? {} : { source }),
          ...(contains === null ? {} : { contains }),
          limit: 500,
        })
        return jsonResponse(200, { lines })
      })
    )

    const steps = [health(), router({ write, search })]
    const handle = await startService({ port: values.http.PORT, steps }, { report: context.report })

    const trim = startSchedule(
      {
        name: 'trim',
        everyMs: 300_000,
        turn: async ({ annotate }) => {
          const removed = await store.trim({
            olderThan: Date.now() - WEEK_MS,
            most: MOST_LINES,
            share: Math.floor(MOST_LINES / Object.keys(writers).length),
          })
          annotate('removed', removed)
        },
      },
      { report: context.report, signal: context.signal }
    )

    return {
      port: handle.port,
      async close() {
        await trim.close()
        await handle.close()
        await store.close()
      },
    }
  },
})
```

[(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/apps/logs/src/logs.ts#L128-L157)

```ts
// main.ts
import { runService } from '@hyperfrontend/server'
import { service } from './service.js'

void runService(service)
```

- **Two roles.** A service's key can add lines and not read them, so a leaked one shows nobody your logs. Your own key can only read.
- **The trim runs every five minutes** and removes what is older than a week. If there are still more than 400,000 lines, each service keeps its newest share, so one that floods pushes out its own history and nobody else's.
- **The limits match what a service sends:** at most 500 lines and 256 KiB in one call.

To add a service, add its variable and its line in `writers`.

## 3. Send the lines of each service

Add two things to the definition of every service: the variables of [`lineVariables`](/docs/libraries/server/lines#api-lineVariables), and a `lines` member that opens the sender with [`openLines`](/docs/libraries/server/lines#api-openLines):

```ts
// service.ts of each service that sends its lines
import { defineService, health, startService } from '@hyperfrontend/server'
import { asPort, defineEnvironment, optional } from '@hyperfrontend/server/environment'
import { lineVariables, openLines } from '@hyperfrontend/server/lines'

export const service = defineService({
  environment: defineEnvironment({
    http: { PORT: optional(asPort(), 8080) },
    logs: lineVariables(),
  }),
  lines: (values, context) => openLines(values.logs, { report: context.report }),
  start: (values, context) => startService({ port: values.http.PORT, steps: [health()] }, { report: context.report }),
})
```

[(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/apps/forge/src/lines.ts#L33-L49)

Then set both variables where the service runs, with that service's own key:

```ini
LOGS_ORIGIN=http://logs.internal:8080
LOGS_KEY=<the key you made for this service>
```

Without them the service only writes to standard output, so nothing changes on your own machine or in tests. Leave them unset on the collector too: it would otherwise send itself a line about every line it takes.

## 4. Keep the collector private

Log lines say a lot about a system. Run the collector on a private network, where your services can reach it and the internet cannot, and put `https` in front of it if the traffic crosses a network you do not control. Keep its file on a volume that survives a deploy. [(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/.railway/railway.ts#L338-L343)

## Check it worked

Start the collector, then a service pointed at it, each in its own terminal:

```bash
# the collector, with the keys in the environment
node main.js

# the service
PORT=8081 LOGS_ORIGIN=http://localhost:8080 LOGS_KEY="$KEY_SHOP" node main.js
```

Ask the service for a page it does not have, wait a second for the lines to be sent, and look for the 404:

```bash
curl -s localhost:8081/nowhere

curl -s -H "x-api-key: $KEY_OPERATOR" \
  'localhost:8080/v1/lines?minutes=10&source=shop&contains=status=404'
```

```text
{"lines":[{"at":1797384826794,"source":"shop","line":"request method=GET path=/nowhere status=404 outcome=sent ms=5 failure=not-found"}]}
```

Leave out `source` to ask every service at once. The service's own key is refused when it tries to read, with 403.

If no lines arrive, look at the service's own output. A wrong key is reported there once:

```text
failure code=lines-refused name=Error cause=status-401
```
