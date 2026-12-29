# How to build a JSON API

You will build an HTTP API that reads and checks JSON, tells a caller exactly what was wrong, can be called by the web page you choose, and slows down a client that asks too often.

The steps grow one file, the definition of a service on [`@hyperfrontend/server`](/docs/libraries/server), until it holds a small notes API. Replace the notes with your own data as you go.

The links marked "example" lead to the JSON services this project runs for its own documentation site.

## 1. Start from a service with one route

Install the package, then write the definition. Each [`route`](/docs/libraries/server#api-route) has a method, a path and a function that returns a response, and the [`router`](/docs/libraries/server#api-router) holds them by name:

```bash
npm install @hyperfrontend/server
```

```ts
// service.ts
import { defineService, health, jsonResponse, route, router, startService } from '@hyperfrontend/server'
import { asPort, defineEnvironment, optional } from '@hyperfrontend/server/environment'

const notes = new Map<string, { id: string; text: string }>()

const listNotes = route('GET', '/notes', () => {
  return jsonResponse(200, { notes: [...notes.values()] })
})

export const service = defineService({
  environment: defineEnvironment({ http: { PORT: optional(asPort(), 8080) } }),
  start: (values, context) =>
    startService(
      {
        port: values.http.PORT,
        steps: [health(), router({ listNotes })],
      },
      { report: context.report }
    ),
})
```

[(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/apps/statistics/src/statistics.ts#L151-L154)

```ts
// main.ts
import { runService } from '@hyperfrontend/server'
import { service } from './service.js'

void runService(service)
```

The names in the table are what the log shows for each request, so choose names you would search for.

## 2. Read a value from the path

A segment that starts with a colon becomes a typed, decoded string in `request.params`. Throw an [`httpError`](/docs/libraries/server#api-httpError) to stop with a status; the code beside it goes to your log and never to the caller:

```ts
const readNote = route('GET', '/notes/:id', (request) => {
  const note = notes.get(request.params.id)
  if (note === undefined) throw httpError(404, 'note-unknown')
  return jsonResponse(200, note)
})
```

[(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/apps/statistics/src/sizes/routes.ts#L89-L97)

Query values come from `request.query.get('name')`, which answers `null` for a name that was not sent.

## 3. Read and check a JSON body

[`request.body.json()`](/docs/libraries/server#api-RequestBody) takes the most bytes you will accept. Text that is too long, is not JSON or is sent as another type is refused for you, with 413, 400 or 415. What it returns is `unknown`, so check its shape before you use it:

```ts
const addNote = route('POST', '/notes', async (request) => {
  const sent = await request.body.json(16_384)
  const text = (sent as { text?: unknown } | null)?.text
  if (typeof text !== 'string' || text === '') {
    return jsonResponse(422, { problem: 'text must be a string with at least one character' })
  }
  const note = { id: randomUUID(), text }
  notes.set(note.id, note)
  return jsonResponse(201, note, { Location: `/notes/${note.id}` })
})
```

Import `randomUUID` from `node:crypto`, and add both routes to the table: `router({ listNotes, readNote, addNote })`.

Return a [`jsonResponse`](/docs/libraries/server#api-jsonResponse) when the caller needs to know what to fix, as here, and throw when the status says enough.

## 4. Let your web page call it

A browser blocks a page on another origin from reading your API until the API allows it. Put a [`cors`](/docs/libraries/server#api-cors) step ahead of the router, with the origins, methods and headers the page uses:

```ts
const fromTheApp = cors({
  origins: ['https://app.example'],
  methods: ['GET', 'POST'],
  headers: ['Content-Type'],
})
```

[(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/apps/run-state/src/run-state.ts#L230-L237)

```ts
steps: [health(), fromTheApp, router({ listNotes, readNote, addNote })],
```

This decides which pages may read an answer, not who may call the API. To decide that, [put the routes behind an identity check](/docs/guides/put-routes-behind-an-identity-check).

## 5. Slow down a client that asks too often

Add a [`rateLimit`](/docs/libraries/server/store#api-rateLimit) after the CORS step, so that a page can read the refusal too. [`addressKey`](/docs/libraries/server/shield#api-addressKey) turns the caller's address into something fair to count by:

```ts
import { addressKey } from '@hyperfrontend/server/shield'
import { memoryKeyValueStore, rateLimit } from '@hyperfrontend/server/store'

const perAddress = rateLimit({
  name: 'per-address',
  store: memoryKeyValueStore(),
  limit: 120,
  perMs: 60_000,
  burst: 20,
  subject: (_request, { client }) => ({ tenant: 'notes', key: addressKey(client.address) }),
})
```

[(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/apps/gateway/src/gateway.ts#L34-L45)

```ts
steps: [
  health(),
  fromTheApp,
  perAddress,
  router({ listNotes, readNote, addNote }),
],
```

One address may now send 20 requests at once and 120 a minute. Keep [`health`](/docs/libraries/server#api-health) first, so that your platform's probe is never counted. Behind a proxy, set [`trustedProxyHops`](/docs/libraries/server#api-ServiceOptions-prop-trustedProxyHops) as well, or every caller shares the proxy's address and one limit.

## 6. Keep the data across a restart

So far the notes live in memory. Open a SQLite file with [`openSqliteStores`](/docs/libraries/server/store/sqlite#api-openSqliteStores), which needs Node.js 24, and let its document store hold them. The routes now need the store, so they move inside the start function. This is the whole definition:

```ts
// service.ts
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { cors, defineService, health, httpError, jsonResponse, route, router, startService } from '@hyperfrontend/server'
import { asPort, asText, defineEnvironment, optional } from '@hyperfrontend/server/environment'
import { addressKey } from '@hyperfrontend/server/shield'
import { rateLimit } from '@hyperfrontend/server/store'
import { openSqliteStores } from '@hyperfrontend/server/store/sqlite'

// Keeps one customer's data apart from another's. With no customers, one name does.
const TENANT = 'notes'

export const service = defineService({
  environment: defineEnvironment({
    http: { PORT: optional(asPort(), 8080) },
    data: { STORE_PATH: optional(asText(), 'notes.sqlite') },
  }),
  async start(values, context) {
    const stores = openSqliteStores({ path: resolve(values.data.STORE_PATH) }, { report: context.report })

    const listNotes = route('GET', '/notes', async () => {
      const page = await stores.metadata.list(TENANT, 'notes', { limit: 100 })
      return jsonResponse(200, { notes: page.data.map(({ value }) => value) })
    })

    const readNote = route('GET', '/notes/:id', async (request) => {
      const note = await stores.metadata.get(TENANT, 'notes', request.params.id)
      if (note === null) throw httpError(404, 'note-unknown')
      return jsonResponse(200, note.value)
    })

    const addNote = route('POST', '/notes', async (request) => {
      const sent = await request.body.json(16_384)
      const text = (sent as { text?: unknown } | null)?.text
      if (typeof text !== 'string' || text === '') {
        return jsonResponse(422, { problem: 'text must be a string with at least one character' })
      }
      const note = { id: randomUUID(), text }
      await stores.metadata.put(TENANT, 'notes', note.id, note, null)
      return jsonResponse(201, note, { Location: `/notes/${note.id}` })
    })

    const fromTheApp = cors({
      origins: ['https://app.example'],
      methods: ['GET', 'POST'],
      headers: ['Content-Type'],
    })

    const perAddress = rateLimit({
      name: 'per-address',
      store: stores.keyValue,
      limit: 120,
      perMs: 60_000,
      burst: 20,
      subject: (_request, { client }) => ({
        tenant: TENANT,
        key: addressKey(client.address),
      }),
    })

    const table = router({ listNotes, readNote, addNote })
    const handle = await startService(
      {
        port: values.http.PORT,
        steps: [health(), fromTheApp, perAddress, table],
      },
      { report: context.report }
    )
    return {
      ...handle,
      async close() {
        await handle.close()
        await stores.close()
      },
    }
  },
})
```

[(example)](https://github.com/AndrewRedican/hyperfrontend/blob/main/apps/statistics/src/service.ts#L9-L23)

The last argument of `put` is the version you expect to replace: `null` creates, and a number replaces that version only, so two callers never overwrite each other without noticing. Before this holds data you care about, [set the file up for production](/docs/guides/run-the-sqlite-stores-in-production).

## Check it worked

Compile both files, run `node main.js`, and send one request of each kind from a second terminal:

```bash
api() { curl -s -w ' %{http_code}\n' -H 'content-type: application/json' "$@"; }

api -d '{"text":"buy milk"}' localhost:8080/notes
api -d '{"text":""}' localhost:8080/notes
api -d 'not json' localhost:8080/notes
api localhost:8080/notes/none
api -i -H 'origin: https://app.example' localhost:8080/notes | grep -i allow-origin
for i in $(seq 30); do
  curl -s -o /dev/null -w '%{http_code} ' localhost:8080/notes
done
```

```text
{"id":"0d91a929-5842-4cef-aa2e-c5b961e769c4","text":"buy milk"} 201
{"problem":"text must be a string with at least one character"} 422
Bad Request 400
Not Found 404
Access-Control-Allow-Origin: https://app.example
200 200 200 200 200 200 200 200 200 200 200 200 200 200 200 429 429 429 ...
```

The log names each route and status, and the code of each failure. Among its lines:

```text
request method=POST route=addNote status=201 outcome=sent ms=24
request method=POST route=addNote status=422 outcome=sent ms=4
request method=POST route=addNote status=400 outcome=sent ms=4 failure=malformed-body
request method=GET route=readNote status=404 outcome=sent ms=3 failure=note-unknown
request method=GET path=/notes status=429 outcome=sent ms=1 limit=per-address failure=rate-limited
```

A valid note answers 201, the two bad ones say 422 and 400, the unknown one 404, your page's origin is allowed, and the run of thirty turns into 429 once the burst is spent. Stop the service, start it again, and `/notes` still lists the note.
